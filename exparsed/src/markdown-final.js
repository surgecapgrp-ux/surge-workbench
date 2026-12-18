function fileMarkdown(f){
  var key=derivedKey(f);
  if(f._rawKey===key) return f._rawMd;
  var md=computeMarkdown(f);
  f._rawKey=key; f._rawMd=md;
  return md;
}

/* ============ PRIVACY / PII REDACTION ============ */
// Scope deliberately narrow, per explicit instruction: email only. Account numbers,
// routing numbers, SSN/EIN, phone, and address lines are NOT redacted -- account
// numbers specifically are needed downstream and must survive untouched.
var PII_PATTERNS=[
  { name:'email', tag:'[EMAIL]', re:/\b[\w.+-]+@[\w-]+\.[a-zA-Z]{2,}\b/g }
];

function redactStructuredPII(text){
  var hits={}, out=text;
  PII_PATTERNS.forEach(function(p){
    out=out.replace(p.re, function(m){ hits[p.name]=(hits[p.name]||0)+1; return p.tag; });
  });
  return { text:out, hits:hits };
}

// Header-candidate detection: the account holder's name has no generic syntactic
// signature, so it can't be regex-detected the way an account number can. What IS
// exploitable is position: it reliably sits in the first few lines, before the
// transaction table starts. Scan from the top and stop at the first line carrying
// BOTH a date and a dollar amount together -- a specific, low-false-positive signal
// of an actual transaction row. A lone date (a "Statement Period: 06/01/2026 -
// 06/30/2026" header line, which is common) or a lone amount (an "Available Balance:
// $11,590.15" summary line, also common) must NOT stop the scan on their own, or real
// identifying content later in the header would be silently excluded from candidacy.
var HDR_DATE_RE=/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/;
// Currency symbol must be OPTIONAL. Requiring a literal "$" meant any statement whose
// amounts print without one (plain "937.50", or a non-USD symbol) never matched, so the
// transaction boundary was never found, so every line up to the cap was treated as
// header and silently redacted -- total data loss on export with no error shown.
// Matching a bare 2-decimal number is safe here because the boundary test also requires
// a date on the SAME line, which a header line like "Statement Period 06/01 - 06/30"
// (no decimal amount) or "Available Balance: 11,590.15" (no date) will not satisfy.
var HDR_AMOUNT_RE=/(?:[$€£¥]\s?)?\d[\d,]*\.\d{2}(?!\d)/;
var HEADER_MAX_LINES=10;

// Returns { candidates, boundaryFound }. boundaryFound=false means the scan ran to its
// cap without ever seeing a transaction row -- meaning we do NOT actually know where the
// header ends. That uncertainty must change the default (see getHeaderCandidates):
// guessing "redact" on 10 unidentified lines can destroy real transaction data, which is
// a worse failure than a business name surviving a document the user is actively reviewing.
function detectHeaderCandidates(text, maxLines){
  var lines=text.split('\n'), candidates=[], boundaryFound=false;
  for(var i=0;i<lines.length && candidates.length<maxLines;i++){
    var line=lines[i];
    if(HDR_DATE_RE.test(line) && HDR_AMOUNT_RE.test(line)){ boundaryFound=true; break; }
    // a table block (buildMarkdown keeps statement tables in fenced code blocks) is where the identity
    // header ends -- blanking its opening line or its column header would break the block and
    // lose the column names. (OCR pipe tables are still scanned: models sometimes put the
    // account holder's name and address in one.)
    if(/^\s*\x60{3}/.test(line)){ boundaryFound=true; break; }
    if(line.trim()) candidates.push({ index:i, text:line });
  }
  return { candidates:candidates, boundaryFound:boundaryFound };
}

// A header-candidate line that's plausibly conveying an account/balance figure rather
// than a name or address. Not used as a redaction pattern (account numbers are
// deliberately never auto-redacted per explicit instruction) -- used ONLY to bias the
// default checkbox state in the review panel, since whole-line header redaction would
// otherwise silently blank an account number that happens to share a line with "Account"
// or "Balance" text, exactly the outcome that must not happen by default.
var ACCOUNT_LINE_RE=/\.{2,4}\d{3,6}|\b(?:account|balance|acct)\b.*\d/i;
function looksLikeAccountLine(line){ return ACCOUNT_LINE_RE.test(line); }

// Recompute candidates fresh each call (cheap -- only scans the first ~10 lines) but
// preserve the user's per-line checkbox choice across recomputation by matching on
// line TEXT, not index, so a later extraction-option change doesn't silently reset
// (or worse, silently keep unreviewed) their confirmed choices. Text not seen before
// defaults to redact:true UNLESS it looks like an account/balance line, in which case
// it defaults to false (kept) -- the account-preserving default takes precedence over
// the general privacy-safe default, per explicit instruction.
function getHeaderCandidates(f){
  var det=headerChoices(fileMarkdown(f), f.redactHeaderLines);
  f.redactBoundaryFound=det.boundaryFound;
  f.redactHeaderLines=det.lines;
  return det.lines;
}
// raw's header candidates, each with its redact choice: a choice the user made on the same line text
// (prev, the file's redactHeaderLines) wins over the default.
function headerChoices(raw, prev){
  var det=detectHeaderCandidates(raw, HEADER_MAX_LINES);
  var fresh=det.candidates;
  var prevByText={};
  (prev||[]).forEach(function(c){ prevByText[c.text]=c.redact; });
  var merged=fresh.map(function(c){
    // Default to redact ONLY when we actually located the transaction boundary and so
    // have real evidence these lines are header. If the boundary was never found, we
    // are guessing -- default to KEEP and flag the uncertainty in the review panel,
    // rather than silently destroying what may be transaction data. Account/balance
    // lines stay opt-out either way, per the earlier account-preservation rule.
    var def=det.boundaryFound ? !looksLikeAccountLine(c.text) : false;
    return { index:c.index, text:c.text, redact:(c.text in prevByText) ? prevByText[c.text] : def };
  });
  return { lines:merged, boundaryFound:det.boundaryFound };
}

// The function every consumer (output pane, Copy, Download, Download All, token
// stats) actually uses.
//
// Two DIFFERENT redaction mechanisms with deliberately different scopes:
//
// 1. Structured PII (email) -- format-agnostic. An email address is an email address
//    whether it appears in a PDF, a CSV cell, or an XML node. Runs on EVERY file type.
//
// 2. Whole-line header blanking -- PDF-ONLY. This is a heuristic about bank-statement
//    LAYOUT: identifying info sits in the first few lines, above the transaction table.
//    That concept does not exist in other formats, and applying it there destroys real
//    data: a CSV's first rows are its column header and the |---| separator (blanking
//    them yields a structurally broken markdown table with the column names gone), a
//    JSON file's first lines are the code fence and opening brace (blanking them yields
//    syntactically invalid JSON), an XML outline's first lines are the root element and
//    namespace, and a .txt file has no "header" region at all. Spreadsheets were the
//    worst case: the review panel is disabled for them, so the damage was also
//    unreviewable. Gated to PDFs, where the heuristic was designed and verified.
//
// Structured PII still runs first over the raw text so hit counts stay accurate even
// when a match sits inside a line that is also a header candidate.
// redact: an export's own setting (lgExportOpts); omitted, the "Redact before export" checkbox.
// A setting that differs from the checkbox is computed fresh and leaves the page's cache and redaction counts alone.
function fileMarkdownFinal(f, redact){
  var ui=!!$optRedact.checked; redact=redact==null ? ui : !!redact;
  if(redact!==ui){
    if(!redact) return fileMarkdown(f);
    var keep=[f.redactHits, f.redactHeaderLines, f.redactBoundaryFound], out=computeMarkdownFinal(f, true);
    f.redactHits=keep[0]; f.redactHeaderLines=keep[1]; f.redactBoundaryFound=keep[2];
    return out;
  }
  var key=derivedKey(f);
  if(f._finalKey===key) return f._finalMd;
  var md=computeMarkdownFinal(f, redact);
  f._finalKey=key; f._finalMd=md;
  return md;
}
function computeMarkdownFinal(f, redact){
  var raw=fileMarkdown(f);
  if(!raw || !redact){ f.redactHits=null; return raw; }
  var structured=redactStructuredPII(raw);
  f.redactHits=structured.hits;
  if(!headerRedactionApplies(f)){ f.redactHeaderLines=null; f.redactBoundaryFound=null; return structured.text; }
  var candidates=getHeaderCandidates(f);
  var lines=structured.text.split('\n');
  candidates.forEach(function(c){ if(c.redact) lines[c.index]='[REDACTED]'; });
  return lines.join('\n');
}

// The Markdown an unverified file carries in a ledger export (ownership.js): its pages less the bank's
// boilerplate. A page goes only when it is past the first, has no line with a date and an amount, and
// is a balancing worksheet, a privacy or error-resolution notice, or a blank-page marker. The output
// pane, converted and the redaction review keep every page: this never touches f's caches.
var BOILERPLATE_PAGE_RE=/\bHow to Balance Your Account\b|\bPAGE INTENTIONALLY LEFT BLANK\b|\bIN CASE OF ERRORS OR QUESTIONS ABOUT YOUR ELECTRONIC TRANSFERS\b|\bWHAT DOES\b[\s\S]{0,80}\bDO\s+WITH\s+YOUR\s+PERSONAL\s+INFORMATION\b/i;   // the title wraps
function fileFallbackMarkdown(f, redact){
  var pages=!f.error && (f.ocrPages || (!f.ocrMarkdown && !f.markdown && f.pages));
  var kept=pages && pages.filter(function(pg, pi){
    var dated=pg.lines.some(function(ln){ return [ln.text, ln.items ? lgCleanLine(ln).text : ''].some(function(t){ return lgLooksLikeRow(t) || (HDR_DATE_RE.test(t) && HDR_AMOUNT_RE.test(t)); }); });
    return pi===0 || dated || !BOILERPLATE_PAGE_RE.test(pg.lines.map(function(ln){ return ln.text; }).join('\n'));
  });
  if(!kept || kept.length===pages.length) return fileMarkdownFinal(f, redact);
  var md=buildMarkdown(kept, options());
  if(!md || !(redact==null ? $optRedact.checked : redact)) return md;
  var text=redactStructuredPII(md).text;
  if(!headerRedactionApplies(f)) return text;
  var lines=text.split('\n');
  headerChoices(md, f.redactHeaderLines).lines.forEach(function(c){ if(c.redact) lines[c.index]='[REDACTED]'; });
  return lines.join('\n');
}

// Returns a JS number, and the JSON export contract depends on that -- the downstream
// underwriting agent reads amounts as numbers, so the shape is deliberately NOT changed
// here. What a future caller must know: these are IEEE-754 doubles. Every individual
// cell round-trips exactly (JSON.stringify prints the shortest representation, so
// "1,234.56" comes back as 1234.56, not 1234.5600000000001), but SUMS DO NOT. Adding a
// few hundred transaction amounts accumulates representation error at the cent level.
//
// This matters for the figure-attestation work (checking beginning + credits - debits
// == ending before allowing a download): that comparison must be done in INTEGER CENTS
// -- Math.round(n*100) per value, summed as integers, compared as integers -- never by
// summing these doubles and testing equality, which will report false mismatches on
// arithmetic that is actually correct.
// Header lines (name, address, account) are redacted only on a statement's own pages: a PDF or an image.
function headerRedactionApplies(f){ return f.type==='pdf' || f.type==='image'; }
