# Changelog

All notable changes to LibreBudget are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning follows [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Delete a category from its edit dialog.
- "System" theme option, the default for new installs.
- "No matching transactions" state with a Clear filters button.

### Fixed

- New transactions no longer default to a transfer.
- Accessibility: unique form ids, focus kept across re-renders, clearer control
  names, higher contrast, larger touch targets.
- Phone and tablet layouts: no sideways page scroll, "Available" always visible.
- Invalid budget input and part-filled dialogs are no longer discarded.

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
