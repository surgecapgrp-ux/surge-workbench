---
name: verify
description: How to run Surge Workbench locally and take the synthetic statements through to a finished report, to confirm a change works beyond scripts/check.sh. Use before saying a parser, engine, Desk or UI change is done.
---

# Verify Surge Workbench

## Run it

```sh
cd workbench
python3 -m http.server 4180 --bind 127.0.0.1
```

Open http://127.0.0.1:4180/. There's no build step. The first underwriting run downloads Pyodide 0.27.2 from the CDN, which takes a while.

## Use it

1. In exparsed, load the four files from `workbench/test-samples/`.
2. Select **Underwrite**, then **Run**. The synthetic example needs no provider key.
3. Find the question for **Deposit Shared Branch**, select `REV_DEPOSIT`, then **Apply answers**.
4. Select **Send report to Desk**, check the files in the preview and confirm the import.
5. Open **Underwriting report**. Expect $6,362.40 gross credits, $2,850.00 excluded credits and $3,512.40 true revenue, a month that doesn't qualify for capacity, and ten tables (Table 4b follows Table 4).
6. Expand **Transaction classifications and source references** and confirm that a row links back to its original.

For the automated version, run `npm ci && npx playwright install chromium && npm run e2e` in `workbench/` (see `docs/TESTING.md` for the Pyodide cache).

## Gotchas

- An edited Python module or inline script changes its hash. The page then refuses to load it until you update the SHA-256 in `workbench/exparsed/index.html`. The unit tests print the expected value.
- Use only the synthetic samples. Treat the repo and its Preview deployments as public.
