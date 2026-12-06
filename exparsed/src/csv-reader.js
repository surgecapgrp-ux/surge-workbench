function extractCsv(file, rec, forcedDelim){
  return file.arrayBuffer().then(function(buf){
    var text=decodeText(buf);
    var delim=forcedDelim||detectDelim(text);
    var rows=parseCsvText(text, delim);
    rec.markdown=tableToMarkdown(rows);
    rec.rowCount=rows.length;
    rec.delim=delim;
    // a bank CSV download is a transaction list: it becomes a ledger like a JSON export
    rec.parsedLedger=lgFromTableRows(rows, 'csv-transactions');
  });
}
