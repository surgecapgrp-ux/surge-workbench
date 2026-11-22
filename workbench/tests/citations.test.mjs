// Figure-to-source tracing: engine IDs cited in report tables, and the exact evidence line for a Desk row.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../desk/core.js';
import {convertHandoff} from '../desk/exparsed-import.js';

const A='file acme.csv-aaaaaaaaaaaa', B='file acme.csv-bbbbbbbbbbbb', P='6789-cccccccccccc';
function source(files){return {format:'exparsed-handoff-v1',id:'p1',sentAt:'2026-02-01T00:00:00Z',originals:[],
  ledger:{format:'ledger-v1',files:files.map(([name,rows])=>({name,status:'verified',class:'csv',rows,columns:'date|section|amount|balance|page|description'}))}};}
function review(files,items){
  const entries=convertHandoff(source(files));
  const r=C.newReview('Synthetic');r.sources=entries.map(e=>e.source);r.transactions=entries.flatMap(e=>e.accepted);
  r.engineReport={audit:{transactions:items.map(([txn_id,source_ref])=>({txn_id,source_ref,tag:'X',tag_source:'rule'}))}};
  return r;
}
const rows=['2026-01-05|debit|-250.00|4750.00||ACH DEBIT ACME FUNDING','2026-01-05|credit|1200.00|5950.00||CARD SETTLEMENT'];

test('a cited ID resolves to its one Desk row and that row to its own evidence line', () => {
  const r=review([['acme.csv',rows]],[[A,'acme.csv p r1'],[B,'acme.csv p r2']]);
  const c=C.engineCitations(r);
  assert.equal(c.rows.get(A).description,'ACH DEBIT ACME FUNDING');
  assert.equal(c.rows.get(B).amount,120000);
  const hit=C.locateSourceLine(r.sources[0].text,c.rows.get(A));
  assert.equal(hit.lines[hit.line],rows[0]);
  assert.equal(C.locateSourceLine(r.sources[0].text,c.rows.get(B)).lines[C.locateSourceLine(r.sources[0].text,c.rows.get(B)).line],rows[1]);
});

test('IDs with spaces and dots are cited whole, and unknown look-alikes stay text', () => {
  const r=review([['acme.csv',rows]],[[A,'acme.csv p r1'],[B,'acme.csv p r2']]);
  const seg=C.citedSegments(`Cleared transaction IDs: ${A}, ${B}; other: file acme.csv-dddddddddddd, x${A}`,C.engineCitations(r));
  assert.deepEqual(seg.filter(s=>s.id).map(s=>s.id),[A,B]);
  assert.equal(seg.map(s=>s.id??s.text).join(''),`Cleared transaction IDs: ${A}, ${B}; other: file acme.csv-dddddddddddd, x${A}`);
  assert.deepEqual(C.citedSegments('no ids here',C.engineCitations(r)),[{text:'no ids here'}]);
});

test('an ID whose reference matches no row, rows in two source files, or two engine items is unresolved', () => {
  const none=review([['a.csv',[rows[0]]]],[[A,'a.csv p r1'],[B,'missing.csv p r9']]);
  assert.ok(C.engineCitations(none).rows.get(A));
  assert.equal(C.engineCitations(none).rows.get(B),null);
  // The same statement imported twice: two Desk rows in two sources carry one reference.
  const twice=review([['a.csv',[rows[0]]]],[[A,'a.csv p r1']]);
  const again=review([['a.csv',[rows[0]]]],[]);
  twice.sources.push(...again.sources);twice.transactions.push(...again.transactions);
  assert.notEqual(twice.transactions[0].sourceId,twice.transactions[1].sourceId);
  assert.equal(C.engineCitations(twice).rows.get(A),null);
  const shared=review([['a.csv',rows]],[[A,'a.csv p r1'],[P,'a.csv p r1']]);
  assert.equal(C.engineCitations(shared).rows.get(A),null);   // two engine items share one reference
  assert.equal(C.engineCitations({...shared,needsUnderwriting:true}),undefined);
});

test('PDF rows with page tokens resolve; a changed line, missing block or late line falls back to a reason', () => {
  const pdfRows=['2026-01-12|dep|150.00|900.00|1|Deposit Shared Branch 202','2026-01-12|dep|150.00|1050.00|1|Deposit Shared Branch 101'];
  const r=review([['shared.pdf',pdfRows]],[[A,'shared.pdf p1 r1'],[B,'shared.pdf p1 r2']]);
  const row=C.engineCitations(r).rows.get(B);
  const hit=C.locateSourceLine(r.sources[0].text,row);
  assert.equal(hit.lines[hit.line],pdfRows[1]);
  const text=r.sources[0].text;
  assert.deepEqual(C.locateSourceLine(text.replace('Branch 101','Branch 999'),row),{reason:'mismatch'});
  assert.deepEqual(C.locateSourceLine(text.replace('|1|Deposit Shared Branch 101','|2|Deposit Shared Branch 101'),row),{reason:'mismatch'});
  assert.deepEqual(C.locateSourceLine(text+'\n=== shared.pdf',row),{reason:'file'});
  assert.deepEqual(C.locateSourceLine(text.replace('=== shared.pdf','=== other.pdf'),row),{reason:'file'});
  assert.deepEqual(C.locateSourceLine(text,{...row,sourceRef:'row 9'}),{reason:'row'});
  assert.deepEqual(C.locateSourceLine(text,row,20),{reason:'preview'});
  assert.deepEqual(C.locateSourceLine('base64…',{...row,exparsedFile:undefined}),{reason:'source'});
  assert.deepEqual(C.locateSourceLine(undefined,row),{reason:'source'});
});
