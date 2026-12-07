// crossDocChecks of deal-packet-v1: deterministic comparisons between the packet's documents and the bank files.
// Each is a fact (pass / break / review / untestable), never a verdict; a missing field or missing coverage is untestable.
// U holds the documents read unredacted (the values compared), D the documents as exported (the evidence quotes): under
// redact the results are the same and the quotes masked. Details never print a DOB, routing, account, EIN, SSN, address
// or ID number, and bank rows are cited by file and page only (a descriptor can carry a full account number).
var LG_NAME_NOISE=/^(?:llc|inc|incorporated|corp|corporation|co|company|ltd|limited|lp|llp|pllc|pc|the|dba|and|of|jr|sr|ii|iii|iv)$/;
var LG_FUNDER_NOISE=/^(?:funding|fund|funds|capital|group|financial|finance|advance|advances|business|merchant|lending|partners|holdings|solutions|services|llc|inc|corp|co|ltd|the|and|of|ach|debit|payment|pmt|bank|usa|america|american)$/;
// a name's words, lower case, without punctuation or noise words; a run of single letters is one word ("J & M" jm, "A-1" a1,
// "L.L.C." llc), and a lone one-letter word (a middle initial) is dropped
function lgNameTokens(s, noise){ return String(s||'').toLowerCase().replace(/[^a-z0-9 ]+/g,' ').replace(/\b[a-z0-9](?:\s+[a-z0-9]\b)+/g, function(m){ return m.replace(/\s+/g,''); }).split(/\s+/).filter(function(t){ return t.length>1 && !noise.test(t); }); }
// one name's words all in the other's ("Pat Example" and "PAT Q EXAMPLE"; "Acme Widgets" and "Acme Widgets, LLC")
function lgNameMatch(a, b, min){ var x=lgNameTokens(a, LG_NAME_NOISE), y=lgNameTokens(b, LG_NAME_NOISE); if(x.length>y.length){ var t=x; x=y; y=t; }
  return x.length>=min && x.every(function(w){ return y.indexOf(w)>=0; }); }
function lgCrossDocChecks(list, U, D, opts){
  var out=[], asOf=opts.asOf;
  var ck=function(check, result, detail, ev){ out.push({ check:check, result:result, detail:detail, evidence:ev.filter(Boolean) }); };
  var ev=function(doc, fl){ return { file:doc.file, page:fl && fl.page!=null ? fl.page : null, quote:fl && fl.quote!=null ? fl.quote : null }; };
  var val=function(fl){ return fl && fl.value!=null ? fl.value : null; };
  var fileEv=function(name, page){ return { file:name, page:page||null, quote:null }; };
  // the bank files: account last fours, owned debit rows, the last day debits are visible, full verified months
  var bank=list.filter(function(f){ var L=f._ledger; return L && (L.cls==='statement' || L.cls==='printout'); });
  // lgComputed first: it links unnumbered printouts to their account, which the last fours and ownership below need
  var C=bank.length ? lgComputed(list).filter(function(A){ return !A.error; }) : [];
  var bankL4=bank.map(function(f){ return { file:f.name, l4:lgAcctShown(f._ledger) }; }).filter(function(b){ return b.l4; });
  var OWN=bank.length ? lgOwnership(list) : null, debits=[];
  bank.forEach(function(f){ lgOwnRows(f, f._ledger, OWN).rows.forEach(function(r){ if(r.signed<0 && /^\d{4}-\d\d-\d\d$/.test(r.date||'')) debits.push({ file:f.name, date:r.date, cents:r.cents, desc:r.desc, page:r.page }); }); });
  var through=C.reduce(function(m, A){ return A.window.debitsVisibleThrough && A.window.debitsVisibleThrough>m ? A.window.debitsVisibleThrough : m; }, '');
  var acctCheck=function(name, doc, docD, onMiss){ var a=val(doc.fields.accountLast4), hit=bankL4.filter(function(b){ return b.l4===a; });
    ck(name, !a || !bankL4.length ? 'untestable' : hit.length ? 'pass' : onMiss,
      !a ? 'no account last four read on this document' : !bankL4.length ? 'no bank file in the batch shows an account number'
        : hit.length ? 'its account last four match '+hit.length+' of '+bankL4.length+' bank files' : 'its account last four match none of the '+bankL4.length+' bank files that show one',
      [ev(docD, docD.fields.accountLast4)].concat(hit.map(function(b){ return fileEv(b.file); }))); };

  // 1-2. voided checks and bank letters: the routing checksum, a starter check, the account against the statements
  U.voidedChecks.forEach(function(c, i){ var d=D.voidedChecks[i], ok=c.routingChecksumValid;
    ck('routing number checksum', ok===true ? 'pass' : ok===false ? 'break' : 'untestable',
      ok==null ? 'no routing number read' : 'the ABA checksum '+(ok ? 'holds' : 'fails')+' for the routing number on this '+c.kind.replace('_', ' '), [ev(d, d.fields.routingNumber)]);
    if(c.isStarterCheck===true) ck('starter check', 'review', 'the check prints a starter, counter or temporary check cue', [ev(d, null)]);
    acctCheck('voided check account vs bank statements', c, d, 'break'); });

  // 3. stated revenue against gross inflows of full, verified months (or a true revenue figure supplied by the caller)
  var first=function(k){ for(var i=0;i<U.applications.length;i++){ var fl=U.applications[i].fields[k]; if(typeof val(fl)==='number') return { i:i, k:k, v:fl.value }; } return null; };
  if(U.applications.length){
    var sm=first('statedMonthlyRevenueCents'), sa=sm ? null : first('statedAnnualRevenueCents'), stated=sm ? sm.v : sa ? Math.round(sa.v/12) : null, src=sm||sa;
    var by={}; C.forEach(function(A){ A.months.forEach(function(m){ var o=by[m.month]=by[m.month]||{ ok:true, sum:0 };
      if(m.partial || !m.verified || m.grossInflows==null) o.ok=false; else o.sum+=m.grossInflows; }); });
    // shortcut: a month sums the accounts that cover it; an account with no file for that month adds nothing, upgrade when deals mix accounts with different windows
    var full=Object.keys(by).filter(function(k){ return by[k].ok; }), tr=opts.trueRevenueMonthlyCents;
    var ver=tr!=null ? tr : full.length ? Math.round(full.reduce(function(s, k){ return s+by[k].sum; }, 0)/full.length) : null;
    var basis=tr!=null ? 'the true monthly revenue supplied' : 'mean gross inflows of '+full.length+' full verified month'+(full.length===1 ? '' : 's');
    var r=stated!=null && ver ? stated/ver : null;
    ck('stated revenue vs bank inflows', stated==null || ver==null ? 'untestable' : r!=null && r>=0.8 && r<=1.25 ? 'pass' : 'review',
      stated==null ? 'no stated monthly or annual revenue on the application'
        : ver==null ? 'no full, verified calendar month of statements (never estimated from partial or unverified months)'
        : 'stated '+lgFmt(stated)+' a month'+(sa ? ' (annual / 12)' : '')+' vs '+lgFmt(ver)+', '+basis+(r!=null ? '; ratio '+r.toFixed(2) : '')
          +'; pass within 0.80-1.25 (gross inflows include transfers and funding, and other accounts may exist, so a gap is for review)',
      [src && ev(D.applications[src.i], D.applications[src.i].fields[src.k])].concat(tr!=null ? [] : bank.map(function(f){ return fileEv(f.name); }))); }

  // 4. identity: ID expiry, owner name and DOB against the application, business names, funder accounts
  var owners=[]; U.applications.forEach(function(A, i){ A.owners.forEach(function(o, j){ owners.push({ o:o, d:D.applications[i].owners[j], a:D.applications[i] }); }); });
  U.idDocs.forEach(function(I, i){ var d=D.idDocs[i];
    ck('ID expiry', I.isExpired===false ? 'pass' : I.isExpired===true ? 'break' : 'untestable',
      I.isExpired==null ? 'no expiration date read' : (I.isExpired ? 'expired' : 'not expired')+' as of '+asOf, [ev(d, d.fields.expirationDate)]);
    if(!U.applications.length) return;
    var idName=val(I.fields.fullName), named=owners.filter(function(x){ return val(x.o.fullName); });
    var m=idName ? named.filter(function(x){ return lgNameMatch(x.o.fullName.value, idName, 2); })[0] : null;
    ck('owner name: application vs ID', !idName || !named.length ? 'untestable' : m ? 'pass' : 'review',
      !idName ? 'no name read on the ID' : !named.length ? 'no owner name on the application'
        : m ? 'the ID name matches an application owner (initials and suffixes ignored)' : 'the ID name matches none of the '+named.length+' application owners',
      [ev(d, d.fields.fullName)].concat((m ? [m] : named).map(function(x){ return ev(x.a, x.d.fullName); })));
    var w=m || (owners.length===1 ? owners[0] : null), a=w && val(w.o.dob), b=val(I.fields.dob);
    ck('owner date of birth: application vs ID', !a || !b ? 'untestable' : a===b ? 'pass' : 'break',
      !w ? 'no application owner matched to the ID' : !a ? 'no date of birth for the owner on the application' : !b ? 'no date of birth read on the ID'
        : a===b ? 'the dates of birth match' : 'the dates of birth differ', [w && ev(w.a, w.d.dob), ev(d, d.fields.dob)]); });
  if(U.applications.length){
    var names=[]; U.applications.forEach(function(A, i){ ['legalName','dbaName'].forEach(function(k){ if(val(A.fields[k])) names.push({ v:A.fields[k].value, e:ev(D.applications[i], D.applications[i].fields[k]) }); }); });
    var nameCheck=function(label, doc, docD, k){ var n=val(doc.fields[k]), hit=n ? names.filter(function(x){ return lgNameMatch(x.v, n, 1); }) : [];
      ck('business name: '+label+' vs application', !n || !names.length ? 'untestable' : hit.length ? 'pass' : 'review',
        !n ? 'no name read on the '+label : !names.length ? 'no legal or DBA name on the application'
          : hit.length ? 'matches the application\'s legal or DBA name (entity suffixes ignored)' : 'matches neither the legal nor the DBA name on the application (DBA and holding names vary)',
        [ev(docD, docD.fields[k])].concat((hit.length ? hit : names).map(function(x){ return x.e; }))); };
    U.voidedChecks.forEach(function(c, i){ nameCheck(c.kind==='bank_letter' ? 'bank letter holder' : 'voided check holder', c, D.voidedChecks[i], 'accountHolderName'); });
    U.funderDocs.forEach(function(c, i){ nameCheck('funder document merchant', c, D.funderDocs[i], 'merchantName'); }); }

  // 5. funder documents against the bank activity
  U.funderDocs.forEach(function(F, i){ var d=D.funderDocs[i];
    acctCheck('funder document account vs bank statements', F, d, 'review');
    var zbl=F.docType==='zero_balance_letter'; if(!zbl && F.docType!=='mca_contract') return;
    var toks=lgNameTokens(val(F.fields.funderName), LG_FUNDER_NOISE).filter(function(t){ return t.length>=4 && !/\d/.test(t); });
    var amt=val(F.fields.paymentAmountCents), from=val(zbl ? F.fields.releaseDate : F.fields.contractDate);
    var hits=!from ? [] : debits.filter(function(r){ return (zbl ? r.date>from : r.date>=from)
      && (amt && r.cents===amt || lgNameTokens(r.desc, LG_FUNDER_NOISE).some(function(t){ return toks.indexOf(t)>=0; })); });
    var hitEv=hits.slice(0, 3).map(function(r){ return fileEv(r.file, r.page); }), seen=hits.length ? hits.length+' debit'+(hits.length===1 ? '' : 's')+' matching the funder name or payment amount, first '+hits[0].date+' for '+lgFmt(hits[0].cents) : '';
    if(zbl) ck('zero-balance letter: debits after release', !from || !toks.length && !amt ? 'untestable' : hits.length ? 'review' : through>from ? 'pass' : 'untestable',
      !from ? 'no release date read on the letter' : !toks.length && !amt ? 'no funder name or payment amount to match debits by'
        : hits.length ? seen+', after the release date '+from : through>from ? 'bank debits are visible through '+through+'; none after '+from+' matches the funder' : 'no bank coverage after the release date '+from,
      [ev(d, d.fields.releaseDate), ev(d, d.fields.funderName)].concat(hitEv));
    // a first remittance can take a week to post: fewer than 7 days of statements after the contract show nothing either way
    else ck('MCA contract: remittances in bank activity', amt==null || !from ? 'untestable' : hits.length ? 'pass' : through>=lgAddDays(from, 7) ? 'review' : 'untestable',
      amt==null ? 'no payment amount read on the contract' : !from ? 'no contract date read, so no statement is known to postdate the contract'
        : hits.length ? seen+', on or after the contract date '+from
        : through>=lgAddDays(from, 7) ? 'bank debits are visible through '+through+'; none since the contract date '+from+' matches '+lgFmt(amt)+' or the funder name'
        : 'bank debits are not visible for 7 days after the contract date '+from+(through ? ' (they end '+through+')' : ''),
      [ev(d, d.fields.paymentAmountCents), ev(d, d.fields.contractDate)].concat(hitEv)); });

  // 6. A/R aging: its own tie-outs, and how much one customer holds
  U.arAging.forEach(function(A){
    A.checks.forEach(function(c){ ck('A/R aging '+c.check, c.result, c.detail, [fileEv(A.file)]); });
    var top=A.customers.filter(function(r){ return r.name===A.topDebtorName; })[0], p=A.topDebtorPct;
    ck('A/R customer concentration', p==null ? 'untestable' : p>=25 ? 'review' : 'pass',
      p==null ? 'no customer totals to measure' : 'the largest customer holds '+p+'% of the aged total; review at 25% or more', [top ? { file:A.file, page:top.page, quote:top.quote } : fileEv(A.file)]); });
  return out;
}
