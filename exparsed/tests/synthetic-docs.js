// Synthetic deal documents (no real data): an application, a voided check, an ID, an MCA contract, an AR aging and
// monthly credit-union statements, as text-layer PDFs. Used by tests/browser/packet-e2e.js and tests/batch/node.test.js.
// A PDF with Helvetica text cells [text, x, y] per page (as in workbench/tests/parse-ledger.test.mjs); textPdf: one page.
const pagesPdf = (pages, size = 10) => { const esc = (t) => t.replace(/[\\()]/g, "\\$&"), n = pages.length;
  const bodies = pages.map((cells) => cells.map(([t, x, y]) => `BT /F1 ${size} Tf ${x.toFixed(2)} ${y} Td (${esc(t)}) Tj ET`).join("\n"));
  const o = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ")}]/Count ${n}>>`];
  bodies.forEach((body, i) => o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 ${3 + 2 * n} 0 R>>>>/Contents ${4 + 2 * i} 0 R>>`, `<</Length ${body.length}>>\nstream\n${body}\nendstream`));
  o.push("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  let s = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; });
  const x = s.length; s += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + at.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("");
  return s + `trailer\n<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`; };
const textPdf = (cells, size = 10) => pagesPdf([cells], size);
const APP = [["BUSINESS FUNDING APPLICATION", 200, 760], ["Business Legal Name:", 40, 730], ["Acme Widgets LLC", 220, 730], ["Federal Tax ID / EIN #", 40, 710], ["12-3456789", 220, 710],
  ["Business Start Date", 40, 690], ["03/15/2018", 220, 690], ["Requested Amount", 40, 670], ["$50,000", 220, 670], ["Applicant Information", 40, 640],
  ["Owner Name", 40, 620], ["Pat Example", 220, 620], ["Ownership %", 40, 600], ["100", 220, 600], ["Social Security Number", 40, 580], ["123-45-6789", 220, 580],
  ["Date of Birth", 40, 560], ["01/02/1980", 220, 560], ["Monthly Revenue", 40, 540], ["$80,000.00", 220, 540], ["Signature", 40, 520], ["Date", 300, 520]];
const CHECK = [["Acme Widgets LLC", 40, 740], ["First Example Bank", 40, 720], ["VOID", 260, 680], ["1001", 500, 740], [':011000015: 123456789012" 1001', 60, 620]];
const ID = [["CALIFORNIA", 40, 740], ["DRIVER LICENSE", 200, 740], ["DL D1234567", 40, 720], ["EXP 01/02/2030", 40, 700], ["LN EXAMPLE", 40, 680], ["FN PAT", 40, 660], ["DOB 01/02/1980", 40, 640]];
const MCA = [["PURCHASE AND SALE OF FUTURE RECEIPTS AGREEMENT", 100, 760], ["Funder Name: Example Funding LLC", 40, 740], ["Dated: 11/20/2026", 40, 720],
  ["Purchase Price:", 40, 700], ["The amount being paid to Seller", 160, 690], ["$50,000.00", 460, 690], ["Purchased Amount:", 40, 670], ["$67,500.00", 460, 660],
  ["Bank Name", 40, 620], ["Routing", 200, 620], ["Account", 360, 620], ["First Example Bank", 40, 605], ["011000015", 200, 605], ["123456789012", 360, 605]];
const AR = [["A/R Aging Summary", 200, 760], ["As of November 30, 2026", 200, 745], ["Current", 200, 720], ["1 - 30", 260, 720], ["31 - 60", 320, 720], ["61 - 90", 380, 720], ["91 and over", 440, 720], ["Total", 520, 720],
  ["Alpha Co", 40, 700], ["1,000.00", 200, 700], ["1,000.00", 520, 700], ["Beta Inc", 40, 685], ["250.00", 320, 685], ["250.00", 520, 685], ["TOTAL", 40, 670], ["1,000.00", 200, 670], ["250.00", 320, 670], ["1,250.00", 520, 670]];
// One month of a synthetic credit-union statement (the cu-combined layout of tests/samples/make-sample-pdfs.py):
// a printed period, beginning and ending balances, weekday card deposits and a few debits. Three of them give the
// engine three reconciled months, its revenue basis. Returns the PDF and the closing balance (integer cents).
const HW = (c) => ("0123456789$".includes(c) ? 556 : ",.".includes(c) ? 278 : c === "-" ? 333 : c === " " ? 278 : 600);
const money = (c) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
// opts.member: the account line (null: none, an unnumbered statement); opts.bump: cents added to the first deposit.
function statementPdf(y, m, open, { member = "Member Number 0000123456", bump = 0 } = {}) {
  const mm = String(m).padStart(2, "0"), last = new Date(y, m, 0).getDate(), W = 400, Dp = 480, B = 560, rows = [];
  let bal = open;
  rows.push([[50, "Lakeside Example Credit Union"]], [[50, `Statement Period: ${mm}/01/${y} - ${mm}/${last}/${y}`]], member ? [[50, member]] : [], [],
    [[50, "Share Draft Checking"]], [[50, "Date"], [110, "Description"], [W, "Withdrawals", "r"], [Dp, "Deposits", "r"], [B, "Balance", "r"]],
    [[50, `${mm}/01/${y}`], [110, "Beginning Balance"], [B, money(bal), "r"]]);
  for (let d = 1; d <= last; d++) {
    const dt = `${mm}/${String(d).padStart(2, "0")}/${y}`, wd = new Date(y, m - 1, d).getDay();
    if (wd > 0 && wd < 6) { const c = 320000 + bump; bump = 0; bal += c; rows.push([[50, dt], [110, "ACH Credit Example Payments Settlement"], [Dp, money(c), "r"], [B, money(bal), "r"]]); }
    if (d % 7 === 3) { bal -= 180000; rows.push([[50, dt], [110, "ACH Debit Example Supply Co ap@example.com"], [W, money(180000), "r"], [B, money(bal), "r"]]); }
  }
  rows.push([[50, `${mm}/${last}/${y}`], [110, "Ending Balance"], [B, money(bal), "r"]]);
  const cells = layout(rows);
  return { pdf: textPdf(cells, 9), close: bal, cells };
}
// rows of [x, text, "r" (right-aligned at x)] -> 9-point cells, one row per 13 points down the page
const layout = (rows) => rows.flatMap((r, i) => r.map(([x, t, al]) => [t, al === "r" ? x - [...t].reduce((w, c) => w + HW(c), 0) * 9 / 1000 : x, 760 - i * 13]));

// A Glacier-family statement (the layout of tests/edge.js E-WHEAT): "Credit Transactions" under a page-1 "Service Charge
// Breakdown", "Debit Transactions" with electronic checks, "SUMMARY BY CHECK NUMBER", "Daily Balance", then check images.
// opts.broken: the printed ending balance $1.00 off (reads, breaks); opts.boilerplate: a balancing worksheet, a privacy notice
// and a blank page; opts.datedNotice: a dated amount on the privacy notice page.
function wheatlandPdf({ broken = false, boilerplate = true, datedNotice = false } = {}) {
  const hd = [[36, "Date"], [63, "Description"], [576, "Amount", "r"]], row = (d, t, a) => [[36, d], [63, t], [576, a, "r"]];
  const ck = (d, n, a, x) => [[x, d], ...(n ? [[x + 98, n]] : []), [x + 252, a, "r"]];
  const p1 = [[[90, "Example Harbor Supply LLC"]], [], [[36, "Statement Dates 10/01/26 to 10/31/26 (31 Days)"]], [[36, "Primary Account - 0099"]],
    [[50, "Beginning Balance"], [289, "$1,000.00", "r"], [320, "Minimum Balance"], [559, "$900.00", "r"]],
    [[50, "Deposits/Credits (2)"], [289, "$3,000.00", "r"], [320, "Average Balance"], [559, "$2,500.00", "r"]],
    [[49, "Checks/Debits (8)"], [289, "$1,425.00", "r"]], [[49, "Service Charge"], [289, "$12.00", "r"]], [[49, "Interest Paid"], [289, "$0.00", "r"]],
    [[49, "Ending Balance"], [289, broken ? "$2,564.00" : "$2,563.00", "r"]], [],
    [[36, "Service Charge Breakdown"]], hd, row("10/31", "Monthly Maintenance Fee $12", "$12.00"),
    [[63, "Credit Transactions"]], hd, row("10/05", "Deposit Example Customer", "$2,000.00"), row("10/12", "Mobile Deposit Example", "$1,000.00")];
  const p3 = [[[63, "Debit Transactions"]], hd, row("10/06", "ACH Debit Example Supply Co", "-$500.00"),
    [[36, "10/08"], [63, "CHECK"], [117, "2002001 Example Payee One"], [576, "-$250.00", "r"]], [[36, "10/15"], [63, "CHECK"], [117, "2002002 Example Payee Two"], [576, "-$100.00", "r"]],
    row("10/31", "Service Charge", "-$12.00"), [],
    [[36, "SUMMARY BY CHECK NUMBER"]], [[36, "Date"], [119, "Check No"], [288, "Amount", "r"], [324, "Date"], [407, "Check No"], [576, "Amount", "r"]],
    [...ck("10/08", "2002001", "$250.00", 36), ...ck("10/15", "2002002", "$100.00", 324)], [...ck("10/15", "2002002", "$100.00", 36), ...ck("10/20", "1001", "$300.00", 324)],
    [...ck("10/25", "", "$40.00", 36), ...ck("10/22", "2002003", "$75.00", 324)], ck("10/27", "1002", "$60.00", 36), [],
    [[36, "Daily Balance"]], [[36, "Date"], [192, "Amount", "r"], [228, "Date"], [384, "Amount", "r"], [420, "Date"], [576, "Amount", "r"]],
    ...[[["10/05", "$3,000.00"], ["10/06", "$2,500.00"], ["10/08", "$2,250.00"]], [["10/12", "$3,250.00"], ["10/15", "$3,050.00"], ["10/20", "$2,750.00"]],
      [["10/22", "$2,675.00"], ["10/25", "$2,635.00"], ["10/27", "$2,575.00"]], [["10/31", "$2,563.00"]]].map((r) => r.flatMap(([d, a], j) => [[36 + 192 * j, d], [192 + 192 * j, a, "r"]]))];
  const ih = [[81, "Date"], [148, "Check No"], [250, "Amount", "r"], [346, "Date"], [412, "Check No"], [515, "Amount", "r"]];
  const p4 = [ih, [[81, "10/05/26"], [250, "$2,000.00", "r"], [346, "10/20/26"], [412, "1001"], [515, "$300.00", "r"]], [], [], [], [], [], [], [], [], [], [],
    ih, [[81, "10/12/26"], [250, "$1,000.00", "r"], [346, "10/27/26"], [412, "1002"], [515, "$60.00", "r"]]];
  const work = [[[36, "How to Balance Your Account"]], [[36, "1. Compare the deposits and checks in your register with this statement."]],
    [[36, "Check No."], [150, "Amount"], [300, "Check No."], [414, "Amount"]], [[36, "Total outstanding"]]];
  const privacy = [[[36, "FACTS"], [100, "WHAT DOES EXAMPLE BANK DO WITH YOUR"]], [[100, "PERSONAL INFORMATION?"]],
    [[36, "Why?"], [100, "Financial companies choose how they share your personal information."]], ...(datedNotice ? [[[36, "10/30/26"], [100, "Notice Example Fee"], [400, "$5.00", "r"]]] : [])];
  const pages = boilerplate ? [p1, work, p3, p4, privacy, [[[200, "PAGE INTENTIONALLY LEFT BLANK"]]]] : [p1, p3, p4];
  return pagesPdf(pages.map(layout), 9);
}

// The 8-file deal of packet-e2e: [name, PDF text] in upload order.
function deal() {
  const sep = statementPdf(2026, 9, 500000), oct = statementPdf(2026, 10, sep.close), nov = statementPdf(2026, 11, oct.close);
  return [["application.pdf", textPdf(APP)], ["voided-check.pdf", textPdf(CHECK)], ["license.pdf", textPdf(ID)], ["contract.pdf", textPdf(MCA)],
    ["ar-aging.pdf", textPdf(AR)], ["statement-2026-09.pdf", sep.pdf], ["statement-2026-10.pdf", oct.pdf], ["statement-2026-11.pdf", nov.pdf]];
}
module.exports = { pagesPdf, textPdf, APP, CHECK, ID, MCA, AR, statementPdf, wheatlandPdf, deal };
