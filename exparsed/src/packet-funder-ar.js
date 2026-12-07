// funder-doc-v1 and ar-aging-v1: the funder documents (MCA contracts, payoff and zero-balance letters) and A/R aging
// schedules of a deal packet, read with lgPacketDoc (src/packet-app.js) under the same { value, raw, page, quote } contract.
var LG_FUND_FIELDS=[
  ['funderName','text',/^(?:funder|purchaser)(?: name)?(?=\s*:)|^funder name\b/i],
  ['merchantName','text',/^merchant(?: \(legal name\)| legal name| name)(?![A-Za-z])|^seller(?:'s|’s)? (?:legal )?name\b/i],
  ['contractDate','date',/^(?:contract date|agreement date|date of (?:agreement|contract)|effective date|dated)\b/i],
  ['purchasePriceCents','money',/^(?:purchase price|advance amount|funded amount|amount funded|funding amount)\b/i],
  ['purchasedAmountCents','money',/^(?:purchased amount|purchase amount|total (?:repayment|payback)(?: amount)?|payback amount|rtr\b|right to receive)\b/i],
  ['factorRate','factor',/^factor(?: rate)?\b/i],
  ['paymentAmountCents','money',/^(?:initial remittance|(?:daily |weekly )?(?:payment|remittance) amount|(?:daily|weekly) (?:payment|remittance))\b/i],
  ['paymentFrequency','freq',/^(?:payment |remittance )?frequency\b/i],
  ['specifiedPercentage','pct',/^specified percentage\b/i],
  ['originationFeeCents','money',/^origination fee\b/i],
  ['payoffAmountCents','money0',/^(?:payoff (?:amount|balance)|total payoff)\b/i],
  ['goodThroughDate','date',/^(?:good (?:through|thru|until)|valid (?:through|thru|until))\b/i],
  ['releaseDate','date',/^(?:release date|date (?:paid|satisfied)|paid in full (?:date|on))\b/i],
  ['account','acct',/^(?:designated (?:checking )?)?(?:bank )?(?:account|acct\.?)(?: (?:number|no\.?|#))?(?=\s*(?::|$))/i]];
var LG_FUND_DATE=/\d{1,2}\/\d{1,2}\/\d{2,4}|\b[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}/;
var LG_FUND_MONEY=/\$\s?\d[\d,]*(?:\.\d{2})?/;
var LG_FUND_FREQ=/\b(daily|bi-?weekly|weekly|monthly)\b/i;
// A boxed contract prints a value in its own column, 1-3 lines under the label and well right of it ("Purchase Price:" /
// a description / "$50,000.00"): a blank money, percent or factor hit takes the first such cell before the next label.
function lgFundRight(D, table){
  var VAL={ money:LG_FUND_MONEY, money0:LG_FUND_MONEY, pct:/\d{1,3}(?:\.\d+)?\s?%/, factor:/\b[1-2]\.\d{2,4}\b/ };
  D.hits.forEach(function(h){
    if(!VAL[h.type] || h.raw && lgAppNorm(h.type, h.raw)!=null) return;   // (a description cell under the label is no value)
    var lines=(D.pages[h.page-1]||{}).lines||[], i=lines.findIndex(function(l){ return l.y===h.y; }); if(i<0) return;
    for(var k=i; k<=i+3 && k<lines.length; k++){
      var cs=lgAppCells(lines[k]);
      if(k>i && cs.some(function(c){ return c.x<h.x2 && lgAppLabel(c.t, table); })) return;   // the next label's row
      var u=cs.filter(function(c){ return c.x>h.x2+100 && VAL[h.type].test(c.t); })[0];
      if(u){ h.raw=null; var tok=u.t.match(VAL[h.type])[0]; h.raw=tok; h.cell=u.t; h.quote=lines[k].text.indexOf(u.t)>=0 ? u.t : tok; return; }
    }
  });
}
function lgFunderDocV1(f, opts){
  var red=!!(opts && opts.redact), D=lgPacketDoc(f, red, [], LG_FUND_FIELDS), lines=lgPacketLines(D.pages);
  lgFundRight(D, LG_FUND_FIELDS);
  var text=lines.map(function(l){ return l.text; }).join('\n'), get=function(k){ return lgPacketFirst(D.hits, k); };
  var letter=f._ledger && f._ledger.docKind==='payoff / funder letter';
  // a letter is what it first says it is: a payoff letter may promise a zero-balance letter further down
  var zi=text.search(/zero balance|paid in full|satisfied in full|paid off in full|no (?:longer|remaining) (?:has a |any )?balance|balance of \$\s?0(?:\.00)?\b/i), pi=text.search(/pay-?off/i);
  var docType=letter ? (zi>=0 && (pi<0 || zi<pi) ? 'zero_balance_letter' : pi>=0 ? 'payoff_letter' : 'other')
    : (/future receipts|purchased amount|purchase amount|specified percentage|receivables purchase|merchant cash advance/i.test(text) ? 'mca_contract' : 'other');
  // a letter's figures sit in prose: the first $ amount on a payoff / balance line, the date after "good through"
  var prose=function(key, type, line, tok){ var l=lines.filter(function(l){ return line.test(l.text) && tok.test(l.text); })[0]; if(!l) return null;
    var m=l.text.slice(l.text.search(line)).match(tok) || l.text.match(tok); return { key:key, type:type, raw:m[1]||m[0], page:l.page, quote:l.text }; };
  var pay=get('payoffAmountCents') || prose('payoffAmountCents', 'money0', letter ? /pay-?off|balance|outstanding|owed|rtr\b/i : /pay-?off|outstanding/i, LG_FUND_MONEY);   // a contract's other balances (a minimum balance) are no payoff
  var good=get('goodThroughDate') || prose('goodThroughDate', 'date', /pay-?off|good (?:through|thru|until)|valid (?:through|thru|until)/i, new RegExp('\\b(?:through|thru|until|by)\\b[^.$]{0,40}?('+LG_FUND_DATE.source+')','i'));
  var rel=get('releaseDate') || (docType==='zero_balance_letter' ? prose('releaseDate', 'date', /paid in full|zero balance|satisfied|paid off/i, LG_FUND_DATE) : null);
  // "$1,500.00/weekly": the amount, and the frequency printed with it
  var amt=get('paymentAmountCents'), freq=get('paymentFrequency');
  var cell=amt && (amt.cell || amt.raw);
  if(cell && LG_FUND_FREQ.test(cell)){ var fr=cell.match(LG_FUND_FREQ)[0], mm=String(amt.raw).match(LG_FUND_MONEY);
    if(!freq) freq={ key:'paymentFrequency', type:'freq', raw:fr, page:amt.page, quote:amt.quote };
    if(mm) amt=Object.assign({}, amt, { raw:mm[0] }); }
  if(freq && freq.raw && LG_FUND_FREQ.test(freq.raw)) freq=Object.assign({}, freq, { raw:freq.raw.match(LG_FUND_FREQ)[0] });
  var ac=lgPacketNumber(get('account'), false);
  var F={ funderName:D.field(get('funderName')), merchantName:D.field(get('merchantName')), contractDate:D.field(get('contractDate')),
    purchasePriceCents:D.field(get('purchasePriceCents')), purchasedAmountCents:D.field(get('purchasedAmountCents')), factorRate:D.field(get('factorRate')),
    paymentAmountCents:D.field(amt), paymentFrequency:D.field(freq), specifiedPercentage:D.field(get('specifiedPercentage')),
    originationFeeCents:D.field(get('originationFeeCents')), payoffAmountCents:D.field(pay), goodThroughDate:D.field(good), releaseDate:D.field(rel),
    accountLast4:D.field(ac) };
  D.scrub(Object.keys(F).map(function(k){ return F[k]; }), ac ? [ac.raw] : []);
  if(F.accountLast4){ F.accountLast4.quoteRedacted=true; F.accountLast4.raw=F.accountLast4.raw.replace(/[0-9A-Za-z](?=(?:[^0-9A-Za-z]*[0-9A-Za-z]){4})/g, '*');   // the label's own value: last four only
    if(red){ F.accountLast4.value='[REDACTED]'; F.accountLast4.raw='[REDACTED]'; F.accountLast4.quoteRedacted=true; } }
  return { schema:'funder-doc-v1', file:f.name, docType:docType, source:D.ocr?'ocr':'text', fields:F };
}

// A/R aging: the bucket columns of a printed aging header, then one row per customer under it.
var LG_AR_COL=/current(?:\s*\(0\s*-\s*30\))?|[01]\s*-\s*30(?:\s*days)?|31\s*-\s*60(?:\s*days)?|61\s*-\s*90(?:\s*days)?|91\s*-\s*120\+?(?:\s*days)?|(?:>\s*|over\s*)?(?:9[01]|120)\+?(?:\s*(?:and over|days|plus))*|total/gi;
var LG_AR_KEYS=['currentCents','days1To30Cents','days31To60Cents','days61To90Cents','days90PlusCents','totalCents'];
function lgArBucket(s){ s=s.toLowerCase();
  return /^current/.test(s) ? 'currentCents' : /^[01]\s*-\s*30/.test(s) ? 'days1To30Cents' : /^31/.test(s) ? 'days31To60Cents' : /^61/.test(s) ? 'days61To90Cents' : /^total/.test(s) ? 'totalCents' : 'days90PlusCents'; }
// a cell's money, in integer cents: "1,234.56", "$ 1,234.56", "(1,234.56)" and "-1,234.56" (a credit)
function lgArCents(s){ var m=String(s).replace(/\s/g,'').match(/^(\()?(-)?\$?(-)?(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})\)?(-)?$/); if(!m) return null;
  var c=parseInt(m[4].replace(/,/g,''),10)*100+parseInt(m[5],10); return m[1]||m[2]||m[3]||m[6] ? -c : c; }
// each pdf.js item split into its tokens, each with its own x span (by character share)
function lgArTokens(l){ var out=[]; (l.items||[]).forEach(function(it){ var s=String(it.s), w=it.w||s.length*6, re=/\S+(?: \S+)*/g, m;
  while((m=re.exec(s))) out.push({ t:m[0], x:it.x+w*m.index/s.length, x2:it.x+w*(m.index+m[0].length)/s.length }); }); return out; }
function lgArAgingV1(f, opts){
  var D=lgPacketDoc(f, false, [], []), cols=null, labels=null, rows=[], subs=[], printed=null, asOf=null, skipped=0;
  D.pages.forEach(function(p, pi){ (p.lines||[]).forEach(function(l){
    if(!asOf){ var a=l.text.match(new RegExp('\\bas of\\s*:?\\s*('+LG_FUND_DATE.source+')','i')); if(a) asOf={ raw:a[1], page:pi+1, quote:l.text }; }
    if(/31\s*-\s*60/.test(l.text) && /61\s*-\s*90/.test(l.text)){
      var c=[]; (l.items||[]).forEach(function(it){ var s=String(it.s), w=it.w||s.length*6, m; LG_AR_COL.lastIndex=0;
        while((m=LG_AR_COL.exec(s))) c.push({ label:m[0].replace(/\s+/g,' ').trim(), key:lgArBucket(m[0]), x:it.x+w*m.index/s.length, x2:it.x+w*(m.index+m[0].length)/s.length }); });
      if(c.length>=3){ cols=c; if(!labels) labels=c.map(function(x){ return x.label; }); }
      return; }
    if(!cols) return;
    var toks=lgArTokens(l), money=toks.filter(function(t){ return lgArCents(t.t)!=null; }); if(!money.length) return;
    var name=toks.filter(function(t){ return t.x2<cols[0].x-4 && lgArCents(t.t)==null && t.t!=='$'; }).map(function(t){ return t.t; }).join(' ').trim();
    if(!name || LG_FUND_DATE.test(name)) return;   // no name, or an invoice line of a detail report
    var r={}, used=[], bad=false;
    money.forEach(function(t){ var best=null, bd=1e9; cols.forEach(function(c){ var d=Math.min(Math.abs(t.x2-c.x2), Math.abs((t.x+t.x2)/2-(c.x+c.x2)/2)); if(d<bd){ bd=d; best=c; } });
      if(used.indexOf(best)>=0) bad=true; used.push(best);
      r[best.key]=(r[best.key]||0)+lgArCents(t.t); });   // 91-120 and 120+ are two columns of one 90+ bucket
    if(bad){ skipped++; return; }   // two amounts under one column: not read, never guessed
    var row={ name:name, page:pi+1, quote:l.text };
    var keys=cols.map(function(c){ return c.key; });
    LG_AR_KEYS.forEach(function(k){ row[k]=keys.indexOf(k)<0 ? null : (r[k]||0); });
    if(/^(?:grand |report )?totals?:?$/i.test(name)){ printed=row; cols=null; return; }
    (/^total\s+\S/i.test(name) ? subs : rows).push(row);
  }); });
  if(subs.length){ rows=subs; rows.forEach(function(r){ r.name=r.name.replace(/^total\s+/i,''); }); }   // a detail report: the per-customer total lines
  if(!labels || !rows.length) return null;   // no aging table: a single invoice is not an aging schedule
  var present=LG_AR_KEYS.filter(function(k){ return rows.some(function(r){ return r[k]!=null; }); });
  var sum=function(k){ return present.indexOf(k)<0 ? null : rows.reduce(function(s, r){ return s+(r[k]||0); }, 0); };
  var computed={}; LG_AR_KEYS.forEach(function(k){ computed[k]=sum(k); });
  var printedTotals=printed ? (function(){ var o={}; LG_AR_KEYS.forEach(function(k){ o[k]=printed[k]; }); return o; })() : null;
  var B=LG_AR_KEYS.slice(0,5), checks=[];
  var tie=rows.filter(function(r){ return r.totalCents!=null; });
  var off=tie.filter(function(r){ return B.reduce(function(s, k){ return s+(r[k]||0); }, 0)!==r.totalCents; });
  checks.push(!tie.length ? { check:'row tie-out', result:'untestable', detail:'no Total column' }
    : { check:'row tie-out', result:off.length || skipped ? 'break' : 'pass', detail:(tie.length-off.length)+' of '+tie.length+' rows: buckets sum to the row total'+(skipped ? '; '+skipped+' rows not read' : '') });
  var colOff=printedTotals ? LG_AR_KEYS.filter(function(k){ return printedTotals[k]!==computed[k]; }) : [];
  checks.push(!printedTotals ? { check:'column tie-out', result:'untestable', detail:'no printed Total row' }
    : { check:'column tie-out', result:colOff.length ? 'break' : 'pass', detail:colOff.length ? 'differs: '+colOff.join(', ') : 'every column sums to its printed total' });
  var top=rows.reduce(function(b, r){ return r.totalCents!=null && (!b || r.totalCents>b.totalCents) ? r : b; }, null);
  return { schema:'ar-aging-v1', file:f.name, source:D.ocr?'ocr':'text', asOfDate:asOf ? Object.assign({ value:lgAppDate(asOf.raw) }, asOf) : null,
    bucketLabels:labels, customers:rows, printedTotals:printedTotals, computedTotals:computed,
    topDebtorName:top && computed.totalCents>0 ? top.name : null,
    topDebtorPct:top && computed.totalCents>0 ? Math.round(1000*top.totalCents/computed.totalCents)/10 : null, checks:checks };
}
