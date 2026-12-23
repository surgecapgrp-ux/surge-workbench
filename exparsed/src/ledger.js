var LG_MONTHS={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12,
  january:1,february:2,march:3,april:4,june:6,july:7,august:8,september:9,october:10,november:11,december:12,
  // Spanish (Chase and others print statements in Spanish on request)
  ene:1,enero:1,febrero:2,marzo:3,abr:4,abril:4,mayo:5,junio:6,julio:7,ago:8,agosto:8,septiembre:9,set:9,setiembre:9,
  octubre:10,noviembre:11,dic:12,diciembre:12};
// A printed month name ("Aug", "AUG.", "September", "Agosto"), as a regex fragment for the patterns below.
var LG_MON='(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Ene|Abr|Ago|Dic|Set)[a-z]*\\.?';
// Money as banks print it. Thousands separators are optional ("1234.56" is common outside the
// big banks); the sign may lead, trail, sit in parentheses or be a CR / DR suffix (credit-union
// style); "$" may be followed by a space; a trailing "*" marker is ignored; a figure under a dollar
// may print without its leading zero (".75" -- Pinnacle).
var LG_MONEY_RE=/^[+−–-]?\s*\(?\s*\$?\s*[+−–-]?(?:\d{1,3}(?:,\d{3})+|\d+)?\.\d{2}\s*\)?\s*(?:[+−–-]|CR|DR)?$/i;
function lgIsMoney(s){ return LG_MONEY_RE.test(String(s==null?'':s).replace(/\*/g,'').trim()); }
// M/D/YY or M/D/YYYY, slashes only. Read through lgDateTok, so 13/40/26 or 2/30/26 is null.
function lgUSDate(s){ var t=String(s||''); return /^\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4})$/.test(t) ? lgDateIso(t) : null; }
// A printed row date: MM/DD, MM/DD/YY, MM/DD/YYYY, or the same with "-". Returns
// { mmdd:'MM/DD', iso } -- iso only when the year is printed -- or null.
// Also month-name dates ("Aug 5", "AUG 05", "Aug. 5, 2026") as U.S. Bank and others print them.
var LG_MON_TOK_RE=new RegExp('^'+LG_MON+'$','i');
function lgDateTok(s){
  var t=String(s==null?'':s).trim(), mn=t.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?(?:\s+(\d{4}))?$/) || t.match(/^([A-Za-z]{3})(\d{2})()$/);   // ("Apr06": Comerica's Other withdrawals)
  if(mn && LG_MON_TOK_RE.test(mn[1])){ var mo0=LG_MONTHS[mn[1].replace(/\.$/,'').toLowerCase()], dy0=+mn[2]; if(!mo0||dy0<1||dy0>lgDaysIn(mo0, mn[3])) return null;
    return { mmdd:lgPad(mo0)+'/'+lgPad(dy0), iso:mn[3]?mn[3]+'-'+lgPad(mo0)+'-'+lgPad(dy0):null }; }
  var m=t.match(/^(\d{1,2})([\/-])(\d{1,2})(?:\2(\d{2}|\d{4}))?$/); if(!m) return null;
  var y=m[4]?(m[4].length===2?'20'+m[4]:m[4]):null;
  var mo=+m[1], dy=+m[3]; if(mo<1||mo>12||dy<1||dy>lgDaysIn(mo, y)) return null;
  return { mmdd:lgPad(mo)+'/'+lgPad(dy), iso:y?y+'-'+lgPad(mo)+'-'+lgPad(dy):null };
}
function lgDateIso(s){ var d=lgDateTok(s); return d?d.iso:null; }
// Days in month mo (1-12) of year y; without a year, February allows 29.
function lgDaysIn(mo, y){ return new Date(Date.UTC(y?+y:2024, mo, 0)).getUTCDate(); }
// A line that reads like a transaction row: starts with a date and carries an amount.
var LG_MON_DAY_START_RE=new RegExp('^(?:'+LG_MON+' \\d{1,2}|[A-Z]{3}\\d{2})\\s','i');   // ("NOV10 EFT ACH -1,200.00 340.00" -- DCU)
function lgLooksLikeRow(text){ var t=lgNorm(text).replace(/^[|*#•\-\s]+/,''); return (/^\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\s/.test(t) || (LG_MON_DAY_START_RE.test(t) && !!lgDateTok(t.match(/^[A-Za-z]+\.? ?\d+/)[0]))) && /\d\.\d{2}(?!\d)/.test(t.replace(/^\S+/,'')); }
// The date that opens a plain-text row: MM/DD, MM/DD/YY(YY) or "Aug 5".
var LG_LEAD_DATE_RE=new RegExp('^(\\d{1,2}[\\/-]\\d{1,2}(?:[\\/-](?:\\d{4}|\\d{2}))?|'+LG_MON+' \\d{1,2})(?=\\s)','i');

// Statement period, in every form seen: "January 1, 2026 through January 31, 2026" (any case),
// "January 1 - January 31, 2026" (year printed once), "01/01/2026 - 01/31/2026" / "01/01/26 thru
// 01/31/26", "Beginning Date 01/01/26 ... Ending Date 01/31/26", "May 04 2026-Jun 03 2026" (TD Bank), and
// "Agosto 01, 2026 a Agosto 31, 2026" (Chase in Spanish).
var LG_PERIOD_RE=new RegExp('('+LG_MON+' \\d{1,2}(?: ?, ?| )\\d{4})\\s*(?:through|thru|to|al|a|hasta|-|–|—)\\s*('+LG_MON+' \\d{1,2}(?:, ?| )\\d{4})','i');
var LG_PERIOD_YR1_RE=new RegExp('('+LG_MON+') (\\d{1,2})\\s*(?:through|thru|to|al|a|hasta|-|–|—)\\s*('+LG_MON+' \\d{1,2}(?:, ?| )\\d{4})','i');
var LG_NUM_PERIOD_RE=/(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})\s*(?:through|thru|to|-|–|—)\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i;
var LG_LABEL_PERIOD_RE=/\b(?:beginning|begin|start|from)(?: date)?:?\s+(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})[\s\S]{0,80}?\b(?:ending|end|through|thru|to)(?: date)?:?\s+(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i;
function lgFindPeriod(text){
  var t=String(text||'').replace(/\*\*/g,'').replace(/^.*\bSERVICE CHARGE SUMMARY FROM .*$/gim,''), m, a=null, b=null;
  if((m=t.match(LG_PERIOD_RE))){ a=lgParseLongDate(m[1]); b=lgParseLongDate(m[2]); }
  if(!(a&&b) && (m=t.match(LG_PERIOD_YR1_RE))){
    b=lgParseLongDate(m[3]); var mo=LG_MONTHS[m[1].replace(/\.$/,'').toLowerCase()];
    if(b && mo){ var y=+b.slice(0,4); if(mo>+b.slice(5,7)) y--; a=y+'-'+lgPad(mo)+'-'+lgPad(+m[2]); } else a=null;
  }
  if(!(a&&b) && (m=t.match(LG_NUM_PERIOD_RE))){ a=lgDateIso(m[1]); b=lgDateIso(m[2]); }
  if(!(a&&b) && (m=t.match(LG_LABEL_PERIOD_RE))){ a=lgDateIso(m[1]); b=lgDateIso(m[2]); }
  // "STATEMENT PERIOD 09/01/2026" with "To 09/30/2026" under it, the address between them
  if(!(a&&b) && (m=t.match(/STATEMENT PERIOD:? (\d{1,2}\/\d{1,2}\/\d{4})[ \t]*\n(?:[^\n]*\n){0,2}?\s*To (\d{1,2}\/\d{1,2}\/\d{4})\b/i))){ a=lgDateIso(m[1]); b=lgDateIso(m[2]); }
  // "Last statement: August 31, 2026" / "This statement: September 30, 2026" (Northern Bank)
  if(!(a&&b) && (m=t.match(/\bLast statement:? ([A-Z][a-z]+ \d{1,2}, ?\d{4})[\s\S]{0,80}?\bThis statement:? ([A-Z][a-z]+ \d{1,2}, ?\d{4})/))){ a=lgParseLongDate(m[1]); if(a) a=lgAddDays(a,1); b=lgParseLongDate(m[2]); }
  // (Citibank: a "SERVICE CHARGE SUMMARY FROM JUNE 1, 2026 THRU JUNE 30, 2026" on the July statement is not its period)
  // Spanish (Wells Fargo): "31 de mayo de 2026" dates the statement; "Saldo inicial al 5/1" and
  // "Saldo final al 5/31" give its first and last day
  if(!(a&&b) && (m=t.match(/\b\d{1,2} de ([a-zé]+) de (\d{4})\b/i)) && LG_MONTHS[m[1].toLowerCase()]){
    var sp=t.match(/Saldo inicial al (\d{1,2})\/(\d{1,2})[\s\S]{0,600}?Saldo final al (\d{1,2})\/(\d{1,2})/i);
    if(sp){ var ey=+m[2], sy=(+sp[1]>+sp[3])?ey-1:ey; a=sy+'-'+lgPad(+sp[1])+'-'+lgPad(+sp[2]); b=ey+'-'+lgPad(+sp[3])+'-'+lgPad(+sp[4]); }
  }
  // two unlabelled dates on lines of their own near the top, a month or less apart ("August 3,2026" /
  // "August 31,2026" -- the labels are part of the page's printed form, not the text layer)
  if(!(a&&b) && (m=t.slice(0,800).match(/^\s*([A-Z][a-z]+\.? \d{1,2}, ?\d{4})\s*\n\s*([A-Z][a-z]+\.? \d{1,2}, ?\d{4})\s*$/m))){
    var a2=lgParseLongDate(m[1]), b2=lgParseLongDate(m[2]);
    if(a2 && b2 && a2<b2 && (new Date(b2)-new Date(a2))/864e5<=40){ a=a2; b=b2; } }
  // last: "Period Ending June 30, 2026" / "Period Ending 06/30/2026" alone dates a calendar month, and only
  // when it is the month's last day; any other day gives no period (D2: never fabricated -- see lgFindPeriodAnchor)
  if(!(a&&b)){ var pe=lgPeriodEnding(t);
    if(pe && +pe.slice(8,10)===lgDaysIn(+pe.slice(5,7), pe.slice(0,4))){ a=pe.slice(0,8)+'01'; b=pe; } }
  if(!(a&&b) || a>b || (new Date(b)-new Date(a))/864e5>400) return null;
  return { start:a, end:b };
}
var LG_PERIOD_ENDING_RE=new RegExp('\\b(?:Period|Statement) Ending:?\\s+('+LG_MON+' \\d{1,2}(?:, ?| )\\d{4}|\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4})(?![\\d\\/-])','i');
function lgPeriodEnding(text){ var m=String(text||'').replace(/\*\*/g,'').match(LG_PERIOD_ENDING_RE); return m ? (lgParseLongDate(m[1])||lgDateIso(m[1])) : null; }
// When lgFindPeriod gives no period, a mid-month "Period Ending 01/15/2027" still says which year an
// MM/DD row is in: { start, end } both that day, passed to lgIsoFromMMDD only -- never kept as the period.
// "Statement Date - 11/30/2026" only anchors the year: a statement date that falls on a month's last day is not
// always the end of a calendar-month cycle, so it never becomes the period
var LG_STMT_DATE_RE=new RegExp('\\bStatement Date\\s*[-:]\\s*('+LG_MON+' \\d{1,2}(?:, ?| )\\d{4}|\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4})(?![\\d\\/-])','i');
function lgFindPeriodAnchor(text){ var m, pe=lgPeriodEnding(text)||((m=String(text||'').replace(/\*\*/g,'').match(LG_STMT_DATE_RE)) ? (lgParseLongDate(m[1])||lgDateIso(m[1])) : null); return pe ? { start:pe, end:pe } : null; }

// Account number, in the forms banks print it: "Account Number: 0001234567" (or "Número De Cuenta:"), "Acct # 1234",
// "Member Number 0000123456", "Checking Account 1234567890", "account ending in 1234",
// "XXXXXX1234" / "****1234". Needs 4+ digits; returns digits and mask characters only.
var LG_ACCT_RES=[
  /\b(?:Account (?:Number|No\.?|#)|N[uú]mero de cuenta|Cuenta (?:N[uú]mero|No\.?|#))[:\s]*([\dXx*•\- ]{4,}?)(?=\s{2,}|\s*$|\s+[A-Za-z])/im,
  /\b(?:Acct|Account|Member|Checking|Savings)\.?\s*(?:Number|No\.?|#|ID)?\s*[:#]?\s*((?:[Xx*•]+[\s-]?|\.{3}|…)?\d[\d\- ]{2,}\d)\b(?![.,]\d)(?!\d*\/)/i,   // (never into a date after it: "ACCOUNT: 8010001740001 09/30/2026")
  /\b(?:ending in|ending|ends in)\s*:?\s*[Xx*•\.]*(\d{4})\b/i,
  /(?:^|[^\w])([Xx*•]{3,}[\s-]?\d{4})\b/
];
// (D6) a member number and share run together with a letter between them, as a credit union's spreadsheet export
// prints them ("Account Number : 123456789S0001"): the letter goes, the digits stay (lgFileLedger keys the share)
var LG_ACCT_ALNUM_RE=/\bAccount\s+(?:Number|No\.?|#)\s*:?\s*(\d{4,})([A-Z])(\d{4})\b/i;
function lgFindAccount(text){
  var t=String(text||'').replace(/\*\*/g,''), an=t.match(LG_ACCT_ALNUM_RE);
  if(an) return an[1]+an[3];
  // ("AssociationAccount Number ..." -- the space lost in the text layer; case-sensitive so "SUBACCOUNT NUMBER" stays out)
  var gl=t.match(/(?<=[a-z])Account (?:Number|No\.?|#)[:\s]*([\dXx*•\- ]{4,}?)(?=\s{2,}|\s*$|\s+[A-Za-z])/m);
  for(var i=0;i<LG_ACCT_RES.length;i++){
    // (a bare mask on a card line is the card, not the account: "Card Number: xxxx-xxxx-xxxx-1234")
    var m=i===0&&!t.match(LG_ACCT_RES[0]) ? gl : i===3 ? [...t.matchAll(/(?:^|[^\w])([Xx*•]{3,}[\s-]?\d{4})\b/gm)].filter(function(x){ var ln=t.slice(t.lastIndexOf('\n', x.index)+1, t.indexOf('\n', x.index)<0?t.length:t.indexOf('\n', x.index)); return !/\bCard\s*(?:Number|No\.?|#)|\bCard\s+[Xx*•-]+\d{4}\b/i.test(ln); })[0] : t.match(LG_ACCT_RES[i]);
    if(!m) continue;
    var a=m[1].replace(/[^\dXx*•]/g,'').replace(/•/g,'*');
    if(i===1 && /^(?:\.{3}|…)/.test(m[1])) a='****'+a;
    if((a.match(/\d/g)||[]).length>=4) return a;
  }
  // a dotted mask under an "Account" heading, a line or two down ("Account" / "Revenue" / "...4572" -- an online printout)
  var dm=t.match(/^\s*Account\s*$\n(?:.*\n)?\s*(?:\.{3}|…)(\d{4})\s*$/im);
  return dm ? '****'+dm[1] : null;
}

function lgCents(s){
  // Integer cents, never float sums (see parseMoneyCell note). Accepts $, commas, unicode
  // minus, a leading/trailing sign, parentheses and a DR suffix (debit); CR is a credit.
  if(s==null) return null;
  if(typeof s==='number') return Math.round(s*100);
  var t=String(s).replace(/\*/g,'').trim();
  var neg=/^[(\s$]*[−–-]/.test(t)||/^\(.*\)$/.test(t)||/[−–-]\s*$/.test(t)||/DR\s*$/i.test(t);
  var m=t.match(/\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2}|\.\d{2}/);
  if(!m) return null;
  var parts=m[0].replace(/,/g,'').split('.');
  var c=(parseInt(parts[0],10)||0)*100+parseInt(parts[1],10);
  return neg?-c:c;
}
function lgMoney(c){ return c==null?null:c/100; }
function lgFmt(c){ if(c==null) return 'n/a'; var neg=c<0; c=Math.abs(c); var d=Math.floor(c/100), r=('0'+(c%100)).slice(-2); return (neg?'-':'')+'$'+d.toLocaleString('en-US')+'.'+r; }
function lgPad(n){ return (n<10?'0':'')+n; }
function lgParseLongDate(s){
  var m=String(s||'').match(/([A-Za-z]+)\.? (\d{1,2})(?: ?, ?| )(\d{4})/); if(!m) return null;
  var mo=LG_MONTHS[m[1].toLowerCase()]; if(!mo) return null;
  return m[3]+'-'+lgPad(mo)+'-'+lgPad(parseInt(m[2],10));
}
function lgIsoFromMMDD(mmdd, period){
  var m=String(mmdd).match(/^(\d{1,2})\/(\d{1,2})$/); if(!m) return null;
  var mo=parseInt(m[1],10), dy=parseInt(m[2],10);
  if(!period||!period.start) return 'YYYY-'+lgPad(mo)+'-'+lgPad(dy);
  var sy=parseInt(period.start.slice(0,4),10), best=null, bestD=Infinity;
  [sy-1, sy, sy+1].forEach(function(y){
    var iso=y+'-'+lgPad(mo)+'-'+lgPad(dy), dist=0;
    if(iso<period.start) dist=(new Date(period.start)-new Date(iso)); else if(iso>period.end) dist=(new Date(iso)-new Date(period.end));
    if(dist<bestD){ bestD=dist; best=iso; }
  });
  return best;
}
// A real calendar day: "2026-02-30" or "0000-99-99" is not (round trip through a UTC Date).
function lgIsoOk(s){ var d=new Date(s+'T00:00:00Z'); return /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(d) && d.toISOString().slice(0,10)===s; }
function lgAddDays(iso,n){ var d=new Date(iso+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function lgNorm(s){ return String(s||'').replace(/\s+/g,' ').trim(); }
// A line's words with a space between its runs: its own text can come without ("Oct 30Total Deposits900.00").
function lgRunText(l){ return l.items && l.items.length ? lgNorm(l.items.map(function(it){ return it.s; }).join(' ')) : lgNorm(l.text); }

// Section classifier. Returns {key, kind:'credit'|'debit'|'mixed'|'daily'|'summary'|'other'} or null.
// Headings are short. ALL CAPS is read as a heading anywhere; Title Case ("Deposits and Other
// Credits") -- how many banks and most OCR models print them -- is read when the line is short
// and every long word is capitalised, so prose never qualifies. A markdown heading or bold line
// is a heading whatever its case.
var LG_SENTENCE_HEAD_RE=/^(CUSTOMER DEPOSITS|DEPOSITS AND OTHER TRANSACTIONS|DEPOSITS (AND )?CREDITS AND INTEREST|(OTHER )?WITHDRAWALS (AND )?(OTHER )?DEBITS AND SERVICE CHARGES|DEPOSITS?( AND (OTHER )?(ADDITIONS|CREDITS))?|CREDITS|ADDITIONS|OTHER (CREDITS|DEPOSITS)|ELECTRONIC (DEPOSITS|CREDITS|WITHDRAWALS|DEBITS|PAYMENTS)|(OTHER )?WITHDRAWALS( AND (OTHER )?DEBITS)?|OTHER DEBITS|DEBITS|CHECKS( PAID| CLEARED)?|CHECKS AND (OTHER )?(DEBITS|WITHDRAWALS)|(SERVICE )?FEES|FEES AND SERVICE CHARGES|DAILY (LEDGER |ENDING |ACCOUNT |CLOSING )?BALANCES?|ACCOUNT SUMMARY|(ACCOUNT |CHECKING |SAVINGS )?ACTIVITY|TRANSACTIONS|TRANSACTION (DETAILS?|HISTORY)|(DEBIT )?CARD (PURCHASES|WITHDRAWALS|TRANSACTIONS)|ATM AND DEBIT CARD (WITHDRAWALS|PURCHASES|TRANSACTIONS|SUBTRACTIONS))$/;
// the section keys lgSectionOf gives kind 'credit'
var LG_CREDIT_KEYS=['dep','cdep','carddep','ret'];
function lgSectionOf(text){
  var raw=String(text);
  var marked=/^\s*(?:#{1,6}\s|\*\*)/.test(raw);
  var t=lgNorm(raw.replace(/\((continued|continuaci[oó]n)\)/ig,'').replace(/\s*[-–—]?\s*continued\s*$/i,'').replace(/^#+\s*/,'').replace(/\*\*/g,'').replace(/:\s*$/,''));
  // a heading that prints its own count and total ("Deposits / Credits 2 items totaling
  // $51,746.00" -- Fifth Third) is still a heading: the total is dropped before the tests below
  t=t.replace(/\s+\d+\s+(?:items?|checks?)\s+totaling\s+-?\$?\(?[\d,]+\.\d\d\)?\s*$/i,'');   // ("Checks 73 checks totaling $479,663.79")
  // ("Paper deposits this statement period", "Checks paid this statement period" -- Comerica)
  t=t.replace(/\s+this statement period$/i,'').replace(/\s+(?:to|from) your account$/i,'');   // ("Deposits To Your Account", "Checks Paid From Your Account" -- First Citizens)
  // the count and total in brackets after a colon ("OTHER WITHDRAWALS/DEBITS: (23 TOTALING 2,155.64)" -- Global Federal CU)
  t=t.replace(/:?\s*\(\s*\d+\s+totaling\s+-?\$?[\d,]+\.\d\d\s*\)\s*$/i,'');
  // the count sentence PNC sets beside a heading ("Other Deductions  There were 2 Other Deductions"), its
  // total wrapped onto the next line
  t=t.replace(/\s+There (?:was|were) \d+ [A-Z].*$/,'');
  // the direction sign a heading prints after itself ("Other Credits (+)", "Other Debits (-)" -- Huntington)
  t=t.replace(/\s*\([+\-−–]\)\s*$/,'');
  // a heading framed on BOTH sides by a rule of 3+ dashes, rules, dots or bullets ("_..... MISC DEBITS ------",
  // an OCR'd scan): the frame goes. A rule on one side only is left, so a dotted leader never becomes a heading.
  if(t.length>160) return null;   // (a heading is at most 72 characters once its frame goes; bounds the frame regexes below)
  var framed=t.match(/^\s*[-–—_.·•=~]{3,}\s*(.*?[A-Za-z].*?)\s*[-–—_.·•=~]{3,}\s*$/);
  if(framed) t=framed[1];
  // a heading framed by runs of dashes ("- - - - DEPOSITS & MISC CREDITS - - - -" -- First National Bank Texas)
  t=t.replace(/^(?:[-–—]\s*){3,}/,'').replace(/(?:\s*[-–—]){3,}$/,'').trim();
  // the account number printed beside each heading ("Deposits & Other Credits  Account # 629129884")
  t=t.replace(/\s+Account\s*(?:#|No\.?|Number)?:?\s*[\dXx*\-]{4,}$/i,'');
  // (Chase's Spanish card heading is 62 characters: "RETIROS DE CAJEROS AUTOMÁTICOS Y COMPRAS CON TARJETA DE DÉBITO")
  if(!t || t.length>72) return null;
  // the first line of a column title that wraps ("Withdrawals &" over "Other Debits" -- Valley
  // National) is not a heading: a heading never ends in "&" or "and"
  if(/(?:&|\band)$/i.test(t)) return null;
  // a transaction row is never a heading, whatever words it contains ("01/30 SERVICE CHARGE 10.00")
  if(/\d\.\d\d/.test(t) || /^\d{1,2}[\/-]\d{1,2}\b/.test(t)) return null;
  var letters=t.replace(/[^A-Za-z]/g,''); if(!letters) return null;
  var loud=t.replace(/[^A-Z]/g,'').length/letters.length>=0.8;
  var title=t.split(' ').length<=7 && !/\b[a-z]{4,}/.test(t);
  var u=t.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s*&\s*/g,' AND ').replace(/\s*\/\s*/g,' AND ').replace(/\s*,\s*/g,' ').replace(/\s+/g,' ').trim();
  // Sentence case ("Deposits and other credits", "Service fees" -- Bank of America) is read
  // only when the WHOLE line is a known heading, so no sentence of prose can qualify.
  // Wells Fargo's "Items returned unpaid" after the activity table lists the items that bounced
  // (their own figures already in the activity, or never posted); its rows repeat, they do not add
  if(/^ITEMS RETURNED( UNPAID)?$/.test(u)) return { key:'images', kind:'images', label:t };
  var sentence=!loud && !marked && !title && /^[A-Z]/.test(t) && t.split(' ').length<=6 && LG_SENTENCE_HEAD_RE.test(u);
  if(!loud && !marked && !title && !sentence) return null;
  var quiet=!loud && !marked;
  // A table's column header that names both directions ("POSTED TRANSACTION DESCRIPTION OTHER
  // DEBITS OTHER CREDITS" -- BMO; "Date Description Deposits/Credits Withdrawals/Debits Resulting
  // Balance" -- Capital One) is not a section: read as one, every row under it, credits
  // included, was counted as a debit. The column reader handles such a header.
  if(/\b(DEPOSITS?|CREDITS?|ADDITIONS)\b/.test(u) && /\b(WITHDRAWALS?|DEBITS?|SUBTRACTIONS)\b/.test(u) && /\b(DATE|DESCRIPTION|BALANCE|AMOUNT|POSTED)\b/.test(u)) return null;
  // two column titles side by side ("OTHER DEBITS   OTHER CREDITS" -- Northwest Bank's summary and table)
  if(/^(OTHER )?(DEBITS (OTHER )?CREDITS|CREDITS (OTHER )?DEBITS)$/.test(u)) return null;
  if(/^NO CHECK IMAGE AVAILABLE\b/.test(u)) return { key:'images', kind:'images', label:t };   // a check-image page ends the daily-balance block
  if(/DAILY (ENDING |LEDGER |ACCOUNT |COLLECTED |CLOSING )?BALANCES?|ENDING DAILY BALANCES?|^BALANCE BY DATE$|^DAILY BALANCE (SUMMARY|DETAIL)$|^BALANCE ACTIVITY$/.test(u)) return { key:'daily', kind:'daily' };
  // Huntington lists the period's service charges, and the waivers set against them, one per line
  // ("09/15 40.00 MONTHLY SERVICE FEE"); the summary's "Total Service Charges (-)" is their net
  if(/^SERVICE CHARGE DETAILS?$/.test(u)) return { key:'fee', kind:'debit', label:t };
  // ConnectOne / United Bank's "Checks Posted": a register (date, number, amount, three across)
  // of checks the Debits list again one by one
  if(/^CHECKS POSTED$/.test(u)) return { key:'chk', kind:'debit', label:t, register:true };
  // Glacier-family banks (Wheatland) head the activity "Credit Transactions" / "Debit Transactions" and
  // their check list "SUMMARY BY CHECK NUMBER" (two across, page-1 "Service Charge Breakdown" above them)
  if(/^CREDIT TRANSACTIONS$/.test(u)) return { key:'dep', kind:'credit', label:t };
  if(/^DEBIT TRANSACTIONS$/.test(u)) return { key:'wd', kind:'debit', label:t };
  if(/^SUMMARY BY CHECK NUMBER$/.test(u)) return { key:'chk', kind:'debit', label:t };
  // Valley National's "CHECKS IN ORDER": the checks the transactions list already ("01/02 CHECK 1445 -$2,215.00")
  if(/^CHECKS IN ORDER$/.test(u)) return { key:'chk', kind:'debit', label:t, register:true };
  // Glacier Bancorp's and Camden National's "SUMMARY BY CHECK NUMBER": the same, two or three across
  if(/^SUMMARY BY CHECK NUMBER$/.test(u)) return { key:'chk', kind:'debit', label:t, register:true };
  // the captions under the bank's pictures of the period's checks and deposit slips ("05/04/2026
  // # 6570 $13,124.50" -- United Bank's "Check Images for Account 3107077") repeat rows read elsewhere
  if(/^CHECK IMAGES\b/.test(u)) return { key:'images', kind:'images', label:t };
  // Camden National lists the period's deposits and withdrawals before the activity table that holds them all
  if(/^SUMMARY OF (DEPOSITS|WITHDRAWALS)$/.test(u)) return /DEP/.test(u) ? { key:'dep', kind:'credit', label:t } : { key:'wd', kind:'debit', label:t };
  // Navy Federal's "Items Paid": every debit of the activity listed again (date, type, amount, two across)
  if(/^ITEMS PAID$/.test(u)) return { key:'images', kind:'images', label:t };
  // a summary's "Service Charges and Itemized Fees" box: a breakdown of the fee the debits already list
  if(/^SERVICE CHARGES AND ITEMIZED FEES$/.test(u)) return { key:'images', kind:'images', label:t };
  // a credit union's "Cleared Share Draft Recap": the drafts (checks) the activity already lists, four across
  if(/^(CLEARED )?(SHARE DRAFTS?|CHECKS?) RECAP$/.test(u)) return { key:'images', kind:'images', label:t };
  if(/^CHECKS? TRANSACTIONS$|^CHECKS (PAID|CLEARED|PROCESSED)$|^PAID CHECKS$|^CHECKS AND SUBSTITUTE CHECKS$|^CHECKS IN (CHECK |SERIAL )?(NUMBER|NUMERICAL) ORDER$|^CHECKS PRESENTED (CONVENTIONALLY|ELECTRONICALLY)$|^CHECKS BY NUMBER$/.test(u)) return { key:'chk', kind:'debit', label:t };
  if(/^DEPOSITS AND OTHER TRANSACTIONS$|ACCOUNT TRANSACTIONS$|^(ALL )?TRANSACTIONS$|^TRANSACTION (DETAILS?|HISTORY|ACTIVITY|LIST|LISTING)$|^DETAIL OF TRANSACTIONS$|^(ACCOUNT |CHECKING |SAVINGS |STATEMENT |STATEMENT PERIOD |SHARE |SHARE DRAFT )?ACTIVITY( DETAILS?)?$|^OTHER TRANSACTIONS$|^ACCOUNT DETAIL$/.test(u)) return { key:'mix', kind:'mixed', label:t };
  // First National Bank Texas: "ATM TRANSACTION SUMMARY" is the card and Zelle activity itself, in
  // Deposits / Withdrawals columns, counted in the summary's totals
  if(/^ATM TRANSACTION SUMMARY$/.test(u)) return { key:'mix', kind:'mixed', label:t };
  if(/(CHECKING|ACCOUNT|SAVINGS) SUMMARY|^SUMMARY$|BALANCE SUMMARY/.test(u)) return { key:'summary', kind:'summary' };
  // TD Bank lists its fees as a dated section headed just "Service Charges"
  if(/^SERVICE CHARGES?( AND FEES)?$/.test(u)) return { key:'fee', kind:'debit', label:t };
  // ("Call Customer Service" in a Title Case footer must not end a table: these need caps or markup)
  // (Truist's debit section names its service charges too)
  if(/^(OTHER )?WITHDRAWALS (AND )?(OTHER )?DEBITS AND SERVICE CHARGES$/.test(u)) return { key:'wd', kind:'debit', label:t };
  if(/^FEES AND SERVICE CHARGES$/.test(u)) return { key:'fee', kind:'debit', label:t };   // (Comerica's fee list)
  // checks the account had deposited, returned unpaid and credited back here ("RETURNED CHECKS" /
  // "07/16 Credit-Returned Ck#95020273112 662.46"; summary "Returned Checks $3,183.04 +")
  if(/^RETURNED CHECKS$/.test(u)) return { key:'ret', kind:'credit', label:t };
  // an itemization of the service charge the activity already lists ("Explanation of Service Fees" /
  // "8/31 BASE FEE IN SERVICE CHARGE 8.00" -- the activity's own "8/31 SERVICE CHARGE 8.00")
  if(/^EXPLANATION OF SERVICE (FEES|CHARGES?)$/.test(u)) return { key:'other', kind:'other', label:t };
  if(/SERVICE CHARGE|CARD SUMMARY|DISCLOSURE|ERRORS OR QUESTIONS|CUSTOMER SERVICE|OVERDRAFT AND RETURNED ITEM/.test(u)){
    // quiet case only as a real block title ("Service Charge Breakdown"), never a footer sentence
    if(quiet && !/^(SERVICE CHARGES?|FEES?|OVERDRAFT|RETURNED ITEM|INTEREST)\b.*\b(BREAKDOWN|SUMMARY|DETAILS?|ANALYSIS|INFORMATION)$/.test(u)) return null;
    return { key:'other', kind:'other', label:t };
  }
  // Spanish (accents already dropped): Chase "DEPOSITOS Y ADICIONES", "CHEQUES PAGADOS", "RETIROS DE
  // CAJEROS AUTOMATICOS Y COMPRAS CON TARJETA DE DEBITO", "RETIROS ELECTRONICOS", "CARGOS", "SALDO FINAL DIARIO"
  if(/^SALDOS? (FINAL(ES)? )?DIARIOS?$|^SALDO FINAL DIARIO$/.test(u)) return { key:'daily', kind:'daily' };
  if(/^RESUMEN( DE (LA )?CUENTA( DE CHEQUES)?)?$/.test(u)) return { key:'summary', kind:'summary' };
  if(/^CHEQUES( PAGADOS| COBRADOS| COMPENSADOS)?$/.test(u)) return { key:'chk', kind:'debit', label:t };
  if(/^DEPOSITOS( Y (OTRAS )?(ADICIONES|CREDITOS))?$|^CREDITOS$/.test(u)) return { key:'dep', kind:'credit', label:t };
  if(/^RETIROS DE CAJEROS AUTOMATICOS( Y( COMPRAS CON TARJETA( DE DEBITO)?)?)?$|^COMPRAS CON TARJETA( DE DEBITO)?$/.test(u)) return { key:'atm', kind:'debit', label:t };
  if(/^RETIROS ELECTRONICOS$/.test(u)) return { key:'elec', kind:'debit', label:t };
  if(/^(OTROS )?RETIROS( Y (OTROS )?DEBITOS)?$/.test(u)) return { key:'wd', kind:'debit', label:t };
  if(/^CARGOS( POR SERVICIO)?$|^COMISIONES$/.test(u)) return { key:'fee', kind:'debit', label:t };
  if(/^CUSTOMER DEPOSITS$/.test(u)) return { key:'cdep', kind:'credit', label:t };
  // U.S. Bank: "Card Deposits" (ATM deposits), a section and a summary line of their own
  if(/^CARD DEPOSITS$/.test(u)) return { key:'carddep', kind:'credit', label:t };
  // a lone "Deposit" in ordinary case is a label (the deposit slips a scan's check-image pages
  // show -- FNB of Hartford), not a section heading
  if(u==='DEPOSIT' && quiet) return null;
  // "Other Deposits/ Additions", "ACH and Electronic Deposits/Additions" (a community bank's
  // statement, whose debit headings read "ACH and Electronic Payments/Subtractions")
  if(/^((ACH|OTHER|ELECTRONIC|ACH AND ELECTRONIC|WIRE) )?DEPOSITS AND (OTHER )?ADDITIONS$/.test(u)) return { key:'dep', kind:'credit', label:t };
  // First National Bank Texas: "DEPOSITS & MISC CREDITS" / "MISC DEBITS" (summary: "Deposits / Misc Credits", "Withdrawals / Misc Debits")
  if(/^(DEPOSITS AND )?MISC(ELLANEOUS)? CREDITS$/.test(u)) return { key:'dep', kind:'credit', label:t };
  if(/^(WITHDRAWALS AND )?MISC(ELLANEOUS)? DEBITS$/.test(u)) return { key:'wd', kind:'debit', label:t };
  if(/^(DEPOSITS?|DEPOSITS AND (OTHER )?(ADDITIONS|CREDITS?)|DEPOSITS (AND )?CREDITS AND INTEREST|CREDITS AND DEPOSITS|OTHER (CREDITS|DEPOSITS)|CREDITS|CREDIT TRANSACTIONS|ALL CREDIT ACTIVITY|ADDITIONS|ELECTRONIC (DEPOSITS|CREDITS)|PAPER DEPOSITS|ACH CREDITS|INCOMING WIRES?)$/.test(u)) return { key:'dep', kind:'credit', label:t };
  if(/CHECKS PAID|^CHECKS$/.test(u)) return { key:'chk', kind:'debit', label:t };
  if(/ATM AND DEBIT CARD (WITHDRAWALS|PURCHASES|TRANSACTIONS|SUBTRACTIONS)|^BANKING\/DEBIT CARD WITHDRAWALS AND PURCHASES$|CARD (WITHDRAWALS|PURCHASES|TRANSACTIONS)|^POS (PURCHASES|TRANSACTIONS|DEBITS)$/.test(u)) return { key:'atm', kind:'debit', label:t };
  if(/ELECTRONIC (WITHDRAWALS|DEBITS|PAYMENTS)|^ACH DEBITS$/.test(u)) return { key:'elec', kind:'debit', label:t };
  if(/^(OTHER )?WITHDRAWALS|OTHER DEBITS|^DEBITS$|WITHDRAWALS AND (OTHER )?DEBITS|^CHECKS AND (OTHER )?(DEBITS|WITHDRAWALS|DEDUCTIONS)$|^(ACH |OTHER |ONLINE AND ELECTRONIC BANKING |ELECTRONIC BANKING )?DEDUCTIONS$|^DEBITS AND (OTHER )?WITHDRAWALS$|^(OTHER )?SUBTRACTIONS$|^OTHER CHARGES$|^DEBIT TRANSACTIONS$/.test(u)) return { key:'wd', kind:'debit', label:t };
  if(/^FEES$|^SERVICE FEES$|^FEES CHARGED$/.test(u)) return { key:'fee', kind:'debit', label:t };
  return null;
}
// Chase's hidden section marker ("*start*deposits and additions") -> section; one it does not
// name a transaction section for (messages, disclosures, card summaries) is a block not read as rows
function lgChaseMarkerSection(name){
  var n=lgNorm(name).toLowerCase();
  if(/^summary/.test(n)) return { key:'summary', kind:'summary' };
  if(/^daily ending balance/.test(n)) return { key:'daily', kind:'daily' };
  if(/^deposits/.test(n)) return { key:'dep', kind:'credit', label:n };
  if(/^checks paid/.test(n)) return { key:'chk', kind:'debit', label:n };
  if(/^atm (and )?debit (card )?withdrawal|^card (purchases|withdrawals)/.test(n)) return { key:'atm', kind:'debit', label:n };
  if(/^electronic withdrawal/.test(n)) return { key:'elec', kind:'debit', label:n };
  if(/^other withdrawals/.test(n)) return { key:'wd', kind:'debit', label:n };
  if(/^fees/.test(n)) return { key:'fee', kind:'debit', label:n };
  return { key:'other', kind:'other', label:n };
}
// Summary-block label -> section key (e.g. "Deposits and Additions" -> dep)
// A summary label's item count printed in brackets ("+ Deposits and Credits (18)" -- ConnectOne).
function lgSummaryCount(label){ var m=String(label).match(/\((\d+)\)[\s=+\-−–]*$/); return m?+m[1]:null; }
// PNC's summary has a line for each kind of addition, and the rows under all of them are the deposits. The same
// words elsewhere can be a breakdown of the deposits, or a refund already in them, so they count only where the
// lines above are PNC's table: "Description Items Amount", then "Deposits" and other kinds, each with its count.
// (a line with nothing under the labels is the other side's, and is passed over)
var LG_PNC_ADDITION_RE=/^(ATM DEPOSITS AND ADDITIONS|ACH ADDITIONS|FEE REFUNDS|OTHER ADDITIONS)$/i;
function lgPncAddition(label, count, lines, li, x){
  if(count==null || !LG_PNC_ADDITION_RE.test(lgNorm(label))) return false;
  for(var j=li-1, dep=false; j>=0; j--){
    var its=lgCleanLine(lines[j]).items||[], t=lgNorm(its.map(function(it){ return it.s; }).join(' ')), m;
    if(!its.length || its[0].x>x+100) continue;
    if(Math.abs(its[0].x-x)>4) return false;   // a box beside the table, or a line set in under another
    if(dep) return /^Description Items Amount\b/i.test(t);
    if(!(m=t.match(/^([A-Z][A-Z ]*?) \d+ \$?[\d,]*\.\d\d\b/i))) return false;
    if(/^Deposits$/i.test(m[1])) dep=true; else if(!LG_PNC_ADDITION_RE.test(m[1])) return false;
  }
  return false;
}
function lgSummaryKey(label){
  // (the sign Truist prints between label and figure: "Checks - 14,069.17", "Deposits ... + 115,968.40";
  // ConnectOne prints it ahead of the label and the count after it: "- Checks Posted (13)")
  // ("Electronic (EFT) withdrawals -$21,300.81" -- Comerica)
  label=String(label).replace(/\s*\((?:EFT|ACH)\)(?=\s)/i,'').replace(/[\s=+\-−–]+$/,'').replace(/\s*\(\d+\)$/,'').replace(/^\s*\([\s+\-−–]+\)\s*/,'').replace(/^[\s=+\-−–]+/,'');
  // an online page's pending amounts are not the period's totals ("Pending withdrawals/debits -$2,395.07")
  if(/^PENDING\b/i.test(label)) return null;
  var s=lgSectionOf(label.toUpperCase());
  if(s && (s.kind==='credit'||s.kind==='debit')) return s.key;
  var u=String(label).toUpperCase();
  // a summary figure for checks whose items the bank lists inside its debits (ConnectOne)
  if(/^CHECKS? POSTED$/.test(u)) return 'chk';
  if(/BEGINNING BALANCE|OPENING BALANCE|PREVIOUS BALANCE|STARTING BALANCE|BALANCE FORWARD|BALANCE LAST STATEMENT|PREVIOUS STATEMENT BALANCE|^SALDO (INICIAL|ANTERIOR)\b/.test(u)) return 'beg';
  if(/ENDING BALANCE|CLOSING BALANCE|NEW BALANCE|BALANCE THIS STATEMENT|^SALDO (FINAL|ACTUAL|NUEVO)\b/.test(u)) return 'end';
  return null;
}
// Record a summary line's figure under its section key. Different lines can share a key (TD
// Bank's "Deposits", "Electronic Deposits" and "Other Credits" are all dep), and their rows all
// land in that one section, so their figures add up; the same label seen again replaces its figure.
function lgSetSummarySection(summary, k, label, count, total){
  var cur=summary.sections[k], parts=(cur && cur.parts || []).filter(function(p){ return p.label!==label; });
  // the same figure printed again in a box beside the summary under a bare "Credits" / "Debits"
  // ("Deposits/Credits (23) $159,448.60" ... "Credits $159,448.60" -- Coastal States Bank)
  if(parts.some(function(p){ return p.total===total && (/^(credits?|debits?)$/i.test(lgNorm(label)) || /^(credits?|debits?)$/i.test(lgNorm(p.label))); })) return;
  parts.push({ label:label, count:count==null?null:count, total:total });
  summary.sections[k]={ label:parts.map(function(p){ return p.label; }).join(' + '),
    count:parts.some(function(p){ return p.count==null; })?null:parts.reduce(function(a,p){ return a+p.count; },0),
    total:parts.reduce(function(a,p){ return a+p.total; },0), parts:parts };
}
// A "row" that is really a balance line inside the transaction table ("01/01 Beginning Balance
// 5,000.00", "Balance Forward"). It is the opening / closing figure, never a transaction.
var LG_BALROW_RE=/^(?:(?:BEGINNING|OPENING|PREVIOUS|STARTING|BEGIN)(?: STATEMENT)? BALANCE|BALANCE (?:FORWARD|BROUGHT FORWARD|LAST STATEMENT)|((?:ENDING|CLOSING|NEW)(?: STATEMENT)? BALANCE))\b/i;
function lgBalanceRow(desc){ var m=lgNorm(desc).match(LG_BALROW_RE); return m?(m[1]?'end':'beg'):null; }

/* ---------- (1) columnar text-layer statement ---------- */
function lgItemRight(it){ return it.x+(it.w||0); }
function lgCharW(it){ return it ? (it.w||0)/Math.max(1,it.s.length) : 0; }
// One text run can hold several cells: split on runs of 2+ spaces, and split a leading row date
// and trailing amounts off a single-spaced run ("01/05 ACH DEPOSIT STRIPE 1,234.56").
function lgSplitRun(s){
  var parts=[], re=/\S+(?: \S+)*/g, m, out=[];
  while((m=re.exec(s))) parts.push({ s:m[0], at:m.index });
  parts.forEach(function(p){
    var toks=[], tr=/\S+/g, t; while((t=tr.exec(p.s))) toks.push({ s:t[0], at:p.at+t.index });
    // "1,234.56 CR": the suffix belongs to the amount
    for(var k=toks.length-1;k>0;k--){ if(/^(CR|DR)$/i.test(toks[k].s) && lgIsMoney(toks[k-1].s)){ toks[k-1]={ s:toks[k-1].s+toks[k].s, at:toks[k-1].at }; toks.splice(k,1); } }
    // a lone "$", "+$" or "-$" before an amount ("DEPOSIT $ 100.00"): the sign belongs to the amount, not the description
    for(var k2=toks.length-2;k2>=0;k2--){ if(/^[+\-−]?\$$/.test(toks[k2].s) && lgIsMoney(toks[k2+1].s) && !/\$/.test(toks[k2+1].s)){ toks[k2]={ s:toks[k2].s+toks[k2+1].s, at:toks[k2].at }; toks.splice(k2+1,1); } }
    if(toks.length<2){ out.push(p); return; }
    // "Sep 14, 2026": the year, after a comma, belongs to the date (without the comma it stays where it is)
    if(toks.length>=3 && LG_MON_TOK_RE.test(toks[0].s) && /^\d{1,2},$/.test(toks[1].s) && /^\d{4}$/.test(toks[2].s) && lgDateTok(toks[0].s+' '+toks[1].s+' '+toks[2].s)){
      toks.splice(0,3,{ s:toks[0].s+' '+toks[1].s+' '+toks[2].s, at:toks[0].at }); }
    else if(toks.length>2 && LG_MON_TOK_RE.test(toks[0].s) && /^\d{1,2},?$/.test(toks[1].s)){ toks.splice(0,2,{ s:toks[0].s+' '+toks[1].s, at:toks[0].at }); }
    // an amount and the date of the next entry across in one run ("575.00 11/16" -- a check register, three to a line)
    if(toks.length===2 && lgIsMoney(toks[0].s) && lgDateTok(toks[1].s)){ out.push(toks[0], toks[1]); return; }
    // an amount and the long reference number after it in one run ("500.00 665240159275" -- a checks grid)
    if(toks.length===2 && lgIsMoney(toks[0].s) && /^\d{8,}$/.test(toks[1].s)){ out.push(toks[0], toks[1]); return; }
    var i0=lgDateTok(toks[0].s)?1:0, i1=toks.length;
    while(i1>i0 && lgIsMoney(toks[i1-1].s)) i1--;
    if(i0===0 && i1===toks.length){ out.push(p); return; }
    if(i0) out.push(toks[0]);
    if(i1>i0) out.push({ s:p.s.slice(toks[i0].at-p.at, toks[i1-1].at-p.at+toks[i1-1].s.length), at:toks[i0].at });
    for(var j=i1;j<toks.length;j++) out.push(toks[j]);
  });
  return out;
}
// Normalise one line's text runs before any column logic:
//  1. some engines fake bold by printing each glyph several times at nearly the same position
//     ("CCCCHHHHEEEECCCCKKKK") -- drop the repeats;
//  2. some place every glyph or word fragment as its own run -- glue runs that touch;
//  3. some print a whole row as one run -- split it into cells (lgSplitRun).
// Ordinary lines pass through as-is.
// A check register's column header: dates, check numbers and amounts only, once or several times
// across ("Date Check No Amount Date Check No Amount", "Date Check# Amount ...").
function lgCheckRegisterHeader(text){
  var w=String(text).toUpperCase().replace(/[^A-Z#]+/g,' ').trim().split(' ');
  return w.length>=3 && w.every(function(x){ return /^(DATE|CHECK#?|NO|#|NUMBER|AMOUNT)$/.test(x); })
    && w.indexOf('DATE')>=0 && w.indexOf('AMOUNT')>=0
    // (Ameris Bank prints its checks under "Number Date Amount Number Date Amount" with no "Checks"
    // heading: the triple printed two or more times across is a check register too)
    && (w.some(function(x){ return /^CHECK/.test(x); }) || /^(NUMBER DATE AMOUNT ?){2,}$/.test(w.join(' ')));
}
// Mail-room marks printed down the left margin, which pdf.js joins to whatever line shares their
// height: a 2D barcode's rows set in a font of the letters A-P ("AKFPDIBKHLGPBMEOEPANEMDK") and
// the sheet's sequence number ("7151 0036637 0002-0010 0000000000000000").
function lgPrintMark(it){ var s=it.s.trim(); return /^[A-P]{16,}$/.test(s) || (it.x<40 && /^\d{3,5} \d{6,8} \d{4}-\d{4}( \d{4,})?$/.test(s)); }
// A mail barcode down the left margin whose font has no character map: a run of private-use glyphs.
// (One glyph on its own is an icon, and stays; so does an icon printed several times over itself.)
function lgBarcodeGlyph(it){ return lgItemRight(it)<45 && /^[\uE000-\uF8FF]+$/.test(it.s.trim()); }
function lgHasBarcode(items){
  var n=0, x=-Infinity;
  items.filter(lgBarcodeGlyph).sort(function(a,b){ return a.x-b.x; }).forEach(function(it){ if(it.x-x>=1){ n+=it.s.trim().length; x=it.x; } });
  return n>=8;
}
function lgCleanLine(ln){
  var items=ln.items||[], out=[], changed=false;
  if(lgHasBarcode(items)){ items=items.filter(function(it){ return !lgBarcodeGlyph(it); }); changed=true; }
  items.forEach(function(it){ if(!it.s.trim() || lgPrintMark(it)) return;
    for(var i=0;i<out.length;i++){ var o=out[i];
      // the same text twice at the same place: keep the wider run (Vision can return a copy 1pt wide)
      if(o.s===it.s && Math.abs(o.x-it.x)<1.5){ if((it.w||0)>o.w){ o.x=it.x; o.w=it.w||0; } return; }
      // shadow printing (Simmons and other engines print a heading 3-4 times a point or so apart,
      // split differently each time): a run lying mostly over an earlier one with the same or
      // contained text is a copy -- keep the longer text
      var ov=Math.min(o.x+o.w, it.x+(it.w||0))-Math.max(o.x, it.x), a=o.s.trim(), b=it.s.trim();
      // the same characters spaced differently ("09/14" over "09/ 14"): one run read twice; the wider is kept
      var a0=a.replace(/\s+/g,''), b0=b.replace(/\s+/g,'');
      if(ov>0.6*Math.min(o.w||1, it.w||1) && a0.length>1 && a0===b0 && a!==b){ if((it.w||0)>o.w){ o.s=it.s; o.x=it.x; o.w=it.w||0; } return; }
      if(ov>0.6*Math.min(o.w||1, it.w||1) && a.length>1 && b.length>1 && (a.indexOf(b)>=0 || b.indexOf(a)>=0)){ if(b.length>a.length){ o.s=it.s; o.x=Math.min(o.x,it.x); o.w=Math.max(o.x+o.w, it.x+it.w)-o.x; } return; }
    }
    out.push({ s:it.s, x:it.x, w:it.w||0, alts:it.alts }); });
  if(out.length!==items.length) changed=true;
  out.sort(function(a,b){ return a.x-b.x; });
  // a two-letter transaction code after a trailing-minus amount ("124.20-SC", Busey's service charge)
  out.forEach(function(o){ var t=o.s.replace(/^(\s*\$?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}-)[A-Z]{2}(\s*)$/,'$1$2'); if(t!==o.s){ o.s=t; changed=true; } });
  // a leading 1 read as a letter by OCR ("L,204.00" -- Associated Bank's scan); a letter before a
  // thousands comma is never anything else
  out.forEach(function(o){ var t=o.s.replace(/^(\s*\$?)[lLI|](,\d{3}(?:,\d{3})*\.\d{2}\s*)$/,'$11$2'); if(t!==o.s){ o.s=t; changed=true; } });
  // a thousands comma read as a point ("10.600.00")
  out.forEach(function(o){ var t=o.s.replace(/^(\s*-?\$?\d{1,3})\.(\d{3})(?:[.,](\d{3}))?(\.\d{2}-?\s*)$/,function(m,a,b,c,d){ return a+','+b+(c?','+c:'')+d; }); if(t!==o.s){ o.s=t; changed=true; } });
  // a mark glued to the end of a date by OCR ("29191* 07/27/2026\u00cd" -- a check register scan)
  out.forEach(function(o){ var t=o.s.replace(/(\b\d{1,2}\/\d{1,2}\/\d{2,4})[^\x00-\x7F]+(?=\s|$)/g,'$1'); if(t!==o.s){ o.s=t; changed=true; } });
  // OCR misreads of the date that opens a row (Ameris Bank scans read with Mac OCR): ")7-06" (the 0
  // read as a bracket), "08:-05", and the date read twice ("08-268-26", or "08-26" | "8-26 ...")
  if(out.length){ var o0=out[0], s0=o0.s.replace(/^\s*[)\]|]\s?(\d-\d\d)(?=\s|$)/,'0$1').replace(/^(\s*\d\d)[:.;]-(\d\d)(?=\s|$)/,'$1-$2').replace(/^(\s*\d\d-\d\d)\d-\d\d(?=\s|$)/,'$1');
    if(s0!==o0.s){ o0.s=s0; changed=true; }
    // a row date read with a space beside its slash ("09/ 14", "9 /14"), on a line that prints an amount: the space
    // goes when what is left is a date. In one run, or split across the first two runs ("09/" | "14 DEPOSIT").
    var money=out.some(function(o){ return o.s.trim().split(/\s+/).some(lgIsMoney); });
    var sd=money && o0.s.match(/^(\s*)(\d{1,2})(?: \/ ?| ?\/ )(\d{1,2})(?=\s|$)/);
    if(sd && lgDateTok(sd[2]+'/'+sd[3])){ o0.s=sd[1]+sd[2]+'/'+sd[3]+o0.s.slice(sd[0].length); changed=true; }
    else if(money && out[1]){ var h0=o0.s.trim(), h1=out[1].s.trim(), hm=null;
      if(/^\d{1,2} ?\/$/.test(h0)) hm=h1.match(/^(\d{1,2})(?=\s|$)/);
      else if(/^\d{1,2}$/.test(h0)) hm=h1.match(/^\/ ?(\d{1,2})(?=\s|$)/);
      var hd=hm && h0.replace(/\D/g,'')+'/'+hm[1];
      if(hd && lgDateTok(hd)){ out.splice(0, 2, { s:hd+h1.slice(hm[0].length), x:o0.x, w:out[1].x+out[1].w-o0.x }); o0=out[0]; changed=true; } }
    var dm0=o0.s.trim().match(/^\d(\d-\d\d)$/); if(dm0 && out[1] && out[1].s.trim().indexOf(dm0[1]+' ')===0){ out[1].s=out[1].s.trim().slice(dm0[1].length+1); out[1].w=Math.max(1, out[1].x+out[1].w-(o0.x+o0.w+4)); out[1].x=Math.max(out[1].x, o0.x+o0.w+4); changed=true; } }
  // mail-sort text printed down the left margin ("213353 23279 1/37 UNQ 09-02-26 CLT", one piece to a
  // row -- Community 1st CU) ahead of a row's date: a page counter, a code of capitals or a lone digit
  if(out.length>=2 && out[0].x<30 && out[1].x-out[0].x>15 && lgDateTok(out[1].s.trim()) && /^(\d{1,3}\/\d{2,3}|[A-Z]{2,4}|\d{1,10}|\d{2}-\d{2}-\d{2})$/.test(out[0].s.trim())){ out.shift(); changed=true; }
  var m=[];
  out.forEach(function(it){ var p=m[m.length-1];
    var glue=p && !/\s$/.test(p.s) && !/^\s/.test(it.s) && it.x-(p.x+p.w)<Math.max(0.5, Math.min(lgCharW(p),lgCharW(it))*0.3)
      // two whole words touching across a digit / letter boundary are two cells ("01/05" "Deposit")
      && !(p.s.length>1 && it.s.length>1 && ((/\d$/.test(p.s) && /^[A-Za-z]/.test(it.s)) || (/[A-Za-z]$/.test(p.s) && /^\d/.test(it.s))));
    // a separate "CR" / "DR" / "-" run right after an amount is that amount's sign
    var sign=p && /^(CR|DR|[+−–-])$/i.test(it.s.trim()) && lgIsMoney(p.s) && it.x-(p.x+p.w)<Math.max(3, lgCharW(p)*2);
    // a lone "+" / "-" run just before an unsigned amount is that amount's sign ("-" | "$100.00")
    var lead=p && /^[+\-−–]$/.test(p.s.trim()) && lgIsMoney(it.s) && !/^\s*[+\-−–(]/.test(it.s) && it.x-(p.x+p.w)<Math.max(2, lgCharW(it)*1.5);
    if(glue||sign||lead){ p.s=p.s.replace(/\s+$/,'')+it.s.trim(); p.w=it.x+it.w-p.x; changed=true; } else m.push({ s:it.s, x:it.x, w:it.w, alts:it.alts }); });
  var sp=[];
  m.forEach(function(it){
    var parts=lgSplitRun(it.s);
    if(parts.length===1 && parts[0].at===0 && parts[0].s===it.s){ sp.push(it); return; }
    var cw=lgCharW(it); changed=true;
    parts.forEach(function(p){ sp.push({ s:p.s, x:it.x+p.at*cw, w:p.s.length*cw }); });
  });
  for(var q=0;q+1<sp.length;q++){ var a1=sp[q], b1=sp[q+1];
    if(LG_MON_TOK_RE.test(a1.s.trim()) && /^\d{1,2},?$/.test(b1.s.trim()) && b1.x-(a1.x+a1.w)<Math.max(16, lgCharW(a1)*4)){ sp.splice(q,2,{ s:a1.s.trim()+' '+b1.s.trim(), x:a1.x, w:b1.x+b1.w-a1.x }); changed=true; } }
  if(!changed){
    // pdf.js can join two runs far apart with no space ("Previous Balance $12,310.60Ending" -- Coastal
    // States Bank): when the line's text holds the same characters as its runs, it is rebuilt from them
    var j=items.map(function(it){ return it.s; }).join(' ');
    if(ln.text!==j && String(ln.text||'').replace(/\s+/g,'')===j.replace(/\s+/g,'') && /\d[A-Za-z]|[a-z]\$/.test(ln.text||'')) return { text:j, items:items };
    return { text:ln.text, items:items };
  }
  return { text:sp.map(function(it){ return it.s; }).join(' '), items:sp };
}
// Column header line ("DATE DESCRIPTION AMOUNT", "Date Description Withdrawals Deposits Balance").
// Returns where each figure column ends, or null. `strict` (no section heading seen yet) needs a
// standalone date / description cell and a standalone column word, so prose never qualifies.
var LG_HDR_DATE_RE=/^(DATE|POST(ED|ING)? DATE|TRANS(ACTION)? DATE|DATE POSTED|DATE PAID|EFFECTIVE DATE|DESCRIPTION|TRANSACTION DESCRIPTION|TRANSACTION DETAILS?|DETAILS?|FECHA|DESCRIPCION)$/;
var LG_HDR_DEB_RE=/^(?:OTHER )?(DEBITS?|DEBITOS|RETIROS|WITHDRAWALS?|SUBTRACTIONS|PAYMENTS|CHARGES|MONEY OUT|(DEBIT|WITHDRAWAL) AMOUNT|AMOUNT DEBIT|(WITHDRAWALS?|DEBITS?|CHECKS) ?(\/|AND) ?(DEBITS?|WITHDRAWALS?))$/;
var LG_HDR_CRED_RE=/^(?:OTHER )?(CREDITS?|CREDITOS|DEPOSITOS|DEPOSITS?|ADDITIONS|MONEY IN|(CREDIT|DEPOSIT) AMOUNT|AMOUNT CREDIT|(DEPOSITS?|CREDITS?) ?(\/|AND) ?(CREDITS?|DEPOSITS?|ADDITIONS))$/;
function lgColumnHeader(items, text, strict){
  if(/\d\.\d\d/.test(text)) return null;
  var H={ amt:null, deb:null, cred:null, bal:null, descX:null }, dateCell=false, n=0, txC=null, clip={}, sheetHd=false;
  // dash: the column's title ends in "-" ("Amount-", "Withdrawal-", "Balance-" -- a credit-union
  // statement platform), so every figure under it carries a "-" that is not a sign
  // (the "-" can be a run of its own after the title: "Amount | - | Balance | -" -- Community 1st CU)
  var lastC=null;
  items.forEach(function(it){ var h=it.s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z\/ ]/g,' ').replace(/\s+/g,' ').trim(), c={ right:lgItemRight(it), x:it.x, dash:/[−–-]\s*$/.test(it.s) };
    // the "and" of a title that wraps, run into it ("OTHER DEBITSAND" over "CHECKS" -- Northwest Bank)
    if(/^(OTHER )?(DEBITS|CREDITS)\s*AND$/.test(h)) h=h.replace(/\s*AND$/,'');
    if(/^[−–-]$/.test(it.s.trim())){ if(lastC && it.x-lastC.right<45) lastC.dash=true; return; }
    lastC=c;
    if(LG_HDR_DATE_RE.test(h)) dateCell=true;
    if(/^(AMOUNT|AMT|TRANSACTION AMOUNT|CANTIDAD|MONTO|IMPORTE)$/.test(h)){ H.amt=c; n++; }
    else if(LG_HDR_DEB_RE.test(h)){ H.deb=c; n++; if(h==='AMOUNT DEBIT') sheetHd=true; }
    else if(LG_HDR_CRED_RE.test(h)){ H.cred=c; n++; if(h==='AMOUNT CREDIT') sheetHd=true; }
    // a column title cut short by its cell ("Amount De" / "Amount Cr" -- a spreadsheet printed to PDF): kept only beside Date and Balance (below)
    else if(h==='AMOUNT DE' || h==='AMOUNT CR'){ clip[h==='AMOUNT DE'?'deb':'cred']=c; }
    // Huntington's Service Charge Detail: "Date | Service Charge (-) | Waives and Discounts (+) | Description"
    else if(/^SERVICE CHARGES?$/.test(h)){ H.deb=c; n++; }
    else if(/^DISCOUNTS?$/.test(h)){ H.cred=c; n++; }
    else if(/BALANCE|^SALDO$|^DIARIO FINAL$|^SALDO DIARIO/.test(h)){ H.bal=c; n++; }
    if(/DESCRIPTION|TRANSACTION DETAIL|^DETAILS?$|PAYEE|MEMO|DESCRIPCION/.test(h) && H.descX==null) H.descX=it.x;
    // where the Date and Status columns start (a table can print its date second: "Description | Date | Status | Amount | Balance")
    if(/^(DATE|POST(ED|ING)? DATE|TRANS(ACTION)? DATE|DATE POSTED|EFFECTIVE DATE|FECHA)$/.test(h) && H.dateX==null) H.dateX=it.x;
    if(h==='STATUS' && H.statusX==null) H.statusX=it.x;
    // the spreadsheet's row number ("Transaction Number", "Transaction #", or cut short: "Transaction Nu")
    if(H.txnNumX==null && /^(TRANSACTION|TRANS|TXN) ?(NUMBER|NUMB?|NU|NO\.?|#)$/i.test(lgNorm(it.s).toUpperCase())) H.txnNumX=it.x;
    else if(h==='TRANSACTION' && !txC) txC=c; });
  // A spreadsheet printed to PDF ("Transaction Number | Date | Description | Memo | Amount Debit | Amount Credit | Balance",
  // its titles cut to the cell width when the export clips them: "Amount De" / "Amount Cr"): Date and Balance beside an
  // Amount Debit / Amount Credit title mark a sheet, whose figures can print with no cents or one decimal ("-45", "123.4")
  if(H.dateX!=null && H.bal){
    if(clip.deb && !H.deb){ H.deb=clip.deb; n++; sheetHd=true; }
    if(clip.cred && !H.cred){ H.cred=clip.cred; n++; sheetHd=true; }
    if(sheetHd) H.sheet=true;
  }
  // a bare "Transaction" column beside a Balance column, and no other figure column, holds the amounts
  // ("Date | Transaction | Balance | Description" -- a credit union); never "Transaction Date" / "Transaction Description"
  if(txC && H.bal && !H.amt && !H.deb && !H.cred){ H.amt=txC; n++; }
  // A row is never a header, though its description can carry the words ("04-20 POS Debit- Business
  // Debit Card ... Checkout.Fast" -- Navy Federal): a header names a figure column and opens with no date
  if(!(H.amt||H.deb||H.cred||H.bal) || (items[0] && lgDateTok(items[0].s))) return null;
  var orig=/\bDATE\b|DESCRIPTION|CHECK|\bFECHA\b/i.test(text) && /\bAMOUNT\b|\bDEBITS?\b|\bCREDITS?\b|\bWITHDRAWALS\b|\bCANTIDAD\b|\bMONTO\b|\bIMPORTE\b/i.test(text);
  var ext=dateCell && n>0;
  if(strict) return (ext && items.length<=12 && (H.amt||H.deb||H.cred||H.bal)) ? H : null;
  return (orig||ext) ? H : null;
}
// Which figure column a money run sits in: nearest header right edge (amounts are right-aligned),
// or none when it is nowhere near a figure column (a figure inside a description).
function lgColOfMoney(it, H){
  var best=null, bd=Infinity, r=lgItemRight(it);
  ['amt','deb','cred','bal'].forEach(function(k){ var h=H&&H[k]; if(!h) return; var d=Math.abs(r-h.right); if(d<bd){ bd=d; best=k; } });
  return bd<=40 ? best : null;
}
// A spreadsheet printed to PDF (H.sheet) prints its figures as the sheet held them: no cents or one decimal ("-45",
// "150", "123.4"), and a memo can run into the debit beside it ("#123456-45.00", "9876543-125"). On such a table only,
// a figure right-aligned within 40pt of the Debit, Credit or Balance column gets its cents, and a glued memo-amount
// near a figure column splits in two: the memo (left, in the description) and the amount as a debit (keeping the
// run's right edge). A run left of the row's date (its transaction number) or in the description is left as it is.
var LG_SHEET_FIG_RE=/^[+\-−–]?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d)?$/;
function lgSheetFigures(items, cols, d0){
  if(!(cols && cols.sheet)) return items;
  function near(it, ks){ var r=lgItemRight(it); return ks.some(function(k){ return cols[k] && Math.abs(r-cols[k].right)<=40; }); }
  var out=[];
  items.forEach(function(it){
    var s=it.s.trim(), g;
    if(it===d0 || (d0 && it.x<d0.x)){ out.push(it); return; }
    if((g=s.match(/^(#?\d{6,})-(\d+(?:\.\d{1,2})?)$/)) && near(it, ['deb','cred','amt'])){
      var w=it.w||0, r=lgItemRight(it), wa=w*(g[2].length+1)/s.length;
      out.push(Object.assign({}, it, { s:g[1], w:w*g[1].length/s.length }));
      it=Object.assign({}, it, { s:'-'+g[2], x:r-wa, w:wa }); s=it.s;
    }
    if(LG_SHEET_FIG_RE.test(s) && near(it, ['deb','cred','bal'])) it=Object.assign({}, it, { s:s.replace(/(\.\d)?$/, function(m){ return m ? m+'0' : '.00'; }) });
    out.push(it);
  });
  return out;
}
function lgTableRight(H){ if(!H) return null; var r=[H.amt,H.deb,H.cred].filter(Boolean).map(function(h){ return h.right; }); return r.length?Math.max.apply(null,r):(H.bal?H.bal.right:null); }
// One combined table (debits and credits together, usually with a running balance): place the
// figures, then decide the direction from the column (Debit / Credit), the printed sign, or --
// for an unsigned single Amount column -- leave it to the running balance (lgSettleSigns).
function lgPickMixed(mons, cols, items){
  var deb=null, cred=null, amt=null, bal=null, wide=false;
  if(cols && (cols.amt||cols.deb||cols.cred||cols.bal)){
    mons.forEach(function(it){ var k=lgColOfMoney(it, cols); if(k==='deb') deb=deb||it; else if(k==='cred') cred=cred||it; else if(k==='amt') amt=amt||it; else if(k==='bal') bal=it; });
    if(!deb && !cred && !amt){ var rest=mons.filter(function(it){ return it!==bal && lgColOfMoney(it, cols)!==null; }); if(rest.length) amt=rest[rest.length-1]; }
    // A header set in another font or size can end well off the figures under it (41-60pt): with
    // nothing within 40pt of a column, the rightmost figure within 60pt of AMOUNT that is nearer it
    // than BALANCE -- the widening single-direction sections use. Not a figure with words after it
    // (inside a description); a "$" set apart before the balance is not a word.
    if(!deb && !cred && !amt && cols.amt){
      for(var w=mons.length-1; w>=0; w--){ var it=mons[w], r=lgItemRight(it), da=Math.abs(r-cols.amt.right);
        if(it===bal || da>60 || (cols.bal && !(da<Math.abs(r-cols.bal.right)))) continue;
        if(items && items.some(function(o){ return o.x>it.x && o!==bal && o.s.trim()!=='$' && !lgIsMoney(o.s); })) continue;
        amt=it; wide=true; break; }
    }
  } else if(mons.length>=2){ bal=mons[mons.length-1]; amt=mons[mons.length-2]; }
  else amt=mons[0];
  if(deb && cred) return null;
  var used=[deb,cred,amt,bal].filter(Boolean);
  // figures under a dash-titled column lose that "-" (it marks the column, not the sign)
  function plain(it, k){ return it && cols && cols[k] && cols[k].dash ? Object.assign({}, it, { s:it.s.replace(/\s*[−–-]\s*$/,'') }) : it; }
  deb=plain(deb,'deb'); cred=plain(cred,'cred'); amt=plain(amt,'amt'); bal=plain(bal,'bal');
  if(deb) return { amt:deb, bal:bal, kind:'debit', src:'column', used:used };
  // (a figure printed with a minus is a withdrawal wherever it lands: OCR can place Ameris Bank's
  // "-1,379.81" far right of its Subtractions column, nearer the Additions edge)
  if(cred && lgCents(cred.s)<0) return { amt:cred, bal:bal, kind:'debit', src:'printed', used:used };
  if(cred) return { amt:cred, bal:bal, kind:'credit', src:'column', used:used };
  if(!amt) return { amt:null, bal:bal, used:used };
  var c=lgCents(amt.s), printed=c<0 || /CR\s*$/i.test(amt.s) || /^\s*\+|\+\s*$/.test(amt.s);   // ("1,500.00+": Central Bank Illinois signs both directions)
  return { amt:amt, bal:bal, kind:c<0?'debit':'credit', src:printed?'printed':'assumed', used:used, wide:wide };
}
// Rows whose direction the layout could not tell (an unsigned figure in a single Amount column)
// take it from the bank's own running balance: between two printed balances the signed amounts
// must add up exactly. A segment is settled only when exactly one sign assignment fits; anything
// else stays "assumed" and the integrity checks say so. Both list orders are tried.
function lgSettleSigns(rows, opening){
  var seq0=rows.filter(function(r){ return r.mixed; });
  if(!seq0.some(function(r){ return r.signSource==='assumed'; })) return;
  function attempt(seq){
    var anchor=opening, seg=[], set=[], ok=0;
    seq.forEach(function(r){
      seg.push(r);
      if(r.balance==null) return;
      if(anchor!=null){
        var unk=seg.filter(function(x){ return x.signSource==='assumed'; });
        var need=r.balance-anchor-seg.filter(function(x){ return x.signSource!=='assumed'; }).reduce(function(s,x){ return s+(x.kind==='credit'?1:-1)*x.cents; },0);
        if(unk.length && unk.length<=12){
          var hit=null, n=0;
          for(var mask=0; mask<(1<<unk.length) && n<2; mask++){ var s=0; for(var i=0;i<unk.length;i++) s+=(mask&(1<<i))?unk[i].cents:-unk[i].cents; if(s===need){ hit=mask; n++; } }
          if(n===1){ for(var j=0;j<unk.length;j++) set.push([unk[j], (hit&(1<<j))?'credit':'debit']); ok+=unk.length; }
        }
      }
      anchor=r.balance; seg=[];
    });
    return { ok:ok, set:set };
  }
  var a=attempt(seq0), d=attempt(seq0.toReversed()), best=d.ok>a.ok?d:a;
  best.set.forEach(function(p){ p[0].kind=p[1]; p[0].section=p[1]==='credit'?'dep':'wd'; p[0].signSource='balance'; });
}
// opts (optional, for lgGeometryRead): { trace:[] } receives a record of every line read (its cleaned
// items, whether a rule took it and why not, the section it is in, the rows it gave); { period } dates
// the rows when the statement prints no period lgFindPeriod or the summary's dated balances give.
function lgParseColumnar(pages, opts){
  var acct=null, prevAsOf=null, begAsOf=null, curAsOf=null, begOn=null, endOn=null, carry=null, mainAcct=null, otherAcct=null, pendBal=null, aboveDesc=null, share=null, shareName=null, shareStart=0, droppedShare=null, blk=0;
  var rows=[], summary={ sections:{} }, daily={}, dailyOrder=[], pageMarks=[], unclaimed=[], sumParentX=null, pendDated=null, hdrAt=null, stmtOn=null, catSum=null, loanPart=false, multiDate=0;
  function pageText(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }
  // The period is looked for on the first two pages. Text further on is the fallback, taken only
  // when the summary's dated balance lines give none: a promotion inserted at the back ("Offer valid
  // September 1 – December 31, 2026" -- Hanmi) is not the statement's period.
  var period=lgFindPeriod(pages.slice(0,2).map(pageText).join('\n')), periodLate=period?null:lgFindPeriod(pages.map(pageText).join('\n'));
  acct=lgFindAccount(pages.slice(0,2).map(pageText).join('\n'));
  var sec=null, cols=null, secRowsOnPage=0, dashBal=false;
  function setBal(k, c){ if(k==='beg' && summary.beginning==null) summary.beginning=c; if(k==='end' && summary.ending==null) summary.ending=c; }
  var usedLines=[], totalDays=null;
  function bothTotals(day){
    if(!totalDays){ totalDays={}; pages.forEach(function(pg){ (pg.lines||[]).forEach(function(l){ var m=lgRunText(l).match(/^(.{3,12}?) Total (Deposits|Credits|Withdrawals|Debits) /i), d=m && lgDateTok(m[1]);
      if(d) totalDays[d.mmdd]=(totalDays[d.mmdd]||0)|(/^[dc][er][pe][od]/i.test(m[2])?1:2); }); }); }
    return totalDays[day]===3; }
  pages.forEach(function(pg,pi){
    // A page with nothing on it but its number (the blank back of a sheet -- Pinnacle's page 2)
    // is passed over: the section running when it began still runs after it.
    if(!(pg.lines||[]).some(function(l){ return !/^\s*Page \d+ of \d+\s*$/i.test(l.text||''); })){
      (pg.lines||[]).forEach(function(l){ var pm=String(l.text).trim().match(/^Page (\d+) of (\d+)$/i); if(pm) pageMarks.push({ page:pi+1, n:+pm[1], of:+pm[2] }); });
      return;
    }
    // A section runs on over a page break when the bank does not print its heading again --
    // but only while its table was still going at the foot of the previous page.
    // (a heading and its column header at the foot of a page, every row on the next, also count:
    // "OTHER WITHDRAWALS/DEBITS: (23 TOTALING ...)" / "Effective Posted DESCRIPTION AMOUNT" -- Global Federal CU)
    if(sec && !(sec.open && (secRowsOnPage>0 || cols))){ sec=null; cols=null; }
    secRowsOnPage=0;
    var lastRow=null, lastRowY=null, rowsOnPage=0; aboveDesc=null;
    (pg.lines||[]).forEach(function(ln0, li){
      var cl=lgCleanLine(ln0), text=cl.text, items=cl.items, why=null, n0=rows.length;
      function push(r){ r.page=pi+1; r.blk=blk; rows.push(r); rowsOnPage++; secRowsOnPage++; lastRow=r; lastRowY=ln0.y; }
      var done=(function(){
        // A balance summary printed as a small table: the labels on the lines above, the figures
        // on one line below them ("Beginning | Deposits and | Checks and other | Ending" over
        // "balance | other additions | deductions | balance", then "152,629.77 283,960.55
        // 434,218.37 2,371.95" -- PNC). Each figure takes the label nearest to it.
        // (the figures can follow the account number: "1821375464 | $157,161.99 | $154,178.35 |
        // -$272,692.51 | $38,647.83" under "Account number | Beginning balance | Total credits | Total
        // debits | Ending balance" -- Wells Fargo; its "Total credits" / "Total debits" are read too)
        var figs=items.filter(function(it){ return lgIsMoney(it.s); });
        // (and an account type left of the figures: "1234567890 | CHECKING | $1,000.00 | ... | $1,265.00" under "Account | Type |
        // Beginning Balance | Deposits | Interest Paid* | Withdrawals | Fees | Ending Balance" -- a "Summary of Account(s)" table)
        var fig0=figs.length ? Math.min.apply(null, figs.map(function(f){ return f.x; })) : 0;
        if((summary.beginning==null || summary.ending==null) && figs.length>=2 && items.every(function(it){ return lgIsMoney(it.s) || /^\d{6,17}$/.test(it.s.trim()) || (it.x<fig0 && /^[Xx*•\-]{2,13}\d{4,17}$/.test(it.s.trim())) || (it.x<fig0 && /^[A-Za-z][A-Za-z &\/-]{1,30}$/.test(it.s.trim())); })){
          for(var up=1; up<=3 && li-up>=0; up++){
            // (and "Opening Balance | Closing Balance | Deposits | Withdrawals" over its four figures)
            var labs=(lgCleanLine(pg.lines[li-up]).items||[]), lb=labs.filter(function(it){ return /^(Beginning|Previous)( Balance)?\b|^Opening Balance$/i.test(it.s.trim()); })[0], le=labs.filter(function(it){ return /^(Ending\b|Balance This Statement$|Closing Balance$)/i.test(it.s.trim()); })[0];
            if(!lb || !le) continue;
            var near=function(lab){ return figs.toSorted(function(a,b){ return Math.abs((a.x+(a.w||0)/2)-(lab.x+(lab.w||0)/2))-Math.abs((b.x+(b.w||0)/2)-(lab.x+(lab.w||0)/2)); })[0]; };
            var vb=near(lb), ve=near(le);
            // (a text cell or a masked account only under a Type column: an account list's product name beside two figures is another account's)
            var texty=items.some(function(it){ return !lgIsMoney(it.s) && !/^\d{6,17}$/.test(it.s.trim()); });
            if(vb && ve && vb!==ve && vb.x<ve.x && items.every(function(it){ return lgIsMoney(it.s) || it.x<vb.x; }) && (!texty || labs.some(function(it){ return /^Type$/i.test(it.s.trim()); }))){
              if(summary.beginning==null) summary.beginning=lgCents(vb.s); if(summary.ending==null) summary.ending=lgCents(ve.s);
              var ltc=labs.filter(function(it){ return /^(Total credits|Deposits)$/i.test(it.s.trim()); })[0], ltd=labs.filter(function(it){ return /^(Total debits|Withdrawals)$/i.test(it.s.trim()); })[0];
              if(ltc && ltd){ var vc=near(ltc), vd=near(ltd); if(vc && vd && [vb,ve,vc,vd].filter(function(v,i,a){ return a.indexOf(v)===i; }).length===4){ summary.aggregate={ credit:{ count:null, total:Math.abs(lgCents(vc.s)) }, debit:{ count:null, total:Math.abs(lgCents(vd.s)) } }; } }
              // its Fees and Interest Paid columns: kept out of the Withdrawals and Deposits totals, as lgIntegrity allows for
              var lfe=labs.filter(function(it){ return /^Fees$/i.test(it.s.trim()); })[0], lip=labs.filter(function(it){ return /^Interest Paid\*?$/i.test(it.s.trim()); })[0];
              if(lfe && near(lfe)!==vb && near(lfe)!==ve) summary.serviceCharge=Math.abs(lgCents(near(lfe).s));
              if(lip && near(lip)!==vb && near(lip)!==ve) summary.interestPaid=Math.abs(lgCents(near(lip).s));
              return true; }
            break;
          }
        }
        // An account's own heading ("¡ TRUIST SIMPLE BUSINESS CHECKING 1340008762936"). The first
        // names the statement's account; one with another number after rows have been read starts
        // a second account in the same file (Truist prints the money market account after the
        // checking account), and nothing from there on belongs to this ledger.
        if(otherAcct) return true;
        if(usedLines.indexOf(ln0)>=0) return true;
        // (D5) a credit union's "Courtesy Pay Cap Reached" notice is information, not a transaction: with no dollar
        // figure it is passed over (never the tail of the row above); with one it is never read as a row, and a line
        // that looks like a row is left unclaimed
        if(/\bCAP REACHED\b/i.test(text)){
          if(!items.some(function(it){ return lgIsMoney(it.s); }) && !/\$\s?[\d,]*\.\d\d/.test(text)) return true;
          why='a "Cap Reached" notice with a dollar figure, not read as a transaction'; return false;
        }
        var nt=lgNorm(text), dh, dU=nt.toUpperCase();
        // a heading that shares its line with its count and total: "Withdrawals and Other Charges  267
        // Withdrawals and other Charges for -$1,250.00" (Wright-Patt CU)
        if((dh=nt.match(/^(Withdrawals and Other Charges|Deposits and Other Credits|Summary by Check Number)\b.*? (\d+) (?:Withdrawals and other Charges|Deposits and other Credits|Checks Cleared) for -?\$?-?([\d,]+\.\d\d)$/i))){
          // (the check summary's total is not set: on other statements that list repeats checks already read)
          if(!/^S/i.test(dh[1])) lgSetSummarySection(summary, /^W/i.test(dh[1])?'wd':'dep', dh[1], +dh[2], lgCents(dh[3]));
          text=dh[1]; items=[Object.assign({}, items[0], { s:dh[1] })]; }
        else if((dh=nt.match(/^(Summary by Check Number) \* Asterisk\b/i))){ text=dh[1]; items=[Object.assign({}, items[0], { s:dh[1] })]; }
        // "42 Deposits/Credits.. 5,200.00 + Minimum Balance.. 400.00" between "Balance Forward From 09/01/2026
        // 1,000.00 ..." and "Ending Balance As Of 09/30/2026 2,300.00 ...": the summary shares its lines with statistics
        if(!rows.length){
          if((dh=dU.match(/^(\d+) (DEPOSITS\/CREDITS|WITHDRAWALS\/DEBITS)[ .]+\$?([\d,]+\.\d\d) ?[-+]/))){ (summary.aggregate=summary.aggregate||{})[dh[2][0]==='D'?'credit':'debit']={ count:+dh[1], total:lgCents(dh[3]) }; return true; }
          if(!catSum && summary.beginning==null && (dh=dU.match(/^BALANCE FORWARD FROM (\d{1,2}\/\d{1,2}\/\d{4}) (-?[\d,]*\.\d\d-?)(?= |$)/))){ summary.beginning=lgCents(dh[2]); begAsOf=dh[1]; return true; }
          if(summary.ending==null && (dh=dU.match(/^ENDING BALANCE AS OF (\d{1,2}\/\d{1,2}\/\d{4}) (-?[\d,]*\.\d\d-?) [A-Z]/))){ summary.ending=lgCents(dh[2]); curAsOf=dh[1]; return true; }
          // two columns of labels: "Low balance $890.00 Total subtractions 1,475.00", "Average balance $2,560.00
          // Ending balance $3,030.00" (Northern Bank)
          if((dh=dU.match(/^(?:(?:ENCLOSURES|LOW BALANCE|AVERAGE BALANCE|AVG COLLECTED BALANCE|ACCOUNT NUMBER)\b.*)?(TOTAL ADDITIONS|TOTAL SUBTRACTIONS|BEGINNING BALANCE|ENDING BALANCE):? (-?\$?[\d,]*\.\d\d-?)$/) || dU.match(/^\d{6,17} (BEGINNING BALANCE): (-?\$?[\d,]*\.\d\d-?)$/))){
            if(dh[1][0]==='B'){ if(summary.beginning==null) summary.beginning=lgCents(dh[2]); }
            else if(dh[1][0]==='E'){ if(summary.ending==null) summary.ending=lgCents(dh[2]); }
            else (summary.aggregate=summary.aggregate||{})[dh[1]==='TOTAL ADDITIONS'?'credit':'debit']={ count:null, total:Math.abs(lgCents(dh[2])) };
            return true; }
        }
        // A line of credit printed after the checking account ("BUSINESS RESERVE LINE" with its own
        // previous and new balance, payment and interest -- U.S. Bank) is another account.
        if(rows.length && /^BUSINESS RESERVE LINE$/.test(lgNorm(text))){ otherAcct='reserve line'; return true; }
        // A credit union's shares, each under its own heading with its own table ("BUSINESS STAR
        // SAVINGS - 0000", "ELITE BUSINESS CHECKING - 0070", "... - 0070 (Continued)" on later pages
        // -- Citadel). The share whose table has rows is the ledger: a share before it with no rows
        // (a savings share holding $1.00) gives up its balances; another share after rows is a
        // second account.
        // Suncoast prints "BUSINESS REGULAR SAVINGS Suffix 0000" / "BUSINESS SMART CHECKING Suffix 0050",
        // the savings share with a few rows of its own: a checking share after a savings share is the
        // ledger, and the savings share's rows and balances are left out of it.
        var shm=(items[0]||{}).s && items[0].s.trim().match(/^([A-Z][A-Z&' -]*\b(?:CHECKING|SAVINGS|SHARES?|MONEY MARKET)\b[A-Z&' ]*?) (?:-|Suffix) (\d{4})( \([Cc]ontinued\))?$/);   // ("BUSINESS NON-INTEREST CHECKING - 0012" -- Advia CU)
        // ("ID 0001 PRIMARY SHARE" / "ID 0050 SIMPLY FREE BUS CHECKING" -- a credit union whose share number leads)
        if(!shm){ var shm2=(items[0]||{}).s && items[0].s.trim().match(/^ID (\d{4}) ([A-Z][A-Z&' ]*\b(?:CHECKING|SAVINGS|SHARES?|MONEY MARKET|SHARE DRAFT)\b[A-Z&' ]*)$/); if(shm2) shm=[shm2[0], shm2[2], shm2[1]]; }
        // ("PRIME SHARE ID 0000" / "BUSINESS PLUS CHECKING ID 0001", each sharing its line with its beginning balance -- Community 1st CU)
        // ("FREE BUSINESS CHECKING-E WENAT ID: 10" / "FREE BUSINESS CHECKING-QUINCY ID: 11": one member number, a share per store)
        if(!shm){ var shm3=(items[0]||{}).s && items[0].s.trim().match(/^([A-Z][A-Z&' -]*\b(?:CHECKING|SAVINGS|SHARES?|MONEY MARKET|SHARE DRAFT|LOAN|LOC)\b(?:-? ?[A-Z&' ]*?)?) ID:? (\d{2,4})$/); if(shm3) shm=shm3; }
        // (the same heading read as one run with its balance: "BUSINESS CHECKING ID 0001 BEGINNING BALANCE $1,000.00",
        // "SHARE ID 76 REGULAR SAVINGS BEGINNING BALANCE $25.00" -- the whole line, LG_ACCT_ID_BEG_RE)
        var shBeg=null;
        if(!shm){ var shm4=lgNorm(text).match(LG_ACCT_ID_BEG_RE); if(shm4){ shm=[shm4[0], lgNorm(shm4[1]+(shm4[3]?' '+shm4[3]:'')), shm4[2]]; shBeg=shm4[4]; } }
        if(shm){
          var savThenChk=share && shm[2]!==share && rows.length && /SAVINGS|\bSHARES?$/.test(shareName||'') && /CHECKING|SHARE DRAFT/.test(shm[1]) && !rows.slice(0,shareStart).length;
          if(savThenChk){ droppedShare=share; rows.splice(shareStart); for(var dk0 in daily) delete daily[dk0]; dailyOrder.length=0; }
          if(!share || savThenChk || (shm[2]!==share && !rows.length)){
            if(share){ summary.beginning=null; summary.ending=null; summary.aggregate=null; begOn=null; endOn=null; }
            // the first share keeps a column header printed above its heading (Numerica: "Post Eff Transaction
            // Description Amount Balance" / "FREE BUSINESS CHECKING-E WENAT ID: 10")
            if(share){ sec=null; cols=null; lastRow=null; }
            share=shm[2]; shareName=shm[1]; shareStart=rows.length;
          } else if(shm[2]!==share){ otherAcct=shm[2]; return true; }
          if(shBeg!=null){ setBal('beg', lgCents(shBeg)); return true; }
          if(items.length<2) return true;
          items=items.slice(1); text=items.map(function(it){ return it.s; }).join(' ');
        }
        // "07/01/2026 BEGINNING BALANCE $2,433.60" / "07/31/2026 ENDING BALANCE $16,690.36" (Citadel)
        var dbl=text.match(/^(\d{1,2}\/\d{1,2}\/\d{2,4}) (BEGINNING|OPENING|ENDING|CLOSING) BALANCE:? (-?\$?-?[\d,]+\.\d{2}-?)$/i);
        if(dbl){
          if(/^(BEGINNING|OPENING)$/i.test(dbl[2])){ setBal('beg', lgCents(dbl[3])); begOn=begOn||dbl[1]; } else { setBal('end', lgCents(dbl[3])); endOn=endOn||dbl[1]; }
          return true;
        }
        // "34 DEPOSITS = $137,365.88   103 WITHDRAWALS = $-123,109.12": counts and totals by direction
        var aggs=[], agre=/(\d+) (DEPOSITS?|WITHDRAWALS?) = \$?(-?\$?[\d,]+\.\d{2})/gi, agm;
        while((agm=agre.exec(text))) aggs.push(agm);
        if(aggs.length && !text.replace(agre,'').trim()){
          summary.aggregate=summary.aggregate||{};
          aggs.forEach(function(a){ summary.aggregate[/^DEPOSIT/i.test(a[2])?'credit':'debit']={ count:+a[1], total:Math.abs(lgCents(a[3])) }; });
          return true;
        }
        // a share's own totals, under its rows: "3 Total Deposits for: BUSINESS CHECKING $1,500.00" (a credit union)
        var tdf=lgNorm(text).match(/^(\d+) Total (Deposits|Withdrawals) for:?.*?\s(-?\$?-?[\d,]+\.\d{2}-?)$/i);
        if(tdf){ summary.aggregate=summary.aggregate||{}; summary.aggregate[/^d/i.test(tdf[2])?'credit':'debit']={ count:+tdf[1], total:Math.abs(lgCents(tdf[3])) }; return true; }
        // "ACCOUNT #" with the number printed under it (Citadel)
        if(!acct && items.some(function(it){ return /^ACCOUNT\s*(#|NUMBER|NO\.?)$/i.test(it.s.trim()); })){
          var alab=items.filter(function(it){ return /^ACCOUNT\s*(#|NUMBER|NO\.?)$/i.test(it.s.trim()); })[0], anext=(pg.lines||[])[li+1];
          var anum=anext && (lgCleanLine(anext).items||[]).filter(function(it){ return /^\d{6,17}$/.test(it.s.trim()) && Math.abs(it.x-alab.x)<=8; })[0];
          if(anum) acct=anum.s.trim();
        }
        // "Balance 9/01/26" with its figure printed under it, at the same x, a line or two down
        // (Pinnacle's summary box: "Balance 9/01/26 | Summary" / "-$1,650.44"): the first is the
        // opening balance on the period's first day, the second the closing balance on its last.
        // (the closing label shares its line with "Interest +$0.00", read here no further)
        var blab=items.filter(function(it){ return /^Balance \d{1,2}\/\d{1,2}\/\d{2,4}$/i.test(it.s.trim()); })[0];
        if(blab && !rows.length){
          var bfig=null, bline=null;
          for(var bj=li+1; bj<Math.min((pg.lines||[]).length, li+4) && !bfig; bj++){
            bfig=(lgCleanLine(pg.lines[bj]).items||[]).filter(function(it){ return lgIsMoney(it.s) && Math.abs(it.x-blab.x)<=4; })[0]||null; bline=pg.lines[bj];
          }
          if(bfig){
            var bday=blab.s.trim().match(/(\d{1,2}\/\d{1,2}\/\d{2,4})$/)[1]; usedLines.push(bline);
            if(summary.beginning==null){ summary.beginning=lgCents(bfig.s); begOn=begOn||bday; }
            else if(summary.ending==null){ summary.ending=lgCents(bfig.s); endOn=endOn||bday; }
            return true;
          }
        }
        // (and in title case with a dash: "Business Checking - 7000000001", "Mbr Business Savings -
        // 3229534023" -- Navy Federal, which lists each of the member's accounts in turn)
        var noMoney=!items.some(function(it){ return lgIsMoney(it.s); });
        var ah=noMoney && (text.match(/^[^a-z\d]*\b(?:[A-Z\d]+ )*(?:CHECKING|SAVINGS|MONEY MARKET)\b[^a-z\d]*?(\d{8,17})\s*$/)
          || lgNorm(text).match(/^(?:[A-Z][A-Za-z]* )*(?:Checking|Savings|Money Market)(?: Account)? - (\d{8,17}|[Xx*•]{2,13}\d{4,17})$/));
        if(ah){
          if(!mainAcct){ mainAcct=ah[1]; acct=ah[1]; sec=null; cols=null; lastRow=null; }
          else if(ah[1]!==mainAcct && rows.length) otherAcct=ah[1];
          return true;
        }
        // Summary lines in "PREVIOUS BALANCE / PLUS n DEPOSITS / LESS n CHECKS / CURRENT BALANCE" form
        var U=text.toUpperCase(), sm;
        // Wells Fargo in Spanish: "Saldo inicial al 5/1 $2,417.72", "Depósitos/Créditos 54,772.60",
        // "Retiros/Débitos - 52,429.41", "Saldo final al 5/31 (mes/dia) $4,760.91" (the customer's
        // name can follow the figure with no space), and each account's own "Número de cuenta: n"
        // -- a second number after rows is a second account, not read
        var UA=U.normalize('NFD').replace(/[\u0300-\u036f]/g,''), SPD='(?: AL \\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)?(?: \\(MES\\/DIA\\))?\\s*\\$?\\s*(-?[\\d,]+\\.\\d{2})';
        // (and Chase in English: "L & E PALLETS AND LUMBER, INC. Account Number: 000003799680815" heading the
        // linked savings account printed after the checking account's rows)
        // an online page's column totals under its Deposits/Credits and Withdrawals/Debits columns
        // ("Totals $27,957.47 $25,778.57", printed once a page -- Wells Fargo's account activity)
        var tot2=cols && cols.cred && cols.deb && UA.match(/^TOTALS \$?([\d,]+\.\d\d) \$?([\d,]+\.\d\d)$/);
        if(tot2){ var credFirst=(cols.cred.right||cols.cred.x||0)<(cols.deb.right||cols.deb.x||0);
          if(!summary.sections.dep) lgSetSummarySection(summary,'dep','Totals (deposits/credits)',null,lgCents(credFirst?tot2[1]:tot2[2]));
          if(!summary.sections.wd) lgSetSummarySection(summary,'wd','Totals (withdrawals/debits)',null,lgCents(credFirst?tot2[2]:tot2[1]));
          return true; }
        // a balance label with its figure on the next line after the date ("Beginning balance" / "on April 1,
        // 2026 $12,608.88" -- Comerica, whose contact column runs on the same lines)
        var blab=UA.match(/^(BEGINNING|ENDING) BALANCE\b/); if(blab) pendBal=blab[1];
        var onb=pendBal && UA.match(/^ON [A-Z]+ \d{1,2}, \d{4} \$?(-?[\d,]+\.\d{2})/);
        if(onb){ if(pendBal==='BEGINNING'){ if(summary.beginning==null) summary.beginning=lgCents(onb[1]); } else if(summary.ending==null) summary.ending=lgCents(onb[1]); pendBal=null; return true; }
        var nca=UA.match(/NUMERO DE CUENTA:\s*(\d{8,17})\b/) || UA.match(/(?:\b|SUMMARY)ACCOUNT NUMBER:\s*(\d{8,17})(?:\s*\(PRIMARY ACCOUNT\))?\s*$/);   // (Wells Fargo's combined statement names the checking account "(primary account)")
        if(nca){ if(!mainAcct){ mainAcct=nca[1]; acct=nca[1]; } else if(nca[1]!==mainAcct && rows.length){ otherAcct=nca[1]; return true; } }
        if(summary.beginning==null && (sm=UA.match(new RegExp('^SALDO (?:INICIAL|ANTERIOR)'+SPD)))){ summary.beginning=lgCents(sm[1]); return true; }
        if(summary.ending==null && (sm=UA.match(new RegExp('^SALDO FINAL'+SPD)))){ summary.ending=lgCents(sm[1]); return true; }
        if((sm=UA.match(/^DEPOSITOS\/CREDITOS\s+\$?([\d,]+\.\d{2})/))){ lgSetSummarySection(summary,'dep','Depósitos/Créditos',null,lgCents(sm[1])); return true; }
        if((sm=UA.match(/^RETIROS\/DEBITOS\s+-?\s*\$?([\d,]+\.\d{2})/))){ lgSetSummarySection(summary,'wd','Retiros/Débitos',null,lgCents(sm[1])); return true; }
        // (an overdrawn balance prints its sign ahead of the "$": "-$11,663.32"). "Previous balance
        // as of 07/31" is dated the day before the period; ConnectOne's "Beginning Balance as of
        // 08/01/26" is dated its first day.
        // after the account's rows, the balance block of a line of credit printed in the same file ("Previous Balance
        // 10,000.00" over "Credit Limit 10,000.00") is not the account's
        if(rows.length && !loanPart && /\b(PREVIOUS|BEGINNING|OPENING)\b.*\bBALANCE\b/.test(U) && (pg.lines||[]).slice(li, li+5).some(function(l){ return /\bCREDIT LIMIT\b/i.test(l.text); })) loanPart=true;
        var late=loanPart && summary.beginning!=null && summary.ending!=null;
        // (a label ending in a colon gives the account's figure once, before its rows, and not from a box of another kind, such as a
        // card summary further on with its own "Your Previous Balance:")
        var colonFig=/:[ .=]*-?\$?-?[\d,]+\.\d{2}[-+]?$/.test(U), colonOk=function(got){ return !colonFig || (got==null && !rows.length && !(sec && (sec.kind==='other' || sec.kind==='images'))); };
        if(!late && colonOk(summary.beginning) && (sm=U.match(/^(?:YOUR )?(PREVIOUS|BEGINNING|OPENING)(?: STATEMENT| LEDGER)? BALANCE(?: AS OF (\d{1,2}\/\d{1,2}\/\d{2,4}))?[ .:=]*(-?\$?-?[\d,]+\.\d{2}[-+]?)$/))){ summary.beginning=lgCents(sm[3]); if(sm[2]){ if(sm[1]==='PREVIOUS') prevAsOf=sm[2]; else begAsOf=sm[2]; } return true; }
        if(!late && colonOk(summary.ending) && (sm=U.match(/^(?:YOUR )?(?:CURRENT|ENDING|CLOSING|NEW)(?: STATEMENT)? BALANCE(?: AS OF (\d{1,2}\/\d{1,2}\/\d{2,4}))?[ .:=]*(-?\$?-?[\d,]+\.\d{2}[-+]?)$/))){ summary.ending=lgCents(sm[2]); if(sm[1]) curAsOf=sm[1]; return true; }
        // "Previous statement on 7/31/26 1,500.00" (Central Bank Illinois), the day before the period
        if(summary.beginning==null && (sm=U.match(/^PREVIOUS STATEMENT ON (\d{1,2}\/\d{1,2}\/\d{2,4}) (-?\$?-?[\d,]*\.\d{2}-?)$/))){ summary.beginning=lgCents(sm[2]); prevAsOf=sm[1]; return true; }
        // "Category | Number | Amount" (Cornerstone National, River Bank & Trust and others on the same
        // platform): one line per kind of item between "Balance Forward From" and "Ending Balance On", each
        // credit marked with a trailing "+". The kinds are the bank's own, so they are added up by direction.
        if(!rows.length && /^CATEGORY NUMBER AMOUNT$/.test(U)){ catSum={ credit:0, debit:0 }; return true; }
        if(catSum){
          if((sm=U.match(/^BALANCE FORWARD FROM (\d{1,2}\/\d{1,2}\/\d{2,4}) (-?[\d,]*\.\d{2} ?[-+]?)$/))){ summary.beginning=lgCents(sm[2]); prevAsOf=sm[1]; return true; }
          if((sm=U.match(/^ENDING BALANCE ON (\d{1,2}\/\d{1,2}\/\d{2,4}) (-?[\d,]*\.\d{2} ?[-+]?)$/))){ summary.ending=lgCents(sm[2]); curAsOf=sm[1];
            summary.aggregate={ credit:{ count:null, total:catSum.credit }, debit:{ count:null, total:catSum.debit } }; catSum=null; return true; }
          if((sm=U.match(/^[A-Z][^\d]*?(?: \d+)? ([\d,]*\.\d{2}) ?(\+?)$/))){ catSum[sm[2]?'credit':'debit']+=lgCents(sm[1]); return true; }
          catSum=null;
        }
        if(!curAsOf && (sm=U.match(/\bSTATEMENT DATE:? (\d{1,2}\/\d{1,2}\/\d{2,4})$/))) stmtOn=sm[1];
        // KeyBank dates the label itself, and the customer's name can share the line: "ITAI PEARL INC
        // Beginning balance 5-31-26 $9,095.44" / "Ending balance 6-30-26 $20,446.23"
        // (First National Bank Texas: "Beginning Balance 9/01/26 900.36", "** Ending Balance 9/30/26 3,731.72 **")
        if(summary.beginning==null && (sm=U.match(/\bBEGINNING BALANCE (\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}) (-?\$?-?[\d,]+\.\d{2}[-+]?)(?: \*\*)?$/))){ summary.beginning=lgCents(sm[2]); if(/\//.test(sm[1])) begOn=begOn||sm[1]; else prevAsOf=prevAsOf||sm[1].replace(/-/g,'/'); return true; }   // (KeyBank's "6-30-26" is the previous statement's last day)
        if(summary.ending==null && (sm=U.match(/^(?:\*\* )?ENDING BALANCE (\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}) (-?\$?-?[\d,]+\.\d{2}[-+]?)(?: \*\*)?$/))){ summary.ending=lgCents(sm[2]); if(/\//.test(sm[1])) endOn=endOn||sm[1]; else curAsOf=curAsOf||sm[1].replace(/-/g,'/'); return true; }
        // "Previous Balance 40,040.12   Days in the statement period 31": a second column of
        // statistics may follow the figure; "17 Deposits/Credits 169,535.00": the count leads
        if(!/^\d{1,2}[\/-]\d{1,2}\b/.test(U)){
          // "Service Charge 10.00  Interest Paid .00", "LESS CYCLE SERVICE CHARGE $16.40" (First
          // Security Bank): some summaries keep these out of the Checks/Debits and Deposits/Credits
          // totals; the direction check allows for them
          var scm=U.match(/^(?:LESS\s+)?(?:CYCLE |MONTHLY )?SERVICE (?:CHARGES?|FEES?)[\s.]+\$?([\d,]*\.\d{2})(?!\d)/)||U.match(/^(?:ANALYSIS OR )?MAINTENANCE FEES? FOR (?:THE )?PERIOD\s+\$?([\d,]*\.\d{2})(?!\d)/), ipm=U.match(/\bINTEREST PAID\s+\$?([\d,]*\.\d{2})(?!\d)/);
          if(scm || (ipm && /^SERVICE CHARGE|^INTEREST PAID/.test(U))){ if(scm && lgCents('0'+scm[1])) summary.serviceCharge=lgCents('0'+scm[1]); if(ipm) summary.interestPaid=lgCents('0'+ipm[1]); return true; }
          var ON='(?: ON ([A-Z]{3,9}\\.? \\d{1,2}(?:, ?\\d{4})?|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?))?', AMT='[^\\d$\\-(]*(\\(?\\$?\\s*[\\d,]+\\.\\d{2}\\)?[-+]?)(?:\\s|$)', onY=function(d){ return d && /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(d) ? d : null; };
          if(!late && (sm=U.match(new RegExp('^(?:PREVIOUS|BEGINNING|OPENING|STARTING)(?: STATEMENT)? BALANCE\\b'+ON+AMT)))){ summary.beginning=lgCents(sm[2]); begOn=begOn||onY(sm[1]); return true; }
          if(!late && (sm=U.match(new RegExp('^(?:CURRENT|ENDING|CLOSING|NEW|RESULTING)(?: STATEMENT)? BALANCE\\b'+ON+AMT)))){ summary.ending=lgCents(sm[2]); endOn=endOn||onY(sm[1]); return true; }
          if((sm=U.match(/^(\d+)\s+(?:DEPOSITS?|CREDIT(?:S|\(S\))?|DEPOSITS?\s*(?:\/|AND)\s*(?:OTHER )?CREDITS?)(?: THIS (?:PERIOD|STATEMENT))?\s+\$?([\d,]+\.\d{2})(?:\s|$)/))){ summary.aggregate=summary.aggregate||{}; summary.aggregate.credit={ count:+sm[1], total:lgCents(sm[2]) }; return true; }
          if((sm=U.match(/^(\d+)\s+(?:CHECKS?|DEBIT(?:S|\(S\))?|WITHDRAWALS?|CHECKS?\s*(?:\/|AND)\s*(?:OTHER )?(?:DEBITS?|WITHDRAWALS?))(?: THIS (?:PERIOD|STATEMENT))?\s+\$?([\d,]+\.\d{2})(?:\s|$)/))){ summary.aggregate=summary.aggregate||{}; summary.aggregate.debit={ count:+sm[1], total:lgCents(sm[2]) }; return true; }
        }
        // a mainframe summary (FIS / SouthState): "LAST STATEMENT 08/31/26 100,000.00" and "... THIS STATEMENT 09/30/26 80,000.00"
        // carry the balances without the word BALANCE, and the counts and totals share their lines with the minimum and
        // average balances ("MINIMUM BALANCE 80,000.00 10 CREDITS 50,000.00", "AVG AVAILABLE BALANCE 90,000.00 45 DEBITS 70,000.00")
        if(summary.beginning==null && (sm=U.match(/^LAST STATEMENT (\d{1,2}\/\d{1,2}\/\d{2,4}) (-?[\d,]+\.\d{2}-?)$/))){ summary.beginning=lgCents(sm[2]); prevAsOf=prevAsOf||sm[1]; return true; }
        if(/^(?:MINIMUM|AVG AVAILABLE|AVERAGE) BALANCE [\d,]+\.\d{2}-? /.test(U)){
          var fis=U.match(/ THIS STATEMENT (\d{1,2}\/\d{1,2}\/\d{2,4}) (-?[\d,]+\.\d{2}-?)$/), fca=U.match(/ (\d+) (CREDITS|DEBITS) ([\d,]+\.\d{2})$/);
          if(fis && summary.ending==null){ summary.ending=lgCents(fis[2]); curAsOf=curAsOf||fis[1]; }
          if(fca){ summary.aggregate=summary.aggregate||{}; summary.aggregate[fca[2]==='CREDITS'?'credit':'debit']={ count:+fca[1], total:lgCents(fca[3]) }; }
          if(fis || fca) return true;
        }
        if(colonOk(summary.aggregate && summary.aggregate.credit) && (sm=U.match(/^PLUS (\d+) DEPOSITS AND OTHER CREDITS[ .:]*\$?([\d,]+\.\d{2})$/))){ summary.aggregate=summary.aggregate||{}; summary.aggregate.credit={ count:+sm[1], total:lgCents(sm[2]) }; return true; }
        if(colonOk(summary.aggregate && summary.aggregate.debit) && (sm=U.match(/^LESS (\d+) CHECKS AND OTHER DEBITS[ .:]*\$?([\d,]+\.\d{2})$/))){ summary.aggregate=summary.aggregate||{}; summary.aggregate.debit={ count:+sm[1], total:lgCents(sm[2]) }; return true; }
        if(!acct){ var am=text.match(/(?:Account (?:Number|No\.?|#)|N[uú]mero de cuenta)[:\s]*([\dXx*\- ]{6,})/i); if(am) acct=am[1].replace(/[^\dXx*]/g,''); }
        var pmk=text.match(/^Page (\d+) of (\d+)$/i); if(pmk){ pageMarks.push({ page:pi+1, n:+pmk[1], of:+pmk[2] }); return true; }
        if(/^\*(start|end)\*/.test(text)){
          if(/^\*end\*/.test(text)){ sec=null; cols=null; lastRow=null; }
          // Chase's hidden markers name each section in English whatever language the statement is
          // printed in, and its heading can share the marker's line ("*start*deposits and additions
          // DEPÓSITOS Y ADICIONES"), so the marker opens the section
          var smk=text.match(/\*start\*([a-z ]+)/); if(smk) openSection(lgChaseMarkerSection(smk[1]));
          return true;
        }
        function openSection(s){
          sec=s; sec.open=true; cols=null; lastRow=null; secRowsOnPage=0; aboveDesc=null; blk++;
          // a row wrapped across a page break: the section re-announces itself on the next page
          if(carry && carry.key===s.key && rowsOnPage===0) lastRow=carry.row;
          return true;
        }
        var s=lgSectionOf(text);
        // (a heading word indented to the description column under a row of an open table is the end
        // of that row's description: Ameris Bank's "REF ... FROM" / "FEES", which OCR reads as two lines)
        if(s && sec && sec.kind==='mixed' && lastRow && cols && cols.descX!=null && items.length && items[0].x>=cols.descX-4) s=null;
        // (the same under a deposits or withdrawals table, on the line right below the row: Bank of
        // America wraps "... FOR INFORMATION CONTACT CUSTOMER SERVICE" so that its last words look like a heading)
        // (not where this table's own heading stood at that x, or where the next line heads a table's columns)
        if(s && sec && (sec.kind==='credit' || sec.kind==='debit') && !(sec.hx!=null && items.length && Math.abs(sec.hx-items[0].x)<=4) && !(pg.lines[li+1] && lgColumnHeader(pg.lines[li+1].items||[], pg.lines[li+1].text)) && lastRow && cols && cols.descX!=null && items.length && Math.abs(items[0].x-cols.descX)<=4 && items[0].x>40
           && lastRowY!=null && ln0.y!=null && lastRowY-ln0.y>0 && lastRowY-ln0.y<=(ln0.size||10)*1.6){ if(!(opts && opts.headings)) s=null; if(opts) opts.wrapped=true; }
        if(s){ s.hx=items.length?items[0].x:null; return openSection(s); }
        // KeyBank's fee table heading wraps: "Fees and" / "charges Date Quantity Unit Charge"
        if(/^Fees and$/i.test(lgNorm(text)) && pg.lines[li+1] && /^charges\b/i.test(lgNorm(pg.lines[li+1].text||''))) return openSection({ key:'fee', kind:'debit', label:'Fees and charges', lastFig:true });
        // column header line: remember where the AMOUNT (or DEBITS / CREDITS / BALANCE) columns end.
        // A header with no section heading above it opens a combined table of its own.
        // a check register's own column header opens one when the heading above it was lost (First
        // Community Bank's scan reads "Checks in Number Order" as "Checka in Hi")
        // a daily-balance table that runs onto a page with only its column header ("Date | Balance $"
        // three across -- Coastal States Bank) opens one again
        if(/^(?:DATE\s+(?:ENDING\s+|DAILY\s+)?BALANCE\s*\$?\s*){2,}$/i.test(lgNorm(text))) return openSection({ key:'daily', kind:'daily' });
        // the same header under the daily balances captions the check and deposit-slip images (Wheatland):
        // its date-and-amount captions are neither checks nor day-end balances
        if(lgCheckRegisterHeader(text) && sec && sec.key==='daily') return openSection({ key:'images', kind:'images', label:'(check images after the daily balances)' });
        if(lgCheckRegisterHeader(text) && !(sec && (sec.key==='chk' || sec.kind==='images'))) return openSection({ key:'chk', kind:'debit', label:'(checks; heading not read)', register:true, noHeading:true });
        var H=lgColumnHeader(items, text, !sec);
        // the second line of a two-line header that names no date or description column of its own
        // ("Reference | Reference | Amount | Balance" under "Date Type Description Debit Amount" --
        // Huntington's online activity): its Amount and Balance join the columns above
        if(!H && cols && hdrAt && hdrAt.pi===pi && hdrAt.li===li-1 && !/\d/.test(text) && items.some(function(it){ return /^(amount|balance)$/i.test(it.s.trim()); })
           && items.every(function(it){ return /^(reference|amount|balance|number|no\.?|#|type|code)$/i.test(it.s.trim()); })){
          items.forEach(function(it){ var w=it.s.trim().toUpperCase(), c={ right:lgItemRight(it), x:it.x, dash:false };
            if(w==='AMOUNT' && !cols.amt) cols.amt=c; else if(w==='BALANCE' && !cols.bal) cols.bal=c; });
          hdrAt={ pi:pi, li:li }; return true;
        }
        // the header again after rows on this page: a new table may start under a heading not read
        // A header with both a debit and a credit column straight under the account summary is
        // one combined table (BMO, Capital One). Under any other section it is left alone: a
        // credit union's loan sub-accounts print the same header, and their rows are not this
        // account's.
        // a table printed two across ("Date Amount Serial # Type Date Amount Serial # Type" -- Huntington's deposits)
        // a header on two lines ("Date Type Description Debit Amount" over "... Amount Balance" with "Credit"
        // and "Running" above them -- Huntington's online activity): the second line keeps the columns
        // only the first one named
        if(H && cols && hdrAt && hdrAt.pi===pi && hdrAt.li===li-1){ ['amt','deb','cred','bal'].forEach(function(k){ if(!H[k] && cols[k]) H[k]=cols[k]; }); if(H.descX==null) H.descX=cols.descX; }
        if(H) hdrAt={ pi:pi, li:li };
        if(H) H.grid=(text.match(/\bDATE\b/gi)||[]).length>=2 && (text.match(/\bAMOUNT\b/gi)||[]).length>=2;
        // a "Date Paid" column beside the transaction date ("Tran Date | Date Paid" -- the daily balances follow the paid date)
        // (and "Effective Posted": the daily balances follow the posted date -- an Alaska credit union's
        // "07-18 07-19 WITHDRAWAL DEBIT CARD PURCHASE 36.00" is in the 07-19 balance)
        if(H) H.paid=(/\bPAID\b/i.test(text) && !/\bCHECK/i.test(text)) || /^EFFECTIVE POSTED\b/i.test(lgNorm(text));
        if(H){ if(!sec || (H.deb && H.cred && (sec.key==='summary' || sec.noHeading))){   // (a debit-and-credit header ends a check register that had no heading of its own: Ameris Bank prints its transactions straight under the checks)
           sec={ key:'mix', kind:'mixed', label:'(table without a recognised heading)', open:true, implicit:true }; secRowsOnPage=0; } else if(secRowsOnPage>0) sec.reheaded=true; cols=H; if(H.bal && H.bal.dash) dashBal=true; aboveDesc=null; return true; }
        // a heading that shares its line with a note set apart by a wide gap (TD Bank: "Checks Paid
        // | No. Checks: 12 | *Indicates break in serial sequence ..."). The heading is every run before
        // that gap: an engine that prints each word as a run of its own (Chase) must not have its
        // first word read alone ("RETIROS" of "RETIROS DE CAJEROS AUTOMÁTICOS ...").
        if(items.length>1 && !items.some(function(it){ return lgIsMoney(it.s); })){
          var hn=1; while(hn<items.length && items[hn].x-(items[hn-1].x+(items[hn-1].w||0))<=Math.max(8, lgCharW(items[hn-1])*2)) hn++;
          // (not the first line of column titles that name both directions: "CHECKS | DEPOSITS" over
          // "OTHER DEBITS AND | OTHER CREDITS AND" -- Northwest Bank)
          var restT=items.slice(hn).map(function(it){ return it.s; }).join(' ');
          // (nor the wrapped description of a row in an open table: "INCOMING WIRE | FEE | F0160000000001" under
          // Citibank's "SERVICE CHARGE 15.00")
          var wrapped=sec && sec.kind==='mixed' && lastRow && cols && cols.descX!=null && items[0].x>=cols.descX-4;
          if(!wrapped && hn<items.length && (s=lgSectionOf(items.slice(0,hn).map(function(it){ return it.s; }).join(' ')))
             && !(s.kind==='debit' && /^(OTHER )?(DEPOSITS?|CREDITS?)\b/i.test(restT)) && !(s.kind==='credit' && /^(OTHER )?(CHECKS?|DEBITS?|WITHDRAWALS?)\b/i.test(restT))) return openSection(s);
          // a heading in capitals beside a product name in ordinary case, too close for that gap
          // on a scan ("RESUMEN DE CUENTA DE CHEQUES   Chase Business Complete Checking"). Scans
          // only: in a text PDF the gap rule above holds, and a wrapped description such as
          // "DEPOSIT  Mobile deposit ref 4471" must not open a section.
          var hc=0; while(pg.ocr && hc<items.length && !/[a-z]/.test(items[hc].s)) hc++;
          if(hc>0 && hc<items.length && (s=lgSectionOf(items.slice(0,hc).map(function(it){ return it.s; }).join(' ')))) return openSection(s);
        }
        // A summary that prints one total per direction with its breakdown indented under it
        // (Huntington: "Beginning Balance $11,571.75" / "Credits (+) 596,845.23" / "Electronic
        // Deposits 34,626.98" / "Wire Transfer Credits 404,717.00" / ... / "Debits (-) 606,339.70" /
        // ... / "Total Service Charges (-) 177.50" / "Ending Balance $1,899.78"), with a column of
        // statistics sharing its lines on the left ("Days in Statement Period 30", "09/01/26 to
        // 09/30/26"). The label of a figure is the run of words just left of it.
        if(!sec && !rows.length){
          var hm=[]; items.forEach(function(it,ix){ if(lgIsMoney(it.s)) hm.push(ix); });
          if(hm.length){
            var hl=hm[hm.length-1], hs=hl;
            while(hs>0){ var pv=items[hs-1], pt=pv.s.trim();
              if(lgIsMoney(pt) || /^\d+$/.test(pt) || pt==='$') break;
              if(hs<hl && items[hs].x-lgItemRight(pv)>Math.max(8, lgCharW(pv)*2)) break;
              hs--; }
            var hlab=lgNorm(items.slice(hs,hl).map(function(it){ return it.s; }).join(' ')), hv=Math.abs(lgCents(items[hl].s)), hx=hs<hl?items[hs].x:null;
            var hpm=hlab.match(/^(Credits|Debits)\s*\(([+\-−–])\)$/i);
            if(hpm){ summary.aggregate=summary.aggregate||{}; summary.aggregate[/^c/i.test(hpm[1])?'credit':'debit']={ count:null, total:hv }; sumParentX=hx; return true; }
            if(/^Beginning Balance$/i.test(hlab) && summary.beginning==null && hm.length===1){ summary.beginning=lgCents(items[hl].s); return true; }
            if(/^Total Service Charges?\s*\(-\)$/i.test(hlab)){ summary.serviceCharge=hv; return true; }
            if(sumParentX!=null && hx!=null){
              if(/^Ending Balance$/i.test(hlab)){ summary.ending=lgCents(items[hl].s); return true; }
              if(hx>sumParentX+4) return true;   // a line of the breakdown under its direction's total
            }
          }
        }
        if(!sec && !rows.length && !lgDateTok((items[0]||{}).s) && items.some(function(it){ return lgIsMoney(it.s); })){
          var mm0=items.filter(function(it){ return lgIsMoney(it.s); })[0], left0=items.filter(function(it){ return it.x<mm0.x; });
          var lab0=left0.filter(function(it){ return !/^\d+$/.test(it.s.trim()) && it.s.trim()!=='$'; }).map(function(it){ return it.s; }).join(' '), k0=lab0&&lgSummaryKey(lab0);
          if(k0 && k0!=='beg' && k0!=='end'){ var cn0=left0.filter(function(it){ return /^\d+$/.test(it.s.trim()); }).map(function(it){ return +it.s.trim(); })[0];
            if(cn0==null) cn0=lgSummaryCount(lab0);   // "Deposits/Credits (37)"
            lgSetSummarySection(summary, k0, lgNorm(lab0), cn0, Math.abs(lgCents(mm0.s))); return true; }
        }
        if(!sec){ why='outside any recognised transaction section'; return false; }
        if(sec.kind==='images') return true;
        if(/^Total\b/i.test(text)){ lastRow=null; sec.open=false; return true; }
        if(sec.kind==='summary'){
          // date / balance pairs under a summary heading are daily balances (U.S. Bank's
          // "Balance Summary": "Aug 3 10,477.64  Aug 12 1,201.90  Aug 21 18,337.42")
          var pr=items.filter(function(it){ return it.s.trim()!=='$'; }), pairs=0;
          for(var pi2=0;pi2+1<pr.length;pi2+=2){ if(lgDateTok(pr[pi2].s) && lgIsMoney(pr[pi2+1].s)) pairs++; else { pairs=0; break; } }
          if(pairs && pairs*2===pr.length){
            for(var pj=0;pj<pr.length;pj+=2){ var dd2=lgDateTok(pr[pj].s), dk2=dd2.iso||dd2.mmdd; if(!(dk2 in daily)) dailyOrder.push(dk2); daily[dk2]={ cents:lgCents(pr[pj+1].s), page:pi+1, tok:dd2 }; }
            return true;
          }
          var mm=items.filter(function(it){ return lgIsMoney(it.s); });
          if(!mm.length) return false;
          // label and count are what sits left of the first figure: a second column of
          // statistics often shares the line ("... 154,396.52  # of withdrawals/debits: 154")
          var left=items.filter(function(it){ return it.x<mm[0].x; });
          var label=left.filter(function(it){ return !/^\d+$/.test(it.s.trim()); }).map(function(it){return it.s;}).join(' ');
          var cnt=left.filter(function(it){ return /^\d+$/.test(it.s.trim()); }).map(function(it){return +it.s.trim();})[0];
          // two counted kinds on one line add up ("(+-) 1 Checks & 74 Other Debits" -- M&T)
          var two=left.map(function(it){ return it.s; }).join(' ').match(/(?:^|\s)(\d+)\s+[A-Za-z][^&\d]*?(?:&|\band\b)\s*(\d+)\s+[A-Za-z]/i);
          if(two) cnt=+two[1]+(+two[2]);
          if(cnt==null) cnt=lgSummaryCount(label);
          // a register of the checks the debits list (ConnectOne's "Checks Posted": date, check
          // number, amount, three to a line) repeats rows read elsewhere
          if(lgDateTok((items[0]||{}).s) && items.every(function(it){ var v=it.s.trim(); return lgDateTok(v) || lgIsMoney(v) || /^\d{1,6}[*R]*$/.test(v); })) return true;
          var k=lgSummaryKey(label) || (lgPncAddition(label, cnt, pg.lines, li, items[0].x) ? 'dep' : null); if(!k){ why='in the summary block, label not recognised'; return false; }
          var c=lgCents(mm[0].s);
          if(k==='beg') summary.beginning=c; else if(k==='end') summary.ending=c;
          else lgSetSummarySection(summary, k, lgNorm(label.replace(/^[\s+\-−–]+/,'').replace(/\s*\(\d+\)\s*$/,'')), cnt, Math.abs(c));
          // a dated balance line ("05/30/2026 Beginning Balance" -- FNB of Hartford) gives the
          // period's first and last day (unlike "previous balance as of", the day before it)
          var onD=(k==='beg'||k==='end') && label.match(/^(\d{1,2}\/\d{1,2}\/\d{2,4})\s/);
          if(onD){ if(k==='beg') begOn=begOn||onD[1]; else endOn=endOn||onD[1]; }
          return true;
        }
        if(sec.kind==='daily'){
          var dps=lgDatePairs(items);
          dps.forEach(function(p){ var dk=p.tok.iso||p.tok.mmdd; if(!(dk in daily)) dailyOrder.push(dk); daily[dk]={ cents:p.cents, page:pi+1, tok:p.tok, alts:p.alts }; });
          if(!dps.length) why='in the daily-balance block but not a date / balance pair';
          return dps.length>0;
        }
        if(sec.key==='chk'){
          var ckr=lgChkLineRows(items, sec.register);
          ckr.forEach(function(r){ push(r); });
          if(!ckr.length){ lastRow=null; why='in the checks section but no date + amount pair'; }
          return ckr.length>0;
        }
        if(sec.kind==='mixed'){
          var i0=items[0], d0=i0&&lgDateTok(i0.s)?i0:null, st=null;
          // a table that prints its date second ("Description | Date | Status | Amount | Balance"): the row's
          // date is the date under the Date column, and its status word is not part of the description.
          // A pending item is not a posted row: it is left unclaimed and takes no part in the balances.
          // (a row whose description wraps onto the lines around it can open with its date: the status still goes)
          if(cols && cols.dateX!=null && cols.descX!=null && cols.descX<cols.dateX){
            if(!d0) d0=items.filter(function(it){ return it!==i0 && lgDateTok(it.s) && Math.abs(it.x-cols.dateX)<=40; })[0]||null;
            st=cols.statusX!=null && items.filter(function(it){ return it!==d0 && /^(Posted|Completed|Cleared|Pending)$/i.test(it.s.trim()) && Math.abs(it.x-cols.statusX)<=40; })[0]||null;
            // (and a wrapped line under it is not the row above's)
            if(d0 && st && /^Pending$/i.test(st.s.trim())){ unclaimed.push({ page:pi+1, text:lgNorm(text).slice(0,160), why:'pending, not posted' }); lastRow=null; return true; }
            if(st) items=items.filter(function(it){ return it!==st; });
          }
          // a spreadsheet printed to PDF ("Transaction Number | Date | Description | Memo | Amount Debit | Amount Credit |
          // Balance"): the row's date is the one under the Date column, and the transaction number left of it is no part
          // of the description (a table with its description left of the date keeps it, above)
          if(cols && (cols.sheet || (cols.txnNumX!=null && cols.dateX!=null && cols.txnNumX<cols.dateX))){
            if(!d0 && cols.dateX!=null) d0=items.filter(function(it){ return lgDateTok(it.s) && Math.abs(it.x-cols.dateX)<=40; })[0]||null;
            if(d0 && !(cols.descX!=null && cols.dateX!=null && cols.descX<cols.dateX)) items=items.filter(function(it){ return it===d0 || it.x>=d0.x; });
            items=lgSheetFigures(items, cols, d0);
            // (D5) a sheet's COMMENT row (a note with no money moving: no figure, or 0 / 0.00, and the balance where it was)
            // is passed over -- no row, nothing unclaimed. A row with money that only mentions a comment is read as usual.
            if(d0 && /^COMMENT\b/i.test(lgNorm(items.filter(function(it){ return it!==d0 && !lgIsMoney(it.s); }).map(function(it){ return it.s; }).join(' ')))){
              var cf=items.filter(function(it){ return it!==d0 && lgIsMoney(it.s); }), cb=cf.filter(function(it){ return lgColOfMoney(it, cols)==='bal'; })[0]||null;
              if(!cf.some(function(it){ return it!==cb && lgCents(it.s)!==0; }) && (!cb || !lastRow || lastRow.balance==null || lgCents(cb.s)===lastRow.balance)) return true;
            }
          }
          // (a cents-only figure whose point OCR dropped: ".29" read as "29" -- Ameris Bank. Only a bare one-
          // or two-digit run on a dated line with no other figure, right-aligned to an amount column.)
          var zL=items[items.length-1];
          if(d0 && cols && zL!==d0 && /^-?\d{1,2}$/.test(zL.s.trim()) && !items.some(function(it){ return it!==zL && lgIsMoney(it.s); })
             && ['cred','deb','amt'].some(function(k){ return cols[k] && Math.abs(cols[k].right-lgItemRight(zL))<=6; })){
            var zs=zL.s.trim(); items=items.slice(0,-1).concat([Object.assign({}, zL, { s:(zs[0]==='-'?'-':'')+'.'+('0'+zs.replace('-','')).slice(-2) })]); }
          var mons=items.filter(function(it){ return it!==d0 && lgIsMoney(it.s); });
          // a row whose description wraps and whose figures print on the second line (Navy Federal:
          // "02-02 POS Debit- ... Parking 05281-2401 215-569-8400" / "PA 15.00- 11,755.98"): the
          // dated line waits for the figures on the next line
          var wrapDated=null;
          if(d0 && !mons.length && cols && (cols.bal || cols.amt || cols.deb || cols.cred) && items.length>1){ pendDated={ d0:d0, text:lgNorm(items.slice(1).map(function(it){ return it.s; }).join(' ')), page:pi, line:li }; return true; }
          if(!d0 && mons.length && pendDated && pendDated.page===pi && pendDated.line===li-1){ wrapDated=pendDated; d0=wrapDated.d0; }
          pendDated=null;
          if(d0 && mons.length){
            var pick=lgPickMixed(mons, cols, items);
            if(!pick){ why='figures in both the debit and the credit column'; return false; }
            // a figure taken only by the wide Amount fallback, on a line whose balance did not move,
            // is part of a $0.00 item's description (a printed 0.00 stays the amount)
            if(pick.wide && lgCents(pick.amt.s)!==0 && pick.bal && lastRow && lastRow.balance!=null && lgCents(pick.bal.s)===lastRow.balance) pick={ amt:null, bal:pick.bal, used:pick.used.slice(1) };
            var dsc=lgNorm(items.filter(function(it){ return it!==d0 && pick.used.indexOf(it)<0; }).map(function(it){ return it.s; }).join(' '));
            if(wrapDated) dsc=lgNorm(wrapDated.text+' '+dsc);
            // "Oct 30 Total Deposits 900.00 / Total Withdrawals 850.00 / Total Fees 5.00" inside the
            // account's opening table (GFA FCU, Liberty Bank): the period's totals, not rows. The rows
            // print unlabelled in the sections below, so the fees count with the withdrawals.
            var dtm=dsc.match(/^Total (Deposits|Credits|Withdrawals|Debits|Fees|Service Charges)$/i);
            // (only on a day that prints both a deposits and a withdrawals total: "01/31 TOTAL SERVICE CHARGES 15.00" by itself is a fee)
            if(dtm && mons.length===1 && bothTotals((lgDateTok(d0.s)||{}).mmdd)){ var dtk=/^(dep|cred)/i.test(dtm[1])?'credit':'debit', dta=summary.aggregate=summary.aggregate||{};
              dta[dtk]={ count:null, total:(dta[dtk]&&dta[dtk].dated?dta[dtk].total:0)+Math.abs(lgCents(mons[0].s)), dated:true }; lastRow=null; return true; }
            var brm=lgBalanceRow(dsc);
            if(brm && (pick.bal||pick.amt)){ setBal(brm, lgCents((pick.bal||pick.amt).s)); lastRow=null; return true; }
            // a $0.00 item: the bank prints no amount and the balance stays where the row above left it
            // ("11/26/2025 AUDI FINCL, INC. AUTO DEBIT $36,472.61" under a row ending $36,472.61 -- the
            // summary counts it among the debits)
            if(!pick.amt && pick.bal && lastRow && lastRow.balance!=null && lgCents(pick.bal.s)===lastRow.balance && dsc && !/\bBALANCE\b/i.test(dsc)){
              var md0=lgDateTok(d0.s), k0=/\b(DEPOSIT|CREDIT|REFUND)\b/i.test(dsc)&&!/\bDEBIT\b/i.test(dsc)?'credit':'debit';
              push({ mmdd:md0.mmdd, iso:md0.iso, section:k0==='credit'?'dep':'wd', kind:k0, cents:0, desc:dsc, balance:lastRow.balance, signSource:'balance', mixed:true, desc0:dsc, cont:[] });
              return true; }
            if(!pick.amt){ why='only a balance figure on this line'; return false; }
            var md=lgDateTok(d0.s);
            // A description can be printed centred on the date line, one line above it and one
            // below (FNB of Hartford): a row with none of its own takes the line above, which
            // otherwise reads as the tail of the row before.
            if(!dsc){
              if(aboveDesc) dsc=aboveDesc;
              else if(lastRow && lastRow.cont && lastRow.cont.length){ dsc=lastRow.cont.pop(); lastRow.desc=lgNorm([lastRow.desc0].concat(lastRow.cont).join(' ')); }
            }
            aboveDesc=null;
            push({ mmdd:md.mmdd, iso:md.iso, section:(pick.kind==='credit'?'dep':'wd'), kind:pick.kind, cents:Math.abs(lgCents(pick.amt.s)), desc:dsc, balance:pick.bal?lgCents(pick.bal.s):null, signSource:pick.src, mixed:true, desc0:dsc, cont:[] });
            // two dated figures and no balance on one line: a caption under check images, two across
            // ("8/13/2026 1054 $447.02  8/12/2026 1064 $145.00" -- Northwest Bank), kept only if it repeats nothing
            if(!pick.bal && mons.length>=2 && items.filter(function(it){ return lgDateTok(it.s); }).length>=2) lastRow.caption=true;
            return true;
          }
          // a figure that opens an undated line under a row that has its own: OCR joined two rows' words
          // ("07-22 #Preauthorized Credit 550.00" + "#Preauthorized Credit 420.00 PAYLOAD DEPOSIT" read as
          // "07-22 RreaDeonzed Credi 550.00" / "420.00 PAYLOAD DEPOSIT") -- a second row on the same date.
          // A real layout never prints a row's amount before its description.
          if(!d0 && mons.length===1 && mons[0]===i0 && lastRow && lastRow.cents && lastRow.mixed && lastRow.mmdd && cols && cols.deb && cols.cred && !cols.bal){
            var pk2=lgPickMixed(mons, cols);
            if(pk2 && pk2.amt){ var ds2=lgNorm(items.slice(1).map(function(it){ return it.s; }).join(' '));
              // (a figure alone: the next line, when it is words, is this row's description)
              push({ mmdd:lastRow.mmdd, iso:lastRow.iso, section:(pk2.kind==='credit'?'dep':'wd'), kind:pk2.kind, cents:Math.abs(lgCents(pk2.amt.s)), desc:ds2, balance:null, signSource:pk2.src, mixed:true, desc0:ds2, cont:[] });
              return true; }
          }
          if(!mons.length && items.length && !d0){
            var f0=items[0], tr=lgTableRight(cols);
            // a description column printed right of the figures ("Date | Amount | Balance | Description"): its
            // wrapped line runs past the figure columns, and joins the row above only when it follows it closely
            // (y grows up the page in the text layer and in OCR runs alike)
            var rdesc=cols && cols.descX!=null && tr!=null && cols.descX>tr && lastRow && f0.x>=cols.descX-4
              && lastRowY!=null && ln0.y!=null && lastRowY-ln0.y>=0 && lastRowY-ln0.y<=Math.max(28, (ln0.size||10)*3);
            if((!cols || cols.descX==null || f0.x>=cols.descX-4) && (tr==null || rdesc || lgItemRight(items[items.length-1])<=tr+20)){
              if(!lastRow){ aboveDesc=lgNorm((aboveDesc||'')+' '+text); return true; }
              lastRow.desc=lgNorm(lastRow.desc+' '+text); if(lastRow.cont) lastRow.cont.push(text); if(rdesc) lastRowY=ln0.y; return true;
            }
          }
          return false;
        }
        if(sec.kind!=='credit' && sec.kind!=='debit'){ why='in the "'+(sec.label||sec.key)+'" section, which is not read as transactions'; return false; }
        // money item sitting in the AMOUNT column (right edge within 14pt of header's)
        var amt=null, bal=null, monsS=items.filter(function(it){ return lgIsMoney(it.s); }), waived=false;
        if(cols && cols.grid && lgDateTok((items[0]||{}).s)){
          var grp=lgGridEntries(items);
          if(grp){ grp.forEach(function(x){ push({ mmdd:x.d.mmdd, iso:x.d.iso, section:sec.key, kind:sec.kind, cents:Math.abs(lgCents(x.amt)), desc:lgNorm(x.txt.join(' ')), signSource:'section' }); });
            lastRow=null; return true; }
        }
        if(cols && !cols.amt && cols.cred && sec.key==='fee'){
          // a fee list with a column for the charges and one for the waivers set against them
          // (Huntington): a figure in the waiver column is a credit
          amt=monsS[monsS.length-1]||null;
          if(amt && lgColOfMoney(amt, cols)==='cred') waived=true;
        } else if(cols && cols.amt){
          for(var j=items.length-1;j>=0;j--){ if(lgIsMoney(items[j].s) && Math.abs(lgItemRight(items[j])-cols.amt.right)<=14){ amt=items[j]; break; } }
          // A header set in another font or size can end well off the figures under it (Simmons:
          // ~38pt). Nothing within 14pt: take the rightmost figure within 60pt that is nearer the
          // AMOUNT column than any BALANCE column.
          if(!amt){ for(var j2=items.length-1;j2>=0;j2--){ var it2=items[j2], r2=lgItemRight(it2);
            if(lgIsMoney(it2.s) && Math.abs(r2-cols.amt.right)<=60 && (!cols.bal || Math.abs(r2-cols.amt.right)<Math.abs(r2-cols.bal.right))){ amt=it2; break; } } }
          if(cols.bal) bal=monsS.filter(function(it){ return it!==amt && Math.abs(lgItemRight(it)-cols.bal.right)<=14; })[0]||null;
        } else if(cols && cols.bal){
          bal=monsS.filter(function(it){ return Math.abs(lgItemRight(it)-cols.bal.right)<=14; })[0]||null;
          amt=monsS.filter(function(it){ return it!==bal; }).pop()||null;
        } else if(monsS.length){
          amt=monsS[monsS.length-1];
          // no AMOUNT header: when the line ends in two figures, the last is a running balance --
          // except in KeyBank's fee table ("Quantity | Unit Charge | total"), where it is the amount
          if(!sec.lastFig && monsS.length>=2 && items[items.length-1]===amt && items[items.length-2]===monsS[monsS.length-2]){ bal=amt; amt=monsS[monsS.length-2]; }
        }
        // a figure alone at the end of a dated line is its amount wherever it ends: some printers set these rows
        // in a wider font than the header ("Amount" ending at 345, the figures from 365 to 429)
        if(!amt && cols && cols.amt && !cols.bal && monsS.length===1 && monsS[0]===items[items.length-1] && items.length>=3 && lgDateTok(items[0].s) && lgItemRight(monsS[0])-cols.amt.right>0 && lgItemRight(monsS[0])-cols.amt.right<=120) amt=monsS[0];
        var dateIt=null, lastDate=(cols && cols.paid) || (opts && opts.lastDate);
        for(var q=0;q<items.length;q++){ if(lgDateTok(items[q].s)){ if(!dateIt || (lastDate && items[q]!==amt)) dateIt=items[q]; if(!lastDate) break; } }
        // a row that prints two dates (posted, effective): lgBuild may read the whole table again by the last one
        if(amt && items.filter(function(it){ return it!==amt && lgDateTok(it.s); }).length>=2) multiDate++;
        if(amt && dateIt){
          var desc=lgNorm(items.filter(function(it){ return it!==amt && it!==dateIt && it!==bal; }).map(function(it){return it.s;}).join(' '));
          var br=lgBalanceRow(desc);
          if(br){ setBal(br, lgCents((bal||amt).s)); lastRow=null; return true; }
          var rd=lgDateTok(dateIt.s);
          // a figure printed negative under a credit heading, first under the header come round again:
          // the debits' table began there, under a heading the scan lost (First Community Bank prints
          // "Checks and Withdrawals" on a shaded band that scans black)
          if(sec.reheaded){ sec.reheaded=false; if(sec.kind==='credit' && lgCents(amt.s)<0){ sec={ key:'wd', kind:'debit', label:'(debits; heading not read)', open:true, implicit:true }; secRowsOnPage=0; } }
          push({ mmdd:rd.mmdd, iso:rd.iso, section:sec.key, kind:waived?'credit':sec.kind, cents:Math.abs(lgCents(amt.s)), desc:desc, signSource:waived?'column':'section' });
          if(amt.alts) lastRow.alts=amt.alts;
          return true;
        }
        if(dateIt && monsS.length && items[0]===dateIt){ why='amount not under the section\'s AMOUNT column'; return false; }
        // the subtotal a card's list closes with ("Card 0000 Withdrawals Subtotal $ 300.00-" -- U.S. Bank): no row,
        // and nothing after it continues the row above; the next card's list may follow in the same section
        if(!dateIt && monsS.length && /^Card [\dX*]{4,} Withdrawals Subtotal[\s$]*[\d,]*\.\d\d ?-?$/i.test(lgNorm(text))){ lastRow=null; return true; }
        // a row whose date Mac OCR lost ("POS Mac Amazon.Com*4A3 Seattle WA 89.15", "7- POS Mac ..." --
        // KeyBank): its amount is in the column, its date is taken from the next row in the section
        // (the previous one when none follows) and the row says so. Scans only: a text layer prints its dates.
        if(amt && !dateIt && pg.ocr && items[0]!==amt && /[A-Za-z]{3}/.test(text) && !/^\s*\*|^\s*Date Amount\b/i.test(text) && !/^\s*(?:SUB)?TOTALS?\b|\bTOTAL\b.*\$|BALANCE\b|\bTHIS (?:STATEMENT )?PERIOD\b/i.test(text) && (!cols || !cols.amt || Math.abs(lgItemRight(amt)-cols.amt.right)<=14)){
          var dsu=lgNorm(items.filter(function(it){ return it!==amt && it!==bal; }).map(function(it){ return it.s; }).join(' ').replace(/^\d{1,2}[-\/]\s*/,''));
          push({ mmdd:null, iso:null, section:sec.key, kind:sec.kind, cents:Math.abs(lgCents(amt.s)), desc:dsu+' [date not read]', signSource:'section', undated:true });
          return true;
        }
        // continuation of a wrapped description: no money in the amount column, starts in
        // the description column, sits inside the table's horizontal extent, and follows the
        // row closely -- a scanned page's footer code ("8962 0320051 0002-0010 M8852REG...",
        // ConnectOne) sits in the description column too, a few lines below the last row
        if(lastRow && !amt && items.length){
          var first=items[0];
          var inCol=(!cols || cols.descX==null) || first.x>=cols.descX-4;
          var inWidth=(!cols || !cols.amt) || lgItemRight(items[items.length-1])<=cols.amt.right+20;
          var near=lastRowY==null || ln0.y==null || lastRowY-ln0.y<=Math.max(28, (ln0.size||10)*3);
          if(inCol && inWidth && near){ lastRow.desc=lgNorm(lastRow.desc+' '+text); lastRowY=ln0.y; return true; }
        }
        return false;
      })();
      if(opts && opts.trace) opts.trace.push({ pi:pi, li:li, items:items, text:text, y:ln0.y, size:ln0.size, ocr:!!pg.ocr, done:!!done, why:why,
        sec:sec?sec.key:null, kind:sec?sec.kind:null, colsKnown:!!(cols && (cols.amt||cols.deb||cols.cred)), rows:rows.slice(n0), other:otherAcct, share:share });
      if(!done && lgLooksLikeRow(text)) unclaimed.push({ page:pi+1, text:lgNorm(text).slice(0,160), why:why||'not matched by any row rule' });
    });
    carry=(sec && lastRow)?{ key:sec.key, row:lastRow }:null;
  });
  // "0 Deposits .00" over "9 Other Credits 1,825.00" is one line of the summary, not the period's credits
  if(summary.aggregate && summary.aggregate.credit && summary.aggregate.credit.count===0 && summary.sections.dep) delete summary.aggregate.credit;
  if(summary.aggregate && !summary.aggregate.credit && !summary.aggregate.debit) delete summary.aggregate;
  if(prevAsOf && !curAsOf && stmtOn) curAsOf=stmtOn;
  if(!period && prevAsOf && curAsOf){ var ps=lgUSDate(prevAsOf), pe=lgUSDate(curAsOf); if(ps&&pe) period={ start:lgAddDays(ps,1), end:pe }; }
  if(!period && begAsOf && curAsOf){ var bs0=lgUSDate(begAsOf), pe0=lgUSDate(curAsOf); if(bs0&&pe0) period={ start:bs0, end:pe0 }; }
  if(!period && begOn && endOn){ var bs=lgUSDate(begOn), be=lgUSDate(endOn); if(bs&&be) period={ start:bs, end:be }; }
  if(!period && opts && opts.period) period=opts.period;
  if(!period) period=periodLate;
  var rc=lgDropRecapChecks(rows, summary), note=rc.note; rows=rc.rows;
  if(!period && rows.length && rows.every(function(r){ return r.iso; })){
    var isos=rows.map(function(r){ return r.iso; }).sort(); period={ start:isos[0], end:isos[isos.length-1] };
    note=(note?note+'; ':'')+'statement period not printed in a recognised form; taken from the first and last row dates';
  }
  rows.forEach(function(r, i){ if(!r.undated) return; delete r.undated;
    var nb=null; for(var j=i+1;j<rows.length && !nb;j++) if(rows[j].section===r.section && rows[j].mmdd && !rows[j].undated) nb=rows[j];
    for(var j2=i-1;j2>=0 && !nb;j2--) if(rows[j2].section===r.section && rows[j2].mmdd) nb=rows[j2];
    if(nb){ r.mmdd=nb.mmdd; r.iso=nb.iso; } });
  rows=rows.filter(function(r){ return r.mmdd; });
  // (no period: a mid-month "Period Ending" still gives MM/DD rows their year; the period stays unset)
  var dper=period||lgFindPeriodAnchor(pages.map(pageText).join('\n'));
  rows.forEach(function(r){ r.date=r.iso||lgIsoFromMMDD(r.mmdd, dper); delete r.iso; delete r.desc0; delete r.cont; });
  // On the platform that titles its Balance column "Balance-", the summary and daily balances
  // carry the same "-" ("Beginning Balance $147,807.53-") and are not negative either.
  if(dashBal){
    if(summary.beginning<0) summary.beginning=-summary.beginning;
    if(summary.ending<0) summary.ending=-summary.ending;
    Object.keys(daily).forEach(function(d){ if(daily[d].cents<0) daily[d].cents=-daily[d].cents; });
  }
  lgSettleSigns(rows, summary.beginning);
  rows.forEach(function(r){ r.signed=(r.kind==='credit'?1:-1)*r.cents;
    // An item can carry a date outside the statement period (a check written 02/27 that
    // posted in March). The statement's totals count it in this period, so for balances it
    // sits on the nearest period day; its printed date stays in the description.
    if(period && r.date && (r.date<period.start || r.date>period.end)){ r.itemDate=r.date; r.date=r.date<period.start?period.start:period.end; r.desc=lgNorm(r.desc+' [item dated '+r.itemDate+']'); } });
  var dailyIso={}; dailyOrder.forEach(function(d){ var e=daily[d]; var di=dailyIso[e.tok.iso||lgIsoFromMMDD(e.tok.mmdd,dper)]={ cents:e.cents, page:e.page }; if(e.alts) di.alts=e.alts; });
  unclaimed=lgDropCaptionLines(unclaimed, rows);
  var rb=lgDropRecapChecksByBalance(rows, summary); if(rb.note){ rows=rb.rows; note=(note?note+'; ':'')+rb.note; }
  var L={ cls:'statement', layout:'columnar', period:period, account:acct, rows:rows, summary:summary, daily:dailyIso, pageMarks:pageMarks, unclaimed:unclaimed };
  if(otherAcct) note=(note?note+'; ':'')+(/^\d+$/.test(otherAcct) ? 'a second account in this file (...'+otherAcct.slice(-4)+')' : 'the '+otherAcct+' in this file')+' was not read';
  if(droppedShare) note=(note?note+'; ':'')+'the savings share ('+droppedShare+') printed before the checking share was not read';
  if(note) L.note=note;
  if(multiDate) L.multiDate=multiDate;
  return L;
}

/* ---------- (1a) pieces of the columnar reader, each testable on its own ---------- */
// One line of a check register -> its checks: one or several (number, date, amount) groups per
// line -- Chase prints one, grid layouts print three across. Each amount closes the group that
// precedes it. Rows come back without a page; the caller adds them in order.
// A run of a check register read as one, cells single-spaced ("04/02 10001* 123.45 04/05 10002
// 1,234.56 04/09 10003" -- a text layer, or a Vision line holding two or three checks) -> one item
// per cell: only when every cell is a date, a check number or an amount, and one is an amount. A run
// with a word in it ("CHECK 1045 ACME PLUMBING") is a description and stays whole, and so does a date
// and number with no amount ("7/02 9999931124*", "1405* 08/03/2026": the pairs read below).
// "Aug 03", "Sep 14, 2026", "$ 1,234.56" and "1,234.56 CR" are one cell each.
function lgChkCells(it){
  // a gap marker glued to the date ("6229*09/04 101.75" -- a mainframe register marks a missing check number with "*")
  var glued=false, w=it.s.trim().split(/\s+/).reduce(function(a, s){ var g=s.match(/^(\d{1,12}\*)(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)$/); if(g) glued=true; return g ? a.concat(g[1], g[2]) : a.concat(s); }, []), c=[];
  if(w.length<2) return [it];
  for(var i=0;i<w.length;i++){ var s=w[i], nx=w[i+1]||'';
    if(LG_MON_TOK_RE.test(s) && /^\d{1,2},?$/.test(nx)){ s+=' '+nx; i++; if(/,$/.test(s) && /^\d{4}$/.test(w[i+1]||'')){ s+=' '+w[i+1]; i++; } }
    else if(s==='$'){ if(!lgIsMoney(nx)) continue; s+=nx; i++; }   // (a "$" left by the amount split off after it)
    else if(/^(CR|DR)$/i.test(nx) && lgIsMoney(s)){ s+=nx; i++; }
    c.push(s); }
  if(!(glued || c.some(lgIsMoney)) || !c.every(function(s){ return lgDateTok(s) || lgIsMoney(s) || /^[#*]?\d{1,12}[*R]*$/.test(s); })) return [it];
  return c.map(function(s){ return { s:s, x:it.x }; });
}
function lgChkLineRows(items, register){
  var out=[], pend=[], dIt=null, lastChk=null, pAmt=null;
  items=items.reduce(function(a, it){ return a.concat(lgChkCells(it)); }, []);
  function add(d, amt){ lastChk={ mmdd:d.mmdd, iso:d.iso, section:'chk', kind:'debit', cents:Math.abs(lgCents(amt)), desc:lgNorm(pend.join(' ')), signSource:'section', register:register||undefined }; out.push(lastChk); pend=[]; }
  items.forEach(function(it){ var t=it.s.trim();
    // the amount printed before its date ("1665 $2,000.00 08-19 1668 $2,000.00 08-20" -- Columbia Bank)
    if(pAmt && lgDateTok(t)){ add(lgDateTok(t), pAmt); pAmt=null; return; }
    if(lgDateTok(t)){ dIt=it; return; }
    if(!dIt && lgIsMoney(t)){ pAmt=t; return; }
    // the number printed after its amount ("08/03 351.43 3277 08/17 354.79 3309" -- Huntington)
    if(!dIt && lastChk && !lastChk.desc && /^\d{1,7}\*?$/.test(t)){ lastChk.desc=t; return; }
    // the long reference number printed after the amount belongs to that check ("07-16 73 500.00 665240159275")
    if(!dIt && lastChk && /^\d{8,}$/.test(t)){ lastChk.desc=lgNorm((lastChk.desc||'')+' '+t); return; }
    // a date and check number read as one ("7/02 9999931124*" -- a scan)
    var dn=t.match(/^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?) (\d{3,12}\*?)$/);
    if(dn && lgDateTok(dn[1])){ dIt={ s:dn[1], x:it.x }; pend.push(dn[2]); return; }
    // a check number and its date read as one ("1405* 08/03/2026" -- Hanmi)
    // (the "*" of a gap can take the space: "1122*10/06" -- Central Bank Illinois)
    var nd=t.match(/^(#?\d{3,12}\*?) (\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)$/) || t.match(/^(#?\d{3,12}\*)(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)$/);
    if(nd && lgDateTok(nd[2])){ dIt={ s:nd[2], x:it.x }; pend.push(nd[1]); return; }
    if(lgIsMoney(t) && dIt){ add(lgDateTok(dIt.s), t); dIt=null; return; }
    pend.push(t);
  });
  return out;
}
// A daily-balance line -> its (date, balance) pairs, one or several across.
// A line with anything else on it is no balance line ("#0 10/20/2026 $1,234.56": a check image's caption).
function lgDatePairs(items){
  var out=[];
  for(var i=0;i<items.length;i++){ var dd=lgDateTok(items[i].s), v=items[i+1] && items[i+1].s;
    if(dd && v!=null && lgIsMoney(v)){ out.push({ tok:dd, cents:lgCents(v), alts:items[i+1].alts }); i++; } else if(lgNorm(items[i].s)!=='$') return []; }
  return out;
}
// A line of a table printed two (or more) entries across: each date opens one, its first figure
// is the amount, the words after it (serial number, type) its description. Null unless every
// entry has an amount.
function lgGridEntries(items){
  var grp=[], g=null;
  items.forEach(function(it){ var t=it.s.trim(), gd=lgDateTok(t);
    if(gd){ g={ d:gd, amt:null, txt:[] }; grp.push(g); return; }
    if(!g) return;
    if(g.amt==null && lgIsMoney(t)) g.amt=t; else g.txt.push(t); });
  return grp.length && grp.every(function(x){ return x.amt!=null; }) ? grp : null;
}
// Check lists that repeat rows read elsewhere, left out once -> { rows, note }.
function lgDropRecapChecks(rows, summary){
  var note=null;
  // (most of a long list is enough to call it a recap: one figure misread, or one check the table prints under
  // another date. The entries the table does not have go with it only when a printed control closes without
  // them; otherwise they stay, as rows nothing accounts for)
  function day(r){ var m=r.iso?r.iso.slice(5):String(r.mmdd||''); return m.replace('-','/'); }
  function recap(list, hit){
    var had=list.filter(hit); if(had.length===list.length) return list;
    if(list.length<5 || had.length<0.7*list.length) return null;
    var net=0, deb=0, S=summary||{}, A=S.aggregate&&S.aggregate.debit; rows.forEach(function(r){ if(list.indexOf(r)>=0) return; if(r.kind==='credit') net+=r.cents; else { net-=r.cents; deb+=r.cents; } });   // (r.signed is set later)
    return (S.beginning!=null && S.ending!=null && S.beginning+net===S.ending) || (A && A.total===deb) ? list : had; }
  // A checks list that only repeats items of a combined activity table (FNB of Hartford prints
  // "Checks Cleared" and a check-image index after an Account Activity table that already holds
  // every check, with running balances): when every one of its rows matches an activity row by
  // date and amount, it is a recap and is not counted again.
  var actRows=rows.filter(function(r){ return r.mixed; }), chkRows=rows.filter(function(r){ return r.section==='chk'; });
  if(chkRows.length && actRows.some(function(r){ return r.balance!=null; })){
    // (keyed on month and day: the list prints "08/03" where the table prints "08/03/2026")
    var actKey={}; actRows.forEach(function(r){ actKey[day(r)+'|'+r.cents]=1; });
    var again=recap(chkRows, function(r){ return actKey[day(r)+'|'+r.cents]; });
    if(again){
      rows=rows.filter(function(r){ return again.indexOf(r)<0; });
      note=again.length+' check-list entr'+(again.length===1?'y repeats':'ies repeat')+' items already in the account activity; not counted twice';
    }
  }
  // A date and an amount alone can be a second deposit. The list is a repeat when the closing balance, or the printed
  // total of credits, comes out without it. Where neither is printed, each entry must fit the name of a table row of
  // its own, and a list of under five must name them: otherwise its rows stay, as rows nothing accounts for.
  function depsAgain(list, table){
    var S=summary||{}, A=S.aggregate&&S.aggregate.credit, net=0, cred=0, own=0;
    rows.forEach(function(r){ var c=r.kind==='credit'; if(list.indexOf(r)>=0){ own+=r.cents; return; } net+=c?r.cents:-r.cents; if(c) cred+=r.cents; });
    if(S.beginning!=null && S.ending!=null){ if(S.beginning+net===S.ending) return true; if(S.beginning+net+own===S.ending) return false; }
    if(A && A.total!=null){ if(A.total===cred) return true; if(A.total===cred+own) return false; }
    return lgListAgain(list, table, function(a, b){ return b.kind==='credit' && a.cents===b.cents && day(a)===day(b); }); }
  // The same for deposits listed again after the table ("Summary of Deposits", on some bank and credit-union
  // statements): each of them must match a deposit row of its own.
  var depRows=rows.filter(function(r){ return r.section==='dep' && !r.mixed && r.balance==null; });
  if(depRows.length && actRows.some(function(r){ return r.balance!=null; })){
    var left={}; actRows.forEach(function(r){ if(r.kind==='credit'){ var k=day(r)+'|'+r.cents; left[k]=(left[k]||0)+1; } });
    if(depRows.every(function(r){ return left[day(r)+'|'+r.cents]-- > 0; }) && depsAgain(depRows, actRows)){
      rows=rows.filter(function(r){ return depRows.indexOf(r)<0; });
      note=(note?note+'; ':'')+depRows.length+' deposit-list entr'+(depRows.length===1?'y repeats':'ies repeat')+' items already in the account activity; not counted twice';
    }
  }
  // A checks list whose every check also appears under Debits as "CHECK <number>" on the same
  // day for the same amount (Macatawa) is a recap of rows already counted.
  chkRows=rows.filter(function(r){ return r.section==='chk'; });
  if(!note && chkRows.length){
    // (an "electronified" check prints without its number: "ELECTRONIFIED CHECK - AMEX CHECK PYMT")
    var dk={}; rows.forEach(function(r){ if(r.section!=='chk' && r.kind==='debit' && /\bCHECK\b/i.test(r.desc||'')){ var m=String(r.desc||'').match(/\bCHECK\s*#?\s*0*(\d+)/i); dk[day(r)+'|'+r.cents+'|'+(m?m[1]:'')]=1; } });
    var twice=recap(chkRows, function(r){ var num=(String(r.desc||'').match(/(\d+)/)||[])[1], k=day(r)+'|'+r.cents+'|'; return (num && dk[k+String(+num)]) || dk[k]; });
    if(twice){
      rows=rows.filter(function(r){ return twice.indexOf(r)<0; });
      note=twice.length+' check-list entr'+(twice.length===1?'y repeats':'ies repeat')+' checks already listed under debits; not counted twice';
    }
  }
  // Checks the summary totals on their own line but the bank lists among its debits
  // (ConnectOne: "- Checks Posted (13) $32,915.53" and "Aug 27 CHECK 3277 -$3,290.27" under
  // Debits) are that summary line's rows.
  // Not when the section listing them already totals to its own summary figure with them in it
  // (a bank whose "Checks Paid" is a subtotal of its withdrawals).
  var isChk=function(r){ return r.kind==='debit' && /^CHECK(\s*#?\s*\d+[*R]*)?$/i.test(lgNorm(r.desc)); };
  var secTot=function(k){ return rows.reduce(function(a,r){ return a+(r.section===k?r.cents:0); },0); };
  // The register of them under its own "Checks Posted" heading (United Bank) is a recap of those
  // rows when every entry matches one by date and amount, or when the rows alone make up the
  // summary's checks total (a scan can misread a figure in the register).
  var regRows=rows.filter(function(r){ return r.register; }), listed=rows.filter(function(r){ return !r.register && isChk(r); });
  if(regRows.length && listed.length){
    // keyed on month/day: a register prints "09-09" with no year while the rows carry "09/09/2026"
    var lk={}; listed.forEach(function(r){ var k=(r.mmdd||r.iso)+'|'+r.cents; lk[k]=(lk[k]||0)+1; });
    var allIn=regRows.every(function(r){ var k=(r.mmdd||r.iso)+'|'+r.cents; return lk[k]-- > 0; });
    if(allIn || (summary.sections.chk && summary.sections.chk.total===listed.reduce(function(a,r){ return a+r.cents; },0))) rows=rows.filter(function(r){ return !r.register; });
  }
  var capKey=function(r){ return (r.iso||r.mmdd)+'|'+r.cents; }, realK={};
  rows.forEach(function(r){ if(!r.caption) realK[capKey(r)]=1; });
  rows=rows.filter(function(r){ return !(r.caption && realK[capKey(r)]); });
  rows.forEach(function(r){ delete r.caption; });
  rows.forEach(function(r){ if(r.register) r.reg=true; delete r.register; });   // (reg, like blk, is for lgWithoutRepeats, and goes with it)
  // A check list where only some entries repeat a "CHECK <number>" debit (Wheatland: electronic checks
  // list under Debit Transactions too, paper checks only in the list) drops each repeat one for one,
  // keyed on date, amount and number: two identical checks the same day need two matching debits.
  var pool={}, rk=function(r, n){ return (r.iso||r.mmdd)+'|'+r.cents+'|'+n; };
  rows.forEach(function(r){ var m=r.section!=='chk' && r.kind==='debit' && String(r.desc||'').match(/^CHECK\s*#?\s*0*(\d+)/i); if(m){ var k=rk(r, m[1]); pool[k]=(pool[k]||0)+1; } });
  rows=rows.filter(function(r){ if(r.section!=='chk') return true; var n=(String(r.desc||'').match(/(\d+)/)||[])[1], k=rk(r, n?String(+n):''); if(pool[k]){ pool[k]--; return false; } return true; });
  // A debit printed as just "Service Charge" that adds up to the summary's separate service charge
  // line is that line's row (fee), not one of the summary's Checks/Debits.
  var scRows=rows.filter(function(r){ return r.kind==='debit' && r.section!=='chk' && r.section!=='fee' && /^Service Charge$/i.test(String(r.desc||'').trim()); });
  if(summary.serviceCharge!=null && scRows.length && scRows.reduce(function(a,r){ return a+r.cents; },0)===summary.serviceCharge) scRows.forEach(function(r){ r.section='fee'; });
  if(summary.sections.chk && !rows.some(function(r){ return r.section==='chk'; })){
    rows.filter(isChk).map(function(r){ return r.section; }).filter(function(k,i,a){ return a.indexOf(k)===i; }).forEach(function(k){
      var sk=summary.sections[k]; if(sk && sk.total===secTot(k)) return;
      rows.forEach(function(r){ if(r.section===k && isChk(r)) r.section='chk'; });
    });
  }
  return { rows:rows, note:note };
}
// A checks list whose entries are all, by amount, debits of a combined activity table that
// reconciles without them (the register prints the date each check was written, the activity the
// date it posted): proven a recap by the bank's own figures and not counted again -> { rows, note }.
// Runs after lgSettleSigns, on signed rows. Summaries that give only section totals are left out:
// a "Total Checks" line under the register itself is one of them.
function lgDropRecapChecksByBalance(rows, summary){
  var none={ rows:rows, note:null };
  // (an activity row lgDropRecapChecks re-keyed to 'chk' is activity, not the list)
  var chk=rows.filter(function(r){ return r.section==='chk' && !r.mixed; }), act=rows.filter(function(r){ return r.mixed; });
  if(!chk.length || !act.some(function(r){ return r.balance!=null; })) return none;
  if(chk.some(function(r){ return !(r.cents>0); }) || act.some(function(r){ return r.signSource==='assumed'; })) return none;
  // every entry takes a debit of its own: two $100.00 checks need two $100.00 debits. A deposit slip
  // in the list (no number, or "#0000" -- an image index of checks and slips) may instead take a
  // credit of its own on its own date. Only slips take credits, each of one date and amount, so a slip
  // that takes one never leaves a check without the debit it could have had. (A date outside the
  // period was moved onto it, its own kept in itemDate and named in the description.)
  var day=function(r){ return (r.itemDate||r.date||'')+'|'+r.cents; }, slip=function(r){ var d=String(r.desc||'').replace(/\s*\[item dated [^\]]+\]$/,''); return !d || /^#?0+$/.test(d); };
  var n={}, cr={}, asDeb=[], asCred=0;
  act.forEach(function(r){ if(r.kind==='debit') n[r.cents]=(n[r.cents]||0)+1; else if(r.kind==='credit' && (r.itemDate||r.date)) cr[day(r)]=(cr[day(r)]||0)+1; });
  chk.forEach(function(r){ if(slip(r) && (r.itemDate||r.date) && cr[day(r)]>0){ cr[day(r)]--; asCred++; } else asDeb.push(r); });
  if(!asDeb.every(function(r){ return n[r.cents]-- > 0; })) return none;
  // the activity's running balance holds on every row ...
  var ch=lgBalanceChain(act, summary.beginning, lgNewestFirst(act, false));
  if(!(ch.tested>0 && !ch.breaks.length && ch.untested<=1)) return none;
  // ... and every summary control printed closes to the cent without the list, and one fails with it
  var gone=new Set(chk), rest=rows.filter(function(r){ return !gone.has(r); });
  function ctl(rs){ var out=[], net=0, t={ debit:0, credit:0 }, k={ debit:0, credit:0 };
    rs.forEach(function(r){ net+=r.signed; if(r.kind in t){ t[r.kind]+=r.cents; k[r.kind]++; } });
    if(summary.beginning!=null && summary.ending!=null) out.push(summary.beginning+net===summary.ending);
    ['debit','credit'].forEach(function(d){ var ag=summary.aggregate && summary.aggregate[d];
      if(ag) out.push(t[d]===ag.total && (ag.count==null || k[d]===ag.count)); });
    return out; }
  var wo=ctl(rest), wi=ctl(rows);
  if(!wo.length || !wo.every(Boolean) || wi.every(Boolean)) return none;
  var tot=chk.reduce(function(s,r){ return s+r.cents; },0), N=chk.length, them=N===1?'it':'them';
  if(!asCred) return { rows:rest, note:N+' check-list entr'+(N===1?'y repeats a debit':'ies repeat debits')+' of the account activity by amount ('+lgFmt(tot)+', dates differ) and the activity reconciles without '+them+'; not counted twice' };
  var how=(asDeb.length ? [asDeb.length+(asDeb.length===1?' as a debit':' as debits')+' by amount, dates differ'] : [])
    .concat([asCred+(asCred===1?' deposit slip as a credit on its date':' deposit slips as credits on their dates')]);
  return { rows:rest, note:N+' check-list entr'+(N===1?'y repeats an item':'ies repeat items')+' of the account activity ('+how.join('; ')+'; '+lgFmt(tot)+') and the activity reconciles without '+them+'; not counted twice' };
}
// Unread lines that only repeat rows already read, dropped from the unread list.
function lgDropCaptionLines(unclaimed, rows){
  // An unread line whose every dated figure is a row already read repeats it: the captions of the
  // pictures of the period's checks and deposit slips ("09/16/2026 $6,021.79 09/10/2026 2582 $55.00"
  // -- First National Bank Texas prints them with no heading of their own)
  // (dates compared by month and day: "09/16/2026", "Sep 04" -- U.S. Bank's check images)
  var seenDC={}, MON3=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  rows.forEach(function(r){ var d=String(r.itemDate||r.date||''); seenDC[d.slice(5)+'|'+r.cents]=1; });
  return unclaimed.filter(function(u){
    var re=/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2})\b|(-?\$?[\d,]*\.\d{2})(?!\d)/gi, m, md=null, n=0, all=true;
    while((m=re.exec(u.text))){
      if(m[1]){ md=lgPad(+m[1])+'-'+lgPad(+m[2]); continue; }
      if(m[3]){ md=lgPad(MON3.indexOf(m[3].toLowerCase())+1)+'-'+lgPad(+m[4]); continue; }
      if(!md){ all=false; break; } n++; if(!seenDC[md+'|'+Math.abs(lgCents(m[5]))]){ all=false; break; } }
    return !(all && n>0);
  });
}

/* ---------- (1b) a statement whose words the columnar reader does not know: read by position ---------- */
// Two readers for a statement the columnar reader leaves unreconciled, run only then (lgGeometryRead,
// from lgBuild's readPages). Both read the lines lgParseColumnar traced (opts.trace) and invent
// nothing: every figure is one printed on the page, and a reading is taken only when the bank's own
// figures reconcile it (verified or partial), never when it is untestable.
//  - lgSummary2D pairs the account summary's labels with its figures by position: a label beside its
//    figure, over it ("Beginning" / "Statement Balance" / "$1,000.00", a tile of four), or with the
//    figure on the next line after its date ("on April 1, 2026 $12,608.88").
//  - lgInferColumns places a table's figures in columns by their right edges when its column titles are
//    not recognised ("Post | Narrative | Outflows | Inflows | Ending Bal") and tries each way the
//    columns can be read; it takes one only when it alone reconciles the statement.
// Labels the summary prints that are not period totals (averages, available and minimum balances,
// year-to-date figures, fees per item, rates, limits). Such a label still claims the figure beside it.
var LG_2D_SKIP=/\b(?:AVERAGE|AVG|COLLECTED|AVAILABLE|MINIMUM|LOW(?:EST)?|HIGH(?:EST)?|YTD|YEAR[- ]TO[- ]DATE|PER ITEM|OVERDRAFT|NSF|RETURNED ITEMS?|APY|ANNUAL PERCENTAGE|INTEREST (?:RATE|PAID|EARNED)|RATE|CREDIT LIMIT|LIMIT|PENDING|HOLDS?|DAYS IN|PRIOR YEAR)\b/;
var LG_2D_BEG=/^(?:YOUR )?(?:BEGINNING|OPENING|STARTING|PREVIOUS|PRIOR)(?: STATEMENT| LEDGER| ACCOUNT)? BALANCE\b|^BALANCE (?:FORWARD|LAST STATEMENT)\b/;
var LG_2D_END=/^(?:YOUR )?(?:ENDING|CLOSING|NEW|CURRENT)(?: STATEMENT| LEDGER| ACCOUNT)? BALANCE\b|^BALANCE THIS STATEMENT\b/;
var LG_2D_AGG_C=/^TOTAL (?:CREDITS|DEPOSITS(?: (?:AND|&) (?:OTHER )?CREDITS)?|ADDITIONS)$/;
var LG_2D_AGG_D=/^TOTAL (?:DEBITS|WITHDRAWALS(?: (?:AND|&) (?:OTHER )?DEBITS)?|SUBTRACTIONS|CHECKS (?:AND|&) (?:OTHER )?(?:DEBITS|WITHDRAWALS))$/;
var LG_2D_SC=/^(?:TOTAL )?(?:MONTHLY |CYCLE )?SERVICE CHARGES?$/;
var LG_2D_DATE_S='(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|'+LG_MON+' \\d{1,2},? ?\\d{4})';
var LG_2D_DATE_RE=new RegExp('(?:\\b(?:AS OF|ON|THRU|THROUGH)\\s+)?'+LG_2D_DATE_S,'i');
var LG_2D_DATES_RE=new RegExp(LG_2D_DATE_RE.source,'gi');
var LG_2D_DATECELL_RE=new RegExp('^(?:(?:AS OF|ON|THRU|THROUGH)\\s+)?'+LG_2D_DATE_S+'$','i');
// A summary label -> { key, label }: 'beg', 'end', 'sc' (service charge), 'agg:credit' / 'agg:debit'
// (a total by direction), 'sec:<section key>', 'sink' (a figure that is not a period total), or null
// (no key yet: the label may continue on the line below).
function lg2DKey(text){
  var t=lgNorm(String(text||'').replace(LG_2D_DATES_RE,' ').replace(/\(\s*\d+\s*\)/g,' ').replace(/[:=]/g,' '));
  t=t.replace(/^[\s+\-−–*]+|[\s+\-−–*]+$/g,'');
  var u=t.toUpperCase().replace(/\s*&\s*/g,' & ').replace(/\s*\([+\-−–]\)$/,'');
  if(!/[A-Z]{2}/.test(u)) return { key:null, label:t };
  if(LG_2D_SKIP.test(u)) return { key:'sink', label:t };
  if(LG_2D_BEG.test(u)) return { key:'beg', label:t };
  if(LG_2D_END.test(u)) return { key:'end', label:t };
  if(LG_2D_AGG_C.test(u)) return { key:'agg:credit', label:t };
  if(LG_2D_AGG_D.test(u)) return { key:'agg:debit', label:t };
  if(LG_2D_SC.test(u)) return { key:'sc', label:t };
  var k=lgSummaryKey(t);
  if(k==='beg' || k==='end') return { key:k, label:t };
  return { key:k ? 'sec:'+k : null, label:t };
}
// The account summary on pages 1-2, read by position from lgParseColumnar's trace -> null, or
// { beginning, ending, serviceCharge, sections, aggregate, period, paired:[{ field, label, page, how,
// value }], lines:{ 'pi/li':1 } }. Each figure goes to one label at most, and only to the label that
// is also nearest to it (mutual best); a label with two figures equally near takes neither. A field
// read twice with different figures is dropped.
function lgSummary2D(trace){
  if(!Array.isArray(trace)) return null;
  // the region: before the first row, transaction table, second account or second share
  function rowish(t){ return lgLooksLikeRow(t.text) && !lgBalanceRow(lgNorm(t.text).replace(/^\S+\s+/,'')); }
  var reg=[], share0=null;
  for(var i=0;i<trace.length;i++){ var t=trace[i];
    if(t.pi>1 || t.other || (t.rows && t.rows.length)) break;
    if(t.sec==='chk' || /^(credit|debit|mixed|daily|images)$/.test(t.kind||'')) break;
    if(t.share!=null){ if(share0==null) share0=t.share; else if(t.share!==share0) break; }
    if(rowish(t) && trace[i+1] && trace[i+1].pi===t.pi && rowish(trace[i+1])) break;
    reg.push(t);
  }
  if(!reg.length) return null;
  // cells: figures, dates, counts and labels (a line that opens with a date is no label, unless a balance line)
  var lines=reg.map(function(t, k){
    var it=(t.items||[]).filter(function(x){ return x.s.trim() && x.s.trim()!=='$'; }), d0=it[0] && lgDateTok(it[0].s);
    var noLab=d0 && !lgBalanceRow(lgNorm(it.slice(1).filter(function(x){ return !lgIsMoney(x.s); }).map(function(x){ return x.s; }).join(' ')));
    var cells=[];
    it.forEach(function(x){ var s=lgNorm(x.s), c={ s:s, x:x.x, r:lgItemRight(x), k:k, t:'other' };
      if(lgIsMoney(s)) c.t='fig';
      else if(LG_2D_DATECELL_RE.test(s) || lgDateTok(s)) c.t='date';
      else if(/^\(?\d{1,5}\)?$/.test(s)) c.t='count';
      else if(/[A-Za-z]{2}/.test(s) && !noLab) c.t='lab';
      var p=cells[cells.length-1];
      // the words of one label printed as runs of their own
      if(c.t==='lab' && p && p.t==='lab' && c.x-p.r<=Math.max(8, 2*(x.w||0)/Math.max(1, x.s.length))){ p.s=p.s+' '+s; p.r=c.r; return; }
      cells.push(c); });
    return { t:t, k:k, pi:t.pi, cells:cells };
  });
  function yGapOk(a, b){ var ya=a.t.y, yb=b.t.y; return typeof ya!=='number' || typeof yb!=='number' || ya===yb || Math.abs(ya-yb)<=2.5*(b.t.size||a.t.size||10); }
  function dateOf(s){ var m=String(s||'').match(LG_2D_DATE_RE), d=m && lgDateTok(m[1]); return d && d.iso ? d.iso : null; }
  // label boxes: a label and up to two lines under it, while it has no key yet or ends in "&" / "and"
  var boxes=[], CONN_END=/(?:&|\bAND|\bOF|\bOTHER|[-\/])$/i, CONN_START=/^(?:&|AND|OR|OF)\b|^[a-z]/;
  function boxText(b){ return b.cells.map(function(c){ return c.s; }).join(' '); }
  lines.forEach(function(L0){ L0.cells.forEach(function(c){
    if(c.t!=='lab' || c.box) return;
    var b={ cells:[c], first:L0.k, last:L0.k, x:c.x, r:c.r, pi:L0.pi, date:null, how:null }; c.box=b; boxes.push(b);
    var kk=lg2DKey(c.s);
    for(var n=1; n<3 && kk.key!=='sink'; n++){
      var nx=lines[b.last+1]; if(!nx || nx.pi!==b.pi || !yGapOk(lines[b.last], nx)) break;
      var conn=CONN_END.test(boxText(b));
      if(kk.key!=null && !conn) break;
      var lc=nx.cells.filter(function(d){ return d.t==='lab' && !d.box && (Math.abs(d.x-b.x)<=6 || Math.abs((d.x+d.r)/2-(b.x+b.r)/2)<=12); });
      if(lc.length!==1) break;
      var lk=lg2DKey(lc[0].s);
      if(!(conn || CONN_START.test(lc[0].s) || (kk.key==null && lk.key==null))) break;
      lc[0].box=b; b.cells.push(lc[0]); b.last=nx.k; b.x=Math.min(b.x, lc[0].x); b.r=Math.max(b.r, lc[0].r);
      kk=lg2DKey(boxText(b));
    }
    b.text=boxText(b); var K=lg2DKey(b.text); b.key=K.key; b.label=K.label; b.date=dateOf(b.text);
  }); });
  var edges=[];
  function edge(b, f, cost, how, count, date){ edges.push({ b:b, f:f, cost:cost, how:how, count:count, date:date }); }
  function labBetween(L0, a, z){ return L0.cells.some(function(c){ return c.t==='lab' && c.x>=a-0.5 && c.x<z; }); }
  boxes.forEach(function(b){
    // beside it: a figure right of a line of the label, before the next label on that line
    b.cells.forEach(function(c){ var L0=lines[c.k];
      L0.cells.forEach(function(f){ if(f.t!=='fig' || f.x<c.r-1 || labBetween(L0, c.r, f.x)) return;
        var mid=L0.cells.filter(function(d){ return d.x>=c.r-0.5 && d.x<f.x; }), cn=mid.filter(function(d){ return d.t==='count'; }), dt=mid.filter(function(d){ return d.t==='date'; });
        edge(b, f, (f.x-c.r)/1000, 'row', cn.length===1 ? +cn[0].s.replace(/[()]/g,'') : null, dt.length ? dateOf(dt[0].s) : null); }); });
    // on the next line after its date, at the label's left edge ("Beginning balance" / "on April 1, 2026 $12,608.88")
    var nx=lines[b.last+1];
    if(nx && nx.pi===b.pi){ var dc=nx.cells.filter(function(d){ return d.t==='date' && Math.abs(d.x-b.x)<=6; })[0];
      if(dc){ if(!b.date) b.date=dateOf(dc.s);
        nx.cells.forEach(function(f){ if(f.t==='fig' && f.x>=dc.r-1 && !labBetween(nx, dc.r, f.x)) edge(b, f, 0.5, 'next line', null, dateOf(dc.s)); }); } }
    // under it: a figure one to three lines down in the label's column, no other label between
    for(var d=1; d<=3; d++){ var L1=lines[b.last+d]; if(!L1 || L1.pi!==b.pi) break;
      L1.cells.forEach(function(f){ if(f.t!=='fig') return;
        var cb=(b.x+b.r)/2, cf=(f.x+f.r)/2, ov=Math.min(f.r, b.r)-Math.max(f.x, b.x)>0;
        var mis=Math.min(Math.abs(f.x-b.x), Math.abs(f.r-b.r), Math.abs(cf-cb));
        if(!(ov || Math.abs(f.x-b.x)<=6 || Math.abs(f.r-b.r)<=6 || Math.abs(cf-cb)<=Math.max(12, (b.r-b.x)/4))) return;
        for(var q=b.last+1; q<b.last+d; q++) if(lines[q].cells.some(function(c){ return c.t==='lab' && Math.min(c.r, f.r)-Math.max(c.x, f.x)>0; })) return;
        edge(b, f, d+mis/100, 'stacked', null, null); }); }
  });
  // one edge per (label, figure), the cheapest
  var ek=new Map(); edges.forEach(function(e){ var m=ek.get(e.b)||new Map(), o=m.get(e.f); if(!o || e.cost<o.cost) m.set(e.f, e); ek.set(e.b, m); });
  edges=[]; ek.forEach(function(m){ m.forEach(function(e){ edges.push(e); }); });
  // mutual best, repeated: a label and a figure pair when each is the other's nearest (ties pair neither)
  var mB=new Map(), mF=new Map(), changed=true, EPS=0.01;
  while(changed){ changed=false;
    var bB=new Map(), bF=new Map();
    function upd(M, key, e){ var v=M.get(key); if(!v) M.set(key, { e:e, c2:Infinity }); else if(e.cost<v.e.cost){ v.c2=v.e.cost; v.e=e; } else if(e.cost<v.c2) v.c2=e.cost; }
    edges.forEach(function(e){ if(mB.has(e.b) || mF.has(e.f)) return; upd(bB, e.b, e); upd(bF, e.f, e); });
    bB.forEach(function(v, b){ var e=v.e, w=bF.get(e.f);
      if(v.c2-e.cost<=EPS || !w || w.e!==e || w.c2-e.cost<=EPS) return;
      mB.set(b, e); mF.set(e.f, e); changed=true; });
  }
  // fields: one figure per field (a scalar, or one label of a section), the same figure when read twice
  var pairs=[]; mB.forEach(function(e, b){ if(b.key && b.key!=='sink') pairs.push({ key:b.key, b:b, e:e, v:lgCents(e.f.s) }); });
  var groups={}; pairs.forEach(function(p){ var g=p.key.indexOf('sec:')===0 ? p.key+'|'+p.b.label.toUpperCase() : p.key; (groups[g]=groups[g]||[]).push(p); });
  var keep=[]; Object.keys(groups).forEach(function(g){ var ps=groups[g]; if(ps.every(function(p){ return p.v===ps[0].v; })) keep.push(ps[0]); });
  if(!keep.length) return null;
  keep.sort(function(a, z){ return (a.b.pi-z.b.pi) || (a.b.first-z.b.first) || (a.b.x-z.b.x); });
  var out={ beginning:null, ending:null, serviceCharge:null, sections:{}, aggregate:null, period:null, paired:[], lines:{} }, begB=null, endB=null;
  keep.forEach(function(p){ var k=p.key, v=p.v, field;
    if(k==='beg'){ out.beginning=v; begB=p; field='beginning'; }
    else if(k==='end'){ out.ending=v; endB=p; field='ending'; }
    else if(k==='sc'){ out.serviceCharge=Math.abs(v); field='serviceCharge'; }
    else if(k.indexOf('agg:')===0){ out.aggregate=out.aggregate||{}; out.aggregate[k.slice(4)]={ count:p.e.count==null?null:p.e.count, total:Math.abs(v) }; field='aggregate.'+k.slice(4); }
    else { lgSetSummarySection(out, k.slice(4), p.b.label, p.e.count, Math.abs(v)); field='sections.'+k.slice(4); }
    p.field=field; });
  // a direction's total is kept from its section lines when the summary prints both
  if(out.aggregate) ['credit','debit'].forEach(function(dir){
    if(out.aggregate[dir] && Object.keys(out.sections).some(function(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(dir==='credit'); })){ delete out.aggregate[dir]; keep=keep.filter(function(p){ return p.field!=='aggregate.'+dir; }); } });
  if(out.aggregate && !Object.keys(out.aggregate).length) out.aggregate=null;
  keep.forEach(function(p){
    out.paired.push({ field:p.field, label:p.b.label, page:p.b.pi+1, how:p.e.how, value:p.v });
    p.b.cells.forEach(function(c){ out.lines[lines[c.k].t.pi+'/'+lines[c.k].t.li]=1; });
    out.lines[lines[p.e.f.k].t.pi+'/'+lines[p.e.f.k].t.li]=1; });
  // the period from the balances' own dates: "Previous balance as of 03/31" is the day before it
  var bd=begB && (begB.b.date || begB.e.date), ed=endB && (endB.b.date || endB.e.date);
  if(bd && ed){ var start=/^(?:YOUR )?(?:PREVIOUS|PRIOR)\b|LAST STATEMENT/i.test(begB.b.label) ? lgAddDays(bd, 1) : bd;
    if(start<=ed && (new Date(ed)-new Date(start))/864e5<=400) out.period={ start:start, end:ed }; }
  return out;
}
// P1 (lgParseColumnar's reading) with the summary figures A read by position that P1 lacks ->
// a new reading (not finalized), or null. Any figure A reads that P1 read differently means A
// misread the layout: nothing of A is used. A direction P1 has a total for keeps it.
function lgMergeSummary2D(P1, A, periodFromA){
  if(!P1 || !A) return null;
  var S=P1.summary||{ sections:{} }, sec=S.sections||{}, agg=S.aggregate||{};
  function differs(a, b){ return a!=null && b!=null && a!==b; }
  if(differs(S.beginning, A.beginning) || differs(S.ending, A.ending) || differs(S.serviceCharge, A.serviceCharge)) return null;
  if(Object.keys(A.sections||{}).some(function(k){ return sec[k] && sec[k].total!==A.sections[k].total; })) return null;
  if(A.aggregate && Object.keys(A.aggregate).some(function(d){ return agg[d] && agg[d].total!==A.aggregate[d].total; })) return null;
  var N=Object.assign({}, S, { sections:Object.assign({}, sec) }), taken={};
  if(S.aggregate) N.aggregate=Object.assign({}, S.aggregate);
  function take(field){ taken[field]=1; }
  if(N.beginning==null && A.beginning!=null){ N.beginning=A.beginning; take('beginning'); }
  if(N.ending==null && A.ending!=null){ N.ending=A.ending; take('ending'); }
  if(N.serviceCharge==null && A.serviceCharge!=null){ N.serviceCharge=A.serviceCharge; take('serviceCharge'); }
  ['credit','debit'].forEach(function(dir){
    function isD(k){ return (LG_CREDIT_KEYS.indexOf(k)>=0)===(dir==='credit'); }
    if(Object.keys(sec).some(isD) || agg[dir]) return;
    var ks=Object.keys(A.sections||{}).filter(isD);
    if(ks.length) ks.forEach(function(k){ N.sections[k]=A.sections[k]; take('sections.'+k); });
    else if(A.aggregate && A.aggregate[dir]){ N.aggregate=N.aggregate||{}; N.aggregate[dir]=A.aggregate[dir]; take('aggregate.'+dir); }
  });
  var used=A.paired.filter(function(p){ return taken[p.field]; });
  if(periodFromA && P1.period) used.push({ field:'period', label:'the balances\' as-of dates', page:1, how:'label', value:null, text:P1.period.start+' to '+P1.period.end });
  if(!used.length) return null;
  N.paired=used;
  return Object.assign({}, P1, { summary:N });
}
// A table read by the right edges of its figures, for the lines lgParseColumnar could not place:
// dated lines outside any section it recognised, and the lines of a combined table whose column
// titles it did not recognise. trace: lgParseColumnar's trace; base: the reading those lines came
// from (its other rows are kept); skip: lines the summary pairing used. -> { ledger, refused, bases,
// tried }: ledger is the one reading (finalized) whose column roles alone reconcile, or null;
// refused says why none was taken; bases are readings that break, for Mac OCR's other readings.
var LG_ROLE_NAME={ deb:'debits', cred:'credits', bal:'balance', amt:'amounts' };
function lgInferColumns(trace, base, skip){
  var res={ ledger:null, refused:null, bases:[], tried:0 };
  if(!Array.isArray(trace) || !base) return res;
  skip=skip||{};
  function cand(t){ return !skip[t.pi+'/'+t.li] && ((!t.done && t.why==='outside any recognised transaction section') || (t.kind==='mixed' && !t.colsKnown)); }
  function money(x){ return lgIsMoney(x.s); }
  var recs=[], bals=[], candLines=[], last=null, lastTi=-2;
  for(var ti=0; ti<trace.length; ti++){ var t=trace[ti];
    if(t.other) break;
    if(!cand(t)){ last=null; continue; }
    candLines.push(t);
    var it=(t.items||[]).filter(function(x){ return x.s.trim() && x.s.trim()!=='$'; }), d0=it[0] && lgDateTok(it[0].s) ? it[0] : null;
    if(!d0){
      // a wrapped description, or the figures of the dated line above printed on a line of their own
      var mons=it.filter(money);
      if(last && last.pi===t.pi && lastTi===ti-1){
        if(!mons.length && it.length){ last.wraps.push(t); lastTi=ti; continue; }
        if(mons.length && !last.figs.length && mons.length===it.length){ last.figs=mons; last.lines.push(t); lastTi=ti; continue; }
      }
      last=null; continue;
    }
    var d1=it[1] && lgDateTok(it[1].s) ? it[1] : null, rest=it.slice(d1?2:1);
    // (several dates across the line: a grid of check images or daily balances, not a row)
    if(rest.filter(function(x){ return lgDateTok(x.s); }).length>=2){ last=null; continue; }
    var figs=rest.filter(money), f0=figs[0], words=rest.filter(function(x){ return !money(x) && (!f0 || x.x<f0.x); });
    // a row has a description (words, or a check number "#1045") left of its figures; a date and a
    // figure alone is a daily balance
    if(!words.length){ last=null; continue; }
    var br=lgBalanceRow(lgNorm(words.map(function(x){ return x.s; }).join(' ')));
    // "01/01 Beginning Balance 1,000.00": the opening or closing figure, never a row or a column
    if(br){ if(figs.length) bals.push({ k:br, cents:lgCents(figs[figs.length-1].s), t:t }); last=null; continue; }
    last={ t:t, pi:t.pi, li:t.li, d0:d0, d1:d1, rest:rest, figs:figs, words:words, wraps:[], lines:[t] }; recs.push(last); lastTi=ti;
  }
  var R=recs.filter(function(r){ return r.figs.length; });
  if(R.length<2) return res;
  // the lines as a whole read as a table of transactions: at least half carry words
  if(R.filter(function(r){ return /[A-Za-z]{3}/.test(r.words.map(function(x){ return x.s; }).join(' ')); }).length*2<R.length) return res;
  // the figure columns: right edges within a tolerance, each column on enough lines (a figure alone
  // at its edge is part of a description)
  var pts=[]; R.forEach(function(r){ r.figs.forEach(function(f){ pts.push({ r:r, f:f, e:lgItemRight(f) }); }); });
  pts.sort(function(a, z){ return a.e-z.e; });
  var cws=pts.map(function(p){ return lgCharW(p.f); }).sort(function(a, z){ return a-z; }), tol=Math.max(15, 3*(cws[cws.length>>1]||0));
  var cl=[], cur=null;
  pts.forEach(function(p){ if(!cur || p.e-cur.hi>tol){ cur={ pts:[], hi:p.e }; cl.push(cur); } cur.pts.push(p); cur.hi=p.e; });
  var need=Math.max(2, Math.ceil(0.1*R.length));
  cl.forEach(function(c){ c.n=new Set(c.pts.map(function(p){ return p.r; })).size; c.center=c.pts[c.pts.length>>1].e; });
  var cols=cl.filter(function(c){ return c.n>=need; });
  if(!cols.length) return res;
  if(cols.length>3){ res.refused='column roles not decided: '+cols.length+' figure columns; none taken'; return res; }
  if(cols.some(function(c){ return c.pts.length!==c.n; })){ res.refused='column roles not decided: two figures in one column on a line; none taken'; return res; }
  R.forEach(function(r){ r.has=cols.map(function(){ return null; }); });
  cols.forEach(function(c, ci){ c.pts.forEach(function(p){ p.r.has[ci]=p.f; }); });
  var n=cols.length, both=R.some(function(r){ return r.has[0] && r.has[1]; }), roleSets;
  function signedFig(s){ return lgCents(s)<0 || /CR\s*$/i.test(s) || /^\s*\+/.test(s); }
  if(n===1){
    if(!R.every(function(r){ return !r.has[0] || signedFig(r.has[0].s); })){ res.refused='column roles not decided: one figure column printed without signs; none taken'; return res; }
    roleSets=[['amt']];
  } else if(n===2) roleSets=both ? [['amt','bal']] : [['deb','cred'], ['cred','deb']];
  else { if(both){ res.refused='column roles not decided: figures in both of the first two of three columns on one line; none taken'; return res; } roleSets=[['deb','cred','bal'], ['cred','deb','bal']]; }
  // descriptions: the words and any figure outside the columns, then the lines wrapped under the row
  // (indented to the description, inside the table, close below)
  var limit=cols[n===1 || (n===2 && both) ? 0 : 1].center+20;
  R.forEach(function(r){
    var inCol=r.has.filter(Boolean), parts=r.rest.filter(function(x){ return inCol.indexOf(x)<0; }).map(function(x){ return x.s; });
    var descX=r.words[0].x, prevY=r.lines[0].y, ws=[];
    for(var w=0; w<r.wraps.length; w++){ var wl=r.wraps[w], wi=(wl.items||[]).filter(function(x){ return x.s.trim(); });
      var near=typeof prevY!=='number' || typeof wl.y!=='number' || prevY-wl.y<=Math.max(28, (wl.size||10)*3);
      if(!wi.length || wi[0].x<descX-4 || lgItemRight(wi[wi.length-1])>limit || !near) break;
      ws.push(wl.text); prevY=wl.y; r.lines.push(wl); }
    r.desc=lgNorm(parts.concat(ws).join(' '));
  });
  var S0=Object.assign({}, base.summary||{ sections:{} }, { sections:Object.assign({}, (base.summary||{}).sections||{}) });
  if(S0.aggregate) S0.aggregate=Object.assign({}, S0.aggregate);
  bals.forEach(function(b){ if(b.k==='beg' && S0.beginning==null) S0.beginning=b.cents; if(b.k==='end' && S0.ending==null) S0.ending=b.cents; });
  // pass 1's rows on the lines read here are replaced; the rest are kept, in page and line order
  var pos=new Map(), replaced=new Set();
  trace.forEach(function(t){ (t.rows||[]).forEach(function(r, k){ pos.set(r, [t.pi, t.li, k]); }); });
  candLines.forEach(function(t){ (t.rows||[]).forEach(function(r){ replaced.add(r); }); });
  var kept=(base.rows||[]).filter(function(r){ return !replaced.has(r); });
  function key(t){ return (t.pi+1)+'|'+lgNorm(t.text).slice(0,160); }
  function rowsFor(roles){
    var out=[];
    R.forEach(function(r){ var amt=null, bal=null, kind=null, src=null;
      roles.forEach(function(role, c){ var f=r.has[c]; if(!f) return;
        if(role==='bal') bal=f; else { amt=f; if(role==='deb'){ kind='debit'; src='position'; } else if(role==='cred'){ kind='credit'; src='position'; } } });
      if(!amt) return;
      var c=lgCents(amt.s);
      // (a figure printed with a minus is a withdrawal wherever it sits)
      if(kind==='credit' && c<0){ kind='debit'; src='printed'; }
      if(!kind){ kind=c<0?'debit':'credit'; src=signedFig(amt.s)?'printed':'assumed'; }
      var md=lgDateTok(r.d0.s);
      out.push({ r:r, row:{ mmdd:md.mmdd, iso:md.iso, section:kind==='credit'?'dep':'wd', kind:kind, cents:Math.abs(c), desc:r.desc, balance:bal?lgCents(bal.s):null, signSource:src, mixed:true, page:r.pi+1 } });
    });
    return out;
  }
  var cands=[];
  roleSets.forEach(function(roles){
    var made=rowsFor(roles), fresh=new Set(made.map(function(m){ return m.row; }));
    var all=kept.map(function(r){ return { o:pos.get(r)||[r.page-1, 1e9, 0], r:Object.assign({}, r) }; })
      .concat(made.map(function(m){ return { o:[m.r.pi, m.r.li, 0], r:m.row }; }));
    all.sort(function(a, z){ return (a.o[0]-z.o[0]) || (a.o[1]-z.o[1]) || (a.o[2]-z.o[2]); });
    var S2=Object.assign({}, S0, { sections:Object.assign({}, S0.sections) }), period=base.period||null;
    var rc=lgDropRecapChecks(all.map(function(a){ return a.r; }), S2), rows=rc.rows;
    rows.forEach(function(r){ if(fresh.has(r)){ r.date=r.iso||lgIsoFromMMDD(r.mmdd, period); delete r.iso; } });
    lgSettleSigns(rows, S2.beginning);
    rows.forEach(function(r){ r.signed=(r.kind==='credit'?1:-1)*r.cents;
      if(fresh.has(r) && period && r.date && (r.date<period.start || r.date>period.end)){ r.itemDate=r.date; r.date=r.date<period.start?period.start:period.end; r.desc=lgNorm(r.desc+' [item dated '+r.itemDate+']'); } });
    var usedK={}; made.forEach(function(m){ m.r.lines.forEach(function(t){ usedK[key(t)]=1; }); }); bals.forEach(function(b){ usedK[key(b.t)]=1; });
    var un=(base.unclaimed||[]).filter(function(u){ return !usedK[u.page+'|'+u.text]; });
    // a line pass 1 read as a row that no column reading here places stays in sight
    candLines.forEach(function(t){ if((t.rows||[]).length && !usedK[key(t)] && lgLooksLikeRow(t.text)) un.push({ page:t.pi+1, text:lgNorm(t.text).slice(0,160), why:'not placed in a figure column' }); });
    un=lgDropCaptionLines(un, rows);
    var rb=lgDropRecapChecksByBalance(rows, S2); if(rb.note){ rows=rb.rows; rc={ rows:rows, note:[rc.note, rb.note].filter(Boolean).join('; ') }; }
    var names=roles.map(function(k){ return LG_ROLE_NAME[k]; }).join(' | ');
    var at=roles.map(function(k, i){ return LG_ROLE_NAME[k]+' x≈'+Math.round(cols[i].center); }).join(', ');
    var pages=R.map(function(r){ return r.pi+1; }), p0=Math.min.apply(null, pages), p1=Math.max.apply(null, pages);
    var X={ cls:'statement', layout:'columnar', period:period, account:base.account==null?null:base.account, rows:rows, summary:S2, daily:base.daily||{}, pageMarks:base.pageMarks||[], unclaimed:un };
    var notes=[base.note, rc.note].filter(function(s, i, a){ return s && a.indexOf(s)===i; });
    notes.push('column titles not recognised; columns read by position ('+at+'; p'+p0+(p1>p0?'–'+p1:'')+')');
    X.note=notes.join('; ');
    lgFinalize(X); res.tried++;
    cands.push({ X:X, name:names, v:rows.map(function(r){ return r.page+'|'+r.date+'|'+r.signed; }).join(';') });
  });
  // taken only when every assignment that reconciles gives the same rows
  var good=cands.filter(function(c){ return lgReadingRank(c.X)>=2; }), vs=[];
  good.forEach(function(c){ if(vs.indexOf(c.v)<0) vs.push(c.v); });
  if(!vs.length){
    res.bases=cands.filter(function(c){ return c.X.status==='breaks' && c.X.rows.length; }).map(function(c){ return c.X; }).slice(0, 4);
    res.refused='columns read by position do not reconcile ('+cands.map(function(c){ return c.name; }).join('; ')+'); none taken';
    return res;
  }
  if(vs.length>1){ res.refused='column roles not decided: '+good.length+' assignments reconcile ('+good.map(function(c){ return c.name; }).join('; ')+'); none taken'; return res; }
  var win=good.reduce(function(a, c){ return lgReadingBetter(c.X, a.X) ? c : a; });
  if(cands.length>1) win.X.note+='; only this assignment ('+win.name+') reconciles';
  res.ledger=win.X;
  return res;
}
// lgBuild's readPages, when the columnar reading of pages tp does not reconcile: the pages read again
// with a trace, the summary paired by position (lgSummary2D) and the table's columns inferred
// (lgInferColumns). -> { ledger, bases, refused } (ledger: a reading that reconciles at least partly
// and is better than base, or null), or null when anything throws.
function lgGeometryRead(tp, base){
  try{
    var tr=[], P1=lgParseColumnar(tp, { trace:tr }), A=lgSummary2D(tr), fromA=false;
    // the period from the summary's dated balances dates the rows
    if(A && A.period && !P1.period){ tr=[]; P1=lgParseColumnar(tp, { trace:tr, period:A.period }); fromA=true; }
    var E=A ? lgMergeSummary2D(P1, A, fromA) : null, out={ ledger:null, bases:[], refused:null }, took=[];
    function better(X){ return X && lgReadingRank(X)>=2 && (!base || lgReadingBetter(X, base)); }
    if(E){
      var EF=null;
      if(E.rows && E.rows.length) EF=lgFinalize(Object.assign({}, E));
      // no rows: only a period with no activity, its balances equal and nothing left unread
      else if(E.period && E.summary.beginning!=null && E.summary.beginning===E.summary.ending && !(E.unclaimed||[]).length
              && !Object.keys(E.summary.sections||{}).some(function(k){ return E.summary.sections[k].total; })) EF=lgFinalize(Object.assign({}, E, { note:(E.note?E.note+'; ':'')+'no transactions in this period' }));
      if(EF && EF.status==='verified' && better(EF)){ out.ledger=EF; return out; }
      if(EF && EF.status==='breaks' && EF.rows.length) out.bases.push(EF);
      if(better(EF)) took.push(EF);
    }
    var B=lgInferColumns(tr, E||P1, A ? A.lines : null);
    out.refused=B.refused; out.bases=out.bases.concat(B.bases).slice(0, 4);
    if(better(B.ledger)) took.push(B.ledger);
    took.forEach(function(X){ if(lgReadingBetter(X, out.ledger)) out.ledger=X; });
    return out;
  }catch(e){ return null; }
}

/* ---------- (2) online activity printout ---------- */
// Online-banking pages printed from a browser. Columns come from the header row (Date,
// Description, Check #, Amount -- or Debit and Credit -- Type, Category, Balance / Ledger
// Balance, any order); an item belongs to the column whose header x is nearest on the midpoint
// rule, which holds for right-aligned amounts in both layouts seen so far. The view's own filter
// ("All Credit Transactions"), requested date range and paging are recorded, because a filtered
// or page-1-only view silently hides rows. Rows may be listed newest first or oldest first.
// (HSBC's export: "Bank reference | Customer reference | TRN type | TRN status | Value date | Credit
// amount | Debit amount | Balance | Time | Post date", each row's description on a "Narrative" line)
var LG_PR_DATE_RE=/^(Date|Posting Date|Post Date|Posted Date|Transaction Date|Trans\. Date|Value Date)$/i;
var LG_PR_DEB_RE=/^(Debits?|Withdrawals?)( amount)?$/i, LG_PR_CRED_RE=/^(Credits?|Deposits?)( amount)?$/i;
// Text from a font whose ligatures have no text mapping: pdf.js gives a NUL for each ("Descrip\u0000on",
// "Automo\u0000ve Expense", "Microso\u0000" -- DecisionLogic's bank-data reports). Nearly all are
// "ti"; at the end of a word, "ft" after o / a ("Microsoft", "Overdraft"), else "tt" ("Hibbett").
function lgLigFix(s){
  return String(s==null?'':s).replace(/([oa]?)\u0000(?![A-Za-z\u0000])/g, function(m, v){ return v ? v+'ft' : 'tt'; }).replace(/\u0000/g, 'ti');
}
// (a header printed in capitals with a currency tag reads the same: "AMOUNT(USD)" -> "Amount" -- Citi)
function lgPrLabel(s){ var t=lgLigFix(s).trim().replace(/\s*\((?:USD|\$)\)$/i,'')
  // (a sort arrow read as "+" or "-", with a stray figure behind it; and one column headed "Credit | Debit")
  .replace(/^([A-Z][a-z]+(?: \| [A-Z][a-z]+)?) [+\-–](?: \d{1,3})?$/,'$1').replace(/^Credit ?\| ?Debit$/i,'Amount'); return /^[A-Z][A-Z ]+$/.test(t)?t.charAt(0)+t.slice(1).toLowerCase():t; }
function lgPrintoutHeader(names){
  names=names.map(lgPrLabel);
  var amt=names.indexOf('Amount')>=0;
  var deb=names.some(function(n){ return LG_PR_DEB_RE.test(n); }), cred=names.some(function(n){ return LG_PR_CRED_RE.test(n); });
  var desc=names.indexOf('Description')>=0 || (deb && cred && names.indexOf('Customer reference')>=0);
  return names.some(function(n){ return LG_PR_DATE_RE.test(n); }) && desc && (amt || (deb && cred));
}
// "31 Jul 2026" -> ISO date (HSBC), or null.
// A date with words after it in one box, "12/08/2026 Check # 118", "Dec 11 Check # 118": { date, words }, the date
// as printed (it can be a day that does not exist). A time or a second date after it ("01/05/2026 10:") is not words.
var LG_DATE_WORDS_RE=new RegExp('^(\\d{1,2}\\/\\d{1,2}(?:\\/(?:\\d{4}|\\d{2}))?|\\d{1,2}-\\d{1,2}(?:-(?:\\d{4}|\\d{2}))?|('+LG_MON+') \\d{1,2}(?: ?, ?\\d{4}| 20\\d\\d)?),? (.*)$','i');
function lgDateThenWords(s){
  var m=lgNorm(s).match(LG_DATE_WORDS_RE); if(!m || (m[2] && !LG_MONTHS[m[2].replace(/\.$/,'').toLowerCase()])) return null;
  if(/^20\d\d\b/.test(m[3])) return null;   // ("Jan 9, 2026" whole, whatever stands before its year)
  return { date:m[1], words:/[A-Za-z]{2}/.test(m[3]) && !lgDateTok(m[3]) && !lgParseLongDate(m[3]) ? m[3] : '' };
}
function lgParseDayFirst(s){
  var m=String(s||'').trim().match(/^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})$/); if(!m) return null;
  var mo=LG_MONTHS[m[2].toLowerCase()]; return mo ? m[3]+'-'+lgPad(mo)+'-'+lgPad(+m[1]) : null;
}
// A figure too wide for its cell wraps its cents onto the next line, under it (DecisionLogic:
// "$1,386,500." | "$1,601,323." over "00" | "12"): the digits go back on the figure, and a line left
// empty is dropped. Pages are copied, never changed.
function lgJoinWrappedCents(pages){
  return pages.map(function(pg){ var L=pg.lines||[], out=[], changed=false;
    for(var i=0;i<L.length;i++){ var l=L[i], nx=L[i+1];
      var cut=(l.items||[]).filter(function(it){ return /^\(?[−–-]?\$?[\d,]*\d\.\d?$/.test(it.s.trim()); });
      if(!cut.length || !nx || !(nx.items||[]).length || !nx.items.every(function(it){ return /^\d{1,2}\)?$/.test(it.s.trim()); })){ out.push(l); continue; }
      var used={}, its=l.items.map(function(it){ if(cut.indexOf(it)<0) return it;
        var k=nx.items.findIndex(function(d, j){ return !used[j] && d.x>=it.x-2 && d.x<=it.x+(it.w||0)+40; });
        if(k<0) return it; used[k]=1; var tail=nx.items[k].s.trim(), t=it.s.trim(), have=t.split('.')[1].length;
        if(have+tail.replace(/\)$/,'').length!==2) return it;
        return Object.assign({}, it, { s:t+tail }); });
      if(Object.keys(used).length!==nx.items.length){ out.push(l); continue; }
      out.push(Object.assign({}, l, { items:its, text:its.map(function(it){ return it.s; }).join(' ') })); i++; changed=true;
    }
    return changed ? Object.assign({}, pg, { lines:out }) : pg; });
}
function lgParsePrintout(pages){
  pages=lgJoinWrappedCents(pages);
  // (a printed period or date gives yearless "Dec 07" rows their year; with none they stay undated)
  var headText=pages.slice(0,2).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n'), anchor=lgFindPeriod(headText)||lgFindPeriodAnchor(headText);
  // centred: a table headed "Credit | Debit" sets a wrapped description evenly above and below its row, so a
  // line of words goes to the nearer of the two rows
  var centred=false, ahead=null;
  var cols=null, cellGrid=false, closingAt=null, acctNo=null, others=[], calendar=null, rows=[], curDate=null, last=null, misdated=[], header={}, acct=null, headerDone=false, inPending=false, meta={ filter:null, requested:null, perPage:null, pageShown:null, closingFrom:null };
  pages.forEach(function(pg,pi){
    var L=pg.lines||[];
    for(var k=0;k<L.length;k++){
      var ln=L[k], items=(ln.items||[]).filter(function(it){ return it.s.trim()!==''; }), text=ln.text;
      // A bank-data report covering several accounts (DecisionLogic: each account's "Summary" with
      // its "Account Number", then its own table) is read for its first account; the others are
      // named in the note.
      var an=null;
      items.forEach(function(it, i){ var t=it.s.trim(), m;
        // ("xxxx8855", "...2910", "…2910", "*2910": the masks DecisionLogic prints)
        if(/^Account Number$/i.test(t) && items[i+1] && /^(?:x+|\.{2,}|…|\*+)?\d{4,}$/i.test(items[i+1].s.trim())) an=items[i+1].s.trim().replace(/^[.…*]+/,'');
        else if((m=t.match(/^Account Number\s+(?:x*|\.{2,}|…|\*+)(\d{4,})$/i))) an=m[1]; });
      if(an && !items.some(function(it){ return lgIsMoney(it.s); })){
        if(!acctNo){ acctNo=an; if(!acct) acct='****'+an.slice(-4); }
        else if(an!==acctNo && rows.length && others.indexOf(an)<0) others.push(an);
      }
      if(others.length) continue;
      // "Transactions 8/5/2025 - 10/8/2026" (DecisionLogic): the range the report was asked for
      var rq3=lgPrLabel(text).match(/^Transactions\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})$/i); if(rq3 && !meta.requested) meta.requested={ start:lgUSDate(rq3[1]), end:lgUSDate(rq3[2]) };
      // The report's month-by-month table ("Calendar View": Month | ... | Deposits | Withdrawals | ...)
      // ends the transactions; its totals are checked against the rows.
      if(/^Calendar View$/i.test(lgNorm(text))){ calendar={ cols:null }; continue; }
      if(calendar && lgPrintoutHeader(items.map(function(it){ return it.s; }))) calendar=null;   // a table follows it
      if(calendar){
        if(!calendar.cols && items.some(function(it){ return /^Deposits$/i.test(it.s.trim()); }) && items.some(function(it){ return /^Withdrawals$/i.test(it.s.trim()); })){ calendar.cols=items; continue; }
        var mo=calendar.cols && (items[0]||{}).s && items[0].s.trim().match(/^([A-Za-z]{3,9}) (\d{4})$/);
        if(mo && LG_MONTHS[mo[1].toLowerCase()]){
          var cell=function(label){ var want=label.toLowerCase(), h=calendar.cols.filter(function(c){ return c.s.trim().toLowerCase()===want; })[0]; if(!h) return null;
            var v=items.filter(function(it){ return lgIsMoney(it.s); }).sort(function(a,b){ return Math.abs(a.x-h.x)-Math.abs(b.x-h.x); })[0]; return v && Math.abs(v.x-h.x)<=30 ? lgCents(v.s) : null; };
          meta.monthly=meta.monthly||[];
          meta.monthly.push({ month:mo[2]+'-'+lgPad(LG_MONTHS[mo[1].toLowerCase()]), deposits:cell('Deposits'), withdrawals:cell('Withdrawals') });
        }
        continue;
      }
      if(!acct){ var am=text.match(/\((?:\.\.\.|…)(\d{4})\)/)||text.match(/(?:CHECKING|\bCK\b|SAVINGS|ACCOUNT)[^*]{0,40}\*(\d{4})\b/i); if(am) acct='****'+am[1]; }
      var fm=text.match(/Show Me:\s*(All(?: Credit| Debit)? Transactions)/i); if(fm) meta.filter=fm[1];
      var rq=text.match(/From\s+To\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}\/\d{1,2}\/\d{4})/i); if(rq) meta.requested={ start:lgUSDate(rq[1]), end:lgUSDate(rq[2]) };
      var rq2=text.match(/Specified date range\s+(\d{1,2} [A-Za-z]{3,9} \d{4}) to (\d{1,2} [A-Za-z]{3,9} \d{4})/i); if(rq2) meta.requested={ start:lgParseDayFirst(rq2[1]), end:lgParseDayFirst(rq2[2]) };
      // the day HSBC's "Closing ledger balance brought forward" stands at: the "From" on the line
      // right under that label, the one nearest it (another balance's "From" can share the line)
      // (matched on the runs: pdf.js joins this line's text without spaces, "199108714From02 Sep 2026")
      if(!headerDone && closingAt && closingAt.pi===pi && k===closingAt.k+1 && meta.closingFrom==null){
        var fi=items.map(function(it,i){ return i; }).filter(function(i){ return /^From\b/.test(items[i].s.trim()); })
          .sort(function(a,b){ return Math.abs(items[a].x-closingAt.x)-Math.abs(items[b].x-closingAt.x); })[0];
        var cf=fi!=null && items.slice(fi).map(function(it){ return it.s.trim(); }).join(' ').match(/^From (\d{1,2} [A-Za-z]{3,9} \d{4})\b/); if(cf) meta.closingFrom=lgParseDayFirst(cf[1]);
      }
      var cl=!headerDone && items.filter(function(it){ return /closing ledger balance/i.test(it.s); })[0]; if(cl) closingAt={ pi:pi, k:k, x:cl.x };
      var pp=text.match(/Per Page\s+(\d+)(?:\s+Page\s+(\d+))?/i); if(pp){ meta.perPage=+pp[1]; if(pp[2]) meta.pageShown=+pp[2]; }
      var names=items.map(function(it){ return it.s.trim(); });
      if(lgPrintoutHeader(names)){
        if(names.some(function(n){ return /^Credit ?\| ?Debit/i.test(n); })) centred=true;
        var seenDate=false; calendar=null;
        cols=items.filter(function(it){ return it.s.trim()!=='…'; }).map(function(it){ var n=lgPrLabel(it.s), nm;
          if(/balance/i.test(n)) nm='bal';
          else if(LG_PR_DATE_RE.test(n)){ nm=seenDate?'other':'date'; seenDate=true; }
          else if(n==='Description' || n==='Customer reference') nm='desc';
          else if(n==='Amount') nm='amt';
          else if(LG_PR_DEB_RE.test(n)) nm='deb';
          else if(LG_PR_CRED_RE.test(n)) nm='cred';
          else if(/^(TRN )?Type$|^Category$/i.test(n)) nm='type';
          else if(/check/i.test(n)) nm='chk';
          else nm='other';
          return { name:nm, x:it.x }; })
          .sort(function(a,b){ return a.x-b.x; });
        // A header whose labels each start their cell (HSBC: a figure ends just short of the next
        // label) places figures by cell; otherwise the midpoint rule below.
        // (judged on the first rows under it -- a page can open with the tail of the previous
        // page's narrative -- and kept for the rest of the file once seen)
        if(!cellGrid && items.length>=6) for(var g=k+1;g<Math.min(L.length,k+6) && !cellGrid;g++){
          cellGrid=(L[g].items||[]).filter(function(d){ return !lgIsMoney(d.s) && cols.some(function(c){ return Math.abs(c.x-d.x)<=1.5; }); }).length>=4;
        }
        headerDone=true; continue;
      }
      if(!headerDone){
        // Balance tiles above the table. Two layouts: values on one line with labels on the
        // next (bind by x), or "Label $ value Label $ value" on one line (bind by order).
        var money=items.filter(function(it){ return lgIsMoney(it.s); });
        if(money.length && money.length===items.length && L[k+1]){
          var labs=L[k+1].items||[];
          money.forEach(function(m){ var lab=labs.filter(function(l){ return Math.abs(l.x-m.x)<=4 && !lgIsMoney(l.s); })[0]; if(lab) header[lgNorm(lab.s)]=lgCents(m.s); });
        } else if(money.length){
          var buf=[], neg=false;
          items.forEach(function(it){ var t=it.s.trim();
            if(lgIsMoney(t)){ if(buf.length){ var c=lgCents(t); if(neg && c>0) c=-c; header[lgNorm(buf.join(' '))]=c; } buf=[]; neg=false; return; }
            if(/^[−–-]$/.test(t)){ neg=true; return; }
            if(/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(t)){ buf=[]; return; }
            buf.push(t);
          });
        }
        continue;
      }
      // TD Bank heads the rows that have not posted "PENDING TRANSACTIONS" and the rest "ACCOUNT
      // HISTORY" (Chase marks each pending row in its date column instead)
      var hd=lgNorm(text.replace(/[-]/g,'')).toUpperCase();
      if(/^PENDING( TRANSACTIONS| ITEMS| ACTIVITY)?$/.test(hd)){ inPending=true; last=null; continue; }
      if(/^(ACCOUNT HISTORY|POSTED( TRANSACTIONS| ITEMS| ACTIVITY)?)$/.test(hd)){ inPending=false; last=null; continue; }
      if(/^\S.*\bPage\s+\d+\s+of\s+\d+$/i.test(lgNorm(text)) && !items.some(function(it){ return lgIsMoney(it.s); })) continue;   // page footer
      function colOf(it){
        var ci=0, i;
        if(cellGrid && lgIsMoney(it.s)){ var r=it.x+(it.w||0)-1; for(i=1;i<cols.length;i++){ if(r>=cols[i].x) ci=i; } return cols[ci].name; }
        for(i=1;i<cols.length;i++){ if(it.x>=(cols[i-1].x+cols[i].x)/2) ci=i; }
        // (labels that start their cells: text starting short of a column's label, right after the
        // description column, is a long description -- "... ID **349694  INDN:A | Loan", DecisionLogic)
        if(cellGrid && ci>0 && cols[ci-1].name==='desc' && it.x<cols[ci].x-2) ci--;
        return cols[ci].name;
      }
      var byCol={ date:[], desc:[], chk:[], type:[], amt:[], deb:[], cred:[], bal:[], other:[] };
      items.forEach(function(it){ byCol[colOf(it)].push(it); });
      // a word that falls in a figure column ahead of the figure is the description's tail ("... $974.35 SQ"
      // | "-$14.00" read as "SQ-$14.00", sign lost): letters only, a figure after it in that column
      ['amt','deb','cred'].forEach(function(k){ var L2=byCol[k]; if(L2.length<2) return;
        while(L2.length>1 && /^[A-Za-z]{1,12}$/.test(L2[0].s.trim()) && L2.slice(1).some(function(x){ return /\d\.\d\d/.test(x.s); })) byCol.desc.push(L2.shift()); });
      function joined(k){ return byCol[k].map(function(it){return it.s.trim();}).join(''); }
      var amtStr=joined('amt'), debStr=joined('deb'), credStr=joined('cred');
      var amtC=/\d\.\d\d/.test(amtStr)?lgCents(amtStr):(/\d\.\d\d/.test(debStr)?-Math.abs(lgCents(debStr)):(/\d\.\d\d/.test(credStr)?Math.abs(lgCents(credStr)):null));
      // A wide amount whose last digit and ")" run under the balance ("($250,000.0" then "$41,406.85",
      // DecisionLogic): read with the known digits; the running balance settles the last one below.
      var clip=null;
      if(amtC==null){ [['amt',amtStr],['deb',debStr],['cred',credStr]].some(function(p){ var m=p[1].match(/^(\()?([−–-])?\$?([\d,]+)\.(\d)$/); if(!m) return false;
        var c=parseInt(m[3].replace(/,/g,''),10)*100+parseInt(m[4],10)*10, neg=!!(m[1]||m[2])||p[0]==='deb'; amtC=neg?-c:c; clip=true; return true; }); }
      // (a total under the table is no row: "Check Total $1,234.56", "Deposits 15 $1,234.56")
      if(amtC!=null && !/\d\.\d\d/.test(joined('bal')) && /^(check total\b|total (deposits|withdrawals|overdraft fees|returned item fees)\b|(deposits|withdrawals) \d+(?![\d,.\/-]))[\s\d$.,()−–-]*$/i.test(lgRunText(ln))){ last=null; ahead=null; continue; }
      if(amtC!=null){
        var ds=byCol.date.map(function(it){return it.s;}).join(' ');
        // (DecisionLogic marks a pending row at the start of its description: "(PENDING) ACH HOLD ...")
        var pendDesc=/^\(PENDING\)/i.test(byCol.desc.map(function(it){ return it.s.trim(); }).join(' '));
        if(inPending || /pending/i.test(ds) || pendDesc) curDate='PENDING'; else { var iso=lgParseLongDate(ds)||lgParseDayFirst(ds)||lgUSDate(ds.trim()), dt=!iso && lgDateTok(ds.trim()); if(dt && (dt.iso||anchor)) iso=dt.iso||lgIsoFromMMDD(dt.mmdd, anchor);
          // (the date and the words after it boxed as one: "12/08/2026 Check # 118")
          var dp=iso?null:lgDateThenWords(ds), dm=null; if(dp){ var dq=lgParseLongDate(dp.date)||lgDateIso(dp.date); dm=!dq && lgDateTok(dp.date); iso=dq||(dm && anchor ? lgIsoFromMMDD(dm.mmdd, anchor) : iso); }
          if(dp && !iso && !dm){ misdated.push({ page:pi+1, date:dp.date }); last=null; ahead=null; continue; }   // (never dated as the row above it)
          if(iso) curDate=iso; }
        var balStr=byCol.bal.map(function(it){return it.s.trim();}).join('');
        last={ date:curDate, section:(curDate==='PENDING'?'pending':(amtC<0?'debit':'credit')), kind:(amtC<0?'debit':'credit'),
               cents:Math.abs(amtC), signed:amtC, balance:(/\d\.\d\d/.test(balStr)?lgCents(balStr):null),
               desc:lgNorm(lgLigFix(byCol.desc.concat(byCol.chk).map(function(it){return it.s;}).join(' '))), type:lgNorm(lgLigFix(byCol.type.map(function(it){return it.s;}).join(' '))), page:pi+1 };
        if(clip){ if(last.balance==null){ rows.push(last); last.desc=lgNorm(last.desc+' [amount clipped in print]'); last.clipped='unsettled'; } else { last.clipped=true; rows.push(last); } }
        else rows.push(last);
        var dw=lgDateThenWords(ds); if(dw && dw.words) last.desc=lgNorm(dw.words+' '+last.desc);
        if(centred) last.desc=last.desc.replace(/(^|\s)[vV]$/,'');   // (the category menu's arrow)
        if(ahead && ahead.pi===pi) last.desc=lgNorm(ahead.t+' '+last.desc); ahead=null;
      } else if(centred && byCol.desc.length && byCol.desc.length+byCol.type.length===items.length && (ahead ? ahead.pi===pi : (/^Pending:/i.test(byCol.desc[0].s.trim()) ||
          (L[k+1] && (L[k+1].items||[]).some(function(it){ return /\.\d\d$/.test(it.s) && lgIsMoney(it.s); }) && (!last || !L[k-1] || Math.abs(L[k-1].y-ln.y)>Math.abs(ln.y-L[k+1].y)+3))))){
        // ("Pending: ..." opens the next row's description, however many lines it takes)
        ahead={ pi:pi, t:(ahead?ahead.t+' ':'')+lgLigFix(byCol.desc.map(function(it){ return it.s; }).join(' ')) };
      } else if(last && items.length && !byCol.date.length && !byCol.amt.length && !byCol.deb.length && !byCol.cred.length && !byCol.bal.length){
        if(byCol.desc.length) last.desc=lgNorm(last.desc+' '+lgLigFix(byCol.desc.map(function(it){return it.s;}).join(' ')));
        // (a category wrapped after its slash, "Home Improvement/" | "Maintenance", is one word pair)
        if(byCol.type.length) last.type=lgNorm(last.type+(/\/$/.test(last.type)?'':' ')+lgLigFix(byCol.type.map(function(it){return it.s;}).join(' ')));
      }
    }
  });
  if(!acct){ var fa=lgFindAccount(pages.slice(0,1).map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n')); if(fa) acct=fa; }
  if(centred) rows.forEach(function(r){ if(/^Pending:/i.test(r.desc)){ r.date='PENDING'; r.section='pending'; } });
  var posted=rows.filter(function(r){ return r.date!=='PENDING'; });
  // clipped amounts: the change between this row's balance and the next older row's balance is the
  // amount, accepted only when it starts with the digits that were printed
  (function(){ var nf=lgNewestFirst(posted, true);
    rows.forEach(function(r){ if(r.clipped==='unsettled') delete r.clipped; });
    posted.forEach(function(r, i){ if(r.clipped!==true) return; var o=posted[nf?i+1:i-1];
      var d=(o && o.balance!=null) ? r.balance-o.balance : null;
      if(d!=null && Math.abs(d)-r.cents>=0 && Math.abs(d)-r.cents<=9 && (d<0)===(r.signed<0)){ r.cents=Math.abs(d); r.signed=d; }
      else r.desc=lgNorm(r.desc+' [amount clipped in print]');
      delete r.clipped; }); })();
  var dates=posted.map(function(r){return r.date;}).filter(Boolean).sort();
  var flags=[], filter=null;
  var shown=lgShownOnly(meta.filter, rows); if(shown){ filter=shown.filter; flags.push(shown.flag); }
  var trunc=false;
  if(meta.perPage && meta.pageShown===1 && rows.length>=meta.perPage-2){ trunc=true; flags.push('paginated view: only page 1 printed ('+rows.length+' rows at '+meta.perPage+' per page); later pages are not in this file'); }
  if(meta.requested && dates.length && dates[0]>lgAddDays(meta.requested.start,4)){ trunc=true; flags.push('requested '+meta.requested.start+' .. '+meta.requested.end+' but earliest row shown is '+dates[0]+': '+meta.requested.start+' .. '+lgAddDays(dates[0],-1)+' missing'); }
  var note=others.length?'this report also covers '+others.length+' other account'+(others.length>1?'s':'')+' ('+others.map(function(a){ return '...'+a.slice(-4); }).join(', ')+'), not read':null;
  return { cls:'printout', layout:'activity-printout', period:dates.length?{ start:dates[0], end:dates[dates.length-1] }:null,
           account:acct, rows:rows, headerBalances:header, summary:null, daily:null, filter:filter, truncated:trunc, coverageFlags:flags, viewMeta:meta, note:note, misdated:misdated };
}

/* ---------- (2a) online activity whose rows take several lines ---------- */
// Two online-banking platforms print one row over two to four lines, with the date, the figures and
// the description on different ones, so no line reads as a row:
//  - Q2 (Rockland Trust, Camden National; address ".../uux.aspx"): "NOV 3 | ($300.00)", then the
//    description, then "2026 | $1,570.00" (the year, and the balance after the row). A pending row
//    says "Pending" in the date's place, its amount on that line or the one above, its balance below.
//  - Apiture (Citizens State Bank; "....onlinebank.com"): "11/03/2026 | Withdrawal | $1,000.00 | $3,490.00"
//    with the description's lines set evenly above and below; the figure has no sign, the Type column
//    gives it. "Pending" and "Posted" head the two halves.
// Read only in these exact shapes (five rows or more); the balance printed after each row checks it.
// A view the bank filtered ("All Credit Transactions", "Withdrawals") shows one side of the account only -> which, and
// the warning. A filter by another name ("Checks") is taken for the side its rows are all on.
function lgShownOnly(view, rows){
  if(!view || /^All( Transactions?( Types?)?)?$/i.test(view.trim())) return null;
  var c=/credit|deposit/i.test(view), d=/debit|withdrawal/i.test(view);
  if(c===d){ c=rows.length>0 && rows.every(function(r){ return r.kind==='credit'; }); d=rows.length>0 && rows.every(function(r){ return r.kind==='debit'; }); }
  return c===d ? null : { filter:c?'credits-only':'debits-only', flag:'view filtered to "'+view+'": '+(c?'debits':'credits')+' are not visible in this file' };
}
// The account is named above the table. A number in a row's words ("TRANSFER TO DEP XXXXXX1234", "CARD ****4321")
// is another account or a card, so only what stands above the first row is read: a labelled number first, then the
// number beside the account's name (over "Last Updated"), then a masked one. Two masked ones name none.
function lgTallAccount(pages){
  var head=[]; pages.some(function(pg){ return (pg.lines||[]).some(function(l){
    var its=(l.items||[]).map(function(it){ return it.s.trim(); }).filter(function(s){ return /[^\s\uE000-\uF8FF]/.test(s); }); if(!its.length) return false;
    if(/^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}|Pending|Posted)$/i.test(its[0]) || (its.indexOf('Date')>=0 && its.some(function(s){ return /^(Description|Type|Amount)$/i.test(s); })) ||
      (its.some(function(s){ return /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s); }) && lgIsMoney(its[its.length-1]))) return true;
    head.push(its); return false; }); });
  var text=head.map(function(h){ return h.join(' '); }).join('\n'), masks=[];
  if(LG_ACCT_RES[0].test(text)) return lgFindAccount(text);
  for(var i=1;i<head.length;i++){ var h=head[i-1], m=/^Last Updated\b/i.test(head[i][0]) && h.length>1 && h[h.length-1].match(/^(?:[*x]+|\u2026|\.{3})?(\d{4})$/i); if(m) return '****'+m[1]; }
  head.forEach(function(h){ if(/\bcard\b/i.test(h.join(' '))) return; h.forEach(function(s){ var m=s.match(/(?:^|\s)(?:[*x]+|\u2026|\.{3})(\d{4})$/i) || s.match(/^(?:[*x]+|\u2026|\.{3})(\d{4})\b/i); if(m && masks.indexOf(m[1])<0) masks.push(m[1]); }); });
  return masks.length>1 ? null : masks.length ? '****'+masks[0] : lgFindAccount(text);
}
function lgParseTallActivity(pages){
  var MON_DAY=/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2})$/i, TYPE=/^(Withdrawal|Deposit|Draft|Debit|Credit)$/i;
  var nYear=0, nTyped=0, right=0, grid=null;   // grid: where the typed rows' date, type and last figure stand
  function parts(l){ return (l.items||[]).filter(function(it){ return /[^\s\uE000-\uF8FF]/.test(it.s); }); }
  pages.forEach(function(pg){ (pg.lines||[]).forEach(function(l){ var its=parts(l), a=its[0]; if(!a) return; var z=its[its.length-1];
    if(/^20\d\d$/.test(a.s.trim()) && a.x<80 && lgIsMoney(z.s)){ nYear++; right=Math.max(right, lgItemRight(z)); }
    if(its.some(function(it){ return !!lgUSDate(it.s.trim()); }) && its.some(function(it){ return TYPE.test(it.s.trim()); }) && lgIsMoney(z.s)){ nTyped++;
      if(!grid) grid={ d:its.filter(function(it){ return !!lgUSDate(it.s.trim()); })[0].x, ty:its.filter(function(it){ return TYPE.test(it.s.trim()); })[0].x, right:lgItemRight(z) }; } }); });
  if(nYear<5 && nTyped<5) return null;
  var rows=[], header={}, begun=false, cut=null, torn=null, odd=[], first=pages.map(function(pg){ return (pg.lines||[]).map(function(l){ return l.text; }).join('\n'); }).join('\n');
  function row(d, c, bal, desc, page){ return { date:d, section:d==='PENDING'?'pending':(c<0?'debit':'credit'), kind:c<0?'debit':'credit', cents:Math.abs(c), signed:c, balance:bal, desc:lgNorm(desc), type:'', page:page, signSource:'printed' }; }
  // balance tiles above the table: the figure, its label on the next line at the same x
  var p1=(pages.filter(function(pg){ return (pg.lines||[]).length; })[0]||{}).lines||[];
  p1.forEach(function(l,i,L){ var its=parts(l), nx=L[i+1]; if(!its.length || !nx || !its.every(function(it){ return lgIsMoney(it.s); })) return;
    its.forEach(function(m){ var lab=parts(nx).filter(function(t){ return Math.abs(t.x-m.x)<=4 && /balance$/i.test(t.s.trim()); })[0]; if(lab) header[lgNorm(lab.s)]=lgCents(m.s); }); });
  if(nYear>=nTyped){
    var cur=null, held=null;   // held: a figure alone on its line, the next pending row's amount
    var close=function(){ var iso=cur && !cur.pend && cur.year ? cur.year+'-'+cur.md : null;
      // (no such day, "FEB 30": the row is left out, and a failed check says so)
      if(iso && !(+cur.md.slice(3)>=1 && +cur.md.slice(3)<=lgDaysIn(+cur.md.slice(0,2), cur.year))){ if(cur.amt!=null) odd.push({ page:cur.page, date:cur.md.replace('-','/')+'/'+cur.year }); cur=null; return; }
      if(cur && !cur.pend && (cur.amt==null || !cur.year)){ odd.push({ page:cur.page, date:cur.md.replace('-','/')+(cur.year?'/'+cur.year:''), why:cur.amt==null?'no amount':'cut off before its year and balance' }); cur=null; return; }
      if(cur && cur.amt!=null) rows.push(row(cur.pend?'PENDING':cur.year+'-'+cur.md, cur.amt, cur.bal, cur.desc.join(' '), cur.page)); cur=null; };
    pages.forEach(function(pg,pi){ (pg.lines||[]).forEach(function(l){ var its=parts(l), a=its[0]; if(!a) return;
      if(/https?:\/\//.test(l.text) || /^\d{1,2}\/\d{1,2}\/\d{2}, \d/.test(a.s.trim()) || /^Page totals/i.test(a.s.trim())) return;
      var z=its[its.length-1], fig=lgIsMoney(z.s) && Math.abs(lgItemRight(z)-right)<=8 ? z : null, t=a.s.trim(), md=a.x<80 && t.match(MON_DAY), pend=a.x<80 && /^Pending$/i.test(t);
      var words=its.filter(function(it){ return it!==fig && !(it===a && (md || pend || (a.x<80 && /^20\d\d$/.test(t)))); }).map(function(it){ return it.s; }).join(' ');
      if(md || pend){
        close(); begun=true;
        cur={ pend:!!pend, md:md?lgPad(LG_MONTHS[md[1].toLowerCase()])+'-'+lgPad(+md[2]):null, amt:null, bal:null, year:null, desc:words?[words]:[], page:pi+1 };
        if(fig) cur.amt=lgCents(fig.s); else if(pend && held!=null) cur.amt=held;
        held=null; return; }
      if(!begun){ held=fig && its.length===1 ? lgCents(fig.s) : null; return; }
      if(cur && !cur.pend && a.x<80 && /^20\d\d$/.test(t)){ cur.year=t; if(fig) cur.bal=lgCents(fig.s); if(words) cur.desc.push(words); close(); return; }
      if(cur && cur.pend && fig && its.length===1){ if(cur.bal==null){ cur.bal=lgCents(fig.s); return; } held=lgCents(fig.s); close(); return; }
      if(!cur && fig && its.length===1){ held=lgCents(fig.s); return; }
      if(cur && words) cur.desc.push(words); }); });
    close();
    // a pending row that prints its amount and no balance can be followed by the next one's amount
    var pt=first.match(/Page totals ?: ?Credits: ?\[ ?\d+ ?\] ?(\S+) ?\| ?Debits: ?\[ ?\d+ ?\] ?(\S+)/i);
    // "1 - 100 of 482 transactions": the rest was never printed
    var pgd=first.match(/\b(\d+) ?- ?(\d+) of (\d+) transactions\b/i); if(pgd && (+pgd[1]>1 || +pgd[2]<+pgd[3])) cut='the view prints transactions '+pgd[1]+'-'+pgd[2]+' of '+pgd[3]+'; the others are not in this file';
    if(pt && lgIsMoney(pt[1]) && lgIsMoney(pt[2])){ header['Deposits/Credits']=lgCents(pt[1]); header['Withdrawals/Debits']=lgCents(pt[2]); }
  } else {
    var pending=false, parted=[], strays=[], foot=Infinity;
    pages.forEach(function(pg,pi){ var anchors=[], loose=[], heads=[], headed=false, closed=false;   // headed, closed: "Pending" or "Posted" above the first row, below the last
      (pg.lines||[]).forEach(function(l){ var its=parts(l); if(!its.length) return;
        var t=lgNorm(its.map(function(it){ return it.s; }).join(' '));
        if(/^(Pending|Posted)$/i.test(t)){ pending=/^Pending$/i.test(t); begun=true; closed=true; heads.push(l.y); if(!anchors.length) headed=true; return; }
        var d=its.filter(function(it){ return !!lgUSDate(it.s.trim()); })[0], ty=its.filter(function(it){ return TYPE.test(it.s.trim()); })[0], ms=its.filter(function(it){ return lgIsMoney(it.s); });
        // A row whose type is another word ("Interest", "Check", "Fee", "Transfer") stands in the same columns; the
        // balances give its direction below. A day that does not exist is no row, and a failed check says so.
        var other=null; if(!(d && ty) && ms.length && Math.abs(its[0].x-grid.d)<=4 && /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(its[0].s.trim()) && Math.abs(lgItemRight(ms[ms.length-1])-grid.right)<=8){
          if(!d){ odd.push({ page:pi+1, date:its[0].s.trim() }); return; }
          other=its.filter(function(it){ return it!==d && ms.indexOf(it)<0 && Math.abs(it.x-grid.ty)<=4; })[0]||{ s:'', x:grid.ty }; ty=other; }
        if(d && ty && ms.length){ begun=true; closed=false; var neg=!/^(deposit|credit|interest|dividend|refund)\b/i.test(ty.s.trim()), c=Math.abs(lgCents(ms[0].s));
          anchors.push({ y:l.y, part:heads.length, x:lgItemRight(d), to:ty.x, other:other && !pending ? (other.s.trim()||'none') : null, date:pending?'PENDING':lgUSDate(d.s.trim()), c:neg?-c:c, bal:ms[1]?lgCents(ms[1].s):null, desc:[{ y:l.y, s:its.filter(function(it){ return it!==d && it!==ty && ms.indexOf(it)<0; }).map(function(it){ return it.s; }).join(' ') }] }); return; }
        if(begun && !ms.length && !/https?:\/\//.test(t) && !/^\d{1,2}\/\d{1,2}\/\d{2}, /.test(t)) loose.push({ y:l.y, part:heads.length, s:t, x:its[0].x }); });
      // (words stay in their own half: "Pending" or "Posted" between them and a row keeps them apart. Words with no row
      // in their half on this page belong to a row of the page before or after, and the note gives them)
      loose.forEach(function(w){ var best=null; if(!anchors.some(function(a){ return a.part===w.part; })){
          if(w.x>=grid.d+20 && w.x<grid.ty && heads.some(function(y){ return Math.abs(y-w.y)<=30; })) strays.push('"'+w.s+'" (page '+(pi+1)+')'); return; }
        anchors.forEach(function(a){ if(a.part!==w.part || w.x<a.x-3 || w.x>=a.to) return; if(!best || Math.abs(a.y-w.y)<Math.abs(best.y-w.y)) best=a; }); if(best && Math.abs(best.y-w.y)<=30) best.desc.push(w); });
      anchors.forEach(function(a){ a.desc.sort(function(p,q){ return q.y-p.y; }); foot=Math.min(foot, a.desc[a.desc.length-1].y); });
      if(anchors.length) parted.push({ rows:anchors, page:pi+1, headed:headed, closed:closed }); });
    // Words at a page break. Above the first row of a page they can be the end of the row that closed the page
    // before, unless that page had room for them or a heading stands between; and a line below the last row, where
    // none stands as far above it, can be the start of the next page's. Which row they describe is not known:
    // they go to neither, and the note gives them.
    parted.forEach(function(P,i){ var Q=parted[i-1]; if(!Q || P.headed || Q.closed) return; var a=Q.rows[Q.rows.length-1], b=P.rows[0];
      function leave(x, ws, page){ if(!ws.length) return; x.desc=x.desc.filter(function(w){ return ws.indexOf(w)<0; }); strays.push('"'+lgNorm(ws.map(function(w){ return w.s; }).join(' '))+'" (page '+page+')'); }
      var under=a.desc.filter(function(w){ return w.y<a.y; }), over=a.desc.filter(function(w){ return w.y>a.y; }).reverse(), own=0;
      while(own<under.length && own<over.length && a.y-under[own].y<=over[own].y-a.y+2) own++;
      leave(b, a.desc[a.desc.length-1].y-18<foot ? b.desc.filter(function(w){ return w.y>b.y; }) : [], P.page);
      leave(a, under.slice(own), Q.page); });
    // (the direction of a type not known: the one that takes the balance of the row before it to its own)
    var all=[]; parted.forEach(function(P){ P.rows.forEach(function(a){ a.page=P.page; if(a.date!=='PENDING') all.push(a); }); });
    var up=all.length>1 && all[0].date<all[all.length-1].date;
    all.forEach(function(a,i){ if(!a.other) return; var b=all[up?i-1:i+1], by=b && a.bal!=null && b.bal!=null ? a.bal-b.bal : null;
      if(by!=null && Math.abs(by)===Math.abs(a.c)){ a.c=by; return; }
      a.c=null; odd.push({ page:a.page, date:a.date.slice(5).replace('-','/')+'/'+a.date.slice(0,4), why:'type "'+a.other.slice(0,30)+'", and the balances do not give its direction' }); });
    parted.forEach(function(P){ P.rows=P.rows.filter(function(a){ return a.c!=null; }); P.rows.forEach(function(a){ rows.push(row(a.date, a.c, a.bal, a.desc.map(function(w){ return w.s; }).join(' '), P.page)); }); });
    if(strays.length) torn='words at a page break left off, as they can belong to the row before it or after it: '+strays.join(', ');
  }
  var ds=rows.map(function(r){ return r.date; }).filter(function(d){ return d!=='PENDING'; }).sort();
  if(ds.length+odd.length<5 || !ds.length) return null;
  var vw=first.match(/Show Me:\s*(All(?: Credit| Debit)? Transactions)/i) || first.match(/^(?:Displaying:\s*)?Transaction Type:\s*([^;\n]+)/im), only=lgShownOnly(vw&&vw[1].trim(), rows);
  return { cls:'printout', layout:'tall-activity', period:{ start:ds[0], end:ds[ds.length-1] }, account:lgTallAccount(pages), rows:rows, headerBalances:header, summary:null, daily:null,
    q2:nYear>=nTyped, filter:only?only.filter:null, truncated:!!cut, coverageFlags:[cut,only&&only.flag].filter(Boolean), viewMeta:{}, note:[cut,torn].filter(Boolean).join('; ')||null, misdated:odd };
}

/* ---------- (3) statement text: OCR output, .md/.txt, re-imported markdown ---------- */
// Reads markdown tables, HTML tables (converted to pipe rows first) AND plain lines such as
// "08/03 ACH DEPOSIT STRIPE 4,512.18" -- plain lines are what an OCR model prints when it
// does not build tables. Rows come from inside a recognised credit / debit / combined section
// (a table header with Date and Debit / Credit / Amount columns opens one by itself), and every
// result still has to reconcile to the document's own totals to count as verified.
// A trailing minus stays on its own figure, printed against it ("12.34-", "12.34−") or a space apart ("12.34 -")
// when no figure starts right after it: "12.34 - 100.00" is -12.34 and 100.00, never 12.34 and -100.00, while
// "12.34 -100.00" / "12.34 -$100.00" keep the leading sign on the second. A figure never starts on a bare space.
var LG_LINE_MONEY_RE=/\(?(?:[−–-]\s?)?(?:\$\s?)?\d{1,3}(?:,\d{3})+\.\d{2}\)?(?:-|[−–](?![\d$])|\s[−–-](?![\d$(])|\s?(?:CR|DR)\b)?|\(?(?:[−–-]\s?)?(?:\$\s?)?\d+\.\d{2}\)?(?:-|[−–](?![\d$])|\s[−–-](?![\d$(])|\s?(?:CR|DR)\b)?/g;
// [start, end) of each open...close span, left to right, as /open[\s\S]*?close/gi matched them -- by index, so
// a missing close costs one scan, not one per opening tag (each needle's next position is kept).
function lgSpans(s, opens, closes){
  var lo=s.toLowerCase(), out=[], pos=0, at={};
  function first(list, from){ var m=-1, len=0;
    list.forEach(function(x){ if(!(x in at) || (at[x]>=0 && at[x]<from)) at[x]=lo.indexOf(x, from); if(at[x]>=0 && (m<0 || at[x]<m)){ m=at[x]; len=x.length; } });
    return [m, len]; }
  for(;;){ var a=first(opens, pos)[0]; if(a<0) break; var b=first(closes, a+1); if(b[0]<0) break; out.push([a, b[0]+b[1]]); pos=b[0]+b[1]; }
  return out;
}
function lgHtmlTablesToPipes(md){
  if(!/<table/i.test(md)) return md;
  var out='', last=0;
  lgSpans(md, ['<table'], ['</table>']).forEach(function(p){ var t=md.slice(p[0], p[1]);
    out+=md.slice(last, p[0])+'\n'+lgSpans(t, ['<tr'], ['</tr>']).map(function(q){ var r=t.slice(q[0], q[1]);
      var cells=lgSpans(r, ['<td','<th'], ['</td>','</th>']).map(function(c){
        return r.slice(c[0], c[1]).replace(/<[^<>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim().replace(/\|/g,'/');
      });
      return '| '+cells.join(' | ')+' |';
    }).join('\n')+'\n';
    last=p[1];
  });
  return out+md.slice(last);
}
// Table header cells -> column indexes.
function lgCellHeader(cells){
  var H={ date:null, amt:null, deb:null, cred:null, bal:null }, tx=null;
  cells.forEach(function(c,ix){ var h=c.toUpperCase().replace(/[^A-Z\/ ]/g,' ').replace(/\s+/g,' ').trim();
    if(/DATE/.test(h)){ if(H.date==null || /DATE PAID/.test(h)) H.date=ix; return; }
    if(h==='TRANSACTION'){ if(tx==null) tx=ix; return; }
    if(LG_HDR_DEB_RE.test(h)){ H.deb=ix; return; }
    if(LG_HDR_CRED_RE.test(h)){ H.cred=ix; return; }
    if(/BALANCE/.test(h)){ H.bal=ix; return; }
    if(/AMOUNT|^AMT$/.test(h)) H.amt=ix;
  });
  // (a bare "Transaction" column with a Balance column and no other figure column -- as lgColumnHeader)
  if(tx!=null && H.bal!=null && H.amt==null && H.deb==null && H.cred==null) H.amt=tx;
  return H;
}
function lgParseOcrTables(md, layout){
  md=lgHtmlTablesToPipes(String(md||''));
  var lines=md.split('\n'), acct=null, sec=null, page=1, rows=[], summary={ sections:{} }, daily={}, hdr=null, unclaimed=[];
  // (no period printed in a form lgFindPeriod reads: a mid-month "Period Ending" still gives MM/DD rows their year)
  var period=lgFindPeriod(md), dper=period||lgFindPeriodAnchor(md);
  acct=lgFindAccount(md);
  // Page numbers: '---' lines separate pages (the OCR prompt asks for them; Mac OCR joins
  // pages with them). A printed 'Page n of m' fixes the number: at the top of a page it numbers what
  // follows, at the foot it numbers what came before -- the first marker tells which style the
  // document uses. Everything read in the current page segment is renumbered when a foot marker lands.
  var seg=[], segLines=0, afterFoot=false, markStyle=null;
  function mark(o){ seg.push(o); return o; }
  function push(r){ r.page=page; rows.push(r); seg.push(r); }
  function setBal(k, c){ if(k==='beg' && summary.beginning==null) summary.beginning=c; if(k==='end' && summary.ending==null) summary.ending=c; }
  function notRead(){ return 'in the "'+(sec.label||sec.key)+'" section, which is not read as transactions'; }
  // Direction of a combined-table amount: its column, else its printed sign, else the running balance.
  function mixedKind(a, deb, cred, s){
    if(a===deb) return { kind:'debit', src:'column' };
    if(a===cred) return { kind:'credit', src:'column' };
    var c0=lgCents(s); return { kind:c0<0?'debit':'credit', src:(c0<0||/CR\s*$/i.test(s)||/^\s*\+/.test(s))?'printed':'assumed' };
  }
  // A plain (non-table) line: summary figure, daily balances, or a transaction row. Returns true
  // when the line was used (or carries nothing to read), else the reason it was not.
  function plainLine(line){
    var t=line.replace(/\*\*/g,'').replace(/^[-*•]\s+/,'').replace(/^#+\s*/,'').trim();
    var money=[], m; LG_LINE_MONEY_RE.lastIndex=0;
    while((m=LG_LINE_MONEY_RE.exec(t))){ money.push({ s:m[0], at:m.index, end:m.index+m[0].length }); }
    if(!money.length) return true;
    // summary: "Beginning Balance $5,000.00", "Deposits and Additions 2 6,812.18"
    var head=t.slice(0, money[0].at), cm=head.match(/\s(\d{1,4})\s*$/), label=(cm?head.slice(0,cm.index):head).replace(/[:.\s]+$/,'').trim();
    var sk=label?lgSummaryKey(label):null;
    if(sk && (sk==='beg'||sk==='end'||!sec||sec.kind==='summary'||sec.kind==='other')){
      var v=lgCents(money[0].s);
      if(sk==='beg') summary.beginning=v; else if(sk==='end') summary.ending=v;
      else lgSetSummarySection(summary, sk, label, cm?+cm[1]:null, Math.abs(v));
      return true;
    }
    if(!sec) return 'outside any recognised transaction section';
    if(sec.kind==='daily'){
      var tok=t.split(/\s+/), got=false;
      for(var i=0;i<tok.length-1;i++){ var dd=lgDateTok(tok[i]); if(dd && /\d\.\d\d/.test(tok[i+1])){ daily[dd.iso||lgIsoFromMMDD(dd.mmdd,dper)]=mark({ cents:lgCents(tok[i+1]), page:page }); i++; got=true; } }
      return got||'in the daily-balance block but not a date / balance pair';
    }
    if(sec.kind!=='credit' && sec.kind!=='debit' && sec.kind!=='mixed') return notRead();
    var dm=t.match(LG_LEAD_DATE_RE), dt=dm&&lgDateTok(dm[1]); if(!dt) return 'no date at the start of the line';
    // The FIRST figure after the date is the amount; a later one is a running balance.
    var after=money.filter(function(x){ return x.at>=dm[0].length; }); if(!after.length) return 'no amount after the date';
    var amt=after[0], bal=after.length>=2?after[after.length-1]:null;
    var desc=lgNorm(t.slice(dm[0].length, amt.at));
    // ("06/02 500.00 1,500.00 Stripe payout": the description printed after the balance)
    if(!desc && after.length>=2) desc=lgNorm(t.slice(bal.end));
    var br=lgBalanceRow(desc); if(br){ setBal(br, lgCents((bal||amt).s)); return true; }
    if(sec.kind==='mixed'){
      var mk=mixedKind(amt, null, null, amt.s);
      push({ mmdd:dt.mmdd, iso:dt.iso, section:mk.kind==='credit'?'dep':'wd', kind:mk.kind, cents:Math.abs(lgCents(amt.s)), desc:desc, balance:bal?lgCents(bal.s):null, signSource:mk.src, mixed:true });
    } else push({ mmdd:dt.mmdd, iso:dt.iso, section:sec.key, kind:sec.kind, cents:Math.abs(lgCents(amt.s)), desc:desc, signSource:'section' });
    return true;
  }
  function tableRow(cells){
    var up=cells.join('|').toUpperCase();
    if(!/\d\.\d\d/.test(up) && (/\bAMOUNT\b/.test(up) || (/DATE/.test(up) && /\b(DEBITS?|CREDITS?|WITHDRAWALS?|DEPOSITS?|BALANCE)\b/.test(up)))){
      hdr=lgCellHeader(cells);
      if(!sec && hdr.date!=null && (hdr.amt!=null||hdr.deb!=null||hdr.cred!=null)) sec={ key:'mix', kind:'mixed', label:'(table without a recognised heading)', implicit:true };
      return true;
    }
    // summary rows are recognisable by their label wherever they sit
    var sk=lgSummaryKey(cells[0]);
    if(sk && (sk==='beg'||sk==='end'||!sec||sec.kind==='summary'||sec.kind==='other')){
      var val=null, cnt=null; cells.slice(1).forEach(function(c){ if(/\d\.\d\d/.test(c)) val=lgCents(c); else if(/^\d+$/.test(c)) cnt=+c; });
      if(val!=null){ if(sk==='beg') summary.beginning=val; else if(sk==='end') summary.ending=val; else lgSetSummarySection(summary, sk, cells[0], cnt, Math.abs(val)); }
      return true;
    }
    if(!sec) return 'outside any recognised transaction section';
    if(sec.kind==='daily'){
      var got=false;
      for(var i=0;i<cells.length-1;i+=2){ var dd=lgDateTok(cells[i]); if(dd && /\d\.\d\d/.test(cells[i+1])){ daily[dd.iso||lgIsoFromMMDD(dd.mmdd,dper)]=mark({ cents:lgCents(cells[i+1]), page:page }); got=true; } }
      return got||'in the daily-balance block but not a date / balance pair';
    }
    if(sec.kind!=='credit' && sec.kind!=='debit' && sec.kind!=='mixed') return notRead();
    var H=hdr||{}, lead=null;
    var dIdx=(H.date!=null && lgDateTok(cells[H.date])) ? H.date : cells.findIndex(function(c){ return lgDateTok(c); });
    if(dIdx<0){ var lm=cells[0] && cells[0].match(/^(\d{1,2}[\/-]\d{1,2}(?:[\/-](?:\d{4}|\d{2}))?)\s+(.+)$/); if(lm && lgDateTok(lm[1])){ lead={ dt:lgDateTok(lm[1]), rest:lm[2] }; dIdx=0; } }
    if(dIdx<0) return 'no date cell';
    var dt=lead?lead.dt:lgDateTok(cells[dIdx]);
    function isM(ix){ return ix!=null && ix>=0 && (ix!==dIdx || lead) && lgIsMoney(cells[ix]); }
    var deb=null, cred=null, amt=null, bal=null;
    if(H.deb!=null||H.cred!=null||H.amt!=null||H.bal!=null){
      if(isM(H.deb)) deb=H.deb; if(isM(H.cred)) cred=H.cred; if(isM(H.amt)) amt=H.amt; if(isM(H.bal)) bal=H.bal;
      if(deb==null && cred==null && amt==null){ for(var r=0;r<cells.length;r++){ if(r!==bal && r!==dIdx && isM(r)){ amt=r; break; } } }
    } else {
      // no header: the first figure after the date is the amount, a later one the running balance
      var mi=[]; cells.forEach(function(c,ix){ if(ix!==dIdx && isM(ix)) mi.push(ix); });
      var aft=mi.filter(function(ix){ return ix>dIdx; }); if(!aft.length) aft=mi;
      if(aft.length){ amt=aft[0]; if(aft.length>=2) bal=aft[aft.length-1]; }
    }
    if(deb!=null && cred!=null){
      // the table's own last line: "05-31 | Ending totals | 9,000.00 | -8,000.00 | $1,500.00"
      if(cells.some(function(c){ return /^['\s]*ending totals$/i.test(c); })){
        summary.aggregate={ credit:{ count:null, total:Math.abs(lgCents(cells[cred])) }, debit:{ count:null, total:Math.abs(lgCents(cells[deb])) } };
        if(bal!=null && summary.ending==null) summary.ending=lgCents(cells[bal]);
        return true; }
      return 'figures in both the debit and the credit column'; }
    var descCells=cells.filter(function(c,ix){ return ix!==dIdx && ix!==deb && ix!==cred && ix!==amt && ix!==bal; });
    if(lead) descCells.unshift(lead.rest);
    var desc=lgNorm(descCells.join(' '));
    var a=deb!=null?deb:(cred!=null?cred:amt);
    var br=lgBalanceRow(desc);
    if(br && (bal!=null||a!=null)){ setBal(br, lgCents(cells[bal!=null?bal:a])); return true; }
    if(a==null) return 'no amount on the line';
    if(sec.kind==='mixed'){
      var mk=mixedKind(a, deb, cred, cells[a]);
      push({ mmdd:dt.mmdd, iso:dt.iso, section:mk.kind==='credit'?'dep':'wd', kind:mk.kind, cents:Math.abs(lgCents(cells[a])), desc:desc, balance:bal!=null?lgCents(cells[bal]):null, signSource:mk.src, mixed:true });
    } else push({ mmdd:dt.mmdd, iso:dt.iso, section:sec.key, kind:sec.kind, cents:Math.abs(lgCents(cells[a])), desc:desc, signSource:'section' });
    return true;
  }
  lines.forEach(function(raw){
    var line=raw.trim();
    if(/^-{3,}$/.test(line)){ if(!afterFoot) page++; afterFoot=false; seg=[]; segLines=0; return; }
    var pmk=line.match(/Page (\d+) of (\d+)/i);
    if(pmk){
      var pn=+pmk[1];
      if(!markStyle) markStyle=(segLines<=3 && !seg.length)?'head':'foot';
      if(markStyle==='head'){ page=pn; afterFoot=false; }
      else { seg.forEach(function(o){ o.page=pn; }); page=pn+1; afterFoot=true; seg=[]; segLines=0; }
      return;
    }
    if(!line) return;
    segLines++; afterFoot=false;
    var res, text=line;
    if(line.charAt(0)!=='|'){
      var s=lgSectionOf(line);
      if(s){ sec=s; hdr=null; return; }
      // a plain-text column header ("Date  Description  Withdrawals  Deposits  Balance", as in
      // exparsed's own markdown export) opens a combined table when no heading did
      if(!/\d\.\d\d/.test(line) && /\bDATE\b/i.test(line) && /\b(AMOUNT|DEBITS?|CREDITS?|WITHDRAWALS?|DEPOSITS?|BALANCE)\b/i.test(line) && line.split(/\s+/).length<=12){
        if(!sec) sec={ key:'mix', kind:'mixed', label:'(table without a recognised heading)', implicit:true };
        return;
      }
      res=plainLine(line);
    } else {
      if(isMdSep(line)) return;
      var cells=splitMdRow(line).map(function(c){ return c.replace(/<br\s*\/?>/gi,' ').replace(/\*\*/g,'').trim(); });
      text=cells.join(' ');
      res=tableRow(cells);
    }
    if(res!==true && lgLooksLikeRow(text)) unclaimed.push(mark({ page:page, text:lgNorm(text).slice(0,160), why:res||'not matched by any row rule' }));
  });
  rows.forEach(function(r){ r.date=r.iso||lgIsoFromMMDD(r.mmdd, dper); delete r.iso; });
  lgSettleSigns(rows, summary.beginning);
  rows.forEach(function(r){ r.signed=(r.kind==='credit'?1:-1)*r.cents; });
  return { cls:'statement', layout:layout||'ocr-tables', period:period, account:acct, rows:rows, summary:summary, daily:daily, unclaimed:unclaimed };
}

/* ---------- (4) structured sources: re-imported exports, JSON transactions, XML statements, CSV / Excel, OFX ---------- */
// These arrive already structured, so they skip layout parsing: the file's dispatcher builds
// a ledger object (rec.parsedLedger) and lgBuild() runs the SAME integrity checks on it as on
// a PDF. Nothing here is trusted because of where it came from -- a source that carries no
// control figures (opening/closing balance, running balance, entry totals) exports as
// UNVERIFIED, exactly like an unreconciled PDF.

function lgCentsNum(n){ return (n==null || n==='' || isNaN(+n)) ? null : Math.round(+n*100); }
// Machine decimals ("100", "100.5", "-212.44") as used by XML/JSON sources -- unlike
// lgCents(), which reads bank-printed figures and requires exactly two decimals.
function lgDecCents(s){ var t=String(s==null?'':s).trim(); return /^[+-]?\d+(\.\d+)?$/.test(t) ? Math.round(parseFloat(t)*100) : null; }

// exparsed "Ledger JSON" (ledger-v1) -> one ledger per file, rebuilt from its rows.
function lgFromLedgerExportFile(x){
  var cols=String(x.columns||'date|section|amount|balance|page|description').split('|');
  var ix={}; cols.forEach(function(c,i){ ix[c]=i; });
  var isPrintout=x['class']==='printout';
  var rows=(x.rows||[]).map(function(line){
    var p=String(line).split('|');
    // description is the last fixed column; for printouts a type column follows it
    var descEnd=isPrintout ? p.length-1 : p.length;
    var amount=+p[ix.amount], signed=Math.round(amount*100);
    var r={ date:p[ix.date]||null, section:p[ix.section]||'', kind:signed<0?'debit':'credit', cents:Math.abs(signed), signed:signed,
            balance:lgCentsNum(p[ix.balance]), page:p[ix.page]===''||p[ix.page]==null?null:+p[ix.page],
            desc:p.slice(ix.description, descEnd).join('/') };
    if(isPrintout) r.type=p[p.length-1]||'';
    return r;
  }).filter(function(r){ return r.date && isFinite(r.signed); });
  var S=x.summary, sections={};
  if(S && S.sections) Object.keys(S.sections).forEach(function(k){ var s=S.sections[k]; sections[k]={ label:s.label, count:s.count==null?null:s.count, total:lgCentsNum(s.total) }; });
  var summary=S ? { beginning:lgCentsNum(S.beginning), ending:lgCentsNum(S.ending), sections:sections } : null;
  if(S && S.aggregate){ summary.aggregate={}; ['credit','debit'].forEach(function(k){ var a=S.aggregate[k]; if(a) summary.aggregate[k]={ count:a.count, total:lgCentsNum(a.total) }; }); }
  var daily=null;
  if(x.dailyEndingBalance){ daily={}; Object.keys(x.dailyEndingBalance).forEach(function(d){ daily[d]={ cents:lgCentsNum(x.dailyEndingBalance[d]), page:null }; }); }
  var header={}; if(x.headerBalances) Object.keys(x.headerBalances).forEach(function(k){ header[k]=lgCentsNum(x.headerBalances[k]); });
  var printedX=null;
  if(x.printed){ var fi=(x.printed.feeItemization||[]).map(function(q){ return { label:q.label, period:lgCentsNum(q.period), ytd:lgCentsNum(q.ytd) }; });
    printedX={}; if(x.printed.avgBalance!=null){ printedX.avgBalance=lgCentsNum(x.printed.avgBalance); printedX.avgBalanceLabel=x.printed.avgBalanceLabel||null; }
    if(fi.length){ printedX.feeItemization=fi; printedX.feePeriod=fi.reduce(function(a,q){ return a+(q.period||0); },0); printedX.feeYtd=fi.every(function(q){ return q.ytd!=null; })?fi.reduce(function(a,q){ return a+q.ytd; },0):null; } }
  var L={ cls:x['class']||'unparsed', layout:x.layout||null, period:x.period||null, account:x.accountLast4?'****'+x.accountLast4:null,
          rows:rows, summary:summary, daily:daily||(isPrintout?null:{}), headerBalances:header, filter:x.filter||null,
          coverageFlags:x.coverageFlags||[], truncated:false, printed:printedX,
          misdated:(Array.isArray(x.rowsNotRead)?x.rowsNotRead:[]).map(function(m){ m=m||{}; return { page:+m.page||null, date:lgNorm(m.date).slice(0,40), why:m.why?lgNorm(m.why).slice(0,80):undefined }; }) };
  // A printout exported alongside a statement for the same dates had those duplicate rows
  // left out. Its running-balance chain can't be re-tested across the gap, so the checks it
  // passed with every row present are carried over, and the carry-over is stated.
  if(x.combinedTable) rows.forEach(function(r){ r.mixed=true; });
  // Only a file with no rows left carries them: any row present is re-checked, never vouched for by the file.
  var okChecks=Array.isArray(x.checks) && x.checks.every(function(c){ return c && typeof c==='object' && typeof c.check==='string' && typeof c.result==='string'; });
  if(x.rowsOmitted>0 && !rows.length && okChecks && ['verified','partial','breaks','untestable'].indexOf(x.status)>=0)
    L.carry={ checks:x.checks, status:x.status, reviewPages:Array.isArray(x.reviewPages)?x.reviewPages:[], omitted:x.rowsOmitted, note:'checks carried from the export ('+x.rowsOmitted+')' };
  return L;
}

// Generic JSON holding a list of transactions (a bank or aggregator export). The largest
// array of objects that mostly carry a date and an amount is taken as the transactions.
function lgFromJsonTransactions(data){
  var best=null;
  (function walk(o, depth){
    if(depth>6 || !o || typeof o!=='object') return;
    if(Array.isArray(o)){
      var objs=o.filter(function(v){ return v && typeof v==='object' && !Array.isArray(v); });
      if(objs.length>=2){
        var F=lgJsonFields(objs);
        if(F.date && (F.amount || F.debit || F.credit)){
          var ok=objs.filter(function(v){ return lgJsonDate(v[F.date]) && (lgJsonAmount(v[F.amount])!=null || lgJsonAmount(v[F.debit])!=null || lgJsonAmount(v[F.credit])!=null); }).length;
          if(ok>=objs.length*0.8 && (!best || ok>best.n)) best={ arr:objs, F:F, n:ok };
        }
      }
      o.forEach(function(v){ walk(v, depth+1); });
    } else Object.keys(o).forEach(function(k){ walk(o[k], depth+1); });
  })(data, 0);
  if(!best) return null;
  var F=best.F, rows=[];
  best.arr.forEach(function(v){
    var date=lgJsonDate(v[F.date]); if(!date) return;
    var c;
    if(F.debit || F.credit){
      var dv=lgJsonAmount(v[F.debit]), cv=lgJsonAmount(v[F.credit]);
      if(dv) c=-Math.abs(dv); else if(cv) c=Math.abs(cv); else if(F.amount) c=lgJsonAmount(v[F.amount]);
    } else c=lgJsonAmount(v[F.amount]);
    if(c==null) return;
    if(F.dir && c>0 && /^(debit|dr|dbit|withdrawal|out|outflow)$/i.test(String(v[F.dir]).trim())) c=-c;
    var desc=F.desc.map(function(k){ return v[k]; }).filter(function(s){ return s!=null && s!=='' && typeof s!=='object'; }).join(' ');
    // a row the bank marks as not yet posted ("Pending: 10/08/2026 - Memo Credit ..." -- Pinnacle)
    if(/^pending\b/i.test(lgNorm(desc))) date='PENDING';
    rows.push({ date:date, cents:Math.abs(c), signed:c, balance:F.balance?lgJsonAmount(v[F.balance]):null, desc:lgNorm(desc), type:F.dir?String(v[F.dir]||''):'', page:null });
  });
  if(rows.length<2) return null;
  // Integrity checks read printouts newest-first (newer balance - newer amount = older balance).
  var postedDs=rows.filter(function(r){ return r.date!=='PENDING'; });
  if(postedDs.length>=2 && postedDs[0].date<postedDs[postedDs.length-1].date) rows.reverse();
  // Sign convention differs between sources (some report money OUT as positive). When the
  // file carries running balances, its own balances decide: keep whichever convention makes
  // the chain close. Without balances the file's sign is taken as-is and the ledger stays
  // unverified.
  var withBal=rows.filter(function(r){ return r.balance!=null; }), flipped=false;
  function breaks(sg){ var n=0; for(var i=0;i+1<withBal.length;i++){ if(withBal[i].balance-sg*withBal[i].signed!==withBal[i+1].balance) n++; } return n; }
  if(withBal.length>=2 && breaks(-1)<breaks(1)){ flipped=true; rows.forEach(function(r){ r.signed=-r.signed; }); }
  rows.forEach(function(r){ r.kind=r.signed<0?'debit':'credit'; r.section=r.date==='PENDING'?'pending':r.kind; });
  var dates=rows.map(function(r){ return r.date; }).filter(function(d){ return d!=='PENDING'; }).sort();
  var acctKey=Object.keys(data||{}).filter(function(k){ return /^(account|account_?(number|id|no)|acct)$/i.test(k); })[0];
  var acct=acctKey && typeof data[acctKey]!=='object' ? String(data[acctKey]).replace(/[^\dXx*]/g,'') : null;
  return { cls:'printout', layout:'json-transactions', period:{ start:dates[0], end:dates[dates.length-1] }, account:acct||null, rows:rows,
           headerBalances:{}, summary:null, daily:null, filter:null, truncated:false,
           coverageFlags:flipped?['amount sign reversed to match the running balances (this source reports money out as positive)']:[], viewMeta:{} };
}
// A CSV or spreadsheet export: find the header row (banks often put a few lines of account
// details above it), key each row by the normalised header ("Posting Date" -> posting_date),
// and read it like a JSON transaction list. Files with no header row at all (Wells Fargo
// style: date, amount, *, , description) are read by what the columns contain.
function lgHdrKey(h){ return String(h==null?'':h).toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,''); }
function lgFromTableRows(rows, layout){
  rows=(rows||[]).filter(function(r){ return r && r.some(function(c){ return String(c==null?'':c).trim()!==''; }); });
  if(rows.length<3) return null;
  var L=null;
  for(var i=0;i<Math.min(30,rows.length-2) && !L;i++){
    var keys=rows[i].map(lgHdrKey);
    if(keys.filter(Boolean).length<2 || !keys.some(function(k){ return /date|posted/.test(k); })) continue;
    var objs=rows.slice(i+1).map(function(r){ var o={}; keys.forEach(function(k,ix){ if(k && !(k in o)) o[k]=r[ix]==null?'':String(r[ix]).trim(); }); return o; });
    L=lgFromJsonTransactions(objs);
  }
  if(!L){
    var data=rows.filter(function(r){ return r.some(function(c){ return lgJsonDate(c); }); });
    if(data.length>=2){
      var n=Math.max.apply(null,data.map(function(r){ return r.length; }));
      var share=function(test){ var out=[]; for(var c=0;c<n;c++){ var hit=data.filter(function(r){ return test(r[c]); }).length; out.push(hit/data.length); } return out; };
      var dS=share(function(v){ return !!lgJsonDate(v); }), mS=share(function(v){ return v!=null && String(v).trim()!=='' && lgJsonAmount(v)!=null && /\./.test(String(v)); });
      var dc=dS.indexOf(Math.max.apply(null,dS)), money=[]; mS.forEach(function(x,c){ if(x>=0.8 && c!==dc) money.push(c); });
      var tl=[]; for(var c2=0;c2<n;c2++){ tl.push(c2===dc||money.indexOf(c2)>=0 ? -1 : data.reduce(function(s,r){ return s+String(r[c2]==null?'':r[c2]).length; },0)); }
      var dsc=tl.indexOf(Math.max.apply(null,tl));
      if(dS[dc]>=0.8 && money.length){
        L=lgFromJsonTransactions(data.map(function(r){ var o={ date:r[dc], amount:r[money[0]] }; if(money.length>1) o.balance=r[money[money.length-1]]; if(dsc>=0 && tl[dsc]>0) o.description=r[dsc]; return o; }));
        if(L) L.coverageFlags=(L.coverageFlags||[]).concat(['no header row: columns identified by content (date, amount'+(money.length>1?', balance':'')+', description)']);
      }
    }
  }
  if(L) L.layout=layout;
  return L;
}
function lgJsonFields(objs){
  var keys={}; objs.slice(0,50).forEach(function(o){ Object.keys(o).forEach(function(k){ keys[k]=(keys[k]||0)+1; }); });
  var K=Object.keys(keys).sort(function(a,b){ return keys[b]-keys[a]; });
  function pick(re){ return K.filter(function(k){ return re.test(k); })[0]||null; }
  return {
    date:pick(/^(date|posted|posted_?(at|date|on)|posting_?date|post_?date|date_?posted|transaction_?date|trans_?date|booking_?date|book_?date|value_?date|effective_?date|dt|timestamp)$/i) || pick(/date/i),
    amount:pick(/^(amount|amt|transaction_?amount|trans_?amount|value|signed_?amount|net_?amount|amount_?usd)$/i),
    debit:pick(/^(debit|debits|withdrawal|withdrawals|debit_?(amount|amt)|withdrawal_?(amount|amt)|withdrawals_?(amount|amt)|money_?out)$/i),
    credit:pick(/^(credit|credits|deposit|deposits|credit_?(amount|amt)|deposit_?(amount|amt)|deposits_?(amount|amt)|money_?in)$/i),
    dir:pick(/^(type|direction|credit_?debit|debit_?credit|dc|indicator|cdt_?dbt_?ind|transaction_?type|trans_?type)$/i),
    balance:pick(/^(balance|running_?balance|running_?bal|ledger_?balance|bal|balance_?after)$/i),
    desc:K.filter(function(k){ return /desc|memo|narrat|payee|merchant|counterparty|^name$|details|remittance|reference/i.test(k); }).slice(0,3)
  };
}
function lgJsonDate(v){
  if(v==null) return null;
  var s=String(v).trim(), m;
  if((m=s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?![\d])/))) return m[1]+'-'+lgPad(+m[2])+'-'+lgPad(+m[3]);
  // US bank / spreadsheet dates: 1/5/26, 01-05-2026, optionally followed by a time
  if((m=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2}|\d{4})(?=$|[\sT])/))) return lgDateIso(m[1]+'/'+m[2]+'/'+m[3]);
  if((m=s.match(/^(\d{4})(\d{2})(\d{2})/))) return m[1]+'-'+m[2]+'-'+m[3];
  // "Jan 5, 2026" / "January 05 2026"
  if((m=s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) return lgParseLongDate(m[1]+' '+m[2]+', '+m[3]);
  return null;
}
function lgJsonAmount(v){
  if(v==null || v==='') return null;
  if(typeof v==='number') return isFinite(v)?Math.round(v*100):null;
  if(typeof v==='object') return v.amount!=null?lgJsonAmount(v.amount):(v.value!=null?lgJsonAmount(v.value):null);
  var s=String(v).replace(/\*/g,'').trim(); if(!/\d/.test(s)) return null;
  // "$-25.00", "(25.00)", "25.00-", "+25.00", "25.00 CR", "25.00 DR", "$ 1,234.56"
  var dr=/\s*DR$/i.test(s), cr=/\s*CR$/i.test(s); s=s.replace(/\s*(CR|DR)$/i,'').trim();
  if(/^[+−–-]?\s*\(?\s*\$?\s*[+−–-]?[\d,]*\.?\d+\s*\)?\s*[−–-]?$/.test(s)){
    var neg=dr || (!cr && (/^[(\s$]*[−–-]/.test(s) || /^\(/.test(s) || /[−–-]$/.test(s))), n=parseFloat(s.replace(/[^\d.]/g,''));
    return isFinite(n)?(neg?-1:1)*Math.round(n*100):null;
  }
  return null;
}

// XML bank statements. Element lookups go by local name, so namespaced (camt) and plain
// (OFX) documents are read the same way.
function lgXKids(el, name){ var out=[]; if(!el) return out; for(var i=0;i<el.childNodes.length;i++){ var c=el.childNodes[i]; if(c.nodeType===1 && (c.localName||c.nodeName)===name) out.push(c); } return out; }
function lgXPath(el, path){ var cur=el; path.split('/').some(function(p){ cur=lgXKids(cur,p)[0]; return !cur; }); return cur||null; }
function lgXText(el, path){ var n=path?lgXPath(el,path):el; return n?lgNorm(n.textContent):''; }
function lgXAll(el, name){ return el?Array.prototype.slice.call(el.getElementsByTagNameNS('*', name)):[]; }

// ISO 20022 camt.053 (bank-to-customer statement) / camt.052 (intraday report).
function lgFromCamt(doc){
  var S=lgXAll(doc,'Stmt')[0]||lgXAll(doc,'Rpt')[0]; if(!S) return null;
  var acct=lgXText(S,'Acct/Id/IBAN')||lgXText(S,'Acct/Id/Othr/Id')||null;
  var period=null, fr=lgXText(S,'FrToDt/FrDtTm'), to=lgXText(S,'FrToDt/ToDtTm');
  if(fr && to) period={ start:fr.slice(0,10), end:to.slice(0,10) };
  var summary={ beginning:null, ending:null, sections:{} };
  lgXKids(S,'Bal').forEach(function(b){
    var code=(lgXText(b,'Tp/CdOrPrtry/Cd')||lgXText(b,'Tp/CdOrPrtry/Prtry')).toUpperCase();
    var c=lgDecCents(lgXText(b,'Amt')); if(c==null) return;
    if(lgXText(b,'CdtDbtInd').toUpperCase()==='DBIT') c=-c;
    if(code==='OPBD' || code==='PRCD'){ if(summary.beginning==null) summary.beginning=c; }
    else if(code==='CLBD') summary.ending=c;
  });
  var TS=lgXPath(S,'TxsSummry');
  if(TS){
    var agg={};
    [['credit','TtlCdtNtries'],['debit','TtlDbtNtries']].forEach(function(p){
      var n=lgXPath(TS,p[1]); if(!n) return;
      var cnt=lgXText(n,'NbOfNtries'), sum=lgXText(n,'Sum');
      if(cnt!=='' && sum!=='') agg[p[0]]={ count:+cnt, total:lgDecCents(sum) };
    });
    if(agg.credit || agg.debit) summary.aggregate=agg;
  }
  var rows=[], pending=0;
  lgXKids(S,'Ntry').forEach(function(n){
    var sts=(lgXText(n,'Sts/Cd')||lgXText(n,'Sts')).toUpperCase();
    if(sts && sts!=='BOOK'){ pending++; return; }
    var c=lgDecCents(lgXText(n,'Amt')); if(c==null) return;
    var dbit=lgXText(n,'CdtDbtInd').toUpperCase()==='DBIT';
    var dt=(lgXText(n,'BookgDt/Dt')||lgXText(n,'BookgDt/DtTm')||lgXText(n,'ValDt/Dt')||lgXText(n,'ValDt/DtTm')).slice(0,10);
    if(!dt) return;
    var desc=[lgXText(n,'AddtlNtryInf')];
    lgXAll(n,'TxDtls').forEach(function(t){
      ['RltdPties/Dbtr/Nm','RltdPties/Dbtr/Pty/Nm','RltdPties/Cdtr/Nm','RltdPties/Cdtr/Pty/Nm','RmtInf/Ustrd','AddtlTxInf'].forEach(function(p){ var v=lgXText(t,p); if(v) desc.push(v); });
    });
    var cents=Math.abs(c);
    rows.push({ date:dt, section:dbit?'wd':'dep', kind:dbit?'debit':'credit', cents:cents, signed:dbit?-cents:cents, desc:lgNorm(desc.filter(Boolean).join(' ')), page:null });
  });
  if(!period && rows.length){ var ds=rows.map(function(r){ return r.date; }).sort(); period={ start:ds[0], end:ds[ds.length-1] }; }
  var L={ cls:'statement', layout:lgXAll(doc,'Rpt').length&&!lgXAll(doc,'Stmt').length?'camt.052':'camt.053', period:period, account:acct, rows:rows, summary:summary, daily:{} };
  if(pending) L.note=pending+' non-booked entr'+(pending===1?'y':'ies')+' (pending/info) left out';
  return L;
}

// OFX 2.x (XML), or 1.x SGML after lgOfxToXml(). OFX carries a closing (ledger) balance but
// no opening balance, so the roll-forward cannot be tested: these ledgers export as
// UNVERIFIED by design.
function lgOfxDate(s){ var m=String(s||'').match(/^(\d{4})(\d{2})(\d{2})/), d=m&&m[1]+'-'+m[2]+'-'+m[3]; return d&&lgIsoOk(d)?d:null; }
function lgFromOfx(doc){
  var trs=lgXAll(doc,'STMTTRN'); if(!trs.length) return null;
  var rows=[];
  trs.forEach(function(t){
    var c=lgDecCents(lgXText(t,'TRNAMT')), dt=lgOfxDate(lgXText(t,'DTPOSTED'));
    if(c==null || !dt) return;
    var type=lgXText(t,'TRNTYPE').toUpperCase(), num=lgXText(t,'CHECKNUM');
    rows.push({ date:dt, section:c<0?(type==='CHECK'||num?'chk':'wd'):'dep', kind:c<0?'debit':'credit', cents:Math.abs(c), signed:c,
                desc:lgNorm([lgXText(t,'NAME'), lgXText(t,'MEMO'), num?'CHECK '+num:''].filter(Boolean).join(' ')), page:null });
  });
  var st=lgOfxDate(lgXText(lgXAll(doc,'BANKTRANLIST')[0],'DTSTART')), en=lgOfxDate(lgXText(lgXAll(doc,'BANKTRANLIST')[0],'DTEND'));
  var ds=rows.map(function(r){ return r.date; }).sort();
  var lb=lgXAll(doc,'LEDGERBAL')[0];
  return { cls:'statement', layout:'ofx', period:(st&&en)?{ start:st, end:en }:(ds.length?{ start:ds[0], end:ds[ds.length-1] }:null),
           account:lgXText(lgXAll(doc,'ACCTID')[0])||null, rows:rows,
           summary:{ beginning:null, ending:lb?lgDecCents(lgXText(lb,'BALAMT')):null, sections:{} }, daily:{} };
}

// DecisionLogic bank-data report as XML (root ArrayOfReportDetail7, one ReportDetail7 per account).
// Like the DecisionLogic PDF reader it reads one account: the checking account with the most
// transactions (any account when none is checking); the note names the others. It is read as a
// printout so the shared checks run on it: the RunningBalance chain, CurrentBalance against the
// newest posted balance, and TotalCredits / TotalDebits against the row sums. A transaction whose
// Status says pending ("InstitutionPending") is a pending row.
function lgDlDate(s){ s=String(s||'').trim(); var m=s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m?m[1]+'-'+m[2]+'-'+m[3]:lgUSDate(s.split(/[ T]/)[0]); }
function lgDlCents(s){ var c=lgDecCents(s); return c!=null?c:(String(s||'').trim()?lgCents(String(s)):null); }
function lgFromDecisionLogicXml(doc){
  var rds=lgXAll(doc,'ReportDetail7'); if(!rds.length) return null;
  var accts=rds.map(function(rd){
    var rows=[];
    lgXAll(rd,'TransactionSummary').forEach(function(t){
      var c=lgDlCents(lgXText(t,'Amount')), dt=lgDlDate(lgXText(t,'TransactionDate')); if(c==null || !dt) return;
      var pend=/pending/i.test(lgXText(t,'Status'));
      rows.push({ date:pend?'PENDING':dt, section:pend?'pending':(c<0?'debit':'credit'), kind:c<0?'debit':'credit', cents:Math.abs(c), signed:c,
                  balance:lgDlCents(lgXText(t,'RunningBalance')), desc:lgXText(t,'Description').slice(0,200), page:1, signSource:'printed' });
    });
    return { rd:rd, rows:rows, type:lgXText(rd,'AccountType'), inst:lgXText(rd,'InstitutionName'), last4:lgXText(rd,'AccountNumberFound').replace(/\D/g,'').slice(-4) };
  });
  var chk=accts.filter(function(a){ return /checking/i.test(a.type); });
  var A=(chk.length?chk:accts).toSorted(function(a,b){ return b.rows.length-a.rows.length; })[0];
  if(!A.rows.length) return null;
  var H={};
  [['current balance','CurrentBalance'],['Deposits/Credits','TotalCredits'],['Withdrawals/Debits','TotalDebits']].forEach(function(p){ var v=lgDlCents(lgXText(A.rd,p[1])); if(v!=null) H[p[0]]=v; });
  var name=function(a){ return lgNorm([a.inst, a.type||'account', a.last4?'****'+a.last4:''].join(' ')); };
  var others=accts.filter(function(a){ return a!==A; }).map(function(a){ return name(a)+' ('+a.rows.length+' transactions)'; });
  var st=lgDlDate(lgXText(A.rd,'ActivityStartDate')), en=lgDlDate(lgXText(A.rd,'ActivityEndDate'));
  var ds=A.rows.filter(function(r){ return r.date!=='PENDING'; }).map(function(r){ return r.date; }).sort();
  return { cls:'printout', layout:'decisionlogic-xml', period:(st&&en)?{ start:st, end:en }:(ds.length?{ start:ds[0], end:ds[ds.length-1] }:null),
           account:A.last4?'****'+A.last4:null, rows:A.rows, headerBalances:H, summary:null, daily:null, filter:null, truncated:false, coverageFlags:[], viewMeta:{},
           note:'DecisionLogic report (XML), '+name(A)+(others.length?'; this report also covers '+others.length+' other account(s), not read: '+others.join('; '):'') };
}


