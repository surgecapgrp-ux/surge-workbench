// voided-check-v1 and id-doc-v1: what a voided check, a bank's account letter or an ID document states, on the
// evidence contract of src/packet-app.js (lgPacketDoc). A full account or ID number never leaves: its last four are
// the value, and every field's raw and quote carry it masked (scrub), redact or not.
// A check's routing number: a 9-digit run labelled as one, else the run on the bottom (MICR) line that is a valid ABA number.
var LG_CHK_FIELDS=[
  ['routingNumber','routing',/^(?:(?:aba )?routing(?: ?\/ ?transit)?(?: (?:number|no\.?|#))?|aba(?: (?:number|no\.?|#))?|rtn|transit (?:number|no\.?))(?![A-Za-z])/i],
  ['account','acct',/^(?:(?:checking |savings |bank |deposit )?account (?:number|no\.?|#)|acct\.? ?(?:number|no\.?|#))(?![A-Za-z])/i],
  ['checkNumber','digits',/^check (?:number|no\.?|#)(?![A-Za-z])/i],
  ['bankName','text',/^(?:bank name|financial institution|institution name)\b/i],
  ['accountHolderName','text',/^(?:account (?:holder|owner|title)(?:'s)?(?: name)?|account name|name on (?:the )?account|customer name|account titled?)\b/i],
  ['accountHolderAddress','text',/^(?:(?:account (?:holder )?|mailing )?address)\b/i]];
var LG_ID_FIELDS=[
  ['documentNumber','idnum',/^(?:[a-d] )?(?:dln|dl ?(?:no\.?|#|number)?|lic(?:ense)?\.? ?(?:no\.?|#|number)|id ?(?:no\.?|#|number)|passport ?(?:no\.?|number|#)|document ?(?:no\.?|number|#))(?![A-Za-z])/i],
  ['dob','date',/^(?:[a-d] )?(?:dob|date of birth|birth ?date)(?![A-Za-z])/i],
  ['expirationDate','date',/^(?:[a-d] )?(?:exp(?:ires|iration)?(?: date)?|date of expiration|expiry)(?![A-Za-z])/i],
  ['issueDate','date',/^(?:[a-d] )?(?:iss(?:ued?)?(?: date)?|date of issue)(?![A-Za-z])/i],
  ['lastName','text',/^(?:ln|surname|last name)(?![A-Za-z])/i],
  ['firstName','text',/^(?:fn|given names?|first name)(?![A-Za-z])/i],
  ['fullName','text',/^(?:full )?name(?![A-Za-z])/i],
  ['address','text',/^(?:address|addr)(?![A-Za-z])/i]];
// ABA routing number: a Federal Reserve prefix (00-12, 21-32, 61-72, 80) and the 3-7-1 checksum
function lgAbaValid(d){
  if(!/^\d{9}$/.test(d)) return false;
  var p=+d.slice(0,2); if(!(p<=12 || (p>=21&&p<=32) || (p>=61&&p<=72) || p===80)) return false;
  var n=d.split('').map(Number); return (3*(n[0]+n[3]+n[6])+7*(n[1]+n[4]+n[7])+(n[2]+n[5]+n[8]))%10===0;
}
// A check's bottom (MICR) line as OCR reads it: mostly digits (15+, at most 3 letters), its transit symbols read as
// colons or as a stray digit glued to the routing number ("1011000015:"). Gives { routing, tok, toks }: the first
// valid ABA number that is a 9-11 digit token or a 9-digit window of one, and that token's index; null when none.
function lgMicrLine(text){
  var t=String(text); if((t.match(/\d/g)||[]).length<15 || (t.match(/[A-Za-z]/g)||[]).length>3) return null;
  var toks=t.match(/\d+/g)||[];
  for(var i=0;i<toks.length;i++){ var k=toks[i]; if(k.length<9 || k.length>11) continue;
    for(var j=0;j+9<=k.length;j++){ var w=k.slice(j, j+9); if(lgAbaValid(w)) return { routing:w, tok:i, toks:toks }; } }
  return null;
}
// The number at the start of a printed value ("A1234567 4b EXP 01/02/2030" -> "A1234567"; "1234 5678 9012 (Checking)"
// -> "1234 5678 9012"), so the whole number is what gets masked; a hit with no such number of 5+ characters is dropped.
function lgPacketNumber(h, letters){
  if(!h || !h.raw) return h;
  var keep=[]; String(h.raw).trim().split(/\s+/).every(function(t, i){ var ok=/^[0-9*Xx•-]+$/.test(t) && /\d/.test(t) || (letters && i===0 && /^[A-Za-z]{1,2}[0-9-]*$/.test(t)); if(ok) keep.push(t); return ok; });
  var n=keep.join(' '); return n.replace(/[^0-9A-Za-z]/g,'').length>=5 ? Object.assign({}, h, { raw:n }) : null;
}
function lgPacketFirst(hits, key){ var hs=hits.filter(function(h){ return h.key===key && h.raw; }); return hs.filter(function(h){ return lgAppNorm(h.type, h.raw)!=null; })[0] || hs[0] || null; }
function lgPacketLines(pages){ var out=[]; pages.forEach(function(p, i){ (p.lines||[]).forEach(function(l){ out.push({ text:l.text, page:i+1 }); }); }); return out; }
function lgVoidedCheckV1(f, opts){
  var red=!!(opts && opts.redact), D=lgPacketDoc(f, red, ['routingNumber','accountHolderAddress'], LG_CHK_FIELDS), lines=lgPacketLines(D.pages);
  var get=function(k){ return lgPacketFirst(D.hits, k); }, rt=get('routingNumber'), ac=get('account'), ck=get('checkNumber');
  // the MICR line (lgMicrLine), else any 9-digit run that is a valid ABA number: the account is the next long run after
  // the routing number, the check number a short one
  if(!rt || !ac) lines.some(function(l){
    var M=lgMicrLine(l.text), toks=M ? M.toks : (l.text.match(/\d+/g)||[]), at=M ? M.tok : toks.findIndex(function(t){ return t.length===9 && lgAbaValid(t); });
    if(at<0) return false;
    var rest=toks.filter(function(t, i){ return i!==at; }), acct=toks.slice(at+1).filter(function(t){ return t.length>=5; })[0] || rest.filter(function(t){ return t.length>=5; })[0];
    var chk=rest.filter(function(t){ return t!==acct && t.length>=3 && t.length<=6; })[0];
    if(!rt) rt={ key:'routingNumber', type:'routing', raw:M ? M.routing : toks[at], page:l.page, quote:l.text };
    if(!ac && acct) ac={ key:'account', type:'acct', raw:acct, page:l.page, quote:l.text };
    if(!ck && chk) ck={ key:'checkNumber', type:'digits', raw:chk, page:l.page, quote:l.text };
    return true; });
  ac=lgPacketNumber(ac, false);
  var bank=get('bankName') || (function(){ var l=lines.filter(function(l){ return l.text.length<=60 && !/\d|routing|account/i.test(l.text) && /\b(bank|credit union|savings|trust company|n\.a\.)\b/i.test(l.text); })[0];
    return l ? { key:'bankName', type:'text', raw:l.text, page:l.page, quote:l.text } : null; })();
  var kind=f._ledger && f._ledger.docKind==='account verification letter' ? 'bank_letter' : 'voided_check';
  var F={ routingNumber:D.field(rt), accountLast4:D.field(ac), checkNumber:D.field(ck), bankName:D.field(bank),
    accountHolderName:D.field(get('accountHolderName')), accountHolderAddress:D.field(get('accountHolderAddress')) };
  // a routing, account or check quote keeps the routing and check numbers; every other run of 5+ digits (an account,
  // however OCR split or glued it, or one printed beside the routing number) keeps only its last four
  var rtn=rt && rt.raw, cn=ck && ck.raw;
  ['routingNumber','accountLast4','checkNumber'].forEach(function(k){ var o=F[k]; if(!o || o.quote==null) return; var q0=o.quote;
    o.quote=q0.replace(/\d+/g, function(t){ if(t===cn || t.length<5) return t; var at=rtn && t.length<=11 ? t.indexOf(rtn) : -1;
      if(red && at<0) return '[REDACTED]';
      return t.split('').map(function(c, i){ return (at>=0 ? (i>=at && i<at+9) : i>=t.length-4) ? c : '*'; }).join(''); });
    if(o.quote!==q0) o.quoteRedacted=true; });
  var rn=rt && lgAppNorm('routing', rt.raw), text=lines.map(function(l){ return l.text; }).join('\n');
  D.scrub(Object.keys(F).map(function(k){ return F[k]; }), ac ? [ac.raw] : []);
  if(red && F.accountLast4){ F.accountLast4.value='[REDACTED]'; F.accountLast4.quoteRedacted=true; }
  return { schema:'voided-check-v1', file:f.name, kind:kind, source:D.ocr?'ocr':'text', fields:F,
    routingChecksumValid:rn ? lgAbaValid(rn) : null,
    isVoided:/\bvoid(ed)?\b/i.test(text) ? true : null,   // absence is not proof: OCR can miss the stamp
    isStarterCheck:kind!=='voided_check' ? null : /\bstarter\b|\bcounter check\b|\btemporary check\b/i.test(text) ? true : F.accountHolderName ? false : null };
}
// opts.asOf: YYYY-MM-DD the expiry is judged on (lgDealPacketExport passes its export date).
function lgIdDocV1(f, opts){
  var red=!!(opts && opts.redact), D=lgPacketDoc(f, red, ['dob','address'], LG_ID_FIELDS), lines=lgPacketLines(D.pages), text=lines.map(function(l){ return l.text; }).join('\n');
  var get=function(k){ return lgPacketFirst(D.hits, k); };
  var type=/passport/i.test(text) ? 'passport' : /driver'?s?\s*licen[cs]e|\bdln?\b/i.test(text) ? 'drivers_license' : /identification card|\bid card\b/i.test(text) ? 'state_id' : 'other';
  // a US card's numbered fields (AAMVA): "1 EXAMPLE" (family name), "2 PAT Q" (given names), "8 9 ELM RD" (address)
  var code=function(n, key, re){ var hit=null; if(type==='passport') return null;
    lines.some(function(l){ var m=l.text.match(new RegExp('^'+n+'\\s+('+re+')$')); if(m) hit={ key:key, type:'text', raw:m[1], page:l.page, quote:l.text }; return !!hit; }); return hit; };
  var fn=get('firstName') || code(2, 'firstName', "[A-Za-z][A-Za-z' -]{0,40}"), ln=get('lastName') || code(1, 'lastName', "[A-Za-z][A-Za-z' -]{0,40}");
  var name=get('fullName') || (fn && ln && fn.page===ln.page ? { key:'fullName', type:'text', raw:fn.raw+' '+ln.raw, page:fn.page, quote:null } : null);
  // issuing state: a passport's country code (or its machine-readable line), else a state's full name in the card's top lines
  var st=null;
  if(type==='passport') lines.some(function(l){ var m=l.text.match(/\b(?:[Cc]ode|[Cc]ountry [Cc]ode|[Ii]ssuing [Cc]ountry)\s*:?\s*([A-Z]{3})\b/) || l.text.match(/^P<([A-Z]{3})/); if(m) st={ key:'issuingState', type:'text', raw:m[1], page:l.page, quote:l.text }; return !!st; });
  else { var names=Object.keys(LG_US_STATES).sort(function(a, b){ return b.length-a.length; });
    lines.slice(0, 5).some(function(l){ var n=names.filter(function(k){ return new RegExp('\\b'+k+'\\b', 'i').test(l.text); })[0];
      if(n) st={ key:'issuingState', type:'text', raw:l.text.match(new RegExp('\\b'+n+'\\b', 'i'))[0], page:l.page, quote:l.text }; return !!st; }); }
  var num=lgPacketNumber(get('documentNumber'), true);
  var F={ fullName:D.field(name), dob:D.field(get('dob')), address:D.field(get('address') || code(8, 'address', '\\d.{3,80}')), issuingState:D.field(st),
    issueDate:D.field(get('issueDate')), expirationDate:D.field(get('expirationDate')), documentNumberLast4:D.field(num) };
  if(F.issuingState) F.issuingState.value=type==='passport' ? st.raw : LG_US_STATES[st.raw.toLowerCase()]||null;
  D.scrub(Object.keys(F).map(function(k){ return F[k]; }), num ? [num.raw] : []);
  if(red && F.documentNumberLast4){ F.documentNumberLast4.value='[REDACTED]'; F.documentNumberLast4.quoteRedacted=true; }
  var exp=F.expirationDate && /^\d{4}-\d{2}-\d{2}$/.test(F.expirationDate.value||'') ? F.expirationDate.value : null, asOf=opts && opts.asOf;
  return { schema:'id-doc-v1', file:f.name, source:D.ocr?'ocr':'text', documentType:type, fields:F, isExpired:exp && asOf ? exp<asOf : null };
}
