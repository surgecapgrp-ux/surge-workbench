/* ---------- source ownership ---------- */
// Exactly one file speaks for each (account, date): statements first, then unfiltered
// printouts, then filtered (credits-only) printouts. Rows from a file on a date another file
// owns are the same transactions seen twice and are left out of totals and the export.
// subset: list is one account's files out of a larger batch (lgComputedAccount); the batch's
// account keys are kept, since resolving over the subset alone would undo a split.
function lgOwnership(list, subset){
  if(!subset) lgAcctResolve(list);
  var own={}, ownRec={}, kind={};   // ownRec: the record itself, so two files sharing a name are still two owners
  function acctOf(L){ return lgAcct4(L); }
  list.filter(function(f){ return f._ledger && f._ledger.cls==='statement' && f._ledger.period; })
    .sort(function(a,b){ var x=a._ledger.period.start, y=b._ledger.period.start; return x<y?-1:x>y?1:0; })   // ties keep load order: the first copy owns
    .forEach(function(f){ var L=f._ledger, a=acctOf(L); lgDays(L.period.start, L.period.end).forEach(function(d){ var k=a+'|'+d; if(!own[k]){ own[k]=f.name; ownRec[k]=f; kind[k]='full'; } }); });
  list.filter(function(f){ return f._ledger && f._ledger.cls==='printout'; })
    .sort(function(a,b){ return (a._ledger.filter?1:0)-(b._ledger.filter?1:0); })
    .forEach(function(f){ var L=f._ledger, a=acctOf(L);
      var ds=L.rows.filter(function(r){ return r.date && r.date!=='PENDING'; }).map(function(r){ return r.date; }).sort();
      if(!ds.length) return;
      lgDays(L.oldestDayComplete?ds[0]:lgAddDays(ds[0],1), ds[ds.length-1]).forEach(function(d){ var k=a+'|'+d; if(!own[k]){ own[k]=f.name; ownRec[k]=f; kind[k]=L.filter==='credits-only'?'credits':(L.filter==='debits-only'?'debits':'full'); } }); });
  return { own:own, ownRec:ownRec, kind:kind, acctOf:acctOf };
}

// Account key for grouping: last 4 of the account number. A file where none was found is its
// own group ('unknown:<file name>'): grouping every such file under one 'unknown' key merged
// different accounts' statements into one set of computed figures and period checks.
// lgAcctResolve sets L.acctKey when two different printed account numbers in one batch end in
// the same four digits: each becomes '<last4>#<n>' (n by first appearance; never the number
// itself), and a file that shows only that suffix is 'unresolved:<file name>', its own group,
// until an underwriter links it. Without this, both accounts shared one key and one account's
// printout rows were dropped as duplicates of the other's statement, or merged in the engine.
// A file name is a label, not an identity: two unnumbered (or unresolved) files sharing one get ' #n' keys (lgAcctResolve).
function lgAcct4(L){ if(L && L.acctKey) return L.acctKey; if(L && L.shareKey) return L.shareKey; return L && L.account ? String(L.account).slice(-4) : (L && L.linkedAccount ? L.linkedAccount : 'unknown:'+((L&&(L.unnumberedKey||L.fileName))||'?')); }
// The export's accountKey: null for an unnumbered file unless it shares its name ('file <name> #n', as exparsed_adapter.py keys it).
function lgExportAcctKey(L){ return (L.account||L.linkedAccount) ? lgAcct4(L) : (L.unnumberedKey ? 'file '+L.unnumberedKey : null); }
// A full account number is all digits, longer than four; a masked one (****1234, XXXX1234) is a suffix.
function lgAcctShown(L){ return L.account ? String(L.account).slice(-4) : (L.linkedAccount && L.link ? L.link.last4 : null); }
function lgAcctFull(a){ var d=String(a||'').replace(/[\s-]/g,''); return /^\d{5,}$/.test(d) ? d.replace(/^0+(?=\d{5})/,'') : null; }
// A credit-union share split from a statement (lgSplitAccounts) prints only its share ID ("0001", "76"), and every
// member has a 0001: its key is the member number's last two digits and the share ID, four digits, "42-0001". The
// member number is the one the statement printed (lgFindAccount: 4+ digits, not the share ID itself read off its
// heading) or, with only two digits shown ("Account Number: xxxxxxxx42"), those two. A full account number
// (Chase, Wells Fargo: 8+ digits) is an account of its own and gets none; nor does a share with no member number.
function lgShareKey(account, shareId, text){
  var id=String(shareId==null?'':shareId); if(!/^\d{2,4}$/.test(id)) return null;
  id=('000'+id).slice(-4);
  var d=String(account||'').replace(/\D/g,''), tail=null;
  if(d.length>=4 && d.replace(/^0+/,'')!==id.replace(/^0+/,'')) tail=d.slice(-2);
  else { var m=String(text||'').replace(/\*\*/g,'').match(/\b(?:Account|Member)\s+(?:Number|No\.?|#)\s*:?\s*[Xx*•]{4,}(\d{2,4})\b/i); if(m) tail=m[1].slice(-2); }
  return tail ? tail+'-'+id : null;
}
function lgAcctResolve(list){
  var groups=Object.create(null), unres=[];
  list.forEach(function(f){ var L=f._ledger; if(!L) return; delete L.acctKey; delete L.acctUnresolved; delete L.unnumberedKey;
    if(!L.account || L.shareKey) return; var l4=String(L.account).slice(-4); (groups[l4]=groups[l4]||[]).push(f); });
  Object.keys(groups).forEach(function(l4){
    var fulls=[]; groups[l4].forEach(function(f){ var n=lgAcctFull(f._ledger.account); if(n && fulls.indexOf(n)<0) fulls.push(n); });
    if(fulls.length<2) return;   // one account (or suffixes only): the last four stay the key
    groups[l4].forEach(function(f){ var L=f._ledger, n=lgAcctFull(L.account);
      if(n){ L.acctKey=l4+'#'+(fulls.indexOf(n)+1); return; }
      unres.push(f);
      L.acctUnresolved='shows only ...'+l4+', and '+fulls.length+' different account numbers in this batch end in '+l4+'; not linked to either until an underwriter confirms which';
    });
  });
  // each unresolved file is its own group, keyed by name; names it shares get ' #n' (never a name another file has)
  var counts=Object.create(null), idx=Object.create(null), allNames=Object.create(null);
  list.forEach(function(f){ allNames[String(f.name||'')]=1; });
  unres.forEach(function(f){ var nm=String(f.name||''); counts[nm]=(counts[nm]||0)+1; });
  unres.forEach(function(f){ var nm=String(f.name||''), tag=nm;
    if(counts[nm]>1){ do{ idx[nm]=(idx[nm]||0)+1; tag=nm+' #'+idx[nm]; } while(allNames[tag]); allNames[tag]=1; }
    f._ledger.acctKey='unresolved:'+tag; });
  lgDisambiguateUnnumbered(list);
}
// Unnumbered, unlinked ledgers group as 'unknown:<file name>'; two sharing a name get unnumberedKey '<name> #n' instead,
// so different documents with one name never merge (and never drop each other's rows as repeats).
function lgDisambiguateUnnumbered(list){
  var counts=Object.create(null), taken=Object.create(null), idx=Object.create(null), open=[];
  list.forEach(function(f){ var L=f._ledger; if(!L) return; delete L.unnumberedKey;
    if(L.cls==='unparsed' || L.docKind || L.account || L.shareKey || L.linkedAccount) return;
    var nm=String(f.name||L.fileName||'?'); counts[nm]=(counts[nm]||0)+1; taken[nm]=1; open.push([L, nm]); });
  open.forEach(function(p){ var nm=p[1], cand; if(counts[nm]<2) return;
    do{ idx[nm]=(idx[nm]||0)+1; cand=nm+' #'+idx[nm]; } while(taken[cand]);
    taken[cand]=1; p[0].unnumberedKey=cand; });
}

// A printout / CSV that carries no account number joins an account when its opening balance
// (first posted row's balance minus that row's amount) equals, to the cent, the ending balance
// of a statement of exactly one account that ends before the printout starts (within 7 days).
// The chain also proves the printout's oldest day is complete: nothing posted between that
// closing balance and its first row, so the day is not cut mid-day.
function lgLinkUnnumbered(list){
  lgAcctResolve(list);
  var st=list.filter(function(f){ var L=f._ledger; return L && L.cls==='statement' && L.period && L.account && L.summary && L.summary.ending!=null; });
  var links=[];
  list.forEach(function(f){
    var L=f._ledger; if(!L || L.account || L.cls!=='printout') return;
    delete L.linkedAccount; delete L.link; L.oldestDayComplete=false;
    var posted=(L.rows||[]).filter(function(r){ return r.date && r.date!=='PENDING'; });
    if(!posted.length || L.filter) return;
    var asc=lgNewestFirst(posted, true) ? posted.toReversed() : posted, first=asc[0];
    if(first.balance==null) return;
    var opening=first.balance-first.signed;
    var hits=st.filter(function(S){ var P=S._ledger.period; return S._ledger.summary.ending===opening && P.end<first.date && lgAddDays(P.end,7)>=first.date; });
    var accts=hits.map(function(S){ return lgAcct4(S._ledger); }).filter(function(v,i,a){ return a.indexOf(v)===i; });
    if(accts.length!==1) return;
    var S=hits.sort(function(a,b){ return a._ledger.period.end<b._ledger.period.end?1:-1; })[0];
    L.linkedAccount=accts[0]; L.oldestDayComplete=true;
    L.link={ account:accts[0], last4:String(S._ledger.account).slice(-4), statement:S.name, opening:opening, firstDate:first.date };
    links.push({ check:'unnumbered file linked to account by balance chain', files:[S.name, f.name], result:'pass',
      detail:'no account number in '+f.name+'; its opening balance '+lgFmt(opening)+' (first row '+first.date+' '+lgFmt(first.signed)+' -> '+lgFmt(first.balance)+') = ending balance of '+S.name+' ('+S._ledger.period.end+'), account '+lgAcctLabel(accts[0]) });
  });
  lgDisambiguateUnnumbered(list);   // (after the links: a linked printout joins its account)
  return links;
}
function lgAcctLabel(a){ return /^unknown:/.test(a) ? 'not found ('+a.slice(8)+')' : /^unresolved:/.test(a) ? 'unresolved ('+a.slice(11)+')' : /#/.test(a) ? '...'+a.replace('#',' (account ')+' of those ending '+a.split('#')[0]+')' : '...'+a; }

/* ---------- integrity (across files) ---------- */
function lgCrossFile(list){
  var out=lgLinkUnnumbered(list), st=[], pr=[];
  list.forEach(function(f){ var L=f._ledger; if(!L||L.cls==='unparsed') return; if(L.cls==='statement'&&L.period) st.push({ f:f, L:L }); if(L.cls==='printout') pr.push({ f:f, L:L }); });
  // Consecutive statements are compared only within one account: two accounts' statements
  // say nothing about each other's coverage. Overlapping periods (the same month twice, or a
  // bank statement next to an XML export of it) are reported as overlap, not as a gap.
  st.sort(function(a,b){ return lgAcct4(a.L)<lgAcct4(b.L)?-1:lgAcct4(a.L)>lgAcct4(b.L)?1:(a.L.period.start<b.L.period.start?-1:1); });
  for(var i=0;i+1<st.length;i++){
    var A=st[i], B=st[i+1];
    if(lgAcct4(A.L)!==lgAcct4(B.L)) continue;
    var gapStart=lgAddDays(A.L.period.end,1);
    if(B.L.period.start<gapStart){
      out.push({ check:'period coverage', files:[A.f.name,B.f.name], result:'overlap', detail:A.L.period.start+'..'+A.L.period.end+' overlaps '+B.L.period.start+'..'+B.L.period.end });
      continue;
    }
    var contiguous=gapStart===B.L.period.start;
    out.push({ check:'period coverage', files:[A.f.name,B.f.name], result:contiguous?'pass':'gap', detail:A.L.period.end+' -> '+B.L.period.start+(contiguous?'':' (missing '+gapStart+' .. '+lgAddDays(B.L.period.start,-1)+')') });
    var ae=A.L.summary&&A.L.summary.ending, bb=B.L.summary&&B.L.summary.beginning;
    if(ae!=null&&bb!=null) out.push({ check:'ending balance = next beginning balance', files:[A.f.name,B.f.name], result:ae===bb?'pass':'break', detail:lgFmt(ae)+' vs '+lgFmt(bb)+(ae===bb?'':' (diff '+lgFmt(bb-ae)+')') });
  }
  pr.forEach(function(P){
    // a date's closing balance is its newest row: listed first newest-first, last oldest-first
    var dayEnd={}, pRows=lgNewestFirst(P.L.rows, true)?P.L.rows:P.L.rows.toReversed();
    pRows.forEach(function(r){ if(r.date!=='PENDING' && r.balance!=null && !(r.date in dayEnd)) dayEnd[r.date]=r.balance; });
    // the oldest printed date may be a partial day (printout cut mid-day): skip it
    var dates=Object.keys(dayEnd).sort(); var oldest=P.L.oldestDayComplete?null:dates[0];
    st.forEach(function(S){
      if(lgAcct4(S.L)!==lgAcct4(P.L)) return;
      var hits=0, miss=[];
      Object.keys(S.L.daily||{}).forEach(function(d){ if(d in dayEnd && d!==oldest){ hits++; if(dayEnd[d]!==S.L.daily[d].cents) miss.push(d+' '+lgFmt(dayEnd[d])+' vs '+lgFmt(S.L.daily[d].cents)); } });
      if(oldest && S.L.daily && S.L.daily[oldest] && dayEnd[oldest]===S.L.daily[oldest].cents) hits++;
      if(hits) out.push({ check:'printout day-end vs statement daily balance (overlap)', files:[P.f.name,S.f.name], result:miss.length?'break':'pass', detail:hits+' overlapping day(s)'+(miss.length?'; mismatches: '+miss.join('; '):'') });
    });
  });
  // (the accounts split from one statement count as that statement's set of accounts)
  // keyed as lgAcct4 resolves them, so a credit-union share ("89-0001") matches the statement it was split from ("89-0000+89-0001")
  // One set per source: a split PDF's children by their parent content, any other file by its record (never by name).
  var srcs=[], labels=[], sets=[];
  list.forEach(function(f){ var L=f._ledger; if(!(L&&L.account)) return;
    var g=(f._content && f._content._splitGroup) || (f.splitFrom ? 'split:'+f.splitFrom : f), i=srcs.indexOf(g), a=lgAcct4(L);
    if(i<0){ i=srcs.push(g)-1; labels.push(f.splitFrom||f.name); sets.push([]); }
    if(sets[i].indexOf(a)<0){ sets[i].push(a); sets[i].sort(); } });
  // consistent when one file's set of accounts holds every other file's
  var big=sets.reduce(function(m,x){ return x.length>m.length?x:m; }, []);
  var same=sets.every(function(x){ return x.every(function(v){ return big.indexOf(v)>=0; }); });
  if(sets.length>1) out.push({ check:'account last-4 consistent across files', result:same?'pass':'break', detail:labels.map(function(k, i){ return k+': '+sets[i].join('+'); }).join('; ') });
  var shared={}; list.forEach(function(f){ var L=f._ledger; if(L && L.acctKey){ var l4=String(L.account).slice(-4); (shared[l4]=shared[l4]||[]).push(f); } });
  Object.keys(shared).forEach(function(l4){ var fs=shared[l4], open=fs.filter(function(f){ return f._ledger.acctUnresolved; });
    out.push({ check:'different account numbers end in the same last four', files:fs.map(function(f){ return f.name; }), result:open.length?'unresolved':'pass',
      detail:'kept as separate accounts: '+fs.filter(function(f){ return !f._ledger.acctUnresolved; }).map(function(f){ return f.name+' = '+lgAcctLabel(f._ledger.acctKey); }).join('; ')
        +(open.length?'; not linked (only ...'+l4+' printed): '+open.map(function(f){ return f.name; }).join(', '):'') }); });
  return out;
}

/* ---------- provenance ---------- */
// Evidence about how each PDF was produced. Not a verdict: a re-printed statement can be
// innocent. It exists because the export used to reduce all of this to "source: ocr:X".
function lgProducerClass(producer, creator){
  var p=(producer||'')+' | '+(creator||'');
  if(/ImageCentre|Image Centre|Nautilus|Synergy|OpenText|Output Transformation|Exstream|StreamServe|Papyrus|Quadient|GMC Inspire|Doc1|Compuset|PrintNet|CSF Designer|Thunderhead|Messagepoint|FIS |Fiserv|Jack Henry|Bottomline|Crawford|Ricoh ProcessDirector|Elixir/i.test(p)) return 'bank statement engine';
  if(/Skia|Chrome|Chromium|Mozilla|Safari|Firefox|Edge|wkhtmltopdf|HeadlessChrome|Puppeteer|PrinceXML|WebKit/i.test(p)) return 'browser print';
  if(/Microsoft: Print To PDF|Microsoft Print|Quartz PDFContext|Mac OS X|macOS|CUPS|cairo/i.test(p)) return 'OS print-to-PDF';
  if(/ScanSnap|Epson|Canon|HP Scan|Xerox|Ricoh|Kodak|Brother|CamScanner|Adobe Scan|Genius Scan|Scanner|TurboScan|Microsoft Lens|Office Lens/i.test(p)) return 'scanner / scan app';
  if(/^\s*PDFlib/i.test(producer||'') ) return 'PDF library (PDFlib)';
  if(/iLovePDF|Smallpdf|Sejda|PDFescape|Foxit|Nitro|PDF-XChange|PDFelement|Wondershare|Canva|Word|Excel|LibreOffice|OpenOffice|Pages|Acrobat|PDF Expert|Soda PDF|DocHub|pdfFiller|Photoshop|GIMP|Inkscape|ReportLab|iText|PyPDF|pdf-lib|FPDF|TCPDF|dompdf/i.test(p)) return 'PDF editor / generator';
  if(!producer && !creator) return 'no producer metadata';
  return 'unknown';
}
function lgProvenance(f, cls){
  var P=f.prov; if(!P) return null;
  var flags=[], notes=[], pages=P.pages||[];
  var textPages=pages.filter(function(p){return p.hasText;}).length;
  var fullImg=pages.filter(function(p){ return !p.hasText && p.images===1; }).length;
  var frag=pages.filter(function(p){ return !p.hasText && p.images>=30; });
  var pc=lgProducerClass(P.producer, P.creator);
  if(cls==='statement' && pc!=='bank statement engine') flags.push('period statement not produced by a bank statement engine ('+pc+')');
  if(textPages===0 && pages.length) flags.push('no text layer on any page (image-only)');
  else if(textPages<pages.length){
    // Image-only pages only at the very end (typically the printed back-of-statement
    // reconciliation form) are normal; an image-only page among text pages is not.
    var noText=pages.filter(function(p){return !p.hasText;}).map(function(p){return p.n;});
    var trailing=noText.every(function(n,i){ return n===pages.length-noText.length+1+i; });
    if(trailing) notes.push('last page'+(noText.length>1?'s':'')+' '+noText.join(',')+' image-only (typically the back-of-statement form)');
    else flags.push(noText.length+' of '+pages.length+' pages without a text layer (page '+noText.join(',')+')');
  }
  if(frag.length) flags.push('per-string raster construction on page(s) '+frag.map(function(p){return p.n;}).join(',')+' ('+frag.map(function(p){return p.images;}).join('/')+' image objects)');
  if(frag.length && fullImg) flags.push('mixed page construction (full-page images and per-string images in one file)');
  if(P.created && P.modified && P.created!==P.modified) flags.push('modified after creation ('+P.created+' -> '+P.modified+')');
  return { producer:(P.producer||'').trim()||null, creator:(P.creator||'').trim()||null, producerClass:pc, created:P.created||null, modified:P.modified||null,
           encrypted:!!P.encrypted, pages:pages.length, textLayerPages:textPages, fontsMax:Math.max.apply(null,[0].concat(pages.map(function(p){return p.fonts;}))), flags:flags, notes:notes };
}
function lgPdfDate(s){ var m=String(s||'').match(/D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/); return m?(m[1]+'-'+m[2]+'-'+m[3]+(m[4]?' '+m[4]+':'+(m[5]||'00'):'')):null; }

/* ---------- export shapes ---------- */
// Export options. An omitted field follows the page toggle, so the export buttons match the screen.
// Underwriting passes {compact:false} (the engine needs ORIG ID and stable txn ids) and the Redact toggle: with Redact on,
// the engine, the AI it asks and its report see only what a redacted export would.
function lgExportOpts(o){ o=o||{};
  return { redact:o.redact!=null ? !!o.redact : !!(typeof $optRedact!=="undefined" && $optRedact && $optRedact.checked),
    compact:o.compact!=null ? !!o.compact : !!(typeof $optCompactDesc!=='undefined' && $optCompactDesc && $optCompactDesc.checked) }; }
function lgRedactDesc(s, O){ return lgExportOpts(O).redact ? redactStructuredPII(s).text : s; }
// Optional: drop pure reference-number fields (trace, TRN, IMAD, payment/reference IDs).
// These identify a message, never its meaning: no return code, T1 term, counterparty or
// SEC code lives in them, so stripping them cannot remove behavioural evidence. Off by
// default -- the prompt's standing rule is raw descriptors.
var LG_REFID_RE=/\b(?:Trace#|Trace #|Trn|Imad|Eed|Rfb|Bbi|Reference#|Payment ID|Payment Id|Orig ID|Ind ID|Desc Date|Confirmation#|Conf#)\s*:?\s*(?:[A-Za-z0-9\/=,.\-]*\d[A-Za-z0-9\/=,.\-]*)?(?:\s+\d{4,}(?=\s|$))?/gi;
function lgCompactDesc(s){ return lgNorm(String(s).replace(LG_REFID_RE,' ').replace(/\s+(Rx|RX)\b/,' ')); }
function lgDescOut(s, O){ O=lgExportOpts(O); var t=lgRedactDesc(s, O); return O.compact ? lgCompactDesc(t) : t; }
function lgRowStr(r, O){ return [r.date, r.section, lgMoney(r.signed).toFixed(2), r.balance==null?'':lgMoney(r.balance).toFixed(2), r.page, lgDescOut(r.desc, O).replace(/\|/g,'/')].concat(r.type?[r.type]:[]).join('|'); }
function lgFileLedger(f){
  var key=derivedKey(f)+':'+(f.ocrMarkdown?1:0);
  if(f._ledgerKey===key) return f._ledger;
  var L=lgBuild(f); L.fileName=f.name; if(!L.printed) L.printed=lgPrintedExtras(f);
  if(f.splitAccount){ var sk=lgShareKey(L.account, f.splitAccount, (f.pages||f.ocrPages||[]).slice(0,2).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n')+'\n'+(f.ocrMarkdown||''));
    if(sk) L.shareKey=sk;
    L.account=f.splitAccount; L.accountSource='account heading'; L.note=(L.note?L.note+'; ':'')+f.splitLabel+', one of '+f.splitOf+' accounts on '+f.splitFrom; }
  // (D6) "Account Number : 123456789S0001" (member number, a letter, the share): keyed as that member's share, "89-0001",
  // the key lgShareKey gives the same share split from the member's statement, so the two files are one account
  // (a file split into shares takes it only for the share the number names)
  if(!L.shareKey){ var an=String((f.pages||f.ocrPages||[]).slice(0,2).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n')+'\n'+(f.ocrMarkdown||'')).replace(/\*\*/g,'').match(LG_ACCT_ALNUM_RE);
    if(an && (!f.splitAccount || ('000'+f.splitAccount).slice(-4)===an[3])) L.shareKey=an[1].slice(-2)+'-'+an[3]; }
  if(f.splitStatement) L.note=(L.note?L.note+'; ':'')+f.splitLabel+', one of '+f.splitOf+' statements in '+f.splitFrom; L.provenance=f.importedProvenance!==undefined ? f.importedProvenance : lgProvenance(f, L.cls);
  f._ledger=L; f._ledgerKey=key; return L;
}
// Figures a statement prints outside the transaction tables, read from its text lines:
// the bank's average balance for the statement period and the NSF / overdraft / returned-item
// fee itemization (this period and year to date). Used only as control figures.
function lgPrintedAmts(t){
  var out=[], re=/\(\$?\d[\d,]*\.\d{2}\)|-?\$\s?\d[\d,]*\.\d{2}-?|-?\b\d[\d,]*\.\d{2}-?/g, m;
  while((m=re.exec(t))){ var x=m[0], neg=/^\(|^-|-$/.test(x); var c=Math.round(parseFloat(x.replace(/[^\d.]/g,''))*100); out.push(neg?-c:c); }
  return out;
}
function lgPrintedExtras(f){
  var lines=[];
  var pages=(f.pages&&f.pages.some(function(p){ return p.hasText; }))?f.pages:(f.ocrPages||[]);
  pages.forEach(function(p){ (p.lines||[]).forEach(function(l){ if(l&&l.text) lines.push(l.text); }); });
  if(!lines.length && f.ocrMarkdown) lines=String(f.ocrMarkdown).split(/\n/).map(function(l){ return l.replace(/\|/g,' '); });
  var avg=null, fees=[], seen={};
  lines.forEach(function(t){
    var m;
    if(t.length>512) return;   // (a summary line is short; the fee pattern below is not linear on a long one)
    if(avg==null && (m=t.match(/\b(Average(?: Daily| Ledger)? Balance(?: This (?:Statement|Period)| for (?:this )?(?:statement|period))?|Average Ledger|Avg\.? (?:Daily|Ledger) Balance)\b\s*:?\s*(.*)$/i)) && !/collected|available|year to date|ytd/i.test(m[1])){
      var a=lgPrintedAmts(m[2]); if(a.length) avg={ cents:a[0], label:m[1] };
    }
    if((m=t.match(/^\s*(Total\b[^$\d]*?\b(?:NSF|Overdraft|Returned Item|Return Item|Paid Item|Insufficient Funds)\b[^$\d]*?\bFees?\b)\s*:?\s*(.*)$/i))){
      var k=m[1].replace(/\s+/g,' ').trim().toLowerCase(), v=lgPrintedAmts(m[2]);
      if(v.length && !seen[k]){ seen[k]=1; fees.push({ label:m[1].replace(/\s+/g,' ').trim(), period:Math.abs(v[0]), ytd:v.length>1?Math.abs(v[1]):null }); }
    }
  });
  if(avg==null && !fees.length) return null;
  var P={};
  if(avg) P.avgBalance=avg.cents, P.avgBalanceLabel=avg.label;
  if(fees.length){ P.feeItemization=fees; P.feePeriod=fees.reduce(function(s,x){ return s+x.period; },0);
    P.feeYtd=fees.every(function(x){ return x.ytd!=null; })?fees.reduce(function(s,x){ return s+x.ytd; },0):null; }
  return P;
}
function lgCoverageStamp(list, cross){
  var parts=[];
  list.forEach(function(f){
    var L=f._ledger||{}, P=L.provenance;
    var src=f.ocrMarkdown?('OCR:'+(f.ocrProvider||'?')):(f.type==='pdf'?'text':f.type);
    var s=f.name+' ['+(L.cls||'unparsed')+', '+src+(L.period?', '+L.period.start+'..'+L.period.end:'')+', '+(L.status||'unparsed')+(P?', '+P.producerClass:'')+']';
    parts.push(s);
  });
  var gaps=cross.filter(function(c){return c.result==='gap';}).map(function(c){return c.detail;});
  var overlaps=cross.filter(function(c){return c.result==='overlap';}).map(function(c){return c.files.join(' / ');});
  var br=cross.filter(function(c){return c.result==='break';}).length;
  var unres=cross.filter(function(c){return c.result==='unresolved';}).map(function(c){return c.files.join(' / ');});
  var flags=[]; list.forEach(function(f){ var P=f._ledger&&f._ledger.provenance; if(P&&P.flags.length) flags.push(f.name+': '+P.flags.join('; ')); });
  var cflags=[]; list.forEach(function(f){ var L=f._ledger; if(L&&L.coverageFlags&&L.coverageFlags.length) cflags.push(f.name+': '+L.coverageFlags.join('; ')); });
  return 'Files: '+parts.join(' | ')+'. Cross-file: '+cross.filter(function(c){return c.result==='pass';}).length+' pass, '+br+' break'+(gaps.length?', gaps: '+gaps.join('; '):', no period gaps')+(overlaps.length?', overlapping periods: '+overlaps.join('; '):'')+(unres.length?', account not resolved (same last four as another account): '+unres.join('; '):'')+'.'+(cflags.length?' Coverage flags: '+cflags.join(' || ')+'.':'')+(flags.length?' Provenance flags: '+flags.join(' || ')+'.':' Provenance flags: none.');
}
// The rows a file speaks for: printout rows on dates another file covers are the same
// transactions twice. Used by the export and by the chat tools, so both see the same rows.
// A statement's row dated before its period (a fee only the next statement lists, MESSY 27) is not a repeat: only rows inside its period yield to the day's owner.
function lgOwnsRow(L, r){ return L.cls==='printout' || !!(L.period && r.date>=L.period.start && r.date<=L.period.end); }
function lgOwnRows(f, L, OWN){
  var rows=L.rows||[];
  if(L.cls!=='printout' && L.cls!=='statement') return { rows:rows, omitted:null };   // a statement on days an earlier statement owns (the same one loaded twice, an interim) repeats its rows
  var a4=OWN.acctOf(L), by={}, drop={};
  var keep=rows.filter(function(r){ if(r.date==='PENDING'||!r.date) return true; var o=OWN.own[a4+'|'+r.date], oRec=OWN.ownRec && OWN.ownRec[a4+'|'+r.date]; if(o && (oRec ? oRec!==f : o!==f.name) && lgOwnsRow(L, r)){ by[o]=(by[o]||0)+1; (drop[o]=drop[o]||[]).push(r); return false; } return true; });
  return { dropped:keep.length<rows.length ? Object.keys(drop).map(function(o){ return { ownedBy:o, rows:drop[o] }; }) : null, rows:keep, omitted:keep.length<rows.length ? Object.keys(by).map(function(o){ return by[o]+' rows on dates covered by '+o; }).join('; ')+' (same transactions; omitted)'
                                                 : (L.carriedOmission||null) };   // carriedOmission survives repeated export/import
}
function lgLedgerExport(list, opts){
  var O=lgExportOpts(opts);
  list.forEach(function(f){ lgFileLedger(f); });
  var cross=lgCrossFile(list), OWN=lgOwnership(list);
  return {
    format:'ledger-v1',
    exportedAt:new Date().toISOString(),
    note:'computed = arithmetic derived in code from the rows (use them, never recompute; counterparty, fee, transfer and funding labels are not applied in code); a month any non-verified file covers has verified:false, and its adb, grossInflows, depositCount and grossOutflows are null (withheld, never estimated) with withheldBecause naming those files; rows are pipe-delimited per columns; amount is signed (+credit/-debit); balance is the bank-printed running balance where the document has one; section codes: dep=deposits/additions, cdep=customer deposits, carddep=card (ATM) deposits, chk=checks paid, atm=card/ATM, elec=electronic withdrawals, wd=other withdrawals, fee=fees, credit/debit/pending=printout rows. Amounts are the bank-printed figures; integrity checks run in integer cents. markdown is included only for files whose ledger is not verified. status: verified = a check covering every row passed; partial = checks pass but none covers every row; breaks = a check failed; untestable = no control figures; unparsed = reads as a statement but no reader matched its layout; needs-ocr = mostly pages with no text layer; not-statement = another document (docKind names it), no ledger expected. combinedTable = rows come from one table of debits and credits, checked per direction and by running balance. unclaimedLines = page|reason|text of lines with a date and an amount that were not read as rows.',
    coverageStamp:lgCoverageStamp(list, cross),
    crossFile:cross,
    // Deterministic figures (no labels applied): calendar-month liquidity with carry-forward
    // ADB, negative days and streaks, thinnest five, gross inflows and outflows, statement
    // average-balance checks. Money in dollars. See the COMPUTED block for conventions.
    computed:lgComputedOut(lgComputed(list), O),
    files:list.map(function(f){
      var L=f._ledger, out={ name:f.name, class:L.cls, source:f.ocrMarkdown?('ocr:'+(f.ocrProvider||'unknown')):(f.type||'extract'),
        layout:L.layout||null, period:L.period||null, accountLast4:lgAcctShown(L),
        accountKey:lgExportAcctKey(L), accountUnresolved:L.acctUnresolved||undefined, accountSource:L.account?'printed':(L.linkedAccount?'balance chain to '+L.link.statement:'none'),
        status:L.status, docKind:L.docKind||undefined, checks:L.checks||[], reviewPages:L.reviewPages||[], provenance:L.provenance||null };
      if(L.summary) out.summary={ beginning:lgMoney(L.summary.beginning), ending:lgMoney(L.summary.ending), sections:Object.keys(L.summary.sections||{}).reduce(function(o,k){ var s=L.summary.sections[k]; o[k]={ label:s.label, count:s.count, total:lgMoney(s.total) }; return o; },{}),
        aggregate:L.summary.aggregate?Object.keys(L.summary.aggregate).reduce(function(o,k){ var a=L.summary.aggregate[k]; o[k]={ count:a.count, total:lgMoney(a.total) }; return o; },{}):undefined };
      if(L.daily && Object.keys(L.daily).length) out.dailyEndingBalance=Object.keys(L.daily).sort().reduce(function(o,d){ o[d]=lgMoney(L.daily[d].cents); return o; },{});
      if(L.headerBalances && Object.keys(L.headerBalances).length) out.headerBalances=Object.keys(L.headerBalances).reduce(function(o,k){ o[k]=lgMoney(L.headerBalances[k]); return o; },{});
      if(L.printed) out.printed={ avgBalance:lgMoney(L.printed.avgBalance), avgBalanceLabel:L.printed.avgBalanceLabel,
        feeItemization:(L.printed.feeItemization||[]).map(function(x){ return { label:x.label, period:lgMoney(x.period), ytd:lgMoney(x.ytd) }; }) };
      out.columns='date|section|amount|balance|page|description'+(L.cls==='printout'?'|type':'');
      var own=lgOwnRows(f, L, OWN), rows=own.rows;
      if(own.omitted) out.rowsOmitted=own.omitted;
      if(own.dropped && own.dropped.length) out.omittedRows=own.dropped.map(function(g){ return { ownedBy:g.ownedBy, rows:g.rows.map(function(r){ return lgRowStr(r, O); }) }; });
      if(L.link) out.accountLink={ statement:L.link.statement, opening:lgMoney(L.link.opening), firstDate:L.link.firstDate };
      if(L.opticalRepairs && L.opticalRepairs.length) out.opticalRepairs=L.opticalRepairs;
      if(L.reading) out.reading=L.reading;
      if(Array.isArray(L.hybridPages) && L.hybridPages.length) out.ocrPagesUsed=L.hybridPages.slice();
      if(L.note) out.note=L.note;
      if(L.misdated && L.misdated.length) out.rowsNotRead=L.misdated;
      if(L.coverageFlags && L.coverageFlags.length) out.coverageFlags=L.coverageFlags;
      if(L.filter) out.filter=L.filter;
      if((L.rows||[]).some(function(r){ return r.mixed; })) out.combinedTable=true;
      if(L.status!=='verified' && L.unclaimed && L.unclaimed.length) out.unclaimedLines=L.unclaimed.slice(0,50).map(function(u){ return 'p'+u.page+'|'+u.why+'|'+lgDescOut(u.text, O).replace(/\|/g,'/'); });
      out.rows=rows.map(function(r){ return lgRowStr(r, O); });
      if(L.status!=='verified') out.markdown=fileFallbackMarkdown(f, O.redact);
      return out;
    })
  };
}
function lgIntegrityReport(list){
  list.forEach(function(f){ lgFileLedger(f); });
  var cross=lgCrossFile(list), out=['INTEGRITY & PROVENANCE REPORT', 'Generated '+new Date().toISOString(), '', 'COVERAGE STAMP', lgCoverageStamp(list,cross), ''];
  list.forEach(function(f){
    var L=f._ledger;
    out.push('== '+f.name+'  ['+L.cls+(L.layout?' / '+L.layout:'')+']  status: '+String(L.status).toUpperCase());
    if(L.period) out.push('   period '+L.period.start+' .. '+L.period.end+(L.account?'   account ...'+L.account.slice(-4):''));
    out.push('   rows parsed: '+(L.rows||[]).length);
    if(L.note) out.push('   note: '+L.note);
    (L.checks||[]).forEach(function(c){ out.push('   ['+c.result.toUpperCase()+'] '+c.check+(c.section?' ('+c.section+')':'')+': '+c.detail); });
    if(L.headerBalances && Object.keys(L.headerBalances).length) out.push('   header balances (bound by position): '+Object.keys(L.headerBalances).map(function(k){return k+' '+lgFmt(L.headerBalances[k]);}).join(', '));
    var P=L.provenance;
    if(P){ out.push('   provenance: '+P.producerClass+' | producer "'+(P.producer||'')+'"'+(P.creator?' | creator "'+P.creator.slice(0,60)+'"':'')+' | text-layer pages '+P.textLayerPages+'/'+P.pages+(P.encrypted?' | encrypted':''));
      P.flags.forEach(function(x){ out.push('   ⚠ '+x); }); (P.notes||[]).forEach(function(x){ out.push('   note: '+x); }); }
    (L.coverageFlags||[]).forEach(function(x){ out.push('   ⚠ coverage: '+x); });
    if(L.unclaimed && L.unclaimed.length){ out.push('   lines with a date and an amount not read as rows: '+L.unclaimed.length+(L.unclaimed.length>40?' (first 40)':''));
      L.unclaimed.slice(0,40).forEach(function(u){ out.push('     p'+u.page+'  '+lgDescOut(u.text)+'   <- '+u.why); }); }
    if(L.reviewPages&&L.reviewPages.length) out.push('   review page(s): '+L.reviewPages.join(', '));
    out.push('');
  });
  out.push('== CROSS-FILE');
  cross.forEach(function(c){ out.push('   ['+c.result.toUpperCase()+'] '+c.check+': '+(c.files?c.files.join(' -> ')+': ':'')+c.detail); });
  if(!cross.length) out.push('   (needs two or more parsed files)');
  return out.join('\n')+'\n'+lgComputedReport(lgComputed(list));
}

/* ============ COMPUTED: FIGURES THAT NEED NO JUDGEMENT ============ */
// Everything in this block is arithmetic on the ledger rows. Nothing here reads a descriptor:
// counterparty names, fee types, transfers and funding are labels the LLM step applies to the
// rows downstream. This block exists so the model never has to add up hundreds of rows by
// hand, which is where models make arithmetic errors.
//
// Conventions (fixed on purpose -- change them here, never ad hoc):
//  * Months are calendar months, not statement periods. Statement-period figures (the bank's
//    printed average balance, checked against the day-end series, and its printed fee
//    itemization, passed through) are listed per statement in `statements`.
//  * ADB = average over calendar days of the end-of-day balance, carrying the last known
//    balance across days with no posting (weekends, holidays, quiet days). That is the
//    time-weighted cash position. Days before the first known balance are excluded.
//  * Business days = Mon-Fri minus Federal Reserve holidays. A holiday on Sunday is
//    observed Monday; a holiday on Saturday is NOT moved (the Fed does not close Friday).
//  * A day-end balance is "printed" when the bank printed it (statement daily ending
//    balance, or the last running balance of that day on a printout). On a VERIFIED file
//    a day with no posted rows keeps the prior balance exactly (reconciliation proves no
//    row is missing), so it counts as "known" too. Anything else is unknown.

function lgFedHolidays(y){
  function nth(month,dow,n){ var d=new Date(Date.UTC(y,month,1)); var add=(dow-d.getUTCDay()+7)%7; return new Date(Date.UTC(y,month,1+add+7*(n-1))); }
  function last(month,dow){ var d=new Date(Date.UTC(y,month+1,0)); var sub=(d.getUTCDay()-dow+7)%7; return new Date(Date.UTC(y,month,d.getUTCDate()-sub)); }
  function fixed(month,day){ var d=new Date(Date.UTC(y,month,day)); if(d.getUTCDay()===0) d=new Date(Date.UTC(y,month,day+1)); return d; }
  var list=[fixed(0,1), nth(0,1,3), nth(1,1,3), last(4,1), fixed(5,19), fixed(6,4), nth(8,1,1), nth(9,1,2), fixed(10,11), nth(10,4,4), fixed(11,25)];
  var out={}; list.forEach(function(d){ if(d.getUTCDay()!==6) out[d.toISOString().slice(0,10)]=1; }); return out;
}
var LG_HOL_CACHE={};
function lgIsBizDay(iso){
  var d=new Date(iso+'T00:00:00Z'), w=d.getUTCDay(); if(w===0||w===6) return false;
  var y=d.getUTCFullYear(); if(!LG_HOL_CACHE[y]) LG_HOL_CACHE[y]=lgFedHolidays(y);
  return !LG_HOL_CACHE[y][iso];
}
// Every day from a to b. Not real days: none. Spans over ~10 years keep the last 3660 days (a misread year must not hang the page).
var LG_DAYS_MAX=3660;
function lgDays(a,b){ if(!lgIsoOk(a) || !lgIsoOk(b)) return [];
  if((Date.parse(b)-Date.parse(a))/864e5>LG_DAYS_MAX) a=lgAddDays(b,-LG_DAYS_MAX);
  var out=[]; for(var d=a; d<=b; d=lgAddDays(d,1)) out.push(d); return out; }
function lgMonthOf(iso){ return iso.slice(0,7); }

function lgComputed(list){
  lgLinkUnnumbered(list);
  var byAcct={};
  list.forEach(function(f){ var L=f._ledger; if(!L||L.cls==='unparsed') return; var a=lgAcct4(L); (byAcct[a]=byAcct[a]||[]).push(f); });
  return Object.keys(byAcct).map(function(acct){ return lgComputedAccount(acct, byAcct[acct]); });
}

function lgComputedAccount(acct, files){
  var notes=[];
  if(/^unknown:/.test(acct)) notes.push('no account number found in this file, so its figures are not combined with any other file');
  if(/^unresolved:/.test(acct)) notes.push(files[0].name+': '+files[0]._ledger.acctUnresolved+', so its figures are not combined with any other file');
  var st=files.filter(function(f){ return f._ledger.cls==='statement' && f._ledger.period; }).sort(function(a,b){ var x=a._ledger.period.start, y=b._ledger.period.start; return x<y?-1:x>y?1:0; });
  var pr=files.filter(function(f){ return f._ledger.cls==='printout'; });
  // de-duplicate identical statement periods (same statement uploaded twice)
  var seenP={}; st=st.filter(function(f){ var k=f._ledger.period.start+'|'+f._ledger.period.end; if(seenP[k]){ notes.push(f.name+' has the same period as '+seenP[k]+'; ignored as a duplicate'); return false; } seenP[k]=f.name; return true; });

  // ---- rows (statements win on any date they cover) + coverage + balances
  // unverifiedDay: each day a file that is not verified covers, and which files (a month with any is withheld)
  var rows=[], covered={}, printed={}, verifiedDay={}, unverifiedFiles=[], coverKind={}, unverifiedDay={};
  function unver(d, name){ var u=unverifiedDay[d]=unverifiedDay[d]||[]; if(u.indexOf(name)<0) u.push(name); }
  // Statements: one file owns each day too (an interim inside a full month, the same one loaded twice), as in lgOwnRows.
  var OWN=lgOwnership(files, true), ownedBy=function(d, f){ var k=acct+'|'+d; return OWN.ownRec ? OWN.ownRec[k]===f : OWN.own[k]===f.name; };
  st.forEach(function(f){
    var L=f._ledger, ok=L.status==='verified', mine=function(d){ return ownedBy(d, f); };
    var days=lgDays(L.period.start, L.period.end).filter(mine); if(!ok && days.length) unverifiedFiles.push(f.name);
    days.forEach(function(d){ covered[d]=f.name; coverKind[d]='full'; if(ok) verifiedDay[d]=1; else unver(d, f.name); });
    L.rows.forEach(function(r){ if(!(OWN.own[acct+'|'+r.date] && !ownedBy(r.date, f) && lgOwnsRow(L, r))) rows.push({ date:r.date, signed:r.signed, cents:r.cents, section:r.section, desc:r.desc, page:r.page, file:f.name }); });
    Object.keys(L.daily||{}).forEach(function(d){ var own=d>=L.period.start && d<=L.period.end && mine(d); if(own || !printed[d]) printed[d]={ cents:L.daily[d].cents, src:f.name, own:own }; });
  });
  // A day-end a statement prints for a day outside its period ("Jun 30 -$11,547.01" opening United
  // Bank's July "Balance By Date", after fees dated Jun 30 that July lists) is not that day's
  // figure when another statement covers the day: those fees are rows of this period.
  Object.keys(printed).forEach(function(d){ if(!printed[d].own && covered[d]) delete printed[d]; });
  // Printouts: one file owns each date (see lgOwnership). A filtered view (credits only)
  // proves nothing about debits or balances on its days, so those days are never "verified".
  // (and a printout that is not itself verified, a credits-only view included, withholds its months' figures)
  pr.toSorted(function(a,b){ return (a._ledger.filter?1:0)-(b._ledger.filter?1:0); }).forEach(function(f){
    var L=f._ledger, ok=L.status==='verified'||((L.status==='untestable'||L.status==='partial')&&!!L.filter); if(L.status!=='verified') unverifiedFiles.push(f.name);
    var posted=L.rows.filter(function(r){ return r.date && r.date!=='PENDING'; });
    if(!posted.length) return;
    var dates=posted.map(function(r){return r.date;}).sort(), first=dates[0];
    var mine=function(d){ return ownedBy(d, f); };
    lgDays(L.oldestDayComplete?first:lgAddDays(first,1), dates[dates.length-1]).forEach(function(d){ if(mine(d)){ covered[d]=f.name; coverKind[d]=OWN.kind[acct+'|'+d]; if(ok && !L.filter) verifiedDay[d]=1; if(L.status!=='verified') unver(d, f.name); } });
    var de={}; (lgNewestFirst(posted, true)?posted:posted.toReversed()).forEach(function(r){ if(r.balance!=null && !(r.date in de)) de[r.date]=r.balance; });
    // the oldest printed date can be cut mid-day: its rows are incomplete, but its first
    // listed row is still that day's closing balance
    Object.keys(de).forEach(function(d){ if((mine(d)||(d===first && !OWN.own[acct+'|'+d])) && !printed[d]) printed[d]={ cents:de[d], src:f.name }; });
    posted.forEach(function(r){ if(mine(r.date)) rows.push({ date:r.date, signed:r.signed, cents:r.cents, section:r.section, desc:r.desc, page:r.page, file:f.name, type:r.type }); });
    if(!OWN.own[acct+'|'+first]) notes.push(f.name+': oldest date '+first+' may be a partial day; its rows are excluded from inflows, its closing balance is used');
    (L.coverageFlags||[]).forEach(function(x){ notes.push(f.name+': '+x); });
  });
  var cov=Object.keys(covered).sort();
  if(!cov.length) return { account:acct, error:'no dated coverage' };
  var wStart=cov[0], wEnd=cov[cov.length-1];
  // Debit-side facts (series LIVE tests) can only be measured to the last day debits are visible.
  var fullDays=cov.filter(function(d){ return coverKind[d]==='full'||coverKind[d]==='debits'; });
  var wEndDebit=fullDays.length?fullDays[fullDays.length-1]:null;   // null: only credits-only views, so no debit is visible on any day
  if(!wEndDebit) notes.push('no debits visible: every covered day ('+wStart+' .. '+wEnd+') is a credits-only view, so debit LIVE tests, balances and negative days are unknown');
  else if(wEndDebit<wEnd) notes.push('debits visible only through '+wEndDebit+'; '+lgAddDays(wEndDebit,1)+' .. '+wEnd+' is covered by a credits-only view, so debit LIVE tests are measured to '+wEndDebit+', and balances / negative days after it are unknown');
  // gaps inside the window
  var gapDays=lgDays(wStart,wEnd).filter(function(d){ return !covered[d]; });
  if(gapDays.length) notes.push('uncovered days inside window: '+gapDays.length+' ('+gapDays[0]+' .. '+gapDays[gapDays.length-1]+')');

  // ---- day-end series: printed, else carried (exact on verified days with no rows)
  var rowsByDay=Object.groupBy(rows, function(r){ return r.date; });
  var startBal=null; if(st.length && st[0]._ledger.summary && st[0]._ledger.summary.beginning!=null && st[0]._ledger.period.start===wStart) startBal=st[0]._ledger.summary.beginning;
  var dayEnd={}, carry=startBal, status={};
  lgDays(wStart,wEnd).forEach(function(d){
    if(printed[d]){ carry=printed[d].cents; dayEnd[d]=carry; status[d]='printed'; }
    else if(carry!=null && covered[d] && verifiedDay[d] && !rowsByDay[d]){ dayEnd[d]=carry; status[d]='carried'; }
    else if(carry!=null && covered[d] && rowsByDay[d] && verifiedDay[d]){ carry=carry+rowsByDay[d].reduce(function(s,r){return s+r.signed;},0); dayEnd[d]=carry; status[d]='derived'; }
    else { status[d]='unknown'; carry=null; }
  });

  // ---- months
  var months=Object.groupBy(lgDays(wStart,wEnd), function(d){ return lgMonthOf(d); });
  var monthRows=[], streak=0, streakStart=null, longest={ len:0, start:null, end:null };
  Object.keys(months).sort().forEach(function(m){
    var days=months[m], allDays=lgDays(m+'-01', lgAddDays(lgMonthOf(lgAddDays(m+'-28',4))+'-01',-1));
    var cDays=days.filter(function(d){ return covered[d]; });
    var partial=cDays.length<allDays.length;
    var adbDays=cDays.filter(function(d){ return dayEnd[d]!=null; });
    var adbSum=adbDays.reduce(function(s,d){ return s+dayEnd[d]; },0);
    var biz=cDays.filter(lgIsBizDay);
    var known=biz.filter(function(d){ return status[d]==='printed'||status[d]==='carried'||status[d]==='derived'; });
    var printedN=biz.filter(function(d){ return status[d]==='printed'; }).length;
    var neg=biz.filter(function(d){ return dayEnd[d]!=null && dayEnd[d]<0; });
    var monthLongest=0, cont=null;
    biz.forEach(function(d){
      if(dayEnd[d]!=null && dayEnd[d]<0){ if(streak===0){ streakStart=d; } streak++; if(streak>longest.len) longest={ len:streak, start:streakStart, end:d }; if(streak>monthLongest) monthLongest=streak; if(lgMonthOf(streakStart)!==m) cont=lgMonthOf(streakStart); }
      else streak=0;
    });
    var mRows=rows.filter(function(r){ return lgMonthOf(r.date)===m; });
    var cr=mRows.filter(function(r){ return r.signed>0; });
    var kinds=cDays.map(function(d){ return coverKind[d]||'full'; }).filter(function(v,i,a){ return a.indexOf(v)===i; });
    var why=[]; cDays.forEach(function(d){ (unverifiedDay[d]||[]).forEach(function(n){ if(why.indexOf(n)<0) why.push(n); }); });
    monthRows.push({ month:m, partial:partial, coveredDays:cDays.length+'/'+allDays.length, coverage:!kinds.length?'none':kinds.length===1?(kinds[0]==='credits'?'credits-only':kinds[0]):'mixed ('+kinds.join('+')+')',
      adb:adbDays.length?Math.round(adbSum/adbDays.length):null, adbDays:adbDays.length,
      businessDaysVisible:biz.length, balanceKnownPct:biz.length?Math.round(1000*known.length/biz.length)/10:null, printedBalanceDays:printedN,
      businessDaysNegative:neg.length, longestNegativeStreak:monthLongest, streakContinuesFrom:cont,
      grossInflows:cr.reduce(function(s,r){return s+r.cents;},0), depositCount:cr.length,
      grossOutflows:mRows.filter(function(r){return r.signed<0;}).reduce(function(s,r){return s+r.cents;},0) });
    // fail closed: a month a non-verified file covers keeps its day counts, but its four headline
    // figures are withheld (null), never estimated
    var mr=monthRows[monthRows.length-1]; mr.verified=!why.length;
    if(why.length){ mr.adb=null; mr.grossInflows=null; mr.depositCount=null; mr.grossOutflows=null; mr.withheldBecause=why.sort(); }
  });

  // ---- thinnest five (real closing balances only: printed or derived, never carried)
  var thin=Object.keys(dayEnd).filter(function(d){ return status[d]==='printed'||status[d]==='derived'; })
    .map(function(d){ return { date:d, balance:dayEnd[d], basis:status[d] }; })
    .sort(function(a,b){ return a.balance-b.balance || (a.date<b.date?-1:1); }).slice(0,5);
  thin.forEach(function(t){ if(unverifiedDay[t.date]) t.verified=false; });
  if(longest.len && lgDays(longest.start, longest.end).some(function(d){ return unverifiedDay[d]; })) longest.verified=false;

  // ---- debits posted on negative day-end days (raw descriptor; the LLM step labels them)
  var negDebits=rows.filter(function(r){ return r.signed<0 && dayEnd[r.date]!=null && dayEnd[r.date]<0; })
    .map(function(r){ var o={ date:r.date, amount:-r.cents, dayEnd:dayEnd[r.date], desc:r.desc, page:r.page, file:r.file }; if(unverifiedDay[r.date]) o.verified=false; return o; });

  // ---- statement periods: the bank's printed average balance vs this series over the same days.
  // The printed NSF / returned-item fee itemization is passed through as printed: tying it to
  // rows needs the rows labelled as fees, which the LLM step does.
  var checks=[];
  var statements=st.map(function(f){
    var L=f._ledger, days=lgDays(L.period.start, L.period.end), known=days.filter(function(d){ return dayEnd[d]!=null; });
    var comp=known.length===days.length?Math.round(known.reduce(function(s,d){ return s+dayEnd[d]; },0)/days.length):null;
    var P=L.printed||{}, o={ file:f.name, period:L.period.start+'..'+L.period.end, days:days.length, computedAvgBalance:comp, printedAvgBalance:P.avgBalance==null?null:P.avgBalance };
    if(P.feePeriod!=null){ o.printedNsfFees=P.feePeriod; o.printedNsfFeesYtd=P.feeYtd; }
    return o;
  });
  statements.forEach(function(o){
    if(o.printedAvgBalance!=null && o.computedAvgBalance!=null){
      var diff=o.computedAvgBalance-o.printedAvgBalance, tol=Math.max(2500, Math.round(Math.abs(o.printedAvgBalance)*0.05));
      o.avgBalanceGapPct=o.printedAvgBalance?Math.round(1000*diff/Math.abs(o.printedAvgBalance))/10:null;
      checks.push({ check:'printed average balance = average of the statement\'s daily balances (statement period)', month:o.period, result:Math.abs(diff)<=tol?'pass':'break',
        detail:'printed '+lgFmt(o.printedAvgBalance)+' vs '+lgFmt(o.computedAvgBalance)+' from the day-end balances over '+o.days+' days'+(Math.abs(diff)<=tol?'':' (gap '+lgFmt(diff)+'; a bank average that its own daily balances do not reproduce is a document-integrity question)') });
    }
  });

  // ---- self-checks against the bank's own totals
  st.forEach(function(f){
    var L=f._ledger, S=L.summary, ck=S&&S.sections?LG_CREDIT_KEYS.filter(function(k){ return S.sections[k]; }):[]; if(!ck.length) return;
    var depTotal=ck.reduce(function(a,k){ return a+S.sections[k].total; },0);
    var rm=L.rows.map(function(r){ return lgMonthOf(r.date); }).filter(function(v,i,a){ return a.indexOf(v)===i; });
    if(rm.length!==1) return;
    var ms=monthRows.filter(function(mr){ return mr.month===rm[0]; })[0];
    if(!ms || ms.grossInflows==null) return;   // (a withheld month has no figure to check)
    var onlyThis=rows.filter(function(r){ return lgMonthOf(r.date)===ms.month && r.signed>0; }).every(function(r){ return r.file===f.name; });
    if(!onlyThis) return;
    checks.push({ check:'month gross inflows = statement deposits total', month:ms.month, result:ms.grossInflows===depTotal?'pass':'break', detail:lgFmt(ms.grossInflows)+' vs '+lgFmt(depTotal) });
  });
  var lastStmt=st[st.length-1];
  if(lastStmt && lastStmt._ledger.summary && lastStmt._ledger.summary.ending!=null && dayEnd[lastStmt._ledger.period.end]!=null)
    checks.push({ check:'series closing balance = last statement ending balance', result:dayEnd[lastStmt._ledger.period.end]===lastStmt._ledger.summary.ending?'pass':'break', detail:lgFmt(dayEnd[lastStmt._ledger.period.end])+' vs '+lgFmt(lastStmt._ledger.summary.ending) });

  return { account:acct, window:{ start:wStart, end:wEnd, debitsVisibleThrough:wEndDebit, calendarDays:lgDays(wStart,wEnd).length, businessDays:lgDays(wStart,wEnd).filter(lgIsBizDay).length },
    basedOnUnverified:unverifiedFiles, notes:notes, checks:checks,
    months:monthRows, statements:statements, longestNegativeStreakOverall:longest, thinnestFive:thin, debitsOnNegativeDays:negDebits };
}

// Descriptors go out the same way as ledger rows (redaction / compact options applied).
function lgComputedOut(C, O){ return C.map(function(A){ if(A.error) return A;
  var o=lgComputedOutRaw(A); o.debitsOnNegativeDays=o.debitsOnNegativeDays.map(function(d){ d.desc=lgDescOut(d.desc, O).slice(0,110); return d; }); return o; }); }
// money fields -> dollars; everything else unchanged
function lgComputedOutRaw(C){
  var M=['adb','grossInflows','grossOutflows','computedAvgBalance','printedAvgBalance','printedNsfFees','printedNsfFeesYtd','amount','balance','dayEnd'];
  function walk(o){ if(Array.isArray(o)) return o.map(walk); if(o&&typeof o==='object'){ var r={}; Object.keys(o).forEach(function(k){ r[k]=(M.indexOf(k)>=0 && typeof o[k]==='number')?lgMoney(o[k]):walk(o[k]); }); return r; } return o; }
  return walk(C);
}
function lgComputedReport(C){
  var out=['', 'COMPUTED FIGURES (arithmetic only; counterparty, fee and funding labels are applied downstream)'];
  C.forEach(function(A){
    if(A.error){ out.push('  account '+lgAcctLabel(A.account)+': '+A.error); return; }
    out.push('== account '+lgAcctLabel(A.account)+'   window '+A.window.start+' .. '+A.window.end+' ('+A.window.businessDays+' business days)'+(A.basedOnUnverified.length?'   ⚠ includes unverified: '+A.basedOnUnverified.join(', '):''));
    A.notes.forEach(function(n){ out.push('   note: '+n); });
    A.checks.forEach(function(c){ out.push('   ['+c.result.toUpperCase()+'] '+c.check+(c.month?' ('+c.month+')':'')+': '+c.detail); });
    var wh=A.months.filter(function(m){ return m.verified===false; });
    if(wh.length) out.push('   ⚠ months withheld (unverified source): '+wh.map(function(m){ return m.month+' ('+(m.withheldBecause||[]).join(', ')+')'; }).join('; '));
    // a withheld figure prints "withheld", never $0.00 or n/a
    function cell(m, v, s){ return m.verified===false && v==null ? 'withheld' : s; }
    out.push('   Month    | ADB (cal.mo) | BizDays | Known% | Neg | Streak | Gross in      | Deposits | Gross out');
    A.months.forEach(function(m){ out.push('   '+m.month+(m.partial?'*':' ')+'| '+(cell(m, m.adb, lgFmt(m.adb))+'            ').slice(0,12)+' | '+(m.businessDaysVisible+'     ').slice(0,7)+' | '+((m.balanceKnownPct==null?'n/a':m.balanceKnownPct+'%')+'     ').slice(0,6)+' | '+(m.businessDaysNegative+'   ').slice(0,3)+' | '+(m.longestNegativeStreak+(m.streakContinuesFrom?' (from '+m.streakContinuesFrom+')':'')+'      ').slice(0,6)+' | '+(cell(m, m.grossInflows, lgFmt(m.grossInflows))+'             ').slice(0,13)+' | '+(cell(m, m.depositCount, String(m.depositCount))+'        ').slice(0,8)+' | '+cell(m, m.grossOutflows, lgFmt(m.grossOutflows))); });
    out.push('   (* partial month; ADB here is over calendar days -- the statement-period figure is below)');
    (A.statements||[]).forEach(function(o){ out.push('   Statement '+o.period+': avg balance printed '+lgFmt(o.printedAvgBalance)+' / computed '+lgFmt(o.computedAvgBalance)+(o.avgBalanceGapPct!=null?' ('+o.avgBalanceGapPct+'%)':'')+(o.printedNsfFees!=null?'; NSF/returned fees printed '+lgFmt(o.printedNsfFees)+(o.printedNsfFeesYtd!=null?' (YTD '+lgFmt(o.printedNsfFeesYtd)+')':''):'')); });
    out.push('   Thinnest five: '+A.thinnestFive.map(function(t){ return t.date+' '+lgFmt(t.balance); }).join('; '));
    out.push('   Debits on negative days: '+(A.debitsOnNegativeDays.length||'none'));
  });
  return out.join('\n');
}

/* ---------- what a file needs (OCR state) ---------- */
// How much of a file's text layer reads as symbols (a broken font map), out of n pages:
// 'whole' (the file-level test failed), 'most' (half the pages or more), 'some', or 'none'.
// The ledger refuses to read 'whole' and 'most'; the file list offers OCR for any of them.
function brokenTextLevel(f, n){
  if(f.suspectText) return 'whole';
  var k=(f.suspectPages||[]).length;
  return !k ? 'none' : k*2>=n ? 'most' : 'some';
}
// One decision for the file list, the status dot, the output pane and the auto-OCR queue.
//   state:  reading | read-error | ocring | queued | ocr-done | ocr-failed | damaged | image |
//           scanned | image-pages-verified | scanned-pages | broken-text | broken-pages | readable
//   button: the OCR button label for that state, or null when OCR is not offered
//   dot:    busy | err | warn | ok, read from the state (red: nothing usable until OCR runs;
//           amber: part of the file is unread; green: readable as it stands)
//   autoOcr: the batch queue sends this file to OCR on its own (nothing readable without OCR)
//   brokenBanner: the output pane shows the raw text under a "text layer broken" warning
// The ledger is read only for a partly scanned or partly unreadable file, the two states
// where a reconciling text layer means OCR is not needed.
var OCR_NEED_DOT={ reading:'busy', 'read-error':'err', ocring:'busy', queued:'busy', 'ocr-done':'ok', 'ocr-failed':'err',
  damaged:'err', image:'err', scanned:'err', 'image-pages-verified':'ok', 'scanned-pages':'warn',
  'broken-text':'err', 'broken-pages':'warn', unreconciled:'warn', readable:'ok' };
var OCR_NEED_AUTO={ damaged:1, image:1, scanned:1, 'broken-text':1 };
function fileOcrNeed(f){
  var verified=function(){ return lgFileLedger(f).status==='verified'; };
  var allScanned=f.scanned>0 && f.scanned===f.pages.length;
  var broken=brokenTextLevel(f, (f.pages||[]).length);
  var state, button=null;
  if(f.status==='busy') state='reading';
  else if(f.error) state='read-error';
  else if(f.ocrStatus==='ocring') state='ocring';
  else if(f.ocrStatus==='queued') state='queued';
  else if(f.ocrMarkdown) state='ocr-done';
  else if(f.ocrStatus && f.ocrStatus.indexOf('error')===0){ state='ocr-failed'; button='Retry OCR'; }
  else if(f.pdfOpenFailed){ state='damaged'; button='Run OCR'; }
  else if(f.type==='image'){ state='image'; button='Run OCR'; }
  else if(allScanned){ state='scanned'; button='Run OCR'; }
  else if(f.scanned>0 && verified()) state='image-pages-verified';
  else if(f.scanned>0){ state='scanned-pages'; button='OCR full doc'; }
  else if(broken==='whole'){ state='broken-text'; button='Run OCR'; }
  else if(broken!=='none' && !verified()){ state='broken-pages'; button='OCR full doc'; }
  else if(lgTextUnreconciled(f)){ state='unreconciled'; button='Try OCR'; }
  else state='readable';
  return { state:state, button:button, dot:OCR_NEED_DOT[state],
    autoOcr: !f.removed && f.status==='done' && !!OCR_NEED_AUTO[state],
    // a text layer that reads but does not reconcile: Mac OCR (free, local) re-reads it on its
    // own when auto-OCR is on and the server answers; a paid provider waits for Try OCR
    fallbackOcr: !f.removed && f.status==='done' && (state==='unreconciled' || state==='scanned-pages' || state==='broken-pages'),
    brokenBanner: broken==='whole' && !f.ocrMarkdown && !f.ocrStatus };
}

/* ---------- OCR: retry policy and the cloud reader ---------- */
// Retried with backoff: rate limits and transient server errors, including Anthropic's
// 529 overloaded_error (a capacity blip, not a fault in the request). Everything else
// (400 bad request, 401/403 key, 402 billing/credits, 404 model, 413 too large) is
// rejected before generation starts and only a config or billing change fixes it, so it
// fails fast. A 429 that survives the whole retry budget is reported, since it then
// indicates a sustained cap rather than a momentary burst.
var RETRY_STATUSES=[429,500,502,503,504,529];
var RETRY_MAX=2;   // retries after the first try: 3 attempts per request (per page for Mac OCR)
var INLINE_PDF_MAX=25*1024*1024;   // whole-PDF uploads (Claude, OpenRouter)
function shouldRetry(status, attempt){ return RETRY_STATUSES.indexOf(status)>=0 && attempt<RETRY_MAX; }
function stripFences(s){ return String(s||'').trim().replace(/^```(?:markdown|md)?\s*\n?/i,'').replace(/\n?```\s*$/i,'').trim(); }
// Sends one request through call() and retries it on RETRY_STATUSES, waiting 2 s, then 4 s.
// Resolves to the last response (the caller checks for a cancel, so an upload that went
// through is still released), or to ocrCancelled() when a cancel comes during the backoff.
// hooks: { cancelled(), wait(ms), log(text)? }
// retryNetwork: also retry a dropped connection (fetch rejects with a TypeError, "Failed to
// fetch"). Only Mac OCR passes it: its requests are free and safe to repeat. A cloud call that
// dropped may already have been billed, so it fails at once.
function ocrRetry(call, hooks, label, retryNetwork){
  function go(attempt){
    function again(why){
      if(hooks.cancelled()) return ocrCancelled();
      var delay=2000*(attempt+1);
      if(hooks.log) hooks.log('['+label+'] '+why+' — retrying in '+(delay/1000)+'s (attempt '+(attempt+2)+' of '+(RETRY_MAX+1)+')');
      return hooks.wait(delay).then(function(){ return hooks.cancelled() ? ocrCancelled() : go(attempt+1); });
    }
    return call().then(function(r){
      if(r.ok || !shouldRetry(r.status, attempt)) return r;
      return again('HTTP '+r.status);
    }, function(err){
      if(!retryNetwork || attempt>=RETRY_MAX || !err || err.name!=='TypeError') throw err;
      return again('connection dropped ('+err.message+')');
    });
  }
  return go(0);
}
// A dropped File only points at the file on disk. When it is moved, renamed or re-saved before
// Mac OCR uploads it, Chrome refuses the upload ("Failed to fetch") on every try. addFiles reads
// each file into memory at once with this, and the copy is read and uploaded instead.
function memoryCopy(file){
  if(file.size>MAX_FILE_BYTES) return Promise.reject(new Error('file too large ('+(file.size/1048576).toFixed(1)+' MB, limit '+MAX_FILE_BYTES/1048576+' MB)'));
  return file.arrayBuffer().then(function(buf){ return new File([buf], file.name, { type:file.type, lastModified:file.lastModified }); });
}
// Reads a whole file in one streamed request to a cloud model (Claude, OpenRouter) through a port.
//   port.label; port.check(f, isImg): a failure result for a bad setting, or null
//   port.encode(f, isImg): base64 of the file; port.send(f, b64, isImg): the response
//   port.read(response, f): { text, reason, usage, truncated }
//   port.fail(response): the failure result; port.emptyHelp(reason): diagnostic for empty output
//   hooks: { cancelled(), wait(ms), now(), log(text)? }
// Resolves to { ok:true, text, secs, usage, truncated, reason } or a failure.
function cloudOcrRead(f, port, hooks){
  var isImg=f.type==='image';
  if(!isImg && f.size>INLINE_PDF_MAX) return Promise.resolve({ ok:false, message:'file too large for inline OCR ('+(f.size/1048576).toFixed(1)+' MB, limit ~25MB)' });
  var bad=port.check(f, isImg); if(bad) return Promise.resolve(bad);
  var t0=hooks.now();
  return Promise.resolve(port.encode(f, isImg)).then(function(b64){
    if(hooks.cancelled()) return ocrCancelled();
    return ocrRetry(function(){ return port.send(f, b64, isImg); }, hooks, port.label).then(function(response){
      if(response.cancelled || hooks.cancelled()) return ocrCancelled();
      if(!response.ok) return port.fail(response);
      return port.read(response, f).then(function(r){
        var text=stripFences(r.text), secs=((hooks.now()-t0)/1000).toFixed(1);
        if(!text) return { ok:false, message:'empty output ('+(r.reason||'no reason')+')', fullDiagnostic:port.emptyHelp(r.reason||'none') };
        return { ok:true, text:text, secs:secs, usage:r.usage||null, truncated:!!r.truncated, reason:r.reason||null };
      });
    });
  });
}

/* ---------- Mac OCR: page plan and reading ---------- */
function ocrCancelled(){ return { ok:false, cancelled:true, message:'cancelled' }; }
// A page whose own text layer is readable keeps it; only image pages are recognized.
// A file whose whole text layer scored as broken (unmapped digits or letters -- one font fault
// throughout) is read entirely: a short page can pass the per-page test, which needs a whole
// file's worth of words to see those faults.
function textLayerReadable(f, idx){
  if(f.suspectText) return false;
  var p=f.pages && f.pages[idx];
  if(!p || !p.hasText || !p.lines || !p.lines.length) return false;
  var raw=p.lines.map(function(l){ return l.text||''; }).join(' ');
  var leg=legibilityScore(raw);
  return !leg.insufficient && leg.score>=LEGIBILITY_THRESHOLD && raw.replace(/\s+/g,' ').trim().length>=180;
}
// Which pages keep their text layer (true) and which go to Vision (false).
// A scanner's PDF carries the scanner's own OCR as its text layer (First Community Bank's Canon
// scan: "7/0t/26", "L,7 02.90"), readable or not page by page, so every page is read again;
// lgBuild still keeps the text layer's reading if that one reconciles.
// A text layer that reads on every page but does not reconcile (lgTextUnreconciled) is read
// again in full: its words read fine and its figures do not add up, so Vision reads them anew.
function macOcrPlan(f){
  var scannerText=!!(f.prov && lgProducerClass(f.prov.producer, f.prov.creator)==='scanner / scan app');
  var keep=(f.pages||[]).map(function(p, i){ return !scannerText && textLayerReadable(f, i); });
  if(keep.length && keep.every(Boolean) && lgTextUnreconciled(f)) return keep.map(function(){ return false; });
  return keep;
}
// The pages to read again at a higher dpi (0-based, recognized pages only, at most 4), for a reading
// L of `total` pages that still breaks, in this order: its review pages; the pages of its daily
// and running-balance breaks; the pages holding rows of a broken section or direction; page 1
// (the summary) for a broken roll-forward. A reading with no rows of 4 pages or fewer: all of them.
function lgSharpenTargets(L, total, keep){
  var out=[];
  function add(p){ var i=(p|0)-1; if(i>=0 && i<total && !(keep && keep[i]) && out.indexOf(i)<0) out.push(i); }
  if(!L) return out;
  if(L.status==='unparsed' || !Array.isArray(L.rows) || !L.rows.length){ if(L.status==='unparsed' && total<=4) for(var u=1;u<=total;u++) add(u); return out.slice(0, 4); }
  if(L.status!=='breaks') return out;
  var checks=L.checks||[], S=L.summary||{};
  (L.reviewPages||[]).forEach(add);
  checks.forEach(function(c){ if(c.result==='break' && Array.isArray(c.breaks)) c.breaks.forEach(function(b){ add(b.page); }); });
  var chainRows=L.cls==='statement' ? L.rows.filter(function(r){ return r.mixed; }) : L.rows.filter(function(r){ return r.date!=='PENDING'; });
  if(chainRows.some(function(r){ return r.balance!=null; }))
    lgBalanceChain(chainRows, L.cls==='statement' ? S.beginning : null, lgNewestFirst(chainRows, L.cls!=='statement')).breaks.forEach(function(b){ add(b.page); });
  checks.forEach(function(c){ if(c.result!=='break' || !c.section) return;
    L.rows.forEach(function(r){ if(c.dir ? r.kind===c.dir : r.section===c.section) add(r.page); }); });
  if(checks.some(function(c){ return c.result==='break' && /^beginning \+ credits - debits = ending$/.test(c.check); })) add(1);
  return out.slice(0, 4);
}
/* ---------- a second, larger reading of a scan ---------- */
// Used when a statement read by Mac OCR does not add up. The pages are read again from larger images, and each
// line whose date or figures came out differently is a candidate. A candidate line is kept only when the
// statement then adds up in full, so the bank's own totals choose between the readings, never their size:
// read whole, the larger images lose lines the first reading had.
function lgLineText(l){ return (l.items||[]).map(function(i){ return i.s; }).join(' ').trim(); }
var LG_LINE_MON='(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
function lgLineDateRe(){ return new RegExp('\\b(20\\d\\d)-(\\d{1,2})-(\\d{1,2})\\b|\\b(\\d{1,2})[\\/-](\\d{1,2})(?:[\\/-](\\d{4}|\\d{2}))?\\b|\\b'+LG_LINE_MON+'\\.? ?(\\d{1,2})(?:,? ?(20\\d\\d))?\\b|\\b(\\d{1,2})[ -]?'+LG_LINE_MON+'\\b(?:[ ,-]{1,2}(20\\d\\d)\\b)?', 'gi'); }
// The dates on a line, in order and in any form a row may have (01/07, 2026-01-07, Jan 7, 7 Jan) -> [{ md:'1/7', y }]
function lgLineDates(l){ var out=[], re=lgLineDateRe(), t=lgLineText(l), m;
  while((m=re.exec(t))){ var mo=+(m[2]||m[4]||LG_MONTHS[(m[7]||m[11]||'').toLowerCase()]), dy=+(m[3]||m[5]||m[8]||m[10]), y=m[1]||m[6]||m[9]||m[12]||'';
    if(mo>=1 && mo<=12 && dy>=1 && dy<=31) out.push({ md:mo+'/'+dy, y:y.slice(-2) }); }
  return out; }
function lgLineFigures(l){ return (lgLineText(l).match(/\d[\d,]*\.\d\d/g)||[]).map(function(t){ return t.replace(/,/g,''); }).concat(lgLineDates(l).map(function(d){ return d.md; })).sort().join(' '); }
// What a line says of whose item it is, without its dates, its figures and general words: the names (a lender, a
// shop) and the numbers (a check's, a reference)
function lgLineItem(l){ var t=lgLineText(l).replace(/\$?\d[\d,]*\.\d\d/g,' ').replace(lgLineDateRe(),' ');
  return { names:lgItemWords({ desc:t }).w, ids:(t.match(/\d{2,}/g)||[]).map(function(n){ return n.replace(/^0+/,''); }).filter(Boolean) }; }
// Whether two readings can be of one item: neither names another, and the numbers of one are all in the other's
function lgItemsAgree(A, B){ var few=A.ids.length<=B.ids.length?A.ids:B.ids, more=few===A.ids?B.ids:A.ids;
  return lgNamesAgree(A.names, B.names) && few.every(function(n){ return more.indexOf(n)>=0; }); }
// Whether two readings of one line can name the same item: each word of the shorter is in the longer, but for a
// letter in four misread. Words that name nothing fit any.
function lgNamesAgree(A, B){
  function near(x, y){ if(x.indexOf(y)===0 || y.indexOf(x)===0) return true;
    var most=Math.floor(Math.min(x.length, y.length)/4), row=[], i, j; if(Math.abs(x.length-y.length)>most) return false;
    for(j=0;j<=y.length;j++) row[j]=j;
    for(i=1;i<=x.length;i++){ var diag=row[0]; row[0]=i; for(j=1;j<=y.length;j++){ var up=row[j]; row[j]=Math.min(up+1, row[j-1]+1, diag+(x[i-1]===y[j-1]?0:1)); diag=up; } }
    return row[y.length]<=most; }
  var few=A.length<=B.length?A:B, more=few===A?B:A;
  return !few.length || few.every(function(x){ return more.some(function(y){ return near(x, y); }); }) || (A.join('').length>5 && near(A.join(''), B.join('')));
}
// -> [{ page, at, line, votes, unsure }]: at is the line replaced, or -1 for a line the first reading does not have;
// unsure: the readings name different items there, and the totals cannot tell which one it was
// (closer than this, in points, two lines are one line of the page)
var LG_LINE_APART=6;
// Whether two candidates are readings of one printed line: only one of them can be taken
function lgSameLine(a, b){ return a.page===b.page && a.at===b.at && (a.at>=0 || Math.abs(a.line.y-b.line.y)<LG_LINE_APART); }
function lgLargerLines(base, larger){
  var out=[];
  larger.forEach(function(pages){ pages.forEach(function(hp, pi){ var bl=base[pi] && base[pi].lines; if(!hp || !bl) return;
    (hp.lines||[]).forEach(function(hl){ var sig=lgLineFigures(hl); if(!sig) return;
      var at=-1, best=LG_LINE_APART; bl.forEach(function(l,i){ var d=Math.abs(l.y-hl.y); if(d<best){ best=d; at=i; } });
      if(at>=0 && bl[at].items.map(function(i){ return i.s; }).join(' ')===hl.items.map(function(i){ return i.s; }).join(' ')) return;
      if(at<0 && !/\.\d\d/.test(sig)) return;
      // (a figure lost in the code or the noise of the first reading leaves the same digits: compared as text there)
      if(at>=0 && lgLineFigures(bl[at])===sig && !/[A-Za-z]\S*\d\.\d\d|\d\.\d\d\S*[A-Za-z]/.test(bl[at].items.map(function(i){ return i.s; }).join(' '))) return;
      var c=out.filter(function(o){ return o.page===pi && o.at===at && o.sig===sig && (at>=0 || Math.abs(o.y-hl.y)<LG_LINE_APART); })[0]; if(!c) out.push(c={ page:pi, at:at, sig:sig, y:hl.y, read:[] });
      c.read.push({ line:Object.assign({}, hl, { larger:true }), item:lgLineItem(hl) }); }); }); });
  out.forEach(function(c){ var was=c.at>=0 ? lgLineItem(base[c.page].lines[c.at]) : { names:[], ids:[] }, size=function(r){ return r.item.names.length+r.item.ids.length; };
    // (where the first reading names the item, only a reading that agrees with it will do)
    var fit=c.read.filter(function(r){ return lgItemsAgree(was, r.item); }), use=(fit.length?fit:c.read).slice().sort(function(a,b){ return size(b)-size(a); });
    c.unsure=!fit.length || use.some(function(a,i){ return use.slice(i+1).some(function(b){ return !lgItemsAgree(a.item, b.item); }); });
    c.line=use[0].line; c.votes=c.read.length; delete c.read; delete c.sig; delete c.y; });
  return out.sort(function(a,b){ return b.votes-a.votes; });
}
function lgWithLines(base, picks){
  var out=base.slice(), by={}; picks.forEach(function(c){ (by[c.page]=by[c.page]||[]).push(c); });
  Object.keys(by).forEach(function(pi){ var lines=base[pi].lines.slice(), add=[];
    by[pi].forEach(function(c){ if(c.at>=0) lines[c.at]=c.line; else add.push(c.line); });
    add.forEach(function(l){ var i=0; while(i<lines.length && lines[i].y>=l.y) i++; lines.splice(i, 0, l); });   // (top of the page first: y falls)
    out[pi]=Object.assign({}, base[pi], { lines:lines }); });
  out.prov=base.prov; return out;
}
// How far a ledger is from adding up, in cents.
function lgGap(L){
  if(!L || L.status==='verified') return 0;
  return (L.checks||[]).reduce(function(a,c){ if(c.result!=='break') return a;
    if(Array.isArray(c.breaks) && c.breaks.length) return a+c.breaks.reduce(function(b,x){ return b+Math.abs(x.diff||0); },0);
    var d=String(c.detail||''), m=d.match(/diff (-?\$[\d,.]+\d)/), e=d.match(/= (-?\$[\d,.]+\d) vs (-?\$[\d,.]+\d)$/);
    return a+(m ? Math.abs(lgCents(m[1])) : e ? Math.abs(lgCents(e[1])-lgCents(e[2])) : (c.breakCount||1)*100); }, 0);
}
// The ledgers of a file's pages, split by account as the page does.
function lgReadLedgers(f, pages, md){
  var ps=lgOcrRepair(lgNormPages(pages)), parts=lgSplitAccounts(ps)||lgSplitStatements(ps)||[{ id:'', pages:pages }];
  return parts.map(function(p){ var g=Object.assign({}, f, { ocrPages:p.pages, ocrMarkdown:buildMarkdown(p.pages, md).trim(), children:undefined }); return { id:p.id, L:lgBuild(g) }; });
}
// Whether L, which verifies with lines of the larger readings, is proven by something those lines did not change:
// a printed control (balance, total, daily balance) taken from them proves nothing about the rows it is held to.
function lgProofStands(L0, L){
  var A=(L0&&L0.summary)||{}, B=L.summary||{}, ck=L.checks||[];
  function ok(re){ var c=ck.filter(function(k){ return re.test(k.check); }); return c.some(function(k){ return k.result==='pass'; }) && !c.some(function(k){ return k.result==='break'; }); }
  function tot(S){ return JSON.stringify([Object.keys(S.sections||{}).sort().map(function(k){ return [k, S.sections[k].total, S.sections[k].count]; }), ['credit','debit'].map(function(d){ var a=(S.aggregate||{})[d]; return a?[a.total, a.count]:null; }), S.serviceCharge, S.interestPaid]); }
  function daily(X){ var d=(X&&X.daily)||{}; return JSON.stringify(Object.keys(d).sort().map(function(k){ return [k, d[k].cents]; })); }
  // (the balances printed on the first and last rows: a chain between them tests every row)
  function ends(X){ var b=((X&&X.rows)||[]).filter(function(r){ return r.balance!=null; }); return b.length?[b[0].balance, b[b.length-1].balance].join():''; }
  var beg=A.beginning===B.beginning, end=A.ending===B.ending, t=tot(A)===tot(B), d=daily(L0)===daily(L), e=ends(L0)===ends(L);
  if(beg && end && t && d && e) return true;
  if(beg && end && B.beginning!=null && B.ending!=null && ok(/^beginning \+ credits/)) return true;
  // (the printed days must reach the last row)
  var lastDay=Object.keys(L.daily||{}).sort().pop(); if(beg && d && lastDay && (L.rows||[]).every(function(r){ return r.date<=lastDay; }) && ok(/^daily roll-forward/)) return true;
  if(beg && e && ends(L) && L.rows.every(function(r){ return r.balance!=null; }) && ok(/^running-balance chain/)) return true;
  // the totals: deposits and withdrawals must each be under one, by direction or section by section. A printed
  // total of the deposits alone says nothing of the withdrawals.
  function under(dir){ if(ck.some(function(k){ return k.dir===dir && k.result==='pass'; })) return true;
    var secs={}; L.rows.forEach(function(r){ if(r.kind===dir) secs[r.section]=1; }); secs=Object.keys(secs);
    return secs.length>0 && secs.every(function(s){ return ck.some(function(k){ return k.check==='section total vs summary' && k.section===s && k.result==='pass'; }); }); }
  return t && ok(/vs summary$/) && under('credit') && under('debit');
}
// The first reading with the larger readings' lines that make another ledger verify, or null. No ledger that
// verified may stop doing so. tick() is awaited between tries (the page stays alive); over(): out of time.
function lgSharpen(f, base, larger, md, tick, over){
  function score(R){ return { all:R, ok:R.filter(function(x){ return x.L.status==='verified'; }).map(function(x){ return x.id; }), gap:R.reduce(function(a,x){ return a+lgGap(x.L); },0), n:R.length }; }
  // The totals say nothing of a row's date: a line that changes one the first reading had needs the daily balances.
  // the dates that differ between two readings of a line: [from, to], in the order they are printed
  function redated(a, b){ var A=lgLineDates(a), B=lgLineDates(b), out=[], left, rest;
    function same(x, y){ return x.md===y.md && (!x.y || !y.y || x.y===y.y); }
    if(A.length===B.length){ A.forEach(function(x,i){ if(!same(x, B[i])) out.push([x.md, B[i].md]); }); return out; }
    rest=B.slice(); left=A.filter(function(x){ for(var i=0;i<rest.length;i++) if(same(x, rest[i])){ rest.splice(i, 1); return false; } return true; });
    left.forEach(function(x){ if(!rest.length) out.push([x.md]); rest.forEach(function(y){ out.push([x.md, y.md]); }); }); return out; }
  // (and by the rows themselves, wherever the date stands on the line: a day that has fewer rows than before)
  function days(L){ var n={}; ((L&&L.rows)||[]).forEach(function(r){ if(r.date) n[r.date]=(n[r.date]||0)+1; }); return n; }
  // the dates that change in ledger x: [from, to], or [from] where no other day gains a row
  function moves(picks, x, x0){ var was=days(x0), now=days(x), out=[], lost=Object.keys(was).filter(function(d){ return (now[d]||0)<was[d]; }), more=Object.keys(now).filter(function(d){ return now[d]>(was[d]||0); });
    lost.forEach(function(d){ if(!more.length) out.push([d]); more.forEach(function(e){ out.push([d, e]); }); });
    picks.forEach(function(c){ if(c.at>=0) redated(base[c.page].lines[c.at], c.line).forEach(function(m){
      var to=m[1] && Object.keys(now).filter(function(d){ return +d.slice(5,7)+'/'+ +d.slice(8)===m[1]; })[0]; out.push(to ? [lgIsoFromMMDD(m[0], { start:to, end:to }), to] : [m[0]]); }); });
    return out; }
  function read(picks){ var s=score(lgReadLedgers(f, lgWithLines(base, picks), md)); s.picks=picks; return s; }
  // Daily balances settle a changed date only when one that was there before stands between the two days: any other
  // holds for both. All of them must hold, up to the last row.
  function dated(L, L0, mv){ var D=L.daily||{}, D0=(L0&&L0.daily)||{}, last=Object.keys(D).sort().pop(), c=(L.checks||[]).filter(function(k){ return /^daily roll-forward/.test(k.check); });
    return c.length>0 && c.every(function(k){ return k.result==='pass'; }) && L.rows.every(function(r){ return r.date<=last; })
      // (two rows that trade days may leave every balance as it was)
      && !mv.some(function(m){ return m[1] && (m[0]===m[1] || mv.some(function(o){ return o[0]===m[1]; })); })
      && mv.every(function(m){ if(!m[1]) return true; var lo=m[0]<m[1]?m[0]:m[1], hi=lo===m[0]?m[1]:m[0]; return Object.keys(D).some(function(k){ return k>=lo && k<hi && D0[k] && D0[k].cents===D[k].cents; }); }); }
  var s0=read([]), cands=lgLargerLines(base, larger).slice(0, 160), picked=[], now=s0;
  function stands(s){ return s.all.every(function(x, i){ return x.L.status!=='verified' || s0.ok.indexOf(x.id)>=0 || lgProofStands(s0.all[i].L, x.L); }); }
  function proven(s){ return s.n===s0.n && s.ok.length>s0.ok.length && s0.ok.every(function(id){ return s.ok.indexOf(id)>=0; }) && stands(s); }
  // what the totals do not prove: the name on each line taken, and its date
  function settled(s){ return !s.picks.some(function(c){ return c.unsure; }) && s.all.every(function(x, i){ if(x.L.status!=='verified' || s0.ok.indexOf(x.id)>=0) return true;
    var mv=moves(s.picks, x.L, s0.all[i].L); return !mv.length || dated(x.L, s0.all[i].L, mv); }); }
  // the rows a reading gives, in order: two corrections that differ here are different answers, even with
  // the same date and figures on the line (the one changes the rent, the other a payment of the same day)
  function rowsOf(s){ return JSON.stringify(s.all.map(function(x){ return [x.id, (x.L.rows||[]).map(function(r){ return [r.date, r.kind, r.cents]; })]; })); }
  var forks=[];   // lines taken while another line did as well, before anything was proven
  function done(){
    if(!proven(now) || !settled(now)) return null;
    var got=rowsOf(now);
    // the other line of a fork would have proven the statement too: the totals cannot tell them apart
    var open=forks.some(function(k){ var rest=picked.filter(function(c){ return c!==k.c && !lgSameLine(c, k.rival); }), s;
      try{ s=read(rest.concat(k.rival)); }catch(e){ return false; } return proven(s) && rowsOf(s)!==got; });
    return open ? null : lgWithLines(base, picked);
  }
  function round(){
    var i=0, tried=[];
    function step(){
      if(over()) return done();
      if(i>=cands.length){
        // the line that closes most of the gap; the readings that agree on it break a tie
        tried.sort(function(a,b){ return b.s.ok.length-a.s.ok.length || a.s.gap-b.s.gap || b.c.votes-a.c.votes; });
        var b=tried[0]; if(!b || !(b.s.ok.length>now.ok.length || b.s.gap<now.gap)) return done();
        // two different lines that each make it add up: the statement cannot tell them apart, however many
        // of the larger readings agree on one
        var mine=rowsOf(b.s), rivals=tried.slice(1).filter(function(x){ return x.s.ok.length===b.s.ok.length && x.s.gap===b.s.gap && (lgLineFigures(x.c.line)!==lgLineFigures(b.c.line) || rowsOf(x.s)!==mine); });
        if(rivals.length && proven(b.s)) return done();
        rivals.forEach(function(x){ forks.push({ c:b.c, rival:x.c }); });
        picked=picked.concat(b.c); now=b.s; cands=cands.filter(function(c){ return c!==b.c && !lgSameLine(c, b.c); });
        if(!now.gap || picked.length>=12) return done();
        return round();
      }
      var c=cands[i++], s; try{ s=read(picked.concat(c)); }catch(e){ return step(); }
      if(s.n===s0.n && now.ok.every(function(id){ return s.ok.indexOf(id)>=0; }) && stands(s)) tried.push({ c:c, s:s });
      return i%8 ? step() : Promise.resolve(tick()).then(step);
    }
    return step();
  }
  return s0.gap ? Promise.resolve(round()) : Promise.resolve(null);
}
// Reads a file with Apple Vision through a port, and merges kept and recognized pages in page order.
//   port.upload(blob), port.page(id, i[, { dpi }]), port.image(f): resolve to a response ({ok, json()});
//     page JSON is visionToPage input plus pxPerPt and heightPt; the upload's JSON may list the dpi range
//     the server draws pages at ({ id, pages, dpi:[150,450] }), and only then is a page asked for at a dpi
//   port.release(id): drops the uploaded PDF (called once, success or failure)
//   port.fail(response, pageNo, total): resolves to the { ok:false, message, fullDiagnostic } result
//   hooks.cancelled(): true once the run was cancelled; hooks.progress(text): live preview
//   hooks.md: buildMarkdown options; hooks.now(): clock in ms; hooks.wait(ms), hooks.log: for ocrRetry
// Each request is retried on a rate limit or a server error (ocrRetry).
// Resolves to { ok:true, text, pages, secs, usage:null, truncated:false, recognized[, sharpened] } or a failure
// (sharpened: the pages, from 1, read again at 360 dpi, or with lines taken from a larger reading).
// A PDF goes to the server once and the server draws each page itself; only the pages without a
// readable text layer are asked for, and with none the file is not sent.
var SHARPEN_PAGES=40, SHARPEN_MS=180000;   // the longest file read again, and the longest that may take
function macOcrRead(f, port, hooks){
  var t0=hooks.now(), pages=[], recognized=0, live='';
  function finish(){
    var md=buildMarkdown(pages, hooks.md).trim(), secs=((hooks.now()-t0)/1000).toFixed(1);
    if(!md) return { ok:false, message:'Mac OCR found no text', fullDiagnostic:'No page of '+f.name+' produced any text. If the scan is very faint, try Claude or OpenRouter.' };
    return { ok:true, text:md, pages:pages, secs:secs, usage:null, truncated:false, recognized:recognized };
  }
  function add(pg){ pages.push(pg); var md=buildMarkdown([pg], hooks.md).trim(); if(md) live+=(live?'\n\n':'')+md; }
  function progress(i, total){ hooks.progress(live+'\n\n[Mac OCR: page '+(i+1)+' of '+total+'…]'); }
  function recognize(v){ add(visionToPage(v, v.pxPerPt, v.heightPt)); recognized++; }
  function send(call){ return ocrRetry(call, hooks, 'OCR/Mac OCR', true); }
  function viaServer(){
    var total=f.pages.length, keep=macOcrPlan(f);
    if(total && keep.every(Boolean)){ f.pages.forEach(add); return Promise.resolve(finish()); }
    return send(function(){ return port.upload(f.blob); }).then(function(response){
      if(response.cancelled) return response;
      if(!response.ok) return hooks.cancelled() ? ocrCancelled() : port.fail(response, 0, total);
      // (a cancel from here on is seen by onePage, and the upload is still released)
      return response.json().then(function(up){
        // a file pdf.js could not open has no pages of its own: the server's count is used
        if(!total && up.pages){ total=up.pages; keep=[]; }
        function onePage(i){
          if(hooks.cancelled()) return ocrCancelled();
          if(i>=total) return sharpen(up);
          if(keep[i]){ add(f.pages[i]); return onePage(i+1); }
          progress(i, total);
          return send(function(){ return port.page(up.id, i); }).then(function(response){
            if(response.cancelled || hooks.cancelled()) return ocrCancelled();
            if(!response.ok) return port.fail(response, i+1, total);
            return response.json().then(function(v){ recognize(v); return onePage(i+1); });
          });
        }
        // A reading that still breaks, from a server that draws pages larger: the pages its failed
        // checks point at (lgSharpenTargets) are read again at 360 dpi. Each is tried both ways -- the
        // first reading with the re-read's figures as alternatives, and the re-read with the first
        // reading's -- and the pages of the better ledger are kept. Nothing here can fail the run: a
        // re-read that fails or is refused, and any error, leave the 200 dpi pages as they were. A
        // reading that verifies, or an older server, costs no request. The upload is released
        // after this, once (done, below), on every path.
        var at360={}, trouble=false;   // pages read at 360 dpi; no second round after a failure, or from a server without 360
        function sharpenPages(){
          var cap=up.dpi; if(!(Array.isArray(cap) && cap[0]<=360 && 360<=cap[1])){ trouble=true; return finish(); }
          var want=null, merged=pages.slice(), swapped=pages.slice(), redone=[];
          function withPages(pp){ var g=Object.create(f); g.ocrPages=pp; g.ocrMarkdown=buildMarkdown(pp, hooks.md).trim(); return g; }
          try{
            var L0=lgBuild(withPages(pages));
            if(!L0 || L0.status==='verified') return finish();
            want=lgSharpenTargets(L0, pages.length, keep);
          }catch(e){ trouble=true; return finish(); }
          if(!want.length) return finish();
          function next(k){
            if(hooks.cancelled()) return ocrCancelled();
            if(k>=want.length) return pick();
            var i=want[k]; hooks.progress(live+'\n\n[Mac OCR: page '+(i+1)+' again at 360 dpi…]');
            return send(function(){ return port.page(up.id, i, { dpi:360 }); }).then(function(r){
              if(r.cancelled || hooks.cancelled()) return ocrCancelled();
              if(!r.ok){ trouble=true; return next(k+1); }                            // this page keeps its 200 dpi reading
              return r.json().then(function(v){
                try{ var hi=at360[i]=visionToPage(v, v.pxPerPt, v.heightPt);
                  merged[i]=lgMergeAlts(pages[i], hi, '360 dpi'); swapped[i]=lgMergeAlts(hi, pages[i], 'first reading'); }
                catch(e){ trouble=true; return finish(); }
                redone.push(i+1); return next(k+1);
              }, function(){ trouble=true; return next(k+1); });
            }, function(){ trouble=true; return finish(); });                    // the server went away: the 200 dpi pages
          }
          function pick(){
            if(redone.length){
              try{ var A=lgBuild(withPages(merged)), B=lgBuild(withPages(swapped)), better=lgReadingBetter(B, A) ? swapped : merged; }
              catch(e){ trouble=true; return finish(); }
              pages=better;
            }
            var r=finish(); if(r.ok && redone.length) r.sharpened=redone; return r;
          }
          return next(0);
        }
        // A reading that does not add up, from a server that draws pages larger: every page Vision read is
        // read again at 300, then 360, then 450 dpi, and the lines that make the statement add up are
        // taken (lgSharpen). Nothing here can fail the run: whatever goes wrong, the first reading stands.
        function sharpenLines(up, first, sofar){
          var cap=up.dpi, sizes=[300,360,450].filter(function(d){ return Array.isArray(cap) && cap[0]<=d && d<=cap[1]; }), larger=[], t1=hooks.now();
          var own=first.map(function(p, i){ return !keep[i]; }), many=own.filter(Boolean).length;
          function tick(){ return hooks.wait(0); }
          function over(){ return hooks.cancelled() || hooks.now()-t1>SHARPEN_MS; }
          function size(k){
            if(hooks.cancelled()) return ocrCancelled();
            if(k>=sizes.length || over()) return sofar;
            var got=[];
            function page(i){
              if(hooks.cancelled()) return ocrCancelled();
              if(i>=total || over()) return pick();
              if(!own[i]) return page(i+1);
              hooks.progress(live+'\n\n[Mac OCR: the figures do not add up; reading page '+(i+1)+' of '+total+' again, larger…]');
              if(sizes[k]===360 && at360[i]){ got[i]=at360[i]; return page(i+1); }
              return port.page(up.id, i, { dpi:sizes[k] }).then(function(r){
                if(!r.ok) return page(i+1);
                return r.json().then(function(v){ got[i]=visionToPage(v, v.pxPerPt, v.heightPt); return page(i+1); }); });
            }
            function pick(){
              for(var n=0;n<total;n++) if(!got[n]) got[n]=null;
              larger.push(got);
              return lgSharpen(f, first, larger, hooks.md, tick, over).then(function(better){
                if(hooks.cancelled()) return ocrCancelled();
                if(!better) return size(k+1);
                var had=pages; pages=better; var out=finish(); if(!out.ok){ pages=had; return sofar; }
                if(out.ok) out.sharpened=better.reduce(function(a,p,i){ return p.lines.some(function(l){ return l.larger; }) ? a.concat(i+1) : a; }, []);
                return out; });
            }
            return page(0);
          }
          if(!sizes.length || !many || many>SHARPEN_PAGES) return sofar;
          return Promise.resolve().then(function(){
            return lgReadLedgers(f, pages, hooks.md).some(function(x){ return x.L.status==='breaks'; }) ? size(0) : sofar;
          }).catch(function(e){ if(hooks.log) hooks.log('[OCR/Mac OCR] larger reading skipped: '+(e&&e.message||e)); return sofar; });
        }
        // The pages its failed checks point at first; a statement that still breaks is then read again whole.
        function sharpen(up){
          var first=pages.slice();
          return Promise.resolve(sharpenPages()).then(function(r){ return r.ok && !trouble ? sharpenLines(up, first, r) : r; });
        }
        var done=function(r){ port.release(up.id); return r; };
        return Promise.resolve().then(function(){ return onePage(0); }).then(done, function(e){ done(); throw e; });
      });
    });
  }
  // A photo is drawn by the port (rotation from its EXIF applied) and sent as one image.
  function viaImage(){
    progress(0, 1);
    return send(function(){ return port.image(f); }).then(function(response){
      if(response.cancelled || hooks.cancelled()) return ocrCancelled();
      if(!response.ok) return port.fail(response, 1, 1);
      return response.json().then(function(v){ recognize(v); return finish(); });
    });
  }
  return f.type==='image' ? viaImage() : viaServer();
}

