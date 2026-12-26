# LibreBudget

Free, open-source **envelope budgeting** in a single HTML file. No account, no
server, no install, no tracking — your money data never leaves your device.

LibreBudget exists because the free budgeting app space collapsed: Intuit shut
Mint down in March 2024, and the main replacement for the envelope method,
YNAB, costs $109/year. LibreBudget implements the same core methodology —
zero-based envelope budgeting — as a fully offline, dependency-free web app
you can keep forever.

![Reports view, light theme](docs/screenshots/reports-light.png)

## Quick start

**Option A — use it directly:** open `index.html` in any modern browser
(double-click it, or drag it into a browser window). That's it. The file is
self-contained: no server, no internet connection needed, ever.

**Option B — build from source:**

```sh
node build.js        # assembles src/ into a fresh self-contained index.html
```

Requires Node.js 18+ (only for building and running tests — the app itself
needs nothing but a browser).

## What it does

- **Envelope budgeting** — assign every unit of income to categories each
  month; see exactly what is left to assign and what each envelope holds.
- **Accounts and transfers** — track checking/cash accounts, move money
  between them without touching the budget.
- **Transactions** — add, edit, delete, clear, and filter them (search by
  payee, memo, category, or account; filter by period).
- **Reports** — six-month income-vs-expenses chart and per-category spending
  breakdown, drawn with plain SVG (no chart library).
- **CSV import/export** — import bank-export CSVs with automatic column
  detection and a preview step; export everything back out.
- **JSON backups** — one-click export/import of your full data.
- **Three themes** — light, dark, and true OLED black; follows your system
  setting until you choose.
- **Offline & private** — zero network requests, verifiable in the source;
  data lives in your browser's localStorage under `librebudget.data.v1`.

## The budget math (the honest part)

All amounts are integer cents internally — no floating-point money. The
envelope rules, implemented in `src/logic.js` and pinned by unit tests:

- **R1 — Category balances:** `available(m) = max(available(m−1), 0) +
  budgeted(m) + activity(m)`. Leftover money rolls forward.
- **R2 — Overspending:** negative balances do **not** roll into the next
  month's envelope. The total overspent amount of month *m−1* is deducted
  from month *m*'s Ready to Assign.
- **R3 — Ready to Assign:** `max(readyToAssign(m−1), 0) + income(m) +
  overspentCarry(m) − budgeted(m)`. Over-assignment stays visible in its own
  month and does not cascade.

## CSV import format

The importer detects common bank-export headers automatically:

| Needed  | Recognized column names                                        |
| ------- | -------------------------------------------------------------- |
| Date    | `Date`, `Posting Date`, `Transaction Date`, `Value Date`, …    |
| Payee   | `Payee`, `Description`, `Merchant`, `Details`, `Name`, …       |
| Amount  | `Amount` (negative = outflow), or `Debit` + `Credit` / `Outflow` + `Inflow` |
| Optional| `Account`, `Category`, `Memo`/`Note`                           |

Dates accept `YYYY-MM-DD`, `M/D/YYYY`, `D.M.YYYY`, `YYYY/MM/DD`. Missing
accounts are created from the Account column; unknown category names go into
an "Imported" group (shown in the preview before anything is committed).

## Privacy & security

- No accounts, no cookies, no telemetry, no network requests of any kind —
  `grep` the source for `fetch`, `XMLHttpRequest`, or `WebSocket` and you will
  find nothing.
- Exported CSVs get spreadsheet formula-injection guards.
- All rendered user input is HTML-escaped; there is no `eval`, no
  `innerHTML` of unescaped data, and no third-party code at all.
- Your data is only as durable as your browser storage: **export a JSON
  backup regularly.** Clearing site data wipes the budget.

## Development

```
src/logic.js        pure domain logic (months, money, envelope math, CSV) — no DOM
src/app.js          infrastructure: state, persistence, theme, modal/toast system
src/views.js        shell + Budget + Accounts views
src/transactions.js Transactions view
src/reports.js      Reports + Settings views, import/export flows
src/styles.css      design system (tokens, three themes, responsive rules)
build.js            inlines everything into a single index.html
tests/              Node built-in test runner (node:test), zero dependencies
```

```sh
npm test            # 30 unit/integration tests over the domain logic
npm run build       # rebuild index.html (runs integrity checks)
```

Continuous Integration runs the tests and the build on Node 20 and 24 via
GitHub Actions (`.github/workflows/ci.yml`).

## Known limitations (by design, not by accident)

- Data is per-browser/per-device; sync would require a server, which is out
  of scope by definition. Use JSON export/import to move between devices.
- No recurring transactions, goals, credit/debt accounts, or multi-currency
  support yet — the roadmap stays short on purpose.
- English UI only; currency is a display symbol, not an FX model.

## Screenshots

|                                        |                                        |
| -------------------------------------- | -------------------------------------- |
| ![Dark theme](docs/screenshots/reports-dark.png) | ![Mobile, 375px](docs/screenshots/reports-mobile.png) |

## License

MIT — see [LICENSE](LICENSE). LibreBudget has **zero third-party
dependencies**; all code and icons are original (see [NOTICE.md](NOTICE.md)).
