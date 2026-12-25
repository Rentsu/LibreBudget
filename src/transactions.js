/*
 * LibreBudget — Transactions view: list, filters, add/edit form.
 */
'use strict';

(function () {
  const { App, esc, fmt, icon, on, save, toast, render } = UI;
  const MAX_ROWS = 500;

  function filteredTxns() {
    const m = App.model;
    const f = App.ui.txFilters;
    const now = App.ui.month;
    let list = m.transactions.slice();
    if (f.period === 'this') list = list.filter((t) => LB.monthKeyOf(t.date) === now);
    else if (f.period === 'prev') list = list.filter((t) => LB.monthKeyOf(t.date) === LB.shiftMonth(now, -1));
    else if (f.period === '3m') {
      const start = LB.shiftMonth(now, -2);
      list = list.filter((t) => { const k = LB.monthKeyOf(t.date); return k >= start && k <= now; });
    }
    if (f.accountId) list = list.filter((t) => t.accountId === f.accountId || t.transferAccountId === f.accountId);
    if (f.categoryId === '__transfer__') list = list.filter((t) => !!t.transferAccountId);
    else if (f.categoryId) list = list.filter((t) => t.categoryId === f.categoryId);
    if (f.text) {
      const q = f.text.toLowerCase();
      list = list.filter((t) => {
        const cat = t.categoryId && LB.findCategory(m, t.categoryId) ? LB.findCategory(m, t.categoryId).cat.name.toLowerCase() : '';
        const acc = LB.findAccount(m, t.accountId);
        return t.payee.toLowerCase().includes(q)
          || t.memo.toLowerCase().includes(q)
          || cat.includes(q)
          || (acc && acc.name.toLowerCase().includes(q));
      });
    }
    list.sort((a, b) => (b.date < a.date ? -1 : b.date > a.date ? 1 : 0));
    return list;
  }

  function categoryOptions(selectedId, transferSelected, requireChoice) {
    const m = App.model;
    let h = requireChoice && !selectedId && !transferSelected
      ? '<option value="" disabled selected>Choose a category</option>' : '';
    h += '<option value="__transfer__"' + (transferSelected ? ' selected' : '') + '>' + (requireChoice ? '— Transfer between accounts —' : 'Transfers') + '</option>';
    for (const g of m.categoryGroups) {
      if (!g.categories.length) continue;
      h += '<optgroup label="' + esc(g.name) + '">';
      for (const c of g.categories) {
        h += '<option value="' + esc(c.id) + '"' + (c.id === selectedId && !transferSelected ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }
      h += '</optgroup>';
    }
    return h;
  }

  function accountOptions(selectedId, excludeId) {
    let h = '';
    for (const a of App.model.accounts) {
      if (excludeId && a.id === excludeId) continue;
      h += '<option value="' + esc(a.id) + '"' + (a.id === selectedId ? ' selected' : '') + '>' + esc(a.name) + '</option>';
    }
    return h;
  }

  function renderTransactions(main) {
    const m = App.model;
    const f = App.ui.txFilters;
    const list = filteredTxns();
    const shown = list.slice(0, MAX_ROWS);

    let h = '<div class="view-head"><h1>Transactions</h1>'
      + '<button type="button" class="btn btn-primary" id="add-tx">' + icon('plus', '') + 'Add transaction</button></div>';

    h += '<div class="tx-filters">'
      + '<div class="field grow"><label class="sr-only" for="f-text">Search transactions</label>'
      + '<input id="f-text" type="search" placeholder="Search payee, category, memo, account…" value="' + esc(f.text) + '"></div>'
      + '<div class="field"><label class="sr-only" for="f-account">Account</label><select id="f-account">'
      + '<option value="">All accounts</option>' + accountOptions(f.accountId) + '</select></div>'
      + '<div class="field"><label class="sr-only" for="f-category">Category</label><select id="f-category">'
      + '<option value="">All categories</option>' + categoryOptions(f.categoryId === '__transfer__' ? null : f.categoryId, f.categoryId === '__transfer__') + '</select></div>'
      + '<div class="field"><label class="sr-only" for="f-period">Period</label><select id="f-period">'
      + '<option value="all"' + (f.period === 'all' ? ' selected' : '') + '>All time</option>'
      + '<option value="this"' + (f.period === 'this' ? ' selected' : '') + '>' + LB.monthLabel(App.ui.month) + '</option>'
      + '<option value="prev"' + (f.period === 'prev' ? ' selected' : '') + '>' + LB.monthLabel(LB.shiftMonth(App.ui.month, -1)) + '</option>'
      + '<option value="3m"' + (f.period === '3m' ? ' selected' : '') + '>3 months to ' + LB.monthLabel(App.ui.month) + '</option>'
      + '</select></div></div>';

    if (!m.accounts.length) {
      h += UI.emptyState('No accounts yet', 'Transactions belong to accounts. Create one first.', '');
      main.innerHTML = h;
      wireTransactions(main);
      return;
    }
    if (!m.transactions.length) {
      h += UI.emptyState('No transactions', 'Record what you earn and spend to see your budget in action.', '');
      main.innerHTML = h;
      wireTransactions(main);
      return;
    }

    if (!list.length) {
      h += UI.emptyState('No matching transactions', 'Nothing matches the current search and filters.',
        '<button type="button" class="btn" id="clear-filters">Clear filters</button>');
      main.innerHTML = h;
      wireTransactions(main);
      return;
    }

    h += '<div class="table-wrap" tabindex="0" role="region" aria-label="Transactions table"><table class="tx-table"><thead><tr>'
      + '<th scope="col">Date</th><th scope="col">Account</th><th scope="col">Payee</th>'
      + '<th scope="col">Category</th><th scope="col" class="memo-col">Memo</th>'
      + '<th scope="col" class="num">Outflow</th><th scope="col" class="num">Inflow</th>'
      + '<th scope="col">Cleared</th><th scope="col"><span class="sr-only">Actions</span></th>'
      + '</tr></thead><tbody>';
    for (const t of shown) {
      const acc = LB.findAccount(m, t.accountId);
      const isTransfer = !!t.transferAccountId;
      const cat = t.categoryId && LB.findCategory(m, t.categoryId);
      const name = esc((t.payee || (cat ? cat.cat.name : 'transfer')) + ', ' + t.date + ', ' + fmt(t.outflowCents || t.inflowCents));
      h += '<tr>'
        + '<td class="nowrap">' + esc(t.date) + '</td>'
        + '<td>' + esc(acc ? acc.name : '?') + '</td>'
        + '<td>' + esc(t.payee || '—') + '</td>'
        + '<td>' + (cat ? esc(cat.cat.name) : (isTransfer ? '<span class="tag">transfer</span>' : '—')) + '</td>'
        + '<td class="memo-col">' + esc(t.memo) + '</td>'
        + '<td class="num">' + (t.outflowCents ? fmt(t.outflowCents) : '') + '</td>'
        + '<td class="num inflow">' + (t.inflowCents ? fmt(t.inflowCents) : '') + '</td>'
        + '<td><label class="clear-label"><input type="checkbox" data-clear="' + esc(t.id) + '"' + (t.cleared ? ' checked' : '') + ' aria-label="Cleared: ' + name + '"></label></td>'
        + '<td class="row-actions">'
        + '<button type="button" class="icon-btn sm" data-edit-tx="' + esc(t.id) + '" aria-label="Edit ' + name + '">' + icon('edit') + '</button>'
        + '<button type="button" class="icon-btn sm" data-delete-tx="' + esc(t.id) + '" aria-label="Delete ' + name + '">' + icon('trash') + '</button>'
        + '</td></tr>';
    }
    h += '</tbody></table></div>';
    if (list.length > MAX_ROWS) {
      h += '<p class="muted note">Showing the ' + MAX_ROWS + ' most recent of ' + list.length + ' matching transactions. Narrow the filters to see more.</p>';
    }
    main.innerHTML = h;
    wireTransactions(main);
  }

  function wireTransactions(main) {
    on(main, '#add-tx', 'click', () => openTxForm(null));
    on(main, '#clear-filters', 'click', () => {
      App.ui.txFilters = { text: '', accountId: '', categoryId: '', period: 'all' };
      App._refocus = '#f-text';
      render();
    });

    const bindFilter = (sel, key) => {
      const el = main.querySelector(sel);
      if (!el) return;
      el.addEventListener('change', () => {
        App.ui.txFilters[key] = el.value;
        render();
      });
    };
    bindFilter('#f-account', 'accountId');
    bindFilter('#f-category', 'categoryId');
    bindFilter('#f-period', 'period');
    const search = main.querySelector('#f-text');
    if (search) {
      search.addEventListener('input', () => {
        App.ui.txFilters.text = search.value;
        render();
      });
    }

    on(main, '[data-clear]', 'change', (e, cb) => {
      const t = App.model.transactions.find((x) => x.id === cb.getAttribute('data-clear'));
      if (!t) return;
      t.cleared = cb.checked;
      save();
    });

    on(main, '[data-edit-tx]', 'click', (e, btn) => {
      const t = App.model.transactions.find((x) => x.id === btn.getAttribute('data-edit-tx'));
      if (t) openTxForm(t);
    });

    on(main, '[data-delete-tx]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-delete-tx');
      const t = App.model.transactions.find((x) => x.id === id);
      UI.confirmDialog({
        title: 'Delete transaction',
        message: 'Delete the ' + esc(t.date) + ' transaction <strong>' + esc(t.payee || 'unnamed') + '</strong> (' + fmt(t.outflowCents || t.inflowCents) + ')?',
      }).then((ok) => {
        if (!ok) return;
        const res = LB.deleteTransaction(App.model, id);
        if (!res.ok) toast(res.error, 'danger');
        else { save(); render(); }
      });
    });
  }

  /** Add/edit dialog. `existing` is null for a new transaction. */
  function openTxForm(existing) {
    const m = App.model;
    if (!m.accounts.length) { toast('Add an account first', 'danger'); return; }
    const t = existing || {
      date: LB.todayISO(),
      accountId: m.accounts[0].id,
      transferAccountId: null,
      payee: '', categoryId: null, memo: '',
      outflowCents: 0, inflowCents: 0, cleared: true,
    };
    const transfer = !!t.transferAccountId;

    const body = '<form id="tx-form" class="stack">'
      + '<div class="field-row">'
      + '<div class="field"><label for="tx-account">Account</label><select id="tx-account" required>'
      + accountOptions(t.accountId) + '</select></div>'
      + '<div class="field" id="to-field"' + (transfer ? '' : ' hidden') + '><label for="tx-to">To account</label><select id="tx-to">'
      + accountOptions(t.transferAccountId, t.accountId) + '</select></div>'
      + '</div>'
      + '<div class="field-row">'
      + '<div class="field"><label for="tx-date">Date</label><input id="tx-date" type="date" value="' + esc(t.date) + '" required></div>'
      + '<div class="field grow"><label for="tx-payee">Payee</label><input id="tx-payee" maxlength="200" value="' + esc(t.payee) + '" placeholder="Who did you pay?"></div>'
      + '</div>'
      + '<div class="field"><label for="tx-cat">Category</label><select id="tx-cat">'
      + categoryOptions(t.categoryId, transfer, true) + '</select>'
      + '<p class="field-hint">Choose “Transfer between accounts” to move money without budget impact.</p></div>'
      + '<div class="field-row">'
      + '<div class="field" id="out-field"><label for="tx-out">Outflow</label><input id="tx-out" inputmode="decimal" placeholder="0.00" value="' + (t.outflowCents ? LB.centsToInput(t.outflowCents) : '') + '"></div>'
      + '<div class="field" id="in-field"' + (transfer ? ' hidden' : '') + '><label for="tx-in">Inflow</label><input id="tx-in" inputmode="decimal" placeholder="0.00" value="' + (t.inflowCents ? LB.centsToInput(t.inflowCents) : '') + '"></div>'
      + '</div>'
      + '<div class="field"><label for="tx-memo">Memo <span class="muted">(optional)</span></label><input id="tx-memo" maxlength="500" value="' + esc(t.memo) + '"></div>'
      + '<div class="field check"><label><input id="tx-cleared" type="checkbox"' + (t.cleared ? ' checked' : '') + '> Cleared</label></div>'
      + '<p class="form-error" id="tx-error" hidden></p>'
      + '<div class="form-actions">'
      + '<button type="button" class="btn" data-cancel>Cancel</button>'
      + '<button type="submit" class="btn btn-primary">' + (existing ? 'Save changes' : 'Add transaction') + '</button>'
      + '</div></form>';

    UI.openModal({
      title: existing ? 'Edit transaction' : 'Add transaction',
      body,
      onMount(sheet) {
        const form = sheet.querySelector('#tx-form');
        const err = sheet.querySelector('#tx-error');
        const showErr = (msg) => { err.textContent = msg; err.hidden = false; };

        const catSel = sheet.querySelector('#tx-cat');
        const syncMode = () => {
          const isTransfer = catSel.value === '__transfer__';
          sheet.querySelector('#to-field').hidden = !isTransfer;
          sheet.querySelector('#in-field').hidden = isTransfer;
        };
        catSel.addEventListener('change', syncMode);
        syncMode();

        sheet.querySelector('#tx-account').addEventListener('change', (e) => {
          // keep the "to" select free of the chosen source account
          const to = sheet.querySelector('#tx-to');
          const keep = to.value;
          to.innerHTML = accountOptions(keep, e.target.value);
        });

        on(sheet, '[data-cancel]', 'click', () => UI.closeModal());

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          err.hidden = true;
          const isTransfer = catSel.value === '__transfer__';
          const out = sheet.querySelector('#tx-out').value.trim();
          const inf = sheet.querySelector('#tx-in').value.trim();
          const outCents = out === '' ? 0 : LB.parseAmount(out);
          const inCents = isTransfer ? 0 : (inf === '' ? 0 : LB.parseAmount(inf));
          if (out !== '' && outCents == null) return showErr('Outflow is not a valid amount.');
          if (inf !== '' && inCents == null) return showErr('Inflow is not a valid amount.');
          if (isTransfer && outCents === 0) return showErr('Enter the transfer amount as an outflow.');
          if (!catSel.value) return showErr('Choose a category.');
          if (isTransfer && !sheet.querySelector('#tx-to').value) return showErr('Add a second account before making a transfer.');
          const txn = {
            id: existing ? existing.id : undefined,
            date: sheet.querySelector('#tx-date').value,
            accountId: sheet.querySelector('#tx-account').value,
            transferAccountId: isTransfer ? sheet.querySelector('#tx-to').value || null : null,
            payee: sheet.querySelector('#tx-payee').value,
            categoryId: isTransfer ? null : catSel.value || null,
            memo: sheet.querySelector('#tx-memo').value,
            outflowCents: outCents == null ? 0 : outCents,
            inflowCents: inCents == null ? 0 : inCents,
            cleared: sheet.querySelector('#tx-cleared').checked,
          };
          if (isTransfer && txn.transferAccountId === txn.accountId) return showErr('Transfer account must differ from the source account.');
          const res = LB.upsertTransaction(App.model, txn);
          if (!res.ok) return showErr(res.error);
          save();
          UI.closeModal();
          toast(existing ? 'Transaction updated' : 'Transaction added');
          App.ui.view = 'transactions';
          App._focusMain = false;
          render();
        });
      },
    });
  }
  Views.openTxForm = openTxForm;

  // "n" opens the transaction form from anywhere outside a form/modal.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.overlay')) return;
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    if (!App.model.accounts.length) return;
    e.preventDefault();
    openTxForm(null);
  });

  Views.register('transactions', renderTransactions);
})();
