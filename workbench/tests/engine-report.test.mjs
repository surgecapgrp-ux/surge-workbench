import test from 'node:test';
import assert from 'node:assert/strict';
import {completedReport} from '../desk/engine-report.js';
import {accountLabel} from '../desk/exparsed-import.js';

test('an edit to source evidence blocks a report from the prior batch', () => {
  const ledger={format:'ledger-v1',exportedAt:'first',files:[{name:'A',rows:['old']}]};
  const updated=structuredClone(ledger);
  updated.files[0].rows[0]='new';
  assert.throws(()=>completedReport(updated,JSON.stringify(ledger),{},null), /statements changed/);
});

test('separate engine accounts retain distinct labels for the same suffix', () => {
  const file={name:'A',accountLast4:'4321',accountKey:'4321#1'};
  assert.notEqual(accountLabel(file),accountLabel({...file,accountKey:'4321#2'}));
});
