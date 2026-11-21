# Surge Workbench

Start in `workbench/` to use the combined statement parser and Review Desk. The active report uses engine `4.1-workbench` and policy `Workbench guide revision 1`. The two standalone applications have their own source and tests.

## Run locally

From the repository root, run the following command. Open `http://127.0.0.1:4180/` in a browser. Stop the server with Ctrl+C.

```sh
cd workbench
python3 -m http.server 4180 --bind 127.0.0.1
```

The application needs no build step. Some features download browser libraries from a CDN. The first underwriting run loads Pyodide 0.27.2. Optional Mac OCR uses Apple Vision and the Xcode Command Line Tools. From the repository root, run `python3 exparsed/mac_ocr_server.py` in another terminal for OCR.

## Try one review

1. Load the four files from `workbench/test-samples/` in exparsed.
2. Select **Underwrite**, then **Run**. You can use the synthetic example without a provider key.
3. Find the question for **Deposit Shared Branch**. Select `REV_DEPOSIT`, then **Apply answers**.
4. Select **Send report to Desk**. Check the files in the preview and confirm the import.
5. Open **Underwriting report**. Expand **Transaction classifications and source references** to inspect an original row.
6. Export the JSON or HTML report. Use the Desk backup to retain the original evidence files.

The browser regression checks $6,362.40 gross credits, $2,850.00 excluded credits, and $3,512.40 true revenue for this example. The month does not qualify for capacity. The report contains ten tables because Table 4b follows Table 4.

**Send to Desk** sends a raw ledger for manual review. **Send report to Desk** sends the completed engine report. The Desk also supports a separate canonical V2.7 report format.

## Source map

| Directory | Purpose |
| --- | --- |
| `workbench/` | Current combined application, tests, and synthetic input files |
| `exparsed/` | Standalone parser, Mac OCR helper, standalone Python engine, schemas, model prompt, and tests |
| `review-desk/` | Standalone Desk, data and report contracts, sample report, and tests |
| `docs/underwriting-guide.md` | Supplied requirements for the workbench policy |
| `docs/TESTING.md` | Installation, test commands, dependency versions, and verification limits |
| `HANDOFF.md` | Engineering decisions, source ownership, and next steps |
| [DESIGN.md](DESIGN.md) | Design rules for the combined application |
| [PRODUCT.md](PRODUCT.md) | Product scope and user workflows |

To start the standalone Desk, serve `review-desk/dist/`. To start standalone exparsed, serve `exparsed/` and open `/exparsed.html`.

## Data handling

The workbench stores reviews and handoff packages in browser storage for the local server address. A browser profile with that storage can access the records. Exparsed can send questions, source text, or images to the configured provider when an operator uses AI or remote OCR. Use the synthetic files for development. Keep merchant originals, review backups, API keys, and report exports outside the repository.

## Contribute a change

Start a branch from `main`. Keep each change specific to one task.
Use the source map to choose the application to edit.
The standalone tools and the combined application have separate source files.
The `review-desk/dist/` directory contains the standalone application that the browser loads.

Run the tests for each application you change. Include the test results in the pull request.
For setup and test commands, see the [test guide](docs/TESTING.md).
Use synthetic data for examples, tests, screenshots, and pull requests.

For an edit to the report engine or a pinned browser dependency, follow the [engineering handoff](HANDOFF.md).
Keep the PDF.js license with each copy of the library.
