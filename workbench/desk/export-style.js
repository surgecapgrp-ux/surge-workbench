// Issue #5b: the stylesheet the committee HTML export carries inline, so the file opens offline with no external
// requests. It repeats the Desk rules the report needs (style.css) with the same token values; a unit test checks
// that every token below still equals style.css. Arial only, sizes in rem, flat panels, Current teal only as the
// summary's 4px edge, provenance without status hue, tabular right-aligned figures, gap labels that never split.
export const EXPORT_CSS = `
:root{--harbor:#102E38;--current:#008A79;--paper:#F2F7F5;--white:#FFFFFF;--muted:#52656B;--line:#D8E2DE;
  --control:#70828A;--neutral:#EEF2F3;--amber:#855000;--amberbg:#FFF4D6;
  font-family:Arial,Helvetica,sans-serif;font-size:100%;line-height:1.45;color:var(--harbor);background:var(--paper);color-scheme:light}
*{box-sizing:border-box}
body{margin:0;font-size:.875rem}
a{color:var(--harbor);text-underline-offset:3px}
:is(a,[tabindex]):focus-visible{outline:2px solid var(--harbor);outline-offset:2px;box-shadow:0 0 0 2px var(--white)}
::selection{background:#E5F2EE;color:var(--harbor)}
.report-head,main{max-width:90rem;margin-inline:auto;padding-inline:clamp(1rem,3vw,2rem)}
.report-head{padding-block:2rem 1.5rem;border-bottom:1px solid var(--line)}
.report-logo svg{display:block;width:12rem;max-width:100%;height:auto}
.report-head h1{font-size:1.5rem;line-height:1.25;margin:1.5rem 0 .25rem;overflow-wrap:break-word}
.report-kind{margin:0;color:var(--muted)}
.report-meta{display:grid;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));gap:.75rem 2rem;margin:1.5rem 0 0}
.report-meta dt{font-size:.75rem;color:var(--muted)}
.report-meta dd{margin:0;font-variant-numeric:tabular-nums lining-nums;overflow-wrap:break-word}
.report-meta .report-hash{grid-column:1/-1}
.report-meta .report-hash dd{overflow-wrap:anywhere}
main{padding-block:1.5rem 3rem}
h2{font-size:1rem;line-height:1.5;font-weight:700;margin:0}
h3{font-size:1rem;line-height:1.5;font-weight:700;margin:0 0 .75rem}
.engine-summary{border-inline-start:4px solid var(--current);background:var(--white);padding:2rem;margin-block:0 1rem}
.engine-summary h2{font-size:clamp(1.6875rem,1rem + 1.75vw,2.5rem);line-height:1.1;margin:0 0 .625rem;letter-spacing:-.025em}
.engine-summary h3{font-size:.875rem;margin:1rem 0 .25rem}
.engine-summary p{max-width:65ch;margin-block:.375rem}
.engine-reason{font-weight:650}
.engine-summary dl{display:flex;flex-wrap:wrap;gap:.75rem 2rem;margin-block:1rem}
.engine-summary dt{color:var(--muted)}
.engine-summary dd{margin:0;font-weight:650;font-variant-numeric:tabular-nums lining-nums}
.engine-summary ul{margin:.25rem 0;padding-inline-start:1.25rem}
.engine-summary .engine-answers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.75rem 2rem;padding-block:1rem;border-block:1px solid var(--line)}
.engine-answers>div{display:flex;flex-direction:column;gap:.25rem;min-width:0}
.engine-answers dt{display:flex;flex-direction:column;align-items:flex-start;gap:.25rem}
.engine-answers dt a{display:inline-flex;align-items:center;min-block-size:24px;font-weight:650}
.engine-answer-where{font-weight:400;color:var(--muted);white-space:pre}
.engine-summary .engine-answers dd{font-weight:400}
.engine-summary .engine-answers .engine-answer-lead{font-size:1rem;line-height:1.4;font-weight:650;overflow-wrap:break-word}
.engine-answer-figure{display:flex;justify-content:space-between;gap:.75rem}
.engine-answer-figure .num{text-align:right;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap}
.engine-provenance-note{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.5rem 0 0;font-size:.75rem;color:var(--muted)}
nav{display:flex;flex-wrap:wrap;gap:.5rem;margin-block:.75rem 1rem}
nav a{font-size:.75rem;line-height:1.5;border:1px solid var(--control);border-radius:4px;background:var(--white);padding:.5rem .75rem;text-decoration:none;min-inline-size:24px;min-block-size:24px}
.report-section{padding:1.125rem 0;border-bottom:1px solid var(--line)}
.report-section>p,.report-section>h2+p{max-width:75ch}
.table-scroll{overflow:auto;max-width:100%}
table{width:100%;border-collapse:separate;border-spacing:0;background:var(--white);text-align:left;font-variant-numeric:tabular-nums lining-nums}
th{background:var(--paper);color:var(--muted);font-size:.75rem;line-height:1.5;letter-spacing:.2px;font-weight:700;text-transform:uppercase;white-space:nowrap}
th,td{padding:.5rem .75rem;border-bottom:1px solid var(--line);vertical-align:top}
td{font-size:.75rem;line-height:1.5;min-width:9rem;max-width:22rem;white-space:pre-wrap;overflow-wrap:break-word}
tr:last-child td{border-bottom:0}
:is(th,td).num{text-align:right;font-variant-numeric:tabular-nums lining-nums}
td.num{white-space:nowrap}
.supplement td{min-width:0}
.judgment-answers td{white-space:normal}
.judgment-answers td:first-child{min-width:15rem}
.judgment-answers td:nth-child(3),.judgment-answers td:nth-child(5){white-space:nowrap}
.judgment-superseded{margin:.5rem 0 0;padding:0 0 0 .5rem;border-inline-start:.0625rem solid var(--line);color:var(--muted);font-size:.75rem}
.judgment-superseded-label{font-weight:700}
.cited-rows td:is(:first-child,:nth-child(3)){white-space:nowrap}
.small{font-size:.75rem;color:var(--muted)}
.badge{border-radius:4px;display:inline-block;padding:4px 8px;font-size:.75rem;line-height:1.3333;font-weight:700;background:var(--neutral);color:var(--muted);white-space:nowrap}
.badge.warning{color:var(--amber);background:var(--amberbg)}
.badge.provenance-model,.badge.provenance-reviewer{background:var(--white);color:var(--harbor);padding:3px 6px}
.badge.provenance-model{border:1px dashed var(--control)}
.badge.provenance-reviewer{border:1px solid var(--harbor)}
.provenance-unrecorded{font-size:.6875rem;color:var(--muted)}
.gap,.nobr{white-space:nowrap}
.gap-muted{color:var(--muted);font-size:.6875rem;letter-spacing:.06em;font-weight:400}
.gap-dash{color:var(--muted)}
.visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:760px){.engine-summary{padding:1.25rem}.engine-summary .engine-answers{grid-template-columns:1fr}}
@media(pointer:coarse){nav a,.engine-answers dt a{min-block-size:44px}}
@media(forced-colors:active){
  :root{--harbor:CanvasText;--muted:CanvasText;--paper:Canvas;--white:Canvas;--line:CanvasText;--control:CanvasText}
  .badge{background:Canvas;color:CanvasText;border:1px solid CanvasText}
  .badge.provenance-model{border:1px dashed CanvasText}
  .badge.provenance-reviewer{border:2px solid CanvasText;padding:2px 5px}
  :is(a,[tabindex]):focus-visible{outline:2px solid Highlight;box-shadow:none}
}
@page{margin:14mm 12mm}
@media print{
  :root{background:var(--white)}
  .report-head,main{max-width:none;padding-inline:0}
  nav{display:none}
  .table-scroll{overflow:visible}
  table{font-size:.6875rem}
  td{min-width:0;max-width:none}
  th{white-space:normal;letter-spacing:0}
  th,td{padding:.375rem .5rem}
  thead{display:table-header-group}
  tr{break-inside:avoid}
  h2,h3{break-after:avoid}
  .engine-summary,.engine-answers>div{break-inside:avoid}
  .badge,.engine-summary,th{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
`.replace(/\n\s*/g, '');
