// Writes chase-export.xlsx: the same synthetic rows as chase-export.csv, as an Excel workbook, so the
// browser check covers the spreadsheet reader. Run: node tests/samples/make-sample-xlsx.js <path to xlsx.full.min.js>
const fs = require("fs"), path = require("path"), XLSX = require(path.resolve(process.argv[2]));
XLSX.set_fs(fs);
const csv = fs.readFileSync(path.join(__dirname, "chase-export.csv"), "utf8");
const wb = XLSX.read(csv, { type: "string", raw: true });
XLSX.writeFile(wb, path.join(__dirname, "chase-export.xlsx"), { compression: true });
console.log("wrote chase-export.xlsx with SheetJS", XLSX.version);
