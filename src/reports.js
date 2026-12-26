/*
 * LibreBudget — Reports and Settings views, plus JSON/CSV import & export.
 */
'use strict';

(function () {
  const { App, esc, fmt, icon, on, save, toast, render } = UI;

  // =============================================================== Reports

  function compactMoney(cents) {
    const d = Math.abs(cents) / 100;
    const sign = cents < 0 ? '-' : '';
    const sym = App.model.settings.currencySymbol || '';
    if (d >= 1000000) return sign + sym + (d / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (d >= 1000) return sign + sym + (d / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return sign + sym + d.toFixed(0);
  }

  function niceCeil(v) {
    const pow = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / pow;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * pow;
  }

  function sixMonths() {
    const out = [];
    for (let i = 5; i >= 0; i--) out.push(LB.shiftMonth(App.ui.month, -i));
    return out;
  }

  function monthIncomeExpenses(mk) {
    const calc = LB.computeMonth(App.model, mk);
    let expenses = 0;
    for (const g of calc.groups) if (!g.isIncome) expenses += -g.totalActivity;
    return { month: mk, income: calc.income, expenses, unassigned: calc.unassigned };
  }

  function incomeExpenseChart(data) {
    const W = 720, H = 280, padL = 64, padR = 12, padT = 16, padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expenses)));
    const top = niceCeil(max);
    const groupW = innerW / data.length;
    const barW = Math.min(46, groupW / 2 - 10);
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Income and expenses for the last six months" class="chart">'
      + '<title>Income versus expenses, last six months</title>';

    for (let i = 0; i <= 4; i++) {
      const v = (top / 4) * i;
      const y = padT + innerH - (v / top) * innerH;
      svg += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" class="gridline"/>'
        + '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" class="axis-label">' + compactMoney(v) + '</text>';
    }
    data.forEach((d, i) => {
      const cx = padL + groupW * i + groupW / 2;
      const bars = [
        { v: d.income, cls: 'bar-income', dx: -barW - 4 },
        { v: d.expenses, cls: 'bar-expense', dx: 4 },
      ];
      for (const b of bars) {
        if (b.v <= 0) continue;
        const h = Math.max(2, (b.v / top) * innerH);
        svg += '<rect x="' + (cx + b.dx) + '" y="' + (padT + innerH - h) + '" width="' + barW + '" height="' + h + '" rx="3" class="' + b.cls + '"/>';
      }
      svg += '<text x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle" class="axis-label">'
        + LB.MONTH_NAMES[Number(d.month.slice(5, 7)) - 1].slice(0, 3) + '</text>';
    });
    svg += '</svg>';
    return svg;
  }

  function renderReports(main) {
    const months = sixMonths();
    const data = months.map(monthIncomeExpenses);

    let h = '<div class="view-head"><h1>Reports</h1>'
      + '<div class="field"><label class="sr-only" for="report-month">Month</label>'
      + '<input id="report-month" type="month" value="' + esc(App.ui.month) + '"></div></div>';

    h += '<section class="report-block"><h2>Income vs expenses — last 6 months</h2>'
      + incomeExpenseChart(data)
      + '<div class="legend"><span><i class="swatch swatch-income"></i>Income</span>'
      + '<span><i class="swatch swatch-expense"></i>Expenses (net)</span></div>'
      + '<div class="table-wrap" tabindex="0" role="region" aria-label="Monthly totals"><table class="report-table"><thead><tr>'
      + '<th scope="col">Month</th><th scope="col" class="num">Income</th><th scope="col" class="num">Expenses</th><th scope="col" class="num">Net</th>'
      + '</tr></thead><tbody>';
    for (const d of data.slice().reverse()) {
      const net = d.income - d.expenses;
      h += '<tr><td>' + LB.monthLabel(d.month) + '</td>'
        + '<td class="num inflow">' + fmt(d.income) + '</td>'
        + '<td class="num">' + fmt(d.expenses) + '</td>'
        + '<td class="num' + (net < 0 ? ' neg' : '') + '">' + fmt(net) + '</td></tr>';
    }
    h += '</tbody></table></div></section>';

    // spending breakdown for the selected month
    const calc = LB.computeMonth(App.model, App.ui.month);
    const rows = [];
    for (const g of calc.groups) {
      if (g.isIncome) continue;
      for (const c of g.categories) {
        const spent = -c.activity; // net outflow, positive when money left
        if (spent > 0) rows.push({ name: c.name, group: g.name, spent, available: c.available });
      }
    }
    rows.sort((a, b) => b.spent - a.spent);
    const top = rows.slice(0, 10);
    const restSum = rows.slice(10).reduce((s, r) => s + r.spent, 0);
    const maxV = Math.max(1, ...rows.map((r) => r.spent));

    h += '<section class="report-block"><h2>Spending by category — ' + LB.monthLabel(App.ui.month) + '</h2>';
    if (!top.length) {
      h += '<p class="muted">No spending recorded in ' + LB.monthLabel(App.ui.month) + '.</p>';
    } else {
      h += '<div class="hbars">';
      for (const r of top) {
        const pct = Math.round((r.spent / maxV) * 100);
        h += '<div class="hbar-row"><span class="hbar-label">' + esc(r.name) + '</span>'
          + '<span class="hbar-track"><span class="hbar" style="width:' + pct + '%"></span></span>'
          + '<span class="hbar-value">' + fmt(r.spent) + '</span></div>';
      }
      if (restSum > 0) {
        const pct = Math.round((restSum / maxV) * 100);
        h += '<div class="hbar-row"><span class="hbar-label">' + (rows.length - 10) + ' more categories</span>'
          + '<span class="hbar-track"><span class="hbar hbar-other" style="width:' + pct + '%"></span></span>'
          + '<span class="hbar-value">' + fmt(restSum) + '</span></div>';
      }
      h += '</div>';
    }
    h += '</section>';

    main.innerHTML = h;
    on(main, '#report-month', 'change', (e, input) => {
      const mk = LB.monthKeyOf(input.value);
      if (mk) { App.ui.month = mk; render(); }
    });
  }

  // =============================================================== Settings

  function renderSettings(main) {
    const m = App.model;
    const t = m.settings.theme || '';
    let h = '<div class="view-head"><h1>Settings</h1></div>';

    h += '<section class="settings-section"><h2>Appearance</h2>'
      + '<fieldset class="theme-picker"><legend class="sr-only">Theme</legend>'
      + ['', 'light', 'dark', 'oled'].map((name) =>
          '<label class="theme-option"><input type="radio" name="theme" value="' + name + '"' + (t === name ? ' checked' : '') + '>'
          + '<span>' + (!name ? 'System' : name === 'oled' ? 'OLED black' : name.charAt(0).toUpperCase() + name.slice(1)) + '</span></label>').join('')
      + '</fieldset></section>';

    h += '<section class="settings-section"><h2>Currency</h2><div class="field inline-field">'
      + '<label for="currency-symbol">Symbol</label>'
      + '<input id="currency-symbol" maxlength="4" size="4" value="' + esc(m.settings.currencySymbol || '') + '">'
      + '<span class="field-hint">Shown before amounts, e.g. <strong>' + fmt(123456) + '</strong></span></div></section>';

    h += '<section class="settings-section"><h2>Data</h2>'
      + '<p class="muted">Everything lives in this browser only — nothing is ever sent anywhere. Export a JSON backup regularly; it is your only copy.</p>'
      + '<div class="settings-actions">'
      + '<button type="button" class="btn" id="export-json">' + icon('down', '') + 'Export backup (JSON)</button>'
      + '<button type="button" class="btn" id="import-json-btn">' + icon('up', '') + 'Import backup (JSON)</button>'
      + '<button type="button" class="btn" id="export-csv">' + icon('down', '') + 'Export transactions (CSV)</button>'
      + '<button type="button" class="btn" id="import-csv-btn">' + icon('up', '') + 'Import transactions (CSV)</button>'
      + '<button type="button" class="btn" id="load-sample">Load sample data</button>'
      + '<button type="button" class="btn btn-danger" id="erase-all">' + icon('trash', '') + 'Erase all data</button>'
      + '</div>'
      + '<input type="file" id="import-json-file" accept=".json,application/json" hidden>'
      + '<input type="file" id="import-csv-file" accept=".csv,text/csv" hidden>'
      + '</section>';

    h += '<section class="settings-section"><h2>About</h2>'
      + '<p>LibreBudget ' + esc(LB.SCHEMA_VERSION >= 1 ? '1.0.0' : '') + ' — free and open-source envelope budgeting, MIT licensed. '
      + 'Works fully offline from a single file: no account, no server, no network requests. '
      + 'Data is stored in this browser’s localStorage under the key <code>' + esc(LB.STORAGE_KEY) + '</code>.</p>'
      + '</section>';

    main.innerHTML = h;
    wireSettings(main);
  }

  function stamp() {
    return LB.todayISO();
  }

  function wireSettings(main) {
    on(main, 'input[name="theme"]', 'change', (e, radio) => {
      UI.applyTheme(radio.value);
      save();
      render();
    });

    main.querySelector('#currency-symbol').addEventListener('change', (e) => {
      App.model.settings.currencySymbol = e.target.value.slice(0, 4);
      save();
      render();
    });

    on(main, '#export-json', 'click', () => {
      UI.download('librebudget-backup-' + stamp() + '.json', LB.serializeModel(App.model), 'application/json');
    });
    on(main, '#export-csv', 'click', () => {
      UI.download('librebudget-transactions-' + stamp() + '.csv', LB.transactionsToCsv(App.model), 'text/csv');
    });

    const jsonFile = main.querySelector('#import-json-file');
    const csvFile = main.querySelector('#import-csv-file');
    on(main, '#import-json-btn', 'click', () => jsonFile.click());
    on(main, '#import-csv-btn', 'click', () => csvFile.click());
    jsonFile.addEventListener('change', () => { if (jsonFile.files[0]) importJsonFile(jsonFile.files[0]); jsonFile.value = ''; });
    csvFile.addEventListener('change', () => { if (csvFile.files[0]) importCsvFile(csvFile.files[0]); csvFile.value = ''; });

    on(main, '#load-sample', 'click', () => {
      UI.confirmDialog({
        title: 'Load sample data',
        message: 'Replace everything with three months of demo data? Export a backup first if you need the current data.',
        confirmLabel: 'Load sample data',
        danger: false,
      }).then((ok) => {
        if (!ok) return;
        const theme = App.model.settings.theme;
        App.model = LB.sampleModel(LB.todayISO());
        App.model.settings.theme = theme;
        save();
        App.ui.month = LB.monthKeyOf(LB.todayISO());
        render();
        toast('Sample data loaded');
      });
    });

    on(main, '#erase-all', 'click', () => {
      UI.confirmDialog({
        title: 'Erase all data',
        message: 'Delete every account, category and transaction in this browser? This cannot be undone.',
        confirmLabel: 'Erase everything',
      }).then((ok) => {
        if (!ok) return;
        const theme = App.model.settings.theme;
        App.model = LB.emptyModel();
        App.model.settings.theme = theme;
        save();
        render();
        toast('All data erased');
      });
    });
  }

  // ----------------------------------------------------------- JSON import

  function importJsonFile(file) {
    file.text().then((text) => {
      const res = LB.parseModelJson(text);
      if (!res.ok) { toast(res.error, 'danger'); return; }
      const nm = res.model;
      UI.confirmDialog({
        title: 'Import backup',
        message: 'Replace the current data with <strong>' + nm.accounts.length + ' account(s)</strong>, '
          + '<strong>' + nm.transactions.length + ' transaction(s)</strong> and '
          + '<strong>' + Object.keys(nm.budgets).length + ' budgeted month(s)</strong> from “' + esc(file.name) + '”?',
        confirmLabel: 'Replace data',
        danger: false,
      }).then((ok) => {
        if (!ok) return;
        App.model = nm;
        save();
        UI.applyTheme(nm.settings.theme);
        render();
        toast('Backup imported');
      });
    }, () => toast('Could not read the file', 'danger'));
  }

  // ----------------------------------------------------------- CSV import

  function importCsvFile(file) {
    file.text().then((text) => {
      const parsed = LB.parseCsv(text);
      if (parsed.rows.length < 2) {
        toast('The file needs a header row and at least one data row', 'danger');
        return;
      }
      const mapping = LB.detectCsvMapping(parsed.rows[0]);
      if (!mapping) {
        UI.openModal({
          title: 'Unrecognized CSV columns',
          body: '<p>LibreBudget looks for columns like <code>Date</code>, <code>Payee</code>/<code>Description</code> and '
            + '<code>Amount</code> (or <code>Debit</code>/<code>Credit</code>), plus optional <code>Account</code>, <code>Category</code> and <code>Memo</code>.</p>'
            + '<p>Columns found: <strong>' + esc(parsed.rows[0].join(', ')) + '</strong></p>',
        });
        return;
      }
      openCsvPreview(parsed, mapping, file.name, parsed.errors);
    }, () => toast('Could not read the file', 'danger'));
  }

  function openCsvPreview(parsed, mapping, filename, parseWarnings) {
    const m = App.model;
    const defaultAccountId = m.accounts.length ? m.accounts[0].id : '';
    const fieldNames = { date: 'Date', payee: 'Payee', outflow: 'Outflow', inflow: 'Inflow', amount: 'Amount', memo: 'Memo', category: 'Category', account: 'Account' };
    const chips = Object.keys(mapping).map((k) => '<span class="tag">' + fieldNames[k] + ' → col ' + (mapping[k] + 1) + '</span>').join(' ');

    // preview on a clone so nothing commits until the user confirms
    const clone = JSON.parse(JSON.stringify(m));
    const preview = LB.rowsToTransactions(clone, parsed.rows.slice(1), mapping, { defaultAccountId });

    const errs = preview.errors;
    const errList = errs.slice(0, 15).map((e2) => '<li>Line ' + e2.line + ': ' + esc(e2.message) + '</li>').join('');
    const body = '<div class="csv-preview">'
      + '<p class="muted">' + esc(filename) + ' — ' + parsed.rows.length + ' rows (1 header + ' + (parsed.rows.length - 1) + ' data)</p>'
      + '<p class="chips">' + chips + '</p>'
      + (parseWarnings.length ? '<p class="form-error">' + esc(parseWarnings[0]) + '</p>' : '')
      + (m.accounts.length ? '<div class="field"><label for="csv-default-account">Account for rows without one</label>'
          + '<select id="csv-default-account">' + m.accounts.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>').join('') + '</select></div>'
        : '<p class="form-error">You have no accounts yet — rows with an Account column will create accounts automatically.</p>')
      + '<div class="import-stats">'
      + '<p><strong>' + preview.txns.length + '</strong> row(s) ready to import</p>'
      + (preview.newAccounts.length ? '<p>New accounts: <strong>' + esc(preview.newAccounts.join(', ')) + '</strong></p>' : '')
      + (preview.newCategories.length ? '<p>New categories (group “Imported”): <strong>' + esc(preview.newCategories.join(', ')) + '</strong></p>' : '')
      + (errs.length ? '<p class="form-error">' + errs.length + ' row(s) will be skipped:</p><ul class="error-list">' + errList + (errs.length > 15 ? '<li>… and ' + (errs.length - 15) + ' more</li>' : '') + '</ul>' : '')
      + '</div>'
      + '<div class="form-actions"><button type="button" class="btn" data-cancel>Cancel</button>'
      + '<button type="button" class="btn btn-primary" id="csv-confirm"' + (preview.txns.length ? '' : ' disabled') + '>Import ' + preview.txns.length + ' transactions</button></div>'
      + '</div>';

    UI.openModal({
      title: 'Import CSV',
      body,
      wide: true,
      onMount(sheet) {
        on(sheet, '[data-cancel]', 'click', () => UI.closeModal());
        on(sheet, '#csv-confirm', 'click', () => {
          const defAccount = sheet.querySelector('#csv-default-account');
          const opts = { defaultAccountId: defAccount ? defAccount.value : '' };
          // re-run on the real model: same deterministic result, now committed
          const applied = LB.rowsToTransactions(App.model, parsed.rows.slice(1), mapping, opts);
          let count = 0;
          for (const t of applied.txns) {
            const res = LB.upsertTransaction(App.model, t);
            if (res.ok) count += 1;
          }
          save();
          UI.closeModal();
          toast('Imported ' + count + ' transaction' + (count === 1 ? '' : 's') + (applied.errors.length ? ', skipped ' + applied.errors.length : ''));
          App.ui.month = LB.monthKeyOf(LB.todayISO());
          App.ui.view = 'transactions';
          render();
        });
      },
    });
  }

  Views.register('reports', renderReports);
  Views.register('settings', renderSettings);
})();
