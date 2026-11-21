// ---- account identity: two different account numbers that end in the same four digits stay two
// accounts (2026-11-09 review, finding 3). Synthetic numbers only.
function ta(name, cond, got){ print((cond?'PASS ':'FAIL ')+'accounts: '+name+(cond?'':'   got '+JSON.stringify(got))); }
function AR(date, signed, balance){ return { date:date, signed:signed, cents:Math.abs(signed), section:signed<0?'elec':'dep', desc:'SYNTHETIC '+date, page:1, balance:balance==null?null:balance }; }
function aStmt(name, acct){
  return { name:name, _ledger:{ cls:'statement', status:'verified', fileName:name, account:acct, period:{ start:'2026-03-01', end:'2026-03-31' },
    summary:{ beginning:100000, ending:150000, sections:{} }, rows:[AR('2026-03-10',50000)], daily:{} } };
}
function aPrint(name, acct){
  return { name:name, _ledger:{ cls:'printout', status:'verified', fileName:name, account:acct,
    rows:[AR('2026-03-20',-2000,90000), AR('2026-03-12',3000,92000), AR('2026-03-05',4000,89000)], summary:null, daily:null } };
}

// A: statement for 900001234, printout for 800001234 on the same dates
var A1=aStmt('a-stmt.pdf','900001234'), A2=aPrint('b-print.csv','800001234');
var OWNa=lgOwnership([A1,A2]);
ta('different full numbers get different keys', lgAcct4(A1._ledger)!==lgAcct4(A2._ledger) && lgAcctShown(A1._ledger)==='1234' && lgAcctShown(A2._ledger)==='1234', [lgAcct4(A1._ledger), lgAcct4(A2._ledger)]);
var ownA=lgOwnRows(A2, A2._ledger, OWNa);
ta("the other account's statement does not take the printout's rows", ownA.rows.length===3 && ownA.omitted===null, ownA);
var CA=lgComputed([A1,A2]);
ta('computed keeps them as two accounts, each with its own coverage', CA.length===2 && CA.every(function(c){ return !c.error; }), CA.map(function(c){ return c.account; }));
var XA=lgCrossFile([A1,A2]).filter(function(c){ return /same last four/.test(c.check); })[0];
ta('cross-file check reports the shared last four, kept separate', XA && XA.result==='pass' && /kept as separate/.test(XA.detail), XA);

// B: same two accounts plus a file that prints only ****1234: it is not linked to either
var B1=aStmt('a-stmt.pdf','900001234'), B2=aStmt('b-stmt.pdf','800001234'), B3=aPrint('c-print.csv','****1234');
var OWNb=lgOwnership([B1,B2,B3]);
ta('suffix-only file is unresolved when two accounts share the suffix', /^unresolved:/.test(lgAcct4(B3._ledger)) && /underwriter/.test(B3._ledger.acctUnresolved), lgAcct4(B3._ledger));
ta('unresolved file keeps its own rows', lgOwnRows(B3, B3._ledger, OWNb).rows.length===3);
var XB=lgCrossFile([B1,B2,B3]).filter(function(c){ return /same last four/.test(c.check); })[0];
ta('cross-file check marks it unresolved', XB && XB.result==='unresolved' && /c-print\.csv/.test(XB.detail), XB);
var CB=lgComputed([B1,B2,B3]);
ta('computed: three groups, the unresolved one says why', CB.length===3 && CB.some(function(c){ return /^unresolved:/.test(c.account) && (c.notes||[]).some(function(n){ return /not linked/.test(n); }); }), CB.map(function(c){ return c.account; }));

// C: unchanged behaviour: one full number and a masked copy of it are one account
var C1=aStmt('a-stmt.pdf','900001234'), C2=aPrint('a-print.csv','****1234');
var OWNc=lgOwnership([C1,C2]);
ta('one full number and its masked form stay one account', lgAcct4(C1._ledger)==='1234' && lgAcct4(C2._ledger)==='1234' && !C2._ledger.acctUnresolved);
ta('so the printout rows the statement covers drop as duplicates', lgOwnRows(C2, C2._ledger, OWNc).rows.length===0);
// D: the key is recomputed for each batch: removing the second account clears the split
lgOwnership([A1]);
ta('key resets when the other account leaves the batch', lgAcct4(A1._ledger)==='1234' && !A1._ledger.acctKey, lgAcct4(A1._ledger));
ta('the key never carries the full number', !/9000/.test(lgAcct4(B1._ledger)) && !/8000/.test(lgAcct4(B2._ledger)), [lgAcct4(B1._ledger), lgAcct4(B2._ledger)]);
