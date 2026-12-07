// application-v1: what a funding application states, read deterministically from its text layer (or Mac OCR's
// lines) and the typed values of an unflattened form (page.fields, extractPdfFile). Nothing is inferred.
// Every field is { value, raw, page, quote }: raw is the printed value, value its normalized form (null when it
// does not parse: integer cents, YYYY-MM-DD, digits), quote a verbatim substring of that page's text
// (lgAppPageText), null when it cannot be shown. A full SSN never leaves this file: ssnLast4 keeps the last four
// and masks the rest of raw and quote (quoteRedacted). lgDealPacketExport (deal-packet-v1) collects them.
var LG_APP_FIELDS=[
  // [key, type, label at the start of a cell]; owner keys repeat once per owner on the form
  ['legalName','text',/^(?:(?:business|company) )?legal (?:company |business |corporate |entity )?name|^legal\/corporate name|^(?:company|business|corporate|merchant) name\b(?! ?\(?dba)/i],
  ['dbaName','text',/^(?:business )?d\.?b\.?a\.?(?: name)?\b|^doing business as|^trade name/i],
  ['ein','ein',/^(?:(?:employer identification (?:number|no\.?|#)|federal (?:state )?tax(?:payer)? id|federal tax #|federal state tax|fed(?:eral)? id|tax id|f?ein)\b(?:\s*(?:\/\s*)?(?:ein|tin)\b)?(?:\s*(?:#|number|no\.?))?)/i],
  ['entityType','entity',/^(?:legal )?entity type|^type of (?:business )?entity|^legal entity\b|^business structure/i],
  ['stateOfIncorporation','state',/^state (?:of )?(?:incorporation|formation|organization|inc\.?)\b|^incorporated in/i],
  ['businessStartDate','date',/^(?:business start date|date business (?:started|established)|date of (?:incorporation|formation)|date established|business inception|inception date|start date)/i],
  ['statedTimeInBusinessMonths','months',/^(?:time in business|years in business|length of time in business|how long in business)/i],
  ['businessAddress','text',/^(?:business (?:physical |street |mailing )?address|physical address|company address|street address|address)\b/i],
  ['phone','phone',/^(?:business )?(?:phone|telephone|tel)\b(?:\s*(?:#|number|no\.?))?|^cell(?: phone)?\b(?:\s*#)?|^mobile/i],
  ['email','email',/^(?:business )?e-?mail(?: address)?\b/i],
  ['industry','text',/^(?:industry|type of business|nature of business|product\/service sold|products? (?:or|and|&) services?|description of business)\b/i],
  ['useOfFunds','text',/^(?:use of (?:funds|proceeds)|purpose of (?:funds|loan|advance|funding)|intended use)/i],
  ['statedMonthlyRevenueCents','money',/^(?:(?:average |avg\.? |gross )?monthly (?:revenue|sales|volume|deposits|gross sales|income|credit card volume))/i],
  ['statedAnnualRevenueCents','money',/^(?:(?:gross )?annual (?:revenue|sales|gross sales|income)|yearly (?:revenue|sales)|gross annual)/i],
  ['requestedAmountCents','money',/^(?:requested (?:advance |funding |loan )?amount|amount (?:requested|of (?:advance|funding|loan) requested)|funding amount requested|amount needed|desired amount)/i],
  ['disclosedExistingBalancesCents','money',/^(?:current (?:advance |loan )?balance|outstanding balance|remaining balance|existing (?:advance|loan)s? balance|balance (?:owed|remaining))/i],
  ['signedDate','date',/^(?:date of signature|date signed|signature date|signed (?:on|date))\b/i],
  ['owner.fullName','text',/^(?:owner(?:'|’)?s? (?:full )?name|full name|(?:corporate )?officer\/owner name|owner\/officer name|principal(?:'|’)?s? name|partner name|guarantor name|name of owner|applicant name)\b/i],
  ['owner.firstName','text',/^first name\b/i],
  ['owner.lastName','text',/^last name\b/i],
  ['owner.title','text',/^(?:title|position)\b/i],
  ['owner.ownershipPct','pct',/^(?:(?:business )?ownership\s*%|%\s*(?:of )?ownership\b|percent(?:age)? (?:of )?ownership\b|ownership percent(?:age)?\b|of ownership\b|ownership\b)/i],
  ['owner.ssnLast4','ssn',/^(?:social security (?:number|no\.?|#)|ss ?#|ssn\b\s*#?)/i],
  ['owner.dob','date',/^(?:owner(?:'|’)?s? )?(?:date of birth|d\.?o\.?b\.?|birth ?date)/i],
  ['owner.homeAddress','text',/^(?:home address|owner(?:'|’)?s? (?:home )?address|residential address|residence address)\b/i]];
// cells that are labels of fields not read here: never taken as a value
var LG_APP_OTHER=/^(?:city|state|zip|country|website|fax|date|signature|name|home #|cell #|state\/province|zip\/postal code|city,? state,? (?:and )?zip(?: code)?|length of ownership|\[?redacted\]?|(?:estimated )?credit score|terminal type|number of terminals|processing company|[\w\/ ]{0,30}\binformation)$|^(?:sole proprietorship|partnership|corporation|llc)(?: (?:sole proprietorship|partnership|corporation|llc|other|s corp|c corp))+$/i;
var LG_APP_REDACT=['ein','phone','email','owner.dob','owner.homeAddress'];
// table: a label table like LG_APP_FIELDS (the default); identity documents pass their own (src/packet-identity.js)
function lgAppLabel(t, table){ table=table||LG_APP_FIELDS; t=String(t).replace(/^[\s\d.)*•-]+/,''); for(var i=0;i<table.length;i++){ var m=t.match(table[i][2]); if(m) return { f:table[i], rest:t.slice(m[0].length) }; } return null; }
// a value ends where the next label starts ("01/02/1980Cell #:"); a value that is itself a label is none
function lgAppCut(t, table){ var v=String(t).replace(/^[\s:#*.\-–]+/,'').replace(/\s*[A-Za-z][A-Za-z#%'’\/ ]{0,30}:.*$/,'').trim(); return v && v.length<=100 && !lgAppIsLabel(v, table) ? v : ''; }
// a label is a field label with nothing after it but punctuation or a short note ("Entity Type (Circle One)");
// "Title Pros LLC" and "Phone Repair" start like labels but are values
function lgAppIsLabel(t, table){ t=String(t).replace(/^[\s\d.)*•-]+/,'').trim(); var l=lgAppLabel(t, table);
  return !!(l && /^[\s:#%*.\-–]*(?:\([^)]{1,25}\))?[\s:#%*.\-–]*$/.test(l.rest)) || LG_APP_OTHER.test(t) || /:\s*$/.test(t); }
// A page's text as quotes are checked against: its lines, then each typed form value on a line of its own.
function lgAppPageText(p){ return (p.lines||[]).map(function(l){ return l.text; }).concat((p.fields||[]).map(function(x){ return x.value; })).join('\n'); }
// A line's cells: runs of items closer than 12pt (a label and its value usually sit apart).
function lgAppCells(l){
  var its=l.items||[], out=[], cur=null;
  if(!its.length) return [{ t:l.text, x:0, x2:9999 }];
  its.forEach(function(it){ var x2=it.x+(it.w||0);
    if(cur && it.x-cur.x2<12){ cur.t+=(it.x-cur.x2>1?' ':'')+it.s; cur.x2=x2; } else { cur={ t:it.s, x:it.x, x2:x2 }; out.push(cur); } });
  out.forEach(function(c){ c.t=c.t.replace(/\s+/g,' ').trim(); });
  return out;
}
function lgAppNorm(type, raw){
  var s=String(raw).trim(), d=s.replace(/\D/g,'');
  switch(type){
    case 'text': return /[A-Za-z]{2}/.test(s) && s.length<=120 && !/\(circle|check one|select/i.test(s) ? s : null;
    case 'ein': return d.length===9 ? d.slice(0,2)+'-'+d.slice(2) : null;
    case 'ssn': var m=s.match(/(?:^|\D)(?:\d{3}|[X*•]{3})[- ]?(?:\d{2}|[X*•]{2})[- ]?(\d{4})$/i); return m ? m[1] : null;
    case 'phone': d=d.length===11&&d[0]==='1'?d.slice(1):d; return d.length===10 ? d : null;
    case 'email': var e=s.match(/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/); return e ? s.toLowerCase() : null;
    case 'pct': var p=s.match(/^(\d{1,3}(?:\.\d+)?)\s*%?$/); return p && +p[1]>0 && +p[1]<=100 ? +p[1] : null;
    case 'money': var mm=s.replace(/[$,\s]/g,'').match(/^(\d+(?:\.\d{1,2})?)(k|m|mm)?$/i); if(!mm) return null;
      var c=Math.round(parseFloat(mm[1])*100*({k:1e3,m:1e6,mm:1e6}[String(mm[2]||'').toLowerCase()]||1)); return c>0 ? c : null;
    case 'money0': return /^\$?\s?0(?:\.0{1,2})?$/.test(s) ? 0 : lgAppNorm('money', s);   // a $0.00 payoff balance is a value
    case 'months': var y=s.match(/^(\d+(?:\.\d+)?)\s*(years?|yrs?|months?|mos?)\b/i); return y ? Math.round(+y[1]*(/^y/i.test(y[2])?12:1)) : null;
    case 'state': return /^[A-Z]{2}$/.test(s) ? s : (LG_US_STATES[s.toLowerCase()]||null);
    case 'entity': var box=s.match(/[\[(]\s*[xX✓✔■☒]\s*[\])]\s*([^\[(]+)/); if(box) s=box[1].trim(); else if(/[\[(]\s*[\])]/.test(s)) return null;   // a checkbox list: the ticked one
      var esc=function(k){ return k.replace(/[.\-]/g, '\\$&'); }, ks=Object.keys(LG_ENTITY).filter(function(k){ return new RegExp('(^|\\W)'+esc(k)+'(\\W|$)','i').test(s); });
      ks=ks.filter(function(k){ return !ks.some(function(k2){ return k2!==k && k2.indexOf(k)>=0; }); });   // "s corp" holds "corp"
      var v=ks.map(function(k){ return LG_ENTITY[k]; }).filter(function(x,i,a){ return a.indexOf(x)===i; }); return v.length===1 ? v[0] : null;
    case 'date': var dm=s.match(/^(\d{1,2}[\/.-]\d{1,2}[\/.-](?:\d{4}|\d{2}))(?!\d)/); return lgAppDate(s) || (dm ? lgAppDate(dm[1]) : null);   // "01/02/2022 DL ..." on one card line
    case 'factor': var fx=s.match(/^(\d\.\d{1,4})$/); return fx && +fx[1]>1 && +fx[1]<3 ? +fx[1] : null;   // as printed, never computed
    case 'freq': var fq=s.match(/^(daily|weekly|bi-?weekly|monthly)$/i); return fq ? fq[1].toLowerCase().replace('-','') : null;
    case 'digits': return /^\d{1,6}$/.test(s) ? s : null;
    case 'routing': return /^\d{9}$/.test(d) && d.length===s.replace(/[\s-]/g,'').length ? d : null;
    case 'acct': return d.length>=4 && d.length<=17 && /^[\d*Xx•\s-]+$/.test(s) ? d.slice(-4) : null;     // the last four only; the full number never leaves
    case 'idnum': var an=s.replace(/[\s-]/g,''); return /^[0-9A-Za-z]{5,20}$/.test(an) && /\d/.test(an) ? an.slice(-4).toUpperCase() : null;
  }
  return null;
}
var LG_ENTITY={ 'llc':'LLC', 'l.l.c.':'LLC', 'limited liability company':'LLC', 's corp':'S Corporation', 's-corp':'S Corporation', 's corporation':'S Corporation',
  'c corp':'C Corporation', 'c-corp':'C Corporation', 'c corporation':'C Corporation', 'corporation':'Corporation', 'corp':'Corporation', 'inc':'Corporation', 'inc.':'Corporation',
  'sole proprietorship':'Sole Proprietorship', 'sole prop':'Sole Proprietorship', 'sole proprietor':'Sole Proprietorship', 'partnership':'Partnership', 'llp':'LLP', 'lp':'LP', 'non-profit':'Non-profit', 'nonprofit':'Non-profit' };
var LG_US_STATES=(function(){ var o={}, n='alabama al alaska ak arizona az arkansas ar california ca colorado co connecticut ct delaware de florida fl georgia ga hawaii hi idaho id illinois il indiana in iowa ia kansas ks kentucky ky louisiana la maine me maryland md massachusetts ma michigan mi minnesota mn mississippi ms missouri mo montana mt nebraska ne nevada nv ohio oh oklahoma ok oregon or pennsylvania pa tennessee tn texas tx utah ut vermont vt virginia va washington wa wisconsin wi wyoming wy',
  t=n.split(' '); for(var i=0;i<t.length;i+=2) o[t[i]]=t[i+1].toUpperCase();
  [['new hampshire','NH'],['new jersey','NJ'],['new mexico','NM'],['new york','NY'],['north carolina','NC'],['north dakota','ND'],['rhode island','RI'],['south carolina','SC'],['south dakota','SD'],['west virginia','WV'],['district of columbia','DC']].forEach(function(x){ o[x[0]]=x[1]; });
  return o; })();
var LG_APP_MONTHS={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
// YYYY-MM-DD, or YYYY-MM-01 for a month and year alone; null for anything else or an impossible date.
function lgAppDate(s){
  var y, m, d=1, a;
  if((a=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/))){ m=+a[1]; d=+a[2]; y=+a[3]; }
  else if((a=s.match(/^(\d{4})-(\d{2})-(\d{2})$/))){ y=+a[1]; m=+a[2]; d=+a[3]; }
  else if((a=s.match(/^(\d{1,2})[\/-](\d{4})$/))){ m=+a[1]; y=+a[2]; }
  else if((a=s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/)) && LG_APP_MONTHS[a[1].toLowerCase()]){ m=LG_APP_MONTHS[a[1].toLowerCase()]; d=+a[2]; y=+a[3]; }
  else if((a=s.match(/^([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/)) && LG_APP_MONTHS[a[1].toLowerCase()]){ m=LG_APP_MONTHS[a[1].toLowerCase()]; y=+a[2]; }
  else if((a=s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/)) && LG_APP_MONTHS[a[2].toLowerCase()]){ d=+a[1]; m=LG_APP_MONTHS[a[2].toLowerCase()]; y=+a[3]; }   // passports: 15 JAN 1980
  else if((a=s.match(/^(\d{4})$/))){ y=+a[1]; m=1; }
  else return null;
  if(y<100) y+=y>40?1900:2000;
  var dt=new Date(Date.UTC(y,m-1,d));
  if(y<1900 || y>2100 || dt.getUTCMonth()!==m-1 || dt.getUTCDate()!==d) return null;
  return dt.toISOString().slice(0,10);
}
// Every labelled value on the page, in reading order: { key, type, raw, page, quote }.
function lgAppHits(p, n, table){
  var hits=[], lines=p.lines||[], cells=lines.map(lgAppCells);
  cells.forEach(function(cs, i){ cs.forEach(function(c, j){
    var L=lgAppLabel(c.t, table); if(!L) return;
    // (a label cell must be a label: a sentence that starts with "Phone" is not one)
    if(c.t.length>60 && !/^[^:]{0,45}:/.test(c.t)) return;
    var raw=lgAppCut(L.rest, table), at=null;
    if(!raw && cs[j+1]) raw=lgAppCut(cs[j+1].t, table);
    // the value printed under its label: the first cell of the next two lines that starts in the label's column
    for(var k=i+1; !raw && k<=i+2 && k<cells.length; k++){
      var nx=cs[j+1]?cs[j+1].x:c.x+Math.max(c.x2-c.x,150);
      var under=cells[k].filter(function(u){ return u.x>=c.x-10 && u.x<nx; })[0];
      if(under){ raw=lgAppCut(under.t, table); if(!raw) break; at=k; }
    }
    var text=lines[at==null?i:at].text, q=null;
    if(raw){ var s0=at==null?text.indexOf(c.t.slice(0,8)):-1, v=text.indexOf(raw, Math.max(s0,0)); q=v<0?null:(s0>=0?text.slice(s0, v+raw.length):raw); }
    hits.push({ key:L.f[0], type:L.f[1], raw:raw||null, page:n, quote:q, x:c.x, x2:c.x2, y:lines[i].y });
  }); });
  // typed form values: a box beside or under a printed label fills that label's blank hit (so an owner's typed SSN
  // stays with the owner whose name is printed); otherwise it is labelled by the field's own name, else by the nearest label cell
  (p.fields||[]).forEach(function(fl){
    if(LG_APP_OTHER.test(fl.value.trim())) return;   // a placeholder typed in the box ("REDACTED")
    var L=lgAppLabel(String(fl.name).replace(/[_.\[\]\d]+/g,' ').trim(), table), r=fl.rect;
    // left of the box on its line, or just above it and overlapping it
    var dist=function(x, x2, y){ return (Math.abs(y-r[1])<12 && x2<=r[0]+6) ? r[0]-x2 : (y>r[3]-4 && y-r[3]<24 && x<r[2] && x2>r[0]) ? 200+(y-r[3]) : 1e9; };
    var blank=null, bd=1e9;
    hits.forEach(function(h){ if(h.raw || h.form || (L && h.key!==L.f[0])) return; var d=dist(h.x, h.x2, h.y); if(d<bd){ bd=d; blank=h; } });
    if(blank){ blank.raw=fl.value; blank.quote=fl.value; blank.form=true; return; }
    if(!L){ var best=null; bd=1e9;
      cells.forEach(function(cs, i){ cs.forEach(function(c){ var l=lgAppLabel(c.t, table); if(!l) return; var d=dist(c.x, c.x2, lines[i].y); if(d<bd){ bd=d; best=l; } }); });
      L=best; }
    if(L) hits.push({ key:L.f[0], type:L.f[1], raw:fl.value, page:n, quote:fl.value, form:true });
  });
  return hits;
}
// The shared reader of a packet document: its pages (Mac OCR's when it ran), its labelled hits (table), and
// field(hit) -> { value, raw, page, quote } with the masking rules every packet document keeps:
//  - quote: verified verbatim against its page before any masking, else null;
//  - an SSN keeps its last four whatever redact says (all of it under redact), and an SSN-shaped figure under
//    another label is masked the same way;
//  - under redact, the keys in redactKeys are masked in value, raw and quote.
// scrub(objs, nums) then masks, in every field given, each value redact masked (under redact) and each full
// number in nums ({ id, keep }: an account or ID number) to its last four, always, whatever separators it is printed with.
function lgPacketDoc(f, red, redactKeys, table){
  // Mac OCR pages first, then cloud OCR markdown (pages split on '---', as OCR_PROMPT asks), then the text layer
  var mac=!!(f.ocrPages && f.ocrPages.length), md=!mac && !!f.ocrMarkdown, ocr=mac || md;
  var pages=mac ? f.ocrPages : md ? String(f.ocrMarkdown).split(/^\s*---\s*$/m).map(function(pg){ return { lines:pg.split('\n').map(function(t){ return { text:t.replace(/\|/g,' ').replace(/\s+/g,' ').trim(), y:0, items:[] }; }) }; }) : (f.pages||[]);
  var hits=[], masked=[]; pages.forEach(function(p, i){ hits=hits.concat(lgAppHits(p, i+1, table)); });
  function field(h){
    if(!h || !h.raw) return null;
    var page=pages[h.page-1], ok=h.quote!=null && lgAppPageText(page).indexOf(h.quote)>=0;   // verified before any masking
    var o={ value:lgAppNorm(h.type, h.raw), raw:h.raw, page:h.page, quote:ok ? h.quote : null };
    if(h.form) o.source='form field';
    if(h.type==='ssn'){
      // every digit but the last four becomes *, whatever the separators ("123›45›6789", "123-456-789")
      var mask=function(s){ if(s==null) return s; var n=(String(s).match(/\d/g)||[]).length; return String(s).replace(/\d/g, function(d){ return n-->4 ? '*' : d; }); };
      o.raw=mask(o.raw); o.quote=mask(o.quote); o.quoteRedacted=true;
      if(red){ o.value='[REDACTED]'; o.raw='[REDACTED]'; o.quote=o.quote==null?null:'[REDACTED]'; }
    } else if(/\b\d{3}-\d{2}-\d{4}\b/.test((o.raw||'')+' '+(o.quote||''))){   // an SSN-shaped figure under another label, or on the quote's line
      var m4=function(s){ return s==null ? s : String(s).replace(/\b\d{3}-\d{2}-(\d{4})\b/g, red ? '[REDACTED]' : '***-**-$1'); };
      if(/\b\d{3}-\d{2}-\d{4}\b/.test(o.raw)) o.value=null;
      o.raw=m4(o.raw); o.quote=m4(o.quote); o.quoteRedacted=true;
    }
    if(h.type!=='ssn' && red && redactKeys.indexOf(h.key)>=0){
      // (o.raw is h.raw with an SSN-shaped figure already masked)
      masked.push(h.raw); o.quote=o.quote==null ? null : o.quote.split(h.raw).join('[REDACTED]').split(o.raw).join('[REDACTED]');
      o.value='[REDACTED]'; o.raw='[REDACTED]'; o.quoteRedacted=true;
    }
    return o;
  }
  function scrub(objs, nums){
    var seps=(nums||[]).map(function(id){ return String(id).replace(/[^0-9A-Za-z]/g,''); }).filter(function(id){ return id.length>=5; })
      .map(function(id){ return new RegExp(id.split('').join('[\\s.\\-]?'), 'gi'); });   // "1234 5678 90" and "1234567890" alike
    var vals=masked.filter(function(v){ return v && v.length>=4; });
    objs.forEach(function(o){ if(!o) return;
      ['value','raw','quote'].forEach(function(k){ if(typeof o[k]!=='string') return; var s0=o[k], s=s0;
        if(red) vals.forEach(function(v){ if(s.indexOf(v)>=0) s=k==='quote' ? s.split(v).join('[REDACTED]') : '[REDACTED]'; });
        seps.forEach(function(re){ s=s.replace(re, function(m){ if(red) return '[REDACTED]'; var n=(m.match(/[0-9A-Za-z]/g)||[]).length; return m.replace(/[0-9A-Za-z]/g, function(c){ return n-->4 ? '*' : c; }); }); });
        if(s!==s0){ o[k]=s; o.quoteRedacted=true; } }); });
  }
  return { ocr:ocr, pages:pages, hits:hits, field:field, scrub:scrub };
}
// opts.redact: mask EIN, phone, email, dates of birth and home addresses (value, raw and quote); a masked quote
// is marked quoteRedacted. The SSN is masked to its last four whatever opts says, and wholly under redact.
function lgApplicationV1(f, opts){
  var D=lgPacketDoc(f, !!(opts && opts.redact), LG_APP_REDACT), hits=D.hits, field=D.field, pages=D.pages;
  // business fields: the first occurrence whose value parses, else the first with any value
  var out={ schema:'application-v1', file:f.name, source:D.ocr?'ocr':'text', formFields:pages.some(function(p){ return p.fields && p.fields.length; }), fields:{}, owners:[] };
  LG_APP_FIELDS.forEach(function(F){ if(/^owner\./.test(F[0])) return;
    var hs=hits.filter(function(h){ return h.key===F[0] && h.raw; });
    out.fields[F[0]]=field(hs.filter(function(h){ return lgAppNorm(h.type, h.raw)!=null; })[0] || hs[0]); });
  // owners: the k-th label of each owner field belongs to the k-th owner; an owner with no value is dropped
  var seen={}, owners=[];
  hits.forEach(function(h){ if(!/^owner\./.test(h.key)) return; var k=h.key.slice(6), i=seen[k]=(seen[k]==null?0:seen[k]+1);
    var o=owners[i]=owners[i]||{}; if(!o[k] && h.raw) o[k]=h; });
  out.owners=owners.filter(Boolean).map(function(o){
    var name=o.fullName || (o.firstName && o.lastName && o.firstName.page===o.lastName.page ? { key:'owner.fullName', type:'text', raw:o.firstName.raw+' '+o.lastName.raw, page:o.firstName.page, quote:null } : (o.firstName||o.lastName));
    return { fullName:field(name), title:field(o.title), ownershipPct:field(o.ownershipPct), ssnLast4:field(o.ssnLast4), dob:field(o.dob), homeAddress:field(o.homeAddress) };
  }).filter(function(o){ return Object.keys(o).some(function(k){ return o[k]; }); });
  // a masked value printed again under another label (a home address that is also the business address) is masked there too
  var all=Object.keys(out.fields).map(function(k){ return out.fields[k]; }); out.owners.forEach(function(o){ Object.keys(o).forEach(function(k){ all.push(o[k]); }); });
  D.scrub(all, []);
  return out;
}
// deal-packet-v1: the documents of a deal read into fields, beside ledger-v1 (which stays as it is).
// opts.asOf: the YYYY-MM-DD an ID's expiry is judged on; the export's own date when omitted.
function lgDealPacketExport(list, opts){
  var O=lgExportOpts(opts), at=new Date().toISOString(), asOf=opts && opts.asOf || at.slice(0,10);
  list.forEach(function(f){ lgFileLedger(f); });
  var of=function(kinds){ return list.filter(function(f){ return f._ledger && kinds.indexOf(f._ledger.docKind)>=0; }); };
  // under redact the documents are read twice: the checks compare the unredacted values, the export shows the masked ones
  var docs=function(O){ return { applications:of(['application']).map(function(f){ return lgApplicationV1(f, O); }),
    voidedChecks:of(['voided check','account verification letter']).map(function(f){ return lgVoidedCheckV1(f, O); }),
    idDocs:of(['ID document']).map(function(f){ return lgIdDocV1(f, { redact:O.redact, asOf:asOf }); }),
    funderDocs:of(['funding contract','payoff / funder letter']).map(function(f){ return lgFunderDocV1(f, O); }),
    arAging:of(['receivables / invoice report']).map(function(f){ return lgArAgingV1(f, O); }).filter(Boolean) }; };
  var D=docs(O), U=O.redact ? docs(Object.assign({}, O, { redact:false })) : D, tr=opts && opts.trueRevenueMonthlyCents;
  if(tr!=null && !(Number.isInteger(tr) && tr>0)) throw new Error('trueRevenueMonthlyCents: a positive whole number of cents, got '+tr);
  return { schema:'deal-packet-v1', exportedAt:at, redacted:O.redact, asOf:asOf,
    note:'Fields are { value, raw, page, quote }: raw as printed, value normalized (integer cents, YYYY-MM-DD, digits; null when raw does not parse), quote a verbatim substring of the page text (null when it cannot be shown). quoteRedacted marks a masked quote. ssnLast4, accountLast4 and documentNumberLast4 never carry more than the last four characters, in any field. arAging holds only receivables files with a printed aging table. crossDocChecks are deterministic comparisons across the documents and the bank files (pass / break / review / untestable; never a verdict): compared on unredacted values, cited by { file, page, quote } with quotes as exported; bank rows are cited by file and page only.',
    applications:D.applications, voidedChecks:D.voidedChecks, idDocs:D.idDocs, funderDocs:D.funderDocs, arAging:D.arAging,
    crossDocChecks:lgCrossDocChecks(list, U, D, { asOf:asOf, trueRevenueMonthlyCents:tr }) };
}
