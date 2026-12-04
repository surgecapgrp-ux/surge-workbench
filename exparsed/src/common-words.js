var COMMON_WORDS=['the','and','for','that','this','with','from','are','was','were',
  'you','your','date','amount','balance','account','payment','transfer','total',
  'statement','bank','not','but','all','can','has','have','payments','check','deposit'];
var COMMON_WORD_SET={}; COMMON_WORDS.forEach(function(w){ COMMON_WORD_SET[w]=1; });
var LEGIBILITY_MIN_WORDS=40;      // below this, too little data to judge on word stats alone
var LEGIBILITY_THRESHOLD=0.03;    // only applied in the fallback branch
// Also private-use code points (U+E000-F8FF: what a font with custom glyph codes and no map
// decodes to) and U+FFFD (the replacement character pdf.js emits for unmappable codes).
var CONTROL_CHAR_RE=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uE000-\uF8FF\uFFFD]/g;
// ...but a web icon font also uses private-use codes, for the icons on a browser-printed online
// banking page (TD Bank: a chevron after every row). Standing alone as its own token, one is an
// icon, not a word of unmapped letters.
var ICON_TOKEN_RE=/(^|\s)[\uE000-\uF8FF]{1,4}(?=\s|$)/g;
// Words every statement prints somewhere. Dates and amounts can survive a font whose LETTERS
// are mapped wrongly (a substitution cipher: "Ghsrvlw"), and then the structural test alone
// passes text whose descriptions are all garbage.
var STATEMENT_WORD_RE=/\b(balance|deposits?|account|statement|total|amount|page|date|description|withdrawals?|checks?|credits?|debits?|fees?|interest|summary|purchases?|payments?|transfers?|card|saldo|cuenta)\b/i;
var LEGIBILITY_LETTER_WORDS=80;   // enough words that a statement would print one of those
var CONTROL_RATIO_BROKEN=0.02;    // real broken sample sits at 0.63; clean text at 0.00
var STRUCT_DATE_RE=/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/g;
var STRUCT_AMOUNT_RE=/\d[\d,]*\.\d{2}(?!\d)/g;
var STRUCT_MIN_TOKENS=3;          // a couple of stray matches shouldn't clear a garbled doc

function legibilityScore(text){
  if(!text) return { score:1, hits:0, wordCount:0, insufficient:true, reason:'empty' };

  var controls=(text.replace(ICON_TOKEN_RE,'$1').match(CONTROL_CHAR_RE)||[]).length;
  var controlRatio=text.length ? controls/text.length : 0;
  if(controlRatio>CONTROL_RATIO_BROKEN){
    return { score:0, hits:0, wordCount:0, insufficient:false, controlRatio:controlRatio, reason:'control-chars' };
  }

  var dates=(text.match(STRUCT_DATE_RE)||[]).length;
  var amounts=(text.match(STRUCT_AMOUNT_RE)||[]).length;
  var words=(text.toLowerCase().match(/[a-z]+/g)||[]).filter(function(w){ return w.length>=3; });
  if(dates+amounts>=STRUCT_MIN_TOKENS){
    if(words.length>=LEGIBILITY_LETTER_WORDS && !STATEMENT_WORD_RE.test(text)) return { score:0, hits:dates+amounts, wordCount:words.length, insufficient:false, controlRatio:controlRatio, reason:'letters-garbled' };
    return { score:1, hits:dates+amounts, wordCount:0, insufficient:false, controlRatio:controlRatio, reason:'structural-tokens' };
  }

  if(words.length<LEGIBILITY_MIN_WORDS) return { score:1, hits:0, wordCount:words.length, insufficient:true, reason:'too-short' };
  // Plenty of words and next to no digits: a statement's text layer whose DIGIT glyphs have no
  // map (letters fine, figures gone). No real statement page set is digit-free.
  if(words.length>=150 && (text.match(/\d/g)||[]).length<3) return { score:0, hits:0, wordCount:words.length, insufficient:false, controlRatio:controlRatio, reason:'no-figures' };
  var hits=0;
  for(var i=0;i<words.length;i++) if(COMMON_WORD_SET[words[i]]) hits++;
  return { score:hits/words.length, hits:hits, wordCount:words.length, insufficient:false, controlRatio:controlRatio, reason:'word-frequency' };
}

