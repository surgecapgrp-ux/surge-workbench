import {cents, citedSegments, esc, money} from './core.js';
import {REPORT_LOGO} from './brand.js';
import {EXPORT_CSS} from './export-style.js';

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
    ${coverageShort ? (opts.export ? '<p>Review the coverage notes for missing periods.</p>' : '<p>Review the coverage notes for missing periods before you rerun underwriting.</p>') : ''}${opts.answers ? answersHTML(engineAnswers(report), opts.provenance ? engineProvenance(report) : null, opts.typeset ? cellHTML : esc, opts.export) : ''}
    <dl><div><dt>Qualifying months</dt><dd>${counted} of ${months.length}</dd></div>
    <div><dt>Open questions</dt><dd>${audit.questions_open.length}</dd></div>
    ${from ? `<div><dt>Statement date range</dt><dd>${esc(from)} to ${esc(through)}</dd></div>` : ''}</dl>
    ${!opts.export && opts.provenance ? `<p>${answerCounts(engineProvenance(report))}</p>` : ''}
    ${opts.export ? exportDetails(report, coverageBlocks) : `${coverageBlocks.length ? `<details><summary>Coverage flags</summary><ul>${coverageBlocks.map(flag => `<li>${esc(flag)}</li>`).join('')}</ul></details>` : ''}
    <details><summary>Calculation details</summary>
    <p>exparsed engine ${esc(audit.engine_version)} · Policy ${esc(audit.policy_version)}</p>
    ${opts.provenance ? '' : `<p>${judgments?.answers.length ?? 0} judgment answers</p>`}</details>`}
  </section>`;
}

// Issue #5a, Desk only (opts.typeset). Figure columns, by table and exact column name as the engine's SPEC in
// exparsed/underwriting/engine/uw.py prints them. A column not listed (or renamed by the engine) stays left-aligned.
export const FIGURE_COLUMNS = {'2':['Days Counted','Gross Credits','Stripped Inflows','True Revenue'], '3':['Total Inflow Amount [CV]'],
  '4':['Funding Amount','Monthly Cost'], '4b':['Monthly','Weekly','Daily'], '5':['Monthly Avg'],
  '6':['Monthly','Weekly','Daily','% of Basis'], '7':['Amount'],
  '8':['Max Monthly Payment','Max Weekly Payment','Max Daily Payment'], '9':['Value']};
export const figureColumn = (table, column) => FIGURE_COLUMNS[table]?.includes(column) ?? false;
// The fixed gap labels, exact case, leading the cell and followed by its end or a qualifier: "UNVERIFIED (Fee: $35.00)",
// "N/A (OD-only)", "UNAVAILABLE; worst Jun-26". Lowercase engine text ("n/a", "none observed") is not the vocabulary
// and stays plain. "—" counts only as the whole cell.
const GAP = /^(UNAVAILABLE|UNVERIFIED|N\/A|NONE OBSERVED)(?=$|[\s(;:,])/;
const GAP_CLASS = {UNAVAILABLE:'badge warning gap gap-review', UNVERIFIED:'badge warning gap gap-review',
  'N/A':'gap gap-muted', 'NONE OBSERVED':'gap gap-muted'};
const FIGURE = /^-?\$?\d/;   // "$46,665", "-$3,162", "$0", "36.4%", "30", "2, $70"
// Fixed phrases kept on one line wherever they appear; their text and styling are unchanged.
const KEEP = /INSUFFICIENT DATA|UNVERIFIED DATA|PROVISIONAL — INTEGRITY FAIL|NONE OBSERVED/g;
const keep = html => html.replace(KEEP, '<span class="nobr">$&</span>');
// A figure column's cell is right-aligned when it leads with a figure or is a gap label; a sentence stays left.
export const alignRight = (table, column, text) => figureColumn(table, column) && (text === '—' || GAP.test(text) || FIGURE.test(text));
// Every character of the cell is kept; only the leading gap label is wrapped.
export function cellHTML(text) {
  text = String(text ?? '');
  if (text === '—') return '<span class="gap gap-dash">—</span>';
  const m = GAP.exec(text);
  return m ? `<span class="${GAP_CLASS[m[1]]}">${esc(m[1])}</span>${keep(esc(text.slice(m[1].length)))}` : keep(esc(text));
}

// opts.cite(text) returns HTML for a Table 4 Notes or Table 7 Descriptor cell, so the Desk can link the engine IDs
// cited there. Without it (the HTML export) every cell is plain escaped text.
const citedColumn = (title, column) => (title.startsWith('Table 4 ') && column === 'Notes') || (title.startsWith('Table 7 ') && column === 'Descriptor');
export function engineBody(report, opts = {}) {
  checkEngineReport(report);
  const {audit} = report;
  // Desk only (issue #2): opts.figure(table, row, column, html) may wrap a cell's HTML. The export never passes it.
  const figure = opts.figure ?? ((table, row, column, html) => html);
  const will = opts.provenance ? provenanceBadge(engineProvenance(report).character)+' ' : '';
  const core = opts.provenance ? provenanceBadge(engineProvenance(report).core)+' ' : '';
  const conclusion = Object.entries(narratives).filter(([k])=>k!=='core')
    .map(([k,title])=>'<p'+(opts.anchors && k==='will' ? ' id="engine-will-pay"' : '')+'><strong>'+title+'</strong> '+(k==='will' ? will : '')+esc(audit.narrative[k])+'</p>').join('')
    + '<p>Capacity test with return/OD exception log. Not a fund recommendation.</p>';
  const sections = report.tables.map((t,i) => `<section class="report-section"><h3 id="engine-table-${numbers[i]}">${esc(t.title)}</h3>
    <div class="table-scroll" role="region" tabindex="0" aria-label="${esc(t.title)}"><table>
    <caption class="visually-hidden">${esc(t.title)}</caption><thead><tr>${t.columns.map(c => '<th scope="col"'+(opts.typeset && figureColumn(numbers[i], c) ? ' class="num"' : '')+'>'+esc(c)+'</th>').join('')}</tr></thead>
    <tbody>${t.rows.map((row, iRow) => '<tr>'+row.map((c,iCol) => '<td'+(opts.typeset && alignRight(numbers[i], t.columns[iCol], c) ? ' class="num"' : '')+' data-label="'+esc(t.columns[iCol])+'">'+figure(numbers[i], iRow, t.columns[iCol], (i===0 && t.columns[iCol]?.toLowerCase()==='notes' && c.length>120 ? (opts.export ? '<p>'+esc(c)+'</p>' : '<details><summary>Coverage notes</summary><p>'+esc(c)+'</p></details>') : opts.cite && citedColumn(t.title, t.columns[iCol]) ? opts.cite(c) : opts.typeset ? cellHTML(c) : esc(c)))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>${i===1?'<p><strong>Core operation</strong> '+core+esc(audit.narrative.core)+'</p>':i===8?conclusion:''}</section>`).join('');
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

function answersHTML(a, prov, cell = esc, offline = false) {
  const missing = '<dd>See the table</dd>';
  const by = {'engine-table-8':'engine', 'engine-table-4':'engine', 'engine-will-pay':prov?.character};
  const jump = (id, label, where) => `<dt><a href="#${id}"${offline ? '' : ` data-jump="${id}"`}>${label}<span class="engine-answer-where"> · ${where}</span></a>${prov ? ' '+provenanceBadge(by[id]) : ''}</dt>`;
  const pay = a.status === null && a.ceilings.every(c => c.value === null) ? missing
    : (a.status === null ? '' : `<dd class="engine-answer-lead">${cell(a.status)}</dd>`)
      + a.ceilings.filter(c => c.value !== null).map(c => `<dd class="engine-answer-figure"><span>${esc(c.label)}</span> <span class="num">${cell(c.value)}</span></dd>`).join('');
  const stack = a.counts === null && a.liveStack === null ? missing
    : (a.counts === null ? '' : `<dd class="engine-answer-lead">Y ${a.counts.Y} · U ${a.counts.U} · N ${a.counts.N}</dd>`)
      + (a.liveStack === null ? '' : `<dd class="engine-answer-figure"><span>Total Live Stack<span class="engine-answer-where"> · Y positions only</span></span> <span class="num">${cell(a.liveStack)}</span></dd>`);
  const will = a.character === null ? missing : `<dd class="engine-answer-lead">${esc(a.character)}</dd>`;
  return `<dl class="engine-answers">
    <div>${jump('engine-table-8', 'Can they pay', 'Table 8')}${pay}</div>
    <div>${jump('engine-table-4', 'Stack', 'Table 4')}${stack}</div>
    <div>${jump('engine-will-pay', 'Will-pay', 'Table 8')}${will}</div></dl>`;
}

// Issue #5b: the committee export. One self-contained file a reader who never opened the workbench can follow: the
// Surge header with only the metadata the report or the Desk actually holds, the Desk's answer strip and provenance
// badges, the open questions, the ten tables in the Desk's typography, the answers table, and the statement rows behind
// each cited engine ID. Engine output is reused verbatim; the embedded report data is the JSON export, unchanged.
// meta: {reviewName, exportedAt (ISO, the download time), citations (core.engineCitations), sourceNames (Map id→name)}.
export const stamp = iso => { const d = new Date(iso);
  return typeof iso === 'string' && !Number.isNaN(d.getTime()) ? `<time datetime="${esc(iso)}">${d.toISOString().slice(0, 16).replace('T', ' ')} UTC</time>` : esc(iso); };
const signed = n => Number.isSafeInteger(n) ? new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', signDisplay:'exceptZero'}).format(n / 100) : money(null);
const exportTable = (label, columns, rows, numeric = []) => `<div class="table-scroll" role="region" tabindex="0" aria-label="${esc(label)}"><table class="supplement">
    <caption class="visually-hidden">${esc(label)}</caption><thead><tr>${columns.map((c, i) => `<th scope="col"${numeric.includes(i) ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
function exportDetails(report, coverageBlocks) {
  return (coverageBlocks.length ? `<h3>Coverage flags</h3><ul>${coverageBlocks.map(flag => `<li>${esc(flag)}</li>`).join('')}</ul>` : '')
    + `<p>${answerCounts(engineProvenance(report))}</p>`;
}
const JUDGMENT_COLUMNS = ['Question', 'Answer', 'Answered by', 'Evidence', 'Status'];
const judgmentTR = cells => '<tr>'+cells.map((c, i) => `<td data-label="${JUDGMENT_COLUMNS[i]}">${c}</td>`).join('')+'</tr>';
const CITED_COLUMNS = ['#', 'Engine ID', 'Date', 'Amount', 'Description', 'Account', 'Source file', 'Source reference'];

export function engineHTML(report, meta = {}) {
  checkEngineReport(report);
  const {audit, ledger} = report;
  // Engine IDs in Table 4 Notes and Table 7 Descriptor link to the appendix, numbered in order of first citation.
  const citations = meta.citations, cited = [];
  const cite = text => citedSegments(text, citations).map(seg => {
    if (!seg.id) return esc(seg.text);
    const n = cited.includes(seg.id) ? cited.indexOf(seg.id) + 1 : cited.push(seg.id);
    return `<a href="#cited-${n}" class="cite-link">${esc(seg.id)}</a>`;
  }).join('');
  const body = engineBody(report, {anchors:true, provenance:true, typeset:true, export:true, cite});
  const name = typeof meta.reviewName === 'string' ? meta.reviewName.trim() : '';
  const files = ledger.files.map(f => f?.name).filter(n => typeof n === 'string' && n);
  const item = (label, value, cls) => `<div${cls ? ` class="${cls}"` : ''}><dt>${label}</dt><dd>${value}</dd></div>`;
  const header = `<header class="report-head"><div class="report-logo">${REPORT_LOGO}</div>
    <h1>${name ? esc(name) : 'Underwriting report'}</h1>${name ? '<p class="report-kind">Underwriting report</p>' : ''}
    <dl class="report-meta">${[files.length ? item('Source statements', files.map(esc).join(' · ')) : '',
      ledger.exportedAt ? item('Ledger exported', stamp(ledger.exportedAt)) : '', meta.exportedAt ? item('Report exported', stamp(meta.exportedAt)) : '',
      item('Engine', `exparsed engine ${esc(audit.engine_version)}`), item('Policy', esc(audit.policy_version)),
      item('Ledger SHA-256', esc(audit.ledger_sha256), 'report-hash')].join('')}</dl></header>`;
  const prov = engineProvenance(report), answers = judgmentRows(report);
  const openRows = answers.filter((_, i) => prov.rows[i].status === 'Open').map(judgmentTR);
  const open = openRows.length ? `<section class="report-section judgment-answers" aria-labelledby="open-questions"><h2 id="open-questions">Open questions (${openRows.length})</h2>
    ${exportTable('Open questions', JUDGMENT_COLUMNS, openRows)}</section>` : '';
  const judgments = `<section class="report-section judgment-answers" aria-labelledby="engine-judgments"><h2 id="engine-judgments">Answers to the engine's questions (${prov.answered} answered · ${prov.open} open)</h2>
    ${answers.length ? exportTable("Answers to the engine's questions", JUDGMENT_COLUMNS, answers.map(judgmentTR)) : ''}</section>`;
  const appendix = cited.length ? `<section class="report-section cited-rows" aria-labelledby="cited-rows"><h2 id="cited-rows">Cited source rows</h2>
    <p>Engine IDs cited in Table 4 Notes and Table 7 Descriptor, with the statement row each one matches.</p>
    ${exportTable('Cited source rows', CITED_COLUMNS, cited.map((id, i) => {
      const n = i + 1, row = citations.rows.get(id);
      return `<tr id="cited-${n}"><td class="num" data-label="#">${n}</td><td data-label="Engine ID">${esc(id)}</td>` + (row
        ? `<td data-label="Date">${esc(row.date)}</td><td class="num" data-label="Amount">${cellHTML(signed(row.amount))}</td><td data-label="Description">${esc(row.description)}</td>`
          + `<td data-label="Account">${esc(row.account)}</td><td data-label="Source file">${esc(meta.sourceNames?.get(row.sourceId) ?? '')}</td><td data-label="Source reference">${esc(row.sourceRef)}</td>`
        : `<td colspan="6">${esc(id)} could not be matched to exactly one ledger row.</td>`) + '</tr>';
    }), [0, 3])}</section>` : '';
  const data = JSON.stringify(report).replace(/</g,'\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name ? esc(name)+' · ' : ''}Underwriting report</title>
    <style>${EXPORT_CSS}</style></head><body>${header}
    <main>${engineSummary(report, {answers:true, provenance:true, typeset:true, export:true})}${open}
    <h2 id="report-tables">Report tables</h2><nav aria-label="Report tables">${numbers.map(n=>`<a href="#engine-table-${n}">Table ${n}</a>`).join('')}</nav>
    <p class="engine-provenance-note">${provenanceBadge('engine')} Tables are engine calculated from the classifications.</p>${body}${judgments}${appendix}</main>
    <script id="report-data" type="application/json">${data}</script></body></html>`;
}

// Issue #4: who produced each result. Engine calculates, model judges, reviewer decides. Read only from report fields:
// audit.transactions[].tag_source ('rule' | 'default' | 'judgment'), report.judgments.answers, report.questions.questions
// and audit.questions_open. exparsed writes answers[].answered_by: 'reviewer' on review-queue answers, 'model' on every
// model answer. Nothing is guessed: when the report cannot say who answered, the label says so.
// Older reports carry no answered_by; exparsed then marked review-queue answers with reason 'underwriter'.
const REVIEWER = 'underwriter';
const REVIEWER_REASON = /^\s*underwriter\s*$/i;
const ANSWERED_BY = {reviewer:'reviewer', model:'model'};
const LABELS = {engine:'ENGINE CALCULATED', rule:'ENGINE RULE', default:'ENGINE DEFAULT', model:'MODEL JUDGMENT', reviewer:'REVIEWER DECISION'};
const STYLE = {engine:'engine', rule:'engine', default:'engine', model:'model', reviewer:'reviewer'};
const QUESTION_TYPES = {credit:'Credit classification', debit_group:'Debit group', core_operation:'Core operation',
  character:'Character read', document:'Document'};
const provenanceCache = new WeakMap();
export function engineProvenance(report) {
  checkEngineReport(report);
  if (provenanceCache.has(report)) return provenanceCache.get(report);
  const questions = report.questions.questions;
  const byId = new Map(questions.map(q => [q.question_id, q]));
  const answers = new Map((report.judgments?.answers ?? []).map(a => [a.question_id, a]));
  const open = new Set(report.audit.questions_open);
  // A report where any answer carries answered_by is read from answered_by alone: a reason can come from the model.
  // A missing or unknown value is not recorded. Older reports keep the earlier reading: the reason marker, with core
  // operation text (written without one by both) not recorded.
  const explicit = [...answers.values()].some(a => a && Object.hasOwn(a, 'answered_by'));
  const answeredBy = (q, a) => !a ? 'default'
    : explicit ? (Object.hasOwn(ANSWERED_BY, a.answered_by) ? ANSWERED_BY[a.answered_by] : 'unrecorded')
    : a.reason === REVIEWER ? 'reviewer' : !q || q.type === 'core_operation' ? 'unrecorded' : 'model';
  const byTxn = new Map();
  for (const q of questions) for (const id of Array.isArray(q.txn_ids) ? q.txn_ids : []) {
    if (!byTxn.has(id)) byTxn.set(id, []);
    byTxn.get(id).push(q);
  }
  const classification = item => {
    if (item.tag_source === 'rule' || item.tag_source === 'default') return item.tag_source;
    if (item.tag_source !== 'judgment') return {raw:String(item.tag_source ?? '')};
    // The one answer that names this transaction's question and set this transaction's tag.
    const found = (byTxn.get(item.txn_id) ?? []).filter(q => answers.get(q.question_id)?.tag === item.tag);
    return found.length === 1 ? answeredBy(found[0], answers.get(found[0].question_id)) : 'unrecorded';
  };
  const cq = questions.find(q => q.type === 'character'), ca = cq && answers.get(cq.question_id);
  const character = !ca || ca.tag === 'unsure' ? 'default' : answeredBy(cq, ca);
  // Who wrote the Core operation line under Table 2: the engine's default text when nobody answered.
  const oq = questions.find(q => q.type === 'core_operation'), oa = oq && answers.get(oq.question_id);
  const core = oa ? answeredBy(oq, oa) : 'default';
  // The answered and the open questions, in the engine's order; an answer to a question not listed comes last.
  const listed = [...questions.filter(q => answers.has(q.question_id) || open.has(q.question_id)).map(q => [q, answers.get(q.question_id)]),
    ...[...answers.values()].filter(a => !byId.has(a.question_id)).map(a => [null, a])];
  const rows = listed.map(([q, a]) => ({question:q, answer:a ?? null, id:q?.question_id ?? a.question_id, by:answeredBy(q, a),
    status:open.has(q?.question_id ?? a.question_id) ? 'Open' : a ? 'Answered' : 'Closed by engine'}));
  const result = {classification, character, core, rows, open:open.size, answered:answers.size};
  provenanceCache.set(report, result);
  return result;
}

export function provenanceBadge(by) {
  if (by === 'unrecorded') return '<span class="provenance-unrecorded">Source not recorded</span>';
  if (by?.raw !== undefined) return `<span class="badge">${esc(by.raw)}</span>`;
  return `<span class="badge provenance provenance-${STYLE[by]}">${LABELS[by]}</span>`;
}

function answerCounts(prov) {
  const n = k => prov.rows.filter(r => r.answer && r.by === k).length;
  return `${prov.answered} ${prov.answered === 1 ? 'answer' : 'answers'}: ${n('reviewer')} reviewer · ${n('model')} model · ${n('unrecorded')} source not recorded`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const amountOf = value => { try { return money(cents(String(value))); } catch { return String(value); } };
function subjectOf(q) {
  if (!q) return '';
  if (q.type === 'credit') {
    const t = Array.isArray(q.transactions) ? q.transactions[0] : null;
    const n = q.count ?? q.txn_ids?.length ?? 1, more = n > 1 ? ` · ${plural(n, 'transaction')}` : '';
    return t ? `${t.date} · ${amountOf(t.amount)} · ${t.description}${more}` : more.slice(3);
  }
  if (q.type === 'debit_group') return `${q.descriptor ?? ''} · ${plural(q.count ?? q.txn_ids?.length ?? 0, 'debit')}`;
  if (q.type === 'document') return `${q.doc_id ?? ''} · ${q.kind ?? ''}`;
  return '';
}
const answerParts = a => [a.tag, a.failure_mode ? `Failure mode ${a.failure_mode}` : '', a.funder ? `Funder ${a.funder}` : '',
  a.terms ? [a.terms.amount && `Amount ${a.terms.amount}`, a.terms.frequency, a.terms.good_through && `Good through ${a.terms.good_through}`].filter(Boolean).join(' · ') : '']
  .filter(Boolean).map(esc).join(' · ');
const quote = (label, ev) => ev?.quote ? `<span class="judgment-quote">${label} “${esc(ev.quote)}”</span>` : '';
const answerQuotes = a => [quote('Quote', a?.evidence), quote('Terminated', a?.terminated), quote('Terms', a?.terms),
  quote('Date', a?.terms?.date_quote ? {quote:a.terms.date_quote} : null)];
const modelReason = a => typeof a?.reason === 'string' && a.reason && !REVIEWER_REASON.test(a.reason) ? `<span class="judgment-quote">Reason: ${esc(a.reason)}</span>` : '';
const isObject = x => !!x && typeof x === 'object' && !Array.isArray(x);
// PR #25 (M-A): the model answer a reviewer decision replaced, kept by exparsed as prior_model. Shown under the decision,
// subordinate to it and with no MODEL JUDGMENT badge: the row has one source, the reviewer (One Meaning Rule).
function supersededHTML(pm) {
  const lines = [answerParts(pm), pm.text ? `<span class="judgment-text">${esc(pm.text)}</span>` : '', ...answerQuotes(pm), modelReason(pm)].filter(Boolean);
  return `<div class="judgment-superseded"><span class="judgment-superseded-label">Superseded model answer</span>${lines.map(l => `<br>${l}`).join('')}</div>`;
}
// Rows for the Desk's answers table: Question · Answer · Answered by · Evidence · Status, all escaped.
export function judgmentRows(report) {
  const prov = engineProvenance(report);
  return prov.rows.map(({question:q, answer:a, id, by, status}) => {
    const type = q ? QUESTION_TYPES[q.type] ?? q.type : 'Question not listed';
    const subject = subjectOf(q);
    const questionCell = `<strong>${esc(type)}</strong>${subject ? `<br>${esc(subject)}` : ''}<br><span class="small">${esc(id)}</span>`;
    let answerCell;
    if (!a) answerCell = `No answer. Default: ${esc(q?.default ?? '—')}`;
    else {
      const parts = answerParts(a);
      answerCell = (parts || '') + (a.text ? `${parts ? '<br>' : ''}<span class="judgment-text">${esc(a.text)}</span>` : '') || '—';
      if (a.answered_by === 'reviewer' && isObject(a.prior_model)) answerCell += supersededHTML(a.prior_model);
    }
    // The reviewer's own words are labelled apart from a model Reason; the internal "underwriter" marker never shows.
    const reviewerReason = by === 'reviewer' && typeof a?.reviewer_reason === 'string' && a.reviewer_reason.trim()
      ? `<span class="judgment-quote">Reviewer reason: ${esc(a.reviewer_reason)}</span>` : '';
    const evidence = [...answerQuotes(a), modelReason(a), reviewerReason].filter(Boolean).join('<br>');
    return [questionCell, answerCell, provenanceBadge(by), evidence || '—', esc(status)];
  });
}
