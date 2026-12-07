// application-v1 (src/packet-app.js) on synthetic application pages: fields, owners, verbatim quotes, SSN masking, redaction, form fields.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+'packet: '+name+'  '+(g===w?'':g+'   want '+w)); }
  function ok(name, cond, info){ print((cond?'PASS ':'FAIL ')+'packet: '+name+(cond?'':'  '+info)); }
  // a line from [text, x] cells, 6pt per character
  function L(y, cells){ var items=cells.map(function(c){ return { s:c[0], x:c[1], w:c[0].length*6 }; }); return { text:cells.map(function(c){ return c[0]; }).join(' '), y:y, items:items }; }
  var page={ hasText:true, lines:[
    L(760, [['BUSINESS FUNDING APPLICATION', 200]]),
    L(730, [['Business Legal Name:', 40], ['Acme Widgets LLC', 200], ['DBA:', 360], ['Acme Supply', 400]]),
    L(710, [['Federal Tax ID / EIN #', 40], ['12-3456789', 200], ['Entity Type', 360], ['[X] LLC [ ] Corporation', 440]]),
    L(690, [['Business Start Date', 40], ['03/15/2018', 200], ['State of Incorporation', 360], ['DE', 500]]),
    L(670, [['Business Address', 40], ['100 Main Street, Springfield, IL 62701', 200]]),
    L(650, [['Phone #', 40], ['(555) 123-4567', 200], ['Email', 360], ['owner@acmewidgets.com', 400]]),
    L(630, [['Requested Amount', 40], ['$50,000', 200], ['Monthly Revenue', 360], ['$80,000.00', 470]]),
    L(610, [['Industry', 40], ['Wholesale', 200], ['Use of Funds', 360], ['Inventory', 440]]),
    L(580, [['OWNER INFORMATION', 40]]),
    L(560, [['First Name', 40], ['Last Name', 200], ['Title', 360]]),
    L(545, [['Pat', 40], ['Example', 200], ['Managing Member', 360]]),
    L(525, [['Ownership %', 40], ['100', 200], ['SSN', 360], ['123-45-6789', 400]]),
    L(505, [['Date of Birth', 40], ['01/02/1980Cell #:', 200]]),
    L(485, [['Home Address', 40], ['9 Elm Road, Springfield, IL 62702', 200]]),
    L(450, [['Date of Signature', 40], ['11/20/2026', 200]]) ]};
  var f={ name:'app.pdf', pages:[page] }, A=lgApplicationV1(f, { redact:false }), F=A.fields, o=A.owners[0];
  eq('business fields read and normalized',
    [F.legalName.value, F.dbaName.value, F.ein.value, F.entityType.value, F.businessStartDate.value, F.stateOfIncorporation.value, F.phone.value, F.email.value,
     F.requestedAmountCents.value, F.statedMonthlyRevenueCents.value, F.industry.value, F.useOfFunds.value, F.signedDate.value],
    ['Acme Widgets LLC', 'Acme Supply', '12-3456789', 'LLC', '2018-03-15', 'DE', '5551234567', 'owner@acmewidgets.com', 5000000, 8000000, 'Wholesale', 'Inventory', '2026-11-20']);
  eq('the owner: name from first and last under their labels, a date cut where the next label starts',
    [A.owners.length, o.fullName.value, o.title.value, o.ownershipPct.value, o.dob.value, o.dob.raw, o.homeAddress.value],
    [1, 'Pat Example', 'Managing Member', 100, '1980-01-02', '01/02/1980', '9 Elm Road, Springfield, IL 62702']);
  eq('ssnLast4 keeps the last four, masks raw and quote even unredacted',
    [o.ssnLast4.value, o.ssnLast4.raw, o.ssnLast4.quote, o.ssnLast4.quoteRedacted], ['6789', '***-**-6789', 'SSN ***-**-6789', true]);
  ok('no full SSN anywhere in the output', !/123-45-|123456789/.test(JSON.stringify(A)), 'an SSN leaked');
  var text=lgAppPageText(page), quotes=[];
  Object.keys(F).forEach(function(k){ if(F[k] && F[k].quote) quotes.push(F[k]); });
  Object.keys(o).forEach(function(k){ if(o[k] && o[k].quote && !o[k].quoteRedacted) quotes.push(o[k]); });
  ok('every unmasked quote is a verbatim substring of its page', quotes.length>=15 && quotes.every(function(q){ return text.indexOf(q.quote)>=0 && q.quote.indexOf(q.raw)>=0; }),
    quotes.filter(function(q){ return text.indexOf(q.quote)<0; }).map(function(q){ return q.quote; }).join(' | '));
  eq('a field missing from the form is null, never guessed', [F.statedAnnualRevenueCents, F.disclosedExistingBalancesCents], [null, null]);
  var R=lgApplicationV1(f, { redact:true }), RF=R.fields, ro=R.owners[0], s=JSON.stringify(R);
  eq('redact masks EIN, phone, email, date of birth, home address and the last four; the business name stays',
    [RF.ein.value, RF.phone.value, RF.email.value, ro.dob.value, ro.homeAddress.value, ro.ssnLast4.value, RF.legalName.value, RF.ein.quoteRedacted],
    ['[REDACTED]', '[REDACTED]', '[REDACTED]', '[REDACTED]', '[REDACTED]', '[REDACTED]', 'Acme Widgets LLC', true]);
  ok('redacted output holds none of the masked values', !/12-3456789|123-4567|acmewidgets\.com|1980|Elm Road|6789/.test(s), s);
  // an unflattened form: the typed value sits in a field (page.fields) beside its printed label
  var form={ hasText:true, lines:[L(700, [['Legal Company Name', 50]]), L(680, [['Social Security Number', 50]])],
    fields:[{ name:'Text1', value:'Beta Foods Inc', rect:[180, 696, 320, 712] }, { name:'Text2', value:'987654321', rect:[200, 676, 320, 692] }] };
  var B=lgApplicationV1({ name:'form.pdf', pages:[form] }, {});
  eq('form fields: labelled by the text left of them; the SSN keeps its last four',
    [B.formFields, B.fields.legalName.value, B.fields.legalName.source, B.fields.legalName.quote, B.owners[0].ssnLast4.value, B.owners[0].ssnLast4.raw],
    [true, 'Beta Foods Inc', 'form field', 'Beta Foods Inc', '4321', '*****4321']);
  // one owner: the name printed on the text layer, the SSN typed in a box beside its blank printed label
  [['Text2', 'an unnamed box'], ['SSN', 'a box named for its label']].forEach(function(c){
    var mix={ hasText:true, lines:[L(700, [['Owner Name:', 50], ['Pat Example', 180]]), L(680, [['Social Security Number', 50]])],
      fields:[{ name:c[0], value:'123-45-6789', rect:[200, 676, 320, 692] }] };
    var M=lgApplicationV1({ name:'mix.pdf', pages:[mix] }, {});
    eq(c[1]+' fills the owner its label belongs to', [M.owners.length, M.owners[0].fullName.value, M.owners[0].ssnLast4.value], [1, 'Pat Example', '6789']); });
  var ph=lgApplicationV1({ name:'ph.pdf', pages:[{ hasText:true, lines:[L(700, [['Legal Company Name', 50]])], fields:[{ name:'Text1', value:'REDACTED', rect:[180, 696, 320, 712] }] }] }, {});
  eq('a placeholder typed in a form box is no value', ph.fields.legalName, null);
  eq('a value that starts like a label is a value; a label with a short note is a label',
    [lgAppIsLabel('Title Pros LLC'), lgAppIsLabel('Phone Repair'), lgAppIsLabel('Entity Type (Circle One)'), lgAppIsLabel('DBA (if applicable)')], [false, false, true, true]);
  var sx=lgApplicationV1({ name:'sx.pdf', pages:[{ hasText:true, lines:[L(700, [['Business Name', 50], ['Acme 123-45-6789 LLC', 200]])] }] }, { redact:true }).fields.legalName;
  eq('redact hides an SSN-shaped figure under another label, last four too', [sx.raw, sx.quote], ['Acme [REDACTED] LLC', 'Business Name Acme [REDACTED] LLC']);
  eq('a circle-one entity list without a tick is no value; a ticked box is', [lgAppNorm('entity', 'Sole Proprietorship Partnership Corporation LLC Other'), lgAppNorm('entity', '[ ] LLC [X] S Corp'), lgAppNorm('entity', 'S Corp')],
    [null, 'S Corporation', 'S Corporation']);
  eq('dates: impossible ones are null, month and year alone is the first', [lgAppDate('02/30/2020'), lgAppDate('Mar 2019'), lgAppDate('7/4/99'), lgAppDate('2019-13-01')], [null, '2019-03-01', '1999-07-04', null]);
  eq('money: $50k and 1,250.5 in cents; a range is no value', [lgAppNorm('money', '$50k'), lgAppNorm('money', '1,250.5'), lgAppNorm('money', '$10,000–$20,000')], [5000000, 125050, null]);
})();
// voided-check-v1 and id-doc-v1 (src/packet-identity.js), and the one-page scan rule in lgDocKind.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+'packet: '+name+'  '+(g===w?'':g+'   want '+w)); }
  function ok(name, cond, info){ print((cond?'PASS ':'FAIL ')+'packet: '+name+(cond?'':'  '+info)); }
  var y=760, P=function(texts){ y=760; return { hasText:true, lines:texts.map(function(t){ y-=20; return { text:t, y:y, items:[{ s:t, x:40, w:t.length*6 }] }; }) }; };
  var vals=function(F){ var o={}; Object.keys(F).forEach(function(k){ o[k]=F[k] && F[k].value; }); return o; };
  eq('ABA: checksum and Federal Reserve prefix', [lgAbaValid('011000015'), lgAbaValid('011000016'), lgAbaValid('130000006'), lgAbaValid('01100001')], [true, false, false, false]);
  var chk={ name:'void.pdf', pages:[P(['Acme Widgets LLC', 'First Example Bank', 'VOID', '1001', '⑆011000015⑆ 123456789012⑈ 1001'])] };
  var C=lgVoidedCheckV1(chk, {}), s=JSON.stringify(C);
  eq('MICR line: routing, account last four, check number; VOID; no printed holder label = starter unknown',
    [vals(C.fields), C.routingChecksumValid, C.isVoided, C.isStarterCheck, C.kind],
    [{ routingNumber:'011000015', accountLast4:'9012', checkNumber:'1001', bankName:'First Example Bank', accountHolderName:null, accountHolderAddress:null }, true, true, null, 'voided_check']);
  ok('the full account number is in no field, unredacted (MICR quotes masked too)', !/12345678/.test(s) && C.fields.routingNumber.quote.indexOf('********9012')>=0 && C.fields.checkNumber.quoteRedacted, s);
  var glued=lgVoidedCheckV1({ name:'g.pdf', ocrPages:[P(['1011000015: 99123456789012" 1001 55512345'])] }, {});
  eq('a MICR quote keeps routing and check numbers and masks every other long run', glued.fields.routingNumber.quote, '*011000015: **********9012" 1001 ****2345');
  var R=lgVoidedCheckV1(chk, { redact:true }), rs=JSON.stringify(R);
  eq('redact: routing and the last four masked too', [R.fields.routingNumber.value, R.fields.accountLast4.value], ['[REDACTED]', '[REDACTED]']);
  ok('redacted output holds no routing or account digits', !/011000015|9012/.test(rs), rs);
  eq('starter check: a printed cue is true, a printed holder name is false',
    [lgVoidedCheckV1({ name:'s.pdf', pages:[P(['STARTER CHECK', 'VOID'])] }, {}).isStarterCheck, lgVoidedCheckV1({ name:'n.pdf', pages:[P(['Account Holder: Acme Widgets LLC', 'VOID'])] }, {}).isStarterCheck], [true, false]);
  var let1={ name:'letter.pdf', _ledger:{ docKind:'account verification letter' }, pages:[P(['Second Example Bank, N.A.', 'Account Holder Name: Acme Widgets LLC', 'Routing Number: 011000016', 'Account Number: 5555-6666-7777'])] };
  var B=lgVoidedCheckV1(let1, {});
  eq('bank letter: labelled fields; a bad checksum is kept but flagged; starter does not apply',
    [B.kind, B.fields.routingNumber.value, B.routingChecksumValid, B.fields.accountLast4.value, B.fields.accountLast4.raw, B.fields.accountHolderName.value, B.isStarterCheck],
    ['bank_letter', '011000016', false, '7777', '****-****-7777', 'Acme Widgets LLC', null]);
  var dl={ name:'dl.pdf', pages:[P(['CALIFORNIA', 'DRIVER LICENSE', 'DL D1234567', 'EXP 01/02/2030', 'LN EXAMPLE', 'FN PAT', 'DOB 01/02/1980', 'ADDRESS 9 ELM RD SPRINGFIELD CA 90001', 'ISS 01/02/2022 DL D1234567'])] };
  var I=lgIdDocV1(dl, { asOf:'2026-12-06' });
  eq('driver license: type, state, dates, name from LN and FN, number last four',
    [I.documentType, vals(I.fields), I.isExpired],
    ['drivers_license', { fullName:'PAT EXAMPLE', dob:'1980-01-02', address:'9 ELM RD SPRINGFIELD CA 90001', issuingState:'CA', issueDate:'2022-01-02', expirationDate:'2030-01-02', documentNumberLast4:'4567' }, false]);
  ok('the full license number is in no field (also where it repeats under another label)', !/D123/.test(JSON.stringify(I)) && I.fields.issueDate.quote==='ISS 01/02/2022 DL ****4567', JSON.stringify(I));
  var aam=lgIdDocV1({ name:'a.pdf', pages:[P(['TEXAS', 'DRIVER LICENSE', '4d DLN 12345678', '1 EXAMPLE', '2 PAT Q', '8 9 ELM RD', '3 DOB 01/02/1980'])] }, { redact:true, asOf:'2026-12-06' });
  eq('a card\'s numbered fields: 1 family name, 2 given names, 8 address (masked under redact)', [aam.fields.fullName.value, aam.fields.address.value, aam.fields.dob.value, aam.fields.issuingState.value], ['PAT Q EXAMPLE', '[REDACTED]', '[REDACTED]', 'TX']);
  var tail=lgIdDocV1({ name:'t.pdf', pages:[P(['DRIVER LICENSE', 'DL A1234567 4b EXP 01/02/2030'])] }, {});
  eq('a number followed by other card text is cut out and masked', [tail.fields.documentNumberLast4.value, tail.fields.documentNumberLast4.raw, /A123/.test(JSON.stringify(tail))], ['4567', '****4567', false]);
  eq('isExpired follows asOf; no asOf is null', [lgIdDocV1(dl, { asOf:'2031-01-01' }).isExpired, lgIdDocV1(dl, {}).isExpired], [true, null]);
  var RI=lgIdDocV1(dl, { redact:true, asOf:'2026-12-06' }), ris=JSON.stringify(RI);
  eq('redact: dob, address and the last four masked', [RI.fields.dob.value, RI.fields.address.value, RI.fields.documentNumberLast4.value], ['[REDACTED]', '[REDACTED]', '[REDACTED]']);
  ok('redacted ID holds no date of birth, address or number', !/1980|ELM RD|4567/.test(ris), ris);
  var pp=lgIdDocV1({ name:'pp.pdf', pages:[P(['PASSPORT', 'Code USA', 'Surname EXAMPLE', 'Given Names PAT', 'Passport No. 123456789', 'Date of birth 15 JAN 1980', 'Date of expiration 14 JAN 2031'])] }, { asOf:'2026-12-06' });
  eq('passport: country code, day-month-year dates, number last four', [pp.documentType, vals(pp.fields), pp.isExpired],
    ['passport', { fullName:'PAT EXAMPLE', dob:'1980-01-15', address:null, issuingState:'USA', issueDate:null, expirationDate:'2031-01-14', documentNumberLast4:'6789' }, false]);
  // one scanned page whose text layer is only a scanner footer: needs OCR; once OCR has read it, it is classified
  var stamp={ name:'scan.pdf', pages:[{ hasText:true, lines:[{ text:'Scanned with CamScanner - free scanning app', y:20 }] }], prov:{ pages:[{ images:1 }] } };
  var after=Object.assign({}, stamp, { ocrPages:[P(['First Example Bank', 'VOID', '⑆011000015⑆ 123456789012⑈ 1001'])] });
  eq('a one-page scan with only a footer needs OCR; the same file after OCR does not', [lgDocKind(stamp).status, lgDocKind(after).status], ['needs-ocr', 'not-statement']);
  eq('an OCR-read MICR line: the transit symbol read as a digit and a colon; the check is classified by it',
    [lgMicrLine('#001001 1011000015: 123456789012 1001').routing, lgMicrLine('Pay to the order of 011000015 12345'), lgDocKind({ name:'c.pdf', ocrPages:[P(['Acme Widgets LLC', '1011000015: 123456789012" 1001'])] }).kind,
     lgVoidedCheckV1({ name:'c.pdf', ocrPages:[P(['1011000015: 123456789012" 1001'])] }, {}).fields.accountLast4.value],
    ['011000015', null, 'voided check', '9012']);
  eq('a one-page text document with a logo image is not sent to OCR', lgDocKind({ name:'l.pdf', pages:[P(['Account Verification Letter', 'Second Example Bank'])], prov:{ pages:[{ images:1 }] } }).status, 'not-statement');
})();
// The 2B follow-ups (cloud OCR markdown, a pre-masked account number) and funder-doc-v1 / ar-aging-v1 (src/packet-funder-ar.js).
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+'packet: '+name+'  '+(g===w?'':g+'   want '+w)); }
  function ok(name, cond, info){ print((cond?'PASS ':'FAIL ')+'packet: '+name+(cond?'':'  '+info)); }
  function L(y, cells){ var items=cells.map(function(c){ return { s:c[0], x:c[1], w:c[0].length*6 }; }); return { text:cells.map(function(c){ return c[0]; }).join(' '), y:y, items:items }; }
  var y=760, P=function(texts){ y=760; return { hasText:true, lines:texts.map(function(t){ y-=20; return { text:t, y:y, items:[{ s:t, x:40, w:t.length*6 }] }; }) }; };
  var vals=function(F){ var o={}; Object.keys(F).forEach(function(k){ o[k]=F[k] && F[k].value; }); return o; };
  // a scanned PDF (one empty text page) read by cloud OCR: the markdown is read, its '---' pages kept apart
  var cloud=lgVoidedCheckV1({ name:'c.pdf', pages:[{ hasText:false, lines:[] }], ocrPages:null, ocrMarkdown:'First Example Bank\n---\n| Routing Number | 011000015 |\n| Account Number | 123456789012 |' }, {});
  eq('cloud OCR markdown on a scanned PDF: read, marked ocr, page numbers from ---',
    [cloud.source, cloud.fields.routingNumber.value, cloud.fields.routingNumber.page, cloud.fields.accountLast4.value, cloud.fields.bankName.page], ['ocr', '011000015', 2, '9012', 1]);
  ok('cloud OCR: the full account number is in no field', !/12345678/.test(JSON.stringify(cloud)), JSON.stringify(cloud));
  var pm=lgVoidedCheckV1({ name:'l.pdf', pages:[P(['Account Number: XXXX1234'])] }, {}).fields.accountLast4;
  eq('a pre-masked account number keeps its last four', [pm.value, pm.raw], ['1234', '****1234']);
  // the boxed contract layout: label left, description in the middle, the value in its own column a line or three below
  var mca={ name:'mca.pdf', _ledger:{ docKind:'funding contract' }, pages:[{ hasText:true, lines:[
    L(760, [['PURCHASE AND SALE OF FUTURE RECEIPTS AGREEMENT', 100]]),
    L(740, [['Funder Name: Example Funding LLC', 40]]),
    L(725, [['Merchant (Legal Name): Acme Widgets LLC', 40]]),
    L(710, [['Dated: 11/20/2026', 40]]),
    L(690, [['Purchase Price:', 40]]),
    L(680, [['The amount being paid to Seller', 160], ['$50,000.00', 460]]),
    L(660, [['Purchased Amount:', 40]]),
    L(650, [['The amount of receipts sold', 160], ['$67,500.00', 460]]),
    L(630, [['Factor Rate:', 40], ['1.35', 200]]),
    L(610, [['Origination Fee:', 40]]),
    L(600, [['$2,500.00', 460]]),
    L(580, [['Specified Percentage:', 40]]),
    L(570, [['The share of receipts', 160]]),
    L(560, [['delivered to Purchaser', 160], ['12.50%', 460]]),
    L(540, [['Initial Remittance:', 40]]),
    L(530, [['An estimate', 160]]),
    L(520, [['based on receipts', 160]]),
    L(510, [['each period', 160], ['$1,500.00/weekly', 450]]),
    L(480, [['Bank Name', 40], ['Routing', 200], ['Account', 360]]),
    L(465, [['First Example Bank', 40], ['011000015', 200], ['123456789012', 360]]),
    L(440, [['Seller authorizes debits from account 123456789012 for each remittance.', 40]]) ]}] };
  var M=lgFunderDocV1(mca, {}), ms=JSON.stringify(M);
  eq('MCA contract: labelled fields, right-column values, frequency from the remittance, account last four',
    [M.docType, vals(M.fields)],
    ['mca_contract', { funderName:'Example Funding LLC', merchantName:'Acme Widgets LLC', contractDate:'2026-11-20', purchasePriceCents:5000000, purchasedAmountCents:6750000, factorRate:1.35,
      paymentAmountCents:150000, paymentFrequency:'weekly', specifiedPercentage:12.5, originationFeeCents:250000, payoffAmountCents:null, goodThroughDate:null, releaseDate:null, accountLast4:'9012' }]);
  ok('MCA contract: the ACH account number is in no field; quotes verified', !/12345678/.test(ms) && M.fields.purchasePriceCents.quote==='$50,000.00' && M.fields.accountLast4.raw==='********9012', ms);
  var MR=lgFunderDocV1(mca, { redact:true });
  eq('MCA contract under redact: the last four hidden too', [MR.fields.accountLast4.value, /9012/.test(JSON.stringify(MR))], ['[REDACTED]', false]);
  var zbl=lgFunderDocV1({ name:'z.pdf', _ledger:{ docKind:'payoff / funder letter' }, pages:[P(['Example Funding LLC', 'RE: Acme Widgets LLC', 'This letter confirms the advance was paid in full on 10/31/2026 and the account has a zero balance.'])] }, {});
  eq('zero-balance letter: type and release date from the prose', [zbl.docType, zbl.fields.releaseDate.value, zbl.fields.payoffAmountCents], ['zero_balance_letter', '2026-10-31', null]);
  var pay=lgFunderDocV1({ name:'p.pdf', _ledger:{ docKind:'payoff / funder letter' }, pages:[P(['Payoff Letter', 'The payoff amount for Acme Widgets LLC is $12,345.67, good through 12/15/2026.'])] }, {});
  eq('payoff letter: amount and good-through date from the prose', [pay.docType, pay.fields.payoffAmountCents.value, pay.fields.goodThroughDate.value, pay.fields.goodThroughDate.raw], ['payoff_letter', 1234567, '2026-12-15', '12/15/2026']);
  // A/R aging: columns from the header, blank cells are zero, a 91-120 and a >120 column both count as 90+
  var H=L(700, [['Customer', 40], ['Current', 200], ['1 - 30', 260], ['31 - 60', 320], ['61 - 90', 380], ['91 and over', 440], ['Total', 520]]);
  var row=function(y, name, cells){ return L(y, [[name, 40]].concat(cells)); };
  var aging=function(totalRow, alpha){ return { name:'ar.pdf', _ledger:{ docKind:'receivables / invoice report' }, pages:[{ hasText:true, lines:[
    L(740, [['A/R Aging Summary', 200]]), L(725, [['As of November 30, 2026', 200]]), H,
    row(680, 'Alpha Co', [['1,000.00', 200], ['500.00', 320], [alpha, 520]]),
    row(665, 'Beta Inc', [['250.00', 260], ['(50.00)', 440], ['200.00', 520]]),
    row(650, 'TOTAL', totalRow) ]}] }; };
  var A=lgArAgingV1(aging([['1,000.00', 200], ['250.00', 260], ['500.00', 320], ['0.00', 380], ['-50.00', 440], ['1,700.00', 520]], '1,500.00'), {});
  eq('A/R aging that ties out: rows, totals, top debtor, both checks pass',
    [A.asOfDate.value, A.bucketLabels.length, A.customers.map(function(c){ return [c.name, c.currentCents, c.days1To30Cents, c.days31To60Cents, c.days61To90Cents, c.days90PlusCents, c.totalCents]; }),
     A.computedTotals, A.topDebtorName, A.topDebtorPct, A.checks.map(function(c){ return c.result; })],
    ['2026-11-30', 6, [['Alpha Co', 100000, 0, 50000, 0, 0, 150000], ['Beta Inc', 0, 25000, 0, 0, -5000, 20000]],
     { currentCents:100000, days1To30Cents:25000, days31To60Cents:50000, days61To90Cents:0, days90PlusCents:-5000, totalCents:170000 }, 'Alpha Co', 88.2, ['pass', 'pass']]);
  var X=lgArAgingV1(aging([['1,000.00', 200], ['250.00', 320], ['1,800.00', 520]], '1,600.00'), {});
  eq('A/R aging with a row and a column off: both checks break', X.checks.map(function(c){ return c.result; }), ['break', 'break']);
  eq('a single invoice has no aging table: no entry, no invented rows',
    lgArAgingV1({ name:'inv.pdf', pages:[P(['INVOICE', 'Invoice # 1001', 'Bill To: Acme Widgets LLC', 'Total Due $1,200.00'])] }, {}), null);
  var sk=aging([['1,000.00', 200], ['250.00', 260], ['500.00', 320], ['0.00', 380], ['-50.00', 440], ['1,700.00', 520]], '1,500.00');
  sk.pages[0].lines.splice(5, 0, row(672, 'Gamma LLC', [['10.00', 200], ['20.00', 204], ['30.00', 520]]));   // two amounts under one column
  var SK=lgArAgingV1(sk, {}).checks[0];
  eq('a row that cannot be read breaks the row tie-out, even when the rows read tie', [SK.result, /1 rows not read/.test(SK.detail)], ['break', true]);
  var mb=JSON.parse(JSON.stringify(mca)); mb.pages[0].lines.push(L(420, [['Seller shall maintain a minimum balance of $500.00 in the designated account.', 40]]));
  eq('a contract\'s minimum balance is no payoff amount', lgFunderDocV1(mb, {}).fields.payoffAmountCents, null);
})();
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+'packet: '+name+'  '+(g===w?'':g+'   want '+w)); }
  var y=760, P=function(texts){ y=760; return { hasText:true, lines:texts.map(function(t){ y-=20; return { text:t, y:y, items:[{ s:t, x:40, w:t.length*6 }] }; }) }; };
  var Z=lgFunderDocV1({ name:'z.pdf', _ledger:{ docKind:'payoff / funder letter' }, pages:[P(['Zero Balance Letter', 'The account has a $0.00 (zero) balance and is paid in full.'])] }, {});
  var Q=lgFunderDocV1({ name:'q.pdf', _ledger:{ docKind:'payoff / funder letter' }, pages:[P(['Payoff Letter', 'The payoff amount is $9,000.00 and is valid through the close of business on 12/15/2026.', 'Once paid in full we will send a zero balance letter.'])] }, {});
  eq('letters: a $0.00 balance is 0, not null; a payoff letter promising a zero-balance letter is a payoff letter',
    [Z.docType, Z.fields.payoffAmountCents.value, Q.docType, Q.fields.payoffAmountCents.value, Q.fields.goodThroughDate.value], ['zero_balance_letter', 0, 'payoff_letter', 900000, '2026-12-15']);
})();
// crossDocChecks (src/packet-checks.js): one synthetic deal whose documents agree, one whose documents do not, one with no bank files.
(function(){
  function eq(name, got, want){ var g=JSON.stringify(got), w=JSON.stringify(want); print((g===w?'PASS ':'FAIL ')+'packet: '+name+'  '+(g===w?'':g+'   want '+w)); }
  function ok(name, cond, info){ print((cond?'PASS ':'FAIL ')+'packet: '+name+(cond?'':'  '+info)); }
  function L(y, cells){ var items=cells.map(function(c){ return { s:c[0], x:c[1], w:c[0].length*6 }; }); return { text:cells.map(function(c){ return c[0]; }).join(' '), y:y, items:items }; }
  var y=760, P=function(texts){ y=760; return { hasText:true, lines:texts.map(function(t){ y-=20; return { text:t, y:y, items:[{ s:t, x:40, w:t.length*6 }] }; }) }; };
  var doc=function(name, kind, pages){ return { name:name, pages:pages, _ledger:{ cls:'other', docKind:kind, fileName:name, rows:[] }, _ledgerKey:derivedKey({})+':0' }; };
  var R=function(date, signed, desc){ return { date:date, signed:signed, cents:Math.abs(signed), section:signed<0?'elec':'dep', desc:desc, page:1, balance:null }; };
  var stmt=function(){ return { name:'oct.pdf', _ledgerKey:derivedKey({})+':0', _ledger:{ cls:'statement', status:'verified', fileName:'oct.pdf', account:'****9012', period:{ start:'2026-10-01', end:'2026-10-31' },
    summary:{ beginning:100000, ending:6950000+100000, sections:{} }, rows:[R('2026-10-05', 7000000, 'DEPOSIT'), R('2026-10-20', -50000, 'EXAMPLE FUNDING ACH DEBIT 123456789012')], daily:{}, checks:[], provenance:null } }; };
  var app=function(dob){ return doc('app.pdf', 'application', [{ hasText:true, lines:[
    L(730, [['Business Legal Name:', 40], ['Acme Widgets LLC', 200]]), L(630, [['Monthly Revenue', 40], ['$80,000.00', 200]]),
    L(560, [['First Name', 40], ['Last Name', 200]]), L(545, [['Pat', 40], ['Example', 200]]), L(505, [['Date of Birth', 40], [dob, 200]]) ]}]); };
  var id=function(dob){ return doc('dl.pdf', 'ID document', [P(['CALIFORNIA', 'DRIVER LICENSE', 'DL D1234567', 'EXP 01/02/2030', 'LN EXAMPLE', 'FN PAT Q', 'DOB '+dob])]); };
  var mca=function(funder, amt, dated){ return doc('mca.pdf', 'funding contract', [P(['PURCHASE AND SALE OF FUTURE RECEIPTS AGREEMENT', 'Funder Name: '+funder, 'Merchant Legal Name: Acme Widgets, LLC', dated===undefined ? 'Dated: 10/01/2026' : dated, 'Initial Remittance: '+amt, 'Account Number: 123456789012'])]); };
  var zbl=doc('zbl.pdf', 'payoff / funder letter', [P(['Funder: Example Funding LLC', 'RE: Acme Widgets LLC', 'This letter confirms the advance was paid in full on 10/15/2026 and the account has a zero balance.'])]);
  var H=L(700, [['Customer', 40], ['Current', 200], ['1 - 30', 260], ['31 - 60', 320], ['61 - 90', 380], ['91 and over', 440], ['Total', 520]]);
  var ar=doc('ar.pdf', 'receivables / invoice report', [{ hasText:true, lines:[L(740, [['A/R Aging Summary', 200]]), H,
    L(680, [['Alpha Co', 40], ['1,000.00', 200], ['1,000.00', 520]]), L(665, [['Beta Inc', 40], ['3,000.00', 200], ['3,000.00', 520]]), L(650, [['TOTAL', 40], ['4,000.00', 200], ['4,000.00', 520]]) ]}]);
  var res=function(X){ return X.crossDocChecks.map(function(c){ return c.check+' = '+c.result; }); };
  var good=function(){ return [stmt(), app('01/02/1980'), id('01/02/1980'), doc('void.pdf', 'voided check', [P(['First Example Bank', 'VOID', '⑆011000015⑆ 123456789012⑈ 1001'])]),
    mca('Example Funding LLC', '$500.00'), zbl, ar]; };
  var G=lgDealPacketExport(good(), { redact:false, asOf:'2026-12-06' });
  eq('checks across an agreeing deal: pass where documents agree, review where a letter is contradicted, untestable where a field is missing', res(G), [
    'routing number checksum = pass', 'voided check account vs bank statements = pass', 'stated revenue vs bank inflows = pass',
    'ID expiry = pass', 'owner name: application vs ID = pass', 'owner date of birth: application vs ID = pass',
    'business name: voided check holder vs application = untestable', 'business name: funder document merchant vs application = pass', 'business name: funder document merchant vs application = untestable',
    'funder document account vs bank statements = pass', 'MCA contract: remittances in bank activity = pass',
    'funder document account vs bank statements = untestable', 'zero-balance letter: debits after release = review',
    'A/R aging row tie-out = pass', 'A/R aging column tie-out = pass', 'A/R customer concentration = review']);
  var rev=G.crossDocChecks.filter(function(c){ return /revenue/.test(c.check); })[0];
  eq('stated revenue: both monthly figures and the ratio, cited', [rev.detail, rev.evidence.map(function(e){ return e.file; })],
    ['stated $80,000.00 a month vs $70,000.00, mean gross inflows of 1 full verified month; ratio 1.14; pass within 0.80-1.25 (gross inflows include transfers and funding, and other accounts may exist, so a gap is for review)', ['app.pdf', 'oct.pdf']]);
  var T=lgDealPacketExport(good(), { redact:false, asOf:'2026-12-06', trueRevenueMonthlyCents:4000000 }).crossDocChecks.filter(function(c){ return /revenue/.test(c.check); })[0];
  eq('a supplied true revenue replaces gross inflows: twice the stated figure is review, never break', [T.result, /\$40,000\.00, the true monthly revenue supplied; ratio 2\.00/.test(T.detail), T.evidence.length], ['review', true, 1]);
  var thrown=null; try { lgDealPacketExport(good(), { trueRevenueMonthlyCents:'40000' }); } catch(e){ thrown=e.message; }
  ok('a true revenue that is not whole cents is refused', /positive whole number/.test(thrown||''), thrown);
  var RX=lgDealPacketExport(good(), { redact:true, asOf:'2026-12-06' }), rs=JSON.stringify(RX.crossDocChecks);
  eq('redact: the same results, compared on the unredacted values', res(RX), res(G));
  ok('redact: no DOB, routing, account or ID number in any detail or quote', !/1980|011000015|9012|123456789012|D1234567|4567/.test(rs), rs);
  ok('unredacted: no full account or ID number in any detail or quote', !/123456789012|D1234567/.test(JSON.stringify(G.crossDocChecks)), JSON.stringify(G.crossDocChecks));
  // the documents disagree: a bank letter with a bad checksum and another account, an expired ID with another DOB, a contract no debit matches
  var bad=[stmt(), app('01/02/1980'), id('01/03/1980'), doc('letter.pdf', 'account verification letter', [P(['Second Example Bank, N.A.', 'Account Holder Name: Other Holdings Inc', 'Routing Number: 011000016', 'Account Number: 5555-6666-7777'])]),
    doc('starter.pdf', 'voided check', [P(['STARTER CHECK', 'VOID', '⑆011000015⑆ 123456789012⑈ 1001'])]), mca('Zenith Capital LLC', '$2,222.22')];
  eq('checks across a disagreeing deal: break, review', res(lgDealPacketExport(bad, { redact:false, asOf:'2031-01-01' })), [
    'routing number checksum = break', 'voided check account vs bank statements = break',
    'routing number checksum = pass', 'starter check = review', 'voided check account vs bank statements = pass', 'stated revenue vs bank inflows = pass',
    'ID expiry = break', 'owner name: application vs ID = pass', 'owner date of birth: application vs ID = break',
    'business name: bank letter holder vs application = review', 'business name: voided check holder vs application = untestable', 'business name: funder document merchant vs application = pass',
    'funder document account vs bank statements = pass', 'MCA contract: remittances in bank activity = review']);
  // no bank files: nothing to compare against
  eq('no bank files: account, revenue and remittance checks are untestable', res(lgDealPacketExport([app('01/02/1980'), mca('Example Funding LLC', '$500.00')], { redact:false, asOf:'2026-12-06' })), [
    'stated revenue vs bank inflows = untestable', 'business name: funder document merchant vs application = pass', 'funder document account vs bank statements = untestable', 'MCA contract: remittances in bank activity = untestable']);
  var rem=function(dated){ return lgDealPacketExport([stmt(), mca('Zenith Capital LLC', '$2,222.22', dated)], { redact:false }).crossDocChecks.filter(function(c){ return /^MCA/.test(c.check); })[0]; };
  eq('remittances: under 7 days of statements after the contract, or no contract date, is untestable; a placeholder-year row is never after it',
    [rem('Dated: 10/28/2026').result, rem('Dated: 10/28/2026').detail, rem('Agreement').result, rem('Agreement').detail],
    ['untestable', 'bank debits are not visible for 7 days after the contract date 2026-10-28 (they end 2026-10-31)', 'untestable', 'no contract date read, so no statement is known to postdate the contract']);
  var yy=stmt(); yy._ledger.rows.push(R('YYYY-11-02', -222222, 'ZENITH CAPITAL'));
  eq('a debit row with no year is not read as after the contract', lgDealPacketExport([yy, mca('Zenith Capital LLC', '$2,222.22')], { redact:false }).crossDocChecks.filter(function(c){ return /^MCA/.test(c.check); })[0].result, 'review');
  eq('names: initials, suffixes and punctuation ignored; one shared word is no person match', [lgNameMatch('Pat Example', 'PAT Q EXAMPLE', 2), lgNameMatch('Acme Widgets, L.L.C.', 'ACME WIDGETS', 1), lgNameMatch('Pat', 'Pat Example', 2), lgNameMatch('Acme Supply', 'Acme Widgets LLC', 1)], [true, true, false, false]);
  eq('names: a run of initials is one word, so "J & M" matches itself and not "R & S"', [lgNameMatch('J & M LLC', 'J & M LLC', 1), lgNameMatch('A-1 LLC', 'A-1 LLC', 1), lgNameMatch('J & M Trucking LLC', 'R & S Trucking LLC', 1)], [true, true, false]);
  // a credits-only printout shows no debit on any day: nothing after a release or contract date can be said
  var cr={ name:'cr.csv', _ledgerKey:derivedKey({})+':0', _ledger:{ cls:'printout', status:'verified', filter:'credits-only', fileName:'cr.csv', account:'****9012', rows:[R('2026-10-02', 100000, 'DEPOSIT'), R('2026-10-31', 100000, 'DEPOSIT')], daily:{}, checks:[], provenance:null } };
  eq('credits-only printout: no debits visible, so zero-balance and remittance checks are untestable',
    [lgComputed([cr])[0].window.debitsVisibleThrough].concat(lgDealPacketExport([cr, mca('Example Funding LLC', '$500.00'), zbl], { redact:false }).crossDocChecks.filter(function(c){ return /^(?:MCA|zero)/.test(c.check); }).map(function(c){ return c.result; })),
    [null, 'untestable', 'untestable']);
  // an unnumbered November printout chained to October's ending balance overlaps the November statement: one debit, three bank files
  var st=function(name, s, e, beg, end, rows){ return { name:name, _ledgerKey:derivedKey({})+':0', _ledger:{ cls:'statement', status:'verified', fileName:name, account:'****9012', period:{ start:s, end:e }, summary:{ beginning:beg, ending:end, sections:{} }, rows:rows, daily:{}, checks:[], provenance:null } }; };
  var un={ name:'nov.csv', _ledgerKey:derivedKey({})+':0', _ledger:{ cls:'printout', status:'verified', fileName:'nov.csv', rows:[Object.assign(R('2026-11-03', -50000, 'EXAMPLE FUNDING ACH DEBIT'), { balance:150000 }), Object.assign(R('2026-11-04', 10000, 'DEPOSIT'), { balance:160000 })], daily:{}, checks:[], provenance:null } };
  var UN=lgDealPacketExport([st('oct.pdf', '2026-10-01', '2026-10-31', 100000, 200000, [R('2026-10-05', 100000, 'DEPOSIT')]), st('nov.pdf', '2026-11-01', '2026-11-30', 200000, 150000, [R('2026-11-03', -50000, 'EXAMPLE FUNDING ACH DEBIT')]), un,
    mca('Example Funding LLC', '$500.00'), doc('void.pdf', 'voided check', [P(['First Example Bank', 'VOID', '⑆011000015⑆ 123456789012⑈ 1001'])])], { redact:false }).crossDocChecks;
  var det=function(re){ return UN.filter(function(c){ return re.test(c.check); })[0].detail; };
  eq('unnumbered printout linked by balance chain: its overlapping debit counts once and it is one of the bank files',
    [/^1 debit /.test(det(/^MCA/)), det(/^voided check account/)], [true, 'its account last four match 3 of 3 bank files']);
})();
