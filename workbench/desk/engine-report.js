import {esc} from './core.js';

const format = 'exparsed-underwriting-report-v1';
const numbers = ['1','2','3','4','4b','5','6','7','8','9'];
const narratives = {core:'Core operation', will:'Will-pay read', peak:'Peak MCA load',
  flip:'What would change the result', commingling:'Commingling', accounts:'Additional accounts to request'};

export function checkEngineReport(report) {
  const {audit, tables, judgments} = report || {};
  if (report?.format !== format || report.ledger?.format !== 'ledger-v1' || !Array.isArray(report.ledger.files) || audit?.report_gate !== 'PASS' ||
      !/^[a-f0-9]{64}$/.test(audit.ledger_sha256) || !audit.policy_version || !audit.engine_version ||
      typeof audit.capacity?.status !== 'string' || !Array.isArray(audit.questions_open) ||
      !Array.isArray(audit.transactions) || !Array.isArray(report.questions?.questions) ||
      report.questions.ledger_sha256 !== audit.ledger_sha256 ||
      (judgments !== null && (judgments?.ledger_sha256 !== audit.ledger_sha256 || !Array.isArray(judgments.answers))) ||
      !Object.keys(narratives).every(k => typeof audit.narrative?.[k] === 'string')) {
    throw Error('The underwriting result is incomplete or belongs to a different ledger.');
  }
  if (!Array.isArray(tables) || tables.length !== numbers.length || !tables.every((t,i) =>
    t?.title?.startsWith('Table '+numbers[i]+' ') && Array.isArray(t.columns) && t.columns.length &&
    t.columns.every(c => typeof c === 'string') && Array.isArray(t.rows) && t.rows.length &&
    t.rows.every(row => Array.isArray(row) && row.length === t.columns.length && row.every(c => typeof c === 'string')))) {
    throw Error('The underwriting result requires ten complete engine tables.');
  }
  return report;
}

export function completedReport(currentLedger, analyzedText, result, judgments) {
  const analyzed = JSON.parse(analyzedText);
  // Each export receives a fresh timestamp. Every other field must still match.
  if (JSON.stringify({...currentLedger, exportedAt:analyzed.exportedAt}) !== analyzedText) {
    throw Error('The statements changed. Run Underwrite again before sending this report.');
  }
  return checkEngineReport({format, ledger:analyzed, audit:result.audit, questions:result.questions,
    judgments:judgments ?? null, tables:result.tables});
}

export function engineSummary(report, opts = {}) {
  checkEngineReport(report);
  const {audit, judgments} = report;
  const {capacity} = audit;
  const months = Array.isArray(audit.months) ? audit.months : [];
  const counted = months.filter(month => month.counted).length;
  const coverageShort = capacity.binding === 'Insufficient counted months';
  const reason = coverageShort
    ? (counted ? 'Too few statement months qualify.' : 'No full statement month qualifies.')
    : capacity.binding;
  const coverageBlocks = Array.isArray(capacity.coverage_block) ? capacity.coverage_block : [];
  const periods = report.ledger.files.flatMap(file => file.period?.start && file.period?.end ? [file.period] : []);
  const from = periods.map(period => period.start).sort()[0];
  const through = periods.map(period => period.end).sort().at(-1);
  const status = capacity.status === 'INSUFFICIENT DATA' ? 'Insufficient data' : capacity.status;
  return `<section class="engine-summary" aria-label="Underwriting decision">
    <h2>${esc(status)}</h2>
    ${reason ? `<p class="engine-reason">${esc(reason)}</p>` : ''}
    ${coverageShort ? '<p>Review the coverage notes for missing periods before you rerun underwriting.</p>' : ''}${opts.answers ? answersHTML(engineAnswers(report)) : ''}
    <dl><div><dt>Qualifying months</dt><dd>${counted} of ${months.length}</dd></div>
    <div><dt>Open questions</dt><dd>${audit.questions_open.length}</dd></div>
    ${from ? `<div><dt>Statement date range</dt><dd>${esc(from)} to ${esc(through)}</dd></div>` : ''}</dl>
    ${coverageBlocks.length ? `<details><summary>Coverage flags</summary><ul>${coverageBlocks.map(flag => `<li>${esc(flag)}</li>`).join('')}</ul></details>` : ''}
    <details><summary>Calculation details</summary>
    <p>exparsed engine ${esc(audit.engine_version)} · Policy ${esc(audit.policy_version)}</p>
    <p>${judgments?.answers.length ?? 0} judgment answers</p></details>
  </section>`;
}

// opts.cite(text) returns HTML for a Table 4 Notes or Table 7 Descriptor cell, so the Desk can link the engine IDs
// cited there. Without it (the HTML export) every cell is plain escaped text.
const citedColumn = (title, column) => (title.startsWith('Table 4 ') && column === 'Notes') || (title.startsWith('Table 7 ') && column === 'Descriptor');
export function engineBody(report, opts = {}) {
  checkEngineReport(report);
  const {audit} = report;
  const conclusion = Object.entries(narratives).filter(([k])=>k!=='core')
    .map(([k,title])=>'<p'+(opts.anchors && k==='will' ? ' id="engine-will-pay"' : '')+'><strong>'+title+'</strong> '+esc(audit.narrative[k])+'</p>').join('')
    + '<p>Capacity test with return/OD exception log. Not a fund recommendation.</p>';
  const sections = report.tables.map((t,i) => `<section class="report-section"><h3 id="engine-table-${numbers[i]}">${esc(t.title)}</h3>
    <div class="table-scroll" role="region" tabindex="0" aria-label="${esc(t.title)}"><table>
    <caption class="visually-hidden">${esc(t.title)}</caption><thead><tr>${t.columns.map(c => '<th scope="col">'+esc(c)+'</th>').join('')}</tr></thead>
    <tbody>${t.rows.map(row => '<tr>'+row.map((c,iCol) => '<td data-label="'+esc(t.columns[iCol])+'">'+(i===0 && t.columns[iCol]?.toLowerCase()==='notes' && c.length>120 ? '<details><summary>Coverage notes</summary><p>'+esc(c)+'</p></details>' : opts.cite && citedColumn(t.title, t.columns[iCol]) ? opts.cite(c) : esc(c))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>${i===1?'<p><strong>Core operation</strong> '+esc(audit.narrative.core)+'</p>':i===8?conclusion:''}</section>`).join('');
  return sections;
}

// The answers a reviewer looks for first, copied from the report: Table 8's status and ceilings, Table 4's Live?
// counts and Total Live Stack, and the Character clause that leads the Will-pay read. Nothing is recalculated; a value
// the report does not carry is null. Only the counts are tallied here, from Table 4 position rows (event and total
// rows are skipped).
const t4Totals = ['Total Live Stack', 'Holdback % of Basis'];
const cellOf = (table, column, row) => { const i = table.columns.indexOf(column); return i >= 0 && row ? row[i] : null; };
export function engineAnswers(report) {
  checkEngineReport(report);
  const t8 = report.tables[numbers.indexOf('8')], t4 = report.tables[numbers.indexOf('4')], row8 = t8.rows[0];
  const ceilings = ['Max Monthly Payment', 'Max Weekly Payment', 'Max Daily Payment'].map(label => ({label, value:cellOf(t8, label, row8)}));
  const live = t4.columns.indexOf('Live?');
  const positions = t4.rows.filter(row => !row[0].startsWith('↳') && !t4Totals.includes(row[0]));
  const counts = live < 0 ? null : Object.fromEntries(['Y', 'U', 'N'].map(s => [s, positions.filter(row => row[live] === s).length]));
  const total = t4.rows.find(row => row[0] === 'Total Live Stack');
  return {status:cellOf(t8, 'CAN THEY PAY', row8), ceilings, counts,
    liveStack:total ? cellOf(t4, 'Monthly Cost', total) : null,
    character:/^Character [^;]+/.exec(report.audit.narrative.will)?.[0] ?? null};
}

function answersHTML(a) {
  const missing = '<dd>See the table</dd>';
  const jump = (id, label, where) => `<dt><a href="#${id}" data-jump="${id}">${label}<span class="engine-answer-where"> · ${where}</span></a></dt>`;
  const pay = a.status === null && a.ceilings.every(c => c.value === null) ? missing
    : (a.status === null ? '' : `<dd class="engine-answer-lead">${esc(a.status)}</dd>`)
      + a.ceilings.filter(c => c.value !== null).map(c => `<dd class="engine-answer-figure"><span>${esc(c.label)}</span> <span class="num">${esc(c.value)}</span></dd>`).join('');
  const stack = a.counts === null && a.liveStack === null ? missing
    : (a.counts === null ? '' : `<dd class="engine-answer-lead">Y ${a.counts.Y} · U ${a.counts.U} · N ${a.counts.N}</dd>`)
      + (a.liveStack === null ? '' : `<dd class="engine-answer-figure"><span>Total Live Stack</span> <span class="num">${esc(a.liveStack)}</span></dd>`);
  const will = a.character === null ? missing : `<dd class="engine-answer-lead">${esc(a.character)}</dd>`;
  return `<dl class="engine-answers">
    <div>${jump('engine-table-8', 'Can they pay', 'Table 8')}${pay}</div>
    <div>${jump('engine-table-4', 'Stack', 'Table 4')}${stack}</div>
    <div>${jump('engine-will-pay', 'Will-pay', 'Table 8')}${will}</div></dl>`;
}

export function engineHTML(report) {
  const body = engineBody(report);
  const data = JSON.stringify(report).replace(/</g,'\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>exparsed underwriting report</title>
    <style>.engine-summary{padding:1rem 1.25rem;border-inline-start:4px solid #008A79;background:#F2F7F5;color:#102E38;margin-block:1rem}.engine-summary h2{margin:0;font-size:1.8rem}.engine-summary dl{display:flex;flex-wrap:wrap;gap:1.5rem}.engine-summary dd{margin:0;font-weight:650}.engine-reason{font-weight:650}.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}nav{display:flex;flex-wrap:wrap;gap:1rem}td,th{overflow-wrap:anywhere}table{font-variant-numeric:tabular-nums}body{font:1rem/1.45 system-ui;margin:2rem}table{border-collapse:collapse}td,th{padding:.4rem;border:1px solid #999;text-align:left}.table-scroll{overflow:auto}@media print{.table-scroll{overflow:visible}table{font-size:8pt}}</style>
    <main><h1>Underwriting report</h1>${engineSummary(report)}<nav aria-label="Report tables">${numbers.map(n=>`<a href="#engine-table-${n}">Table ${n}</a>`).join('')}</nav>${body}</main><script id="report-data" type="application/json">${data}</script></html>`;
}
