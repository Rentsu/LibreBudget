# Changelog

All notable changes to LibreBudget are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning follows [SemVer](https://semver.org/).

## [1.0.0] — 2026-12-24

First release.

### Added

- Envelope budgeting with monthly rollover and overspend-carry semantics
  (documented in README, pinned by unit tests).
- On-budget accounts with balances and cleared balances; transfers that do
  not affect the budget.
- Transactions: add/edit/delete via a dialog, clear toggle, search and
  filters (text, account, category, period).
- Category groups and categories, with rename and guarded deletion
  (categories with transactions cannot be deleted silently).
- "Ready to Assign" computation with per-month navigation.
- Copy-last-month quick budgeting.
- Reports: six-month income-vs-expenses SVG chart with a data table, and a
  per-category spending breakdown.
- CSV import with automatic header mapping, preview modal, and per-row error
  reporting; CSV export (round-trip tested).
- JSON backup export/import with schema validation.
- Light, dark, and OLED-black themes.
- Responsive layout with a bottom navigation bar on small screens; keyboard
  shortcuts (`n` = new transaction, `Esc` = close dialog); accessibility
  features (skip link, focus trap in dialogs, ARIA landmarks and labels,
  reduced-motion support).
- Single self-contained build (`node build.js` → `index.html`, ~115 KB).
- 30 automated tests via the Node built-in test runner; GitHub Actions CI.
