/*
 * LibreBudget — views: shell (nav), Budget and Accounts.
 * Transaction, Report and Settings views live in other modules and
 * register themselves on the Views registry.
 */
'use strict';

(function () {
  const { App, esc, fmt, icon, on, save, toast, render } = UI;

  const REGISTRY = {};
  Views.register = function (name, fn) { REGISTRY[name] = fn; };

  Views.render = function () {
    // nav active state
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      const active = btn.getAttribute('data-nav') === App.ui.view;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    const main = document.getElementById('main');
    const view = REGISTRY[App.ui.view] || REGISTRY.budget;
    const active = document.activeElement;
    const hadFocus = active && active !== main && main.contains(active);
    const keep = App._refocus || (hadFocus ? UI.selectorFor(active) : null);
    const caret = hadFocus && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    App._refocus = null;
    main.innerHTML = '';
    view(main);
    if (App._focusMain) { App._focusMain = false; main.focus(); }
    if (keep) {
      const el = main.querySelector(keep);
      if (el) {
        el.focus();
        if (caret !== null) { try { el.setSelectionRange(caret, caret); } catch (_) { /* non-text input */ } }
      } else if (hadFocus) main.focus();
    }
  };

  function setView(name) {
    App.ui.view = name;
    App._focusMain = true;
    render();
  }
  Views.setView = setView;

  // =============================================================== Budget

  function monthNav() {
    return '<div class="month-nav">'
      + '<button type="button" class="icon-btn" data-month="-1" aria-label="Previous month">' + icon('left') + '</button>'
      + '<span class="month-label" id="month-label">' + LB.monthLabel(App.ui.month) + '</span>'
      + '<button type="button" class="icon-btn" data-month="1" aria-label="Next month">' + icon('right') + '</button>'
      + '<button type="button" class="btn btn-small" data-month-today>Today</button>'
      + '</div>';
  }

  function renderBudget(main) {
    const m = App.model;
    const calc = LB.computeMonth(m, App.ui.month);
    const expenseGroups = calc.groups.filter((g) => !g.isIncome);
    const incomeGroups = calc.groups.filter((g) => g.isIncome);
    const hasAccounts = m.accounts.length > 0;

    let h = '<div class="view-head"><h1>Budget</h1>' + monthNav() + '</div>';

    if (!hasAccounts) {
      main.innerHTML = h + UI.emptyState(
        'Add your first account',
        'LibreBudget budgets the money in your accounts. Create one to get started.',
        '<button type="button" class="btn btn-primary" data-nav="accounts">' + icon('wallet', '') + 'Go to accounts</button>'
      );
      return;
    }

    const unCls = calc.unassigned < 0 ? 'neg' : 'ok';
    h += '<div class="budget-toolbar">'
      + '<div class="assign-chip ' + unCls + '"><span class="chip-label">Ready to assign</span>'
      + '<strong>' + fmt(calc.unassigned) + '</strong>'
      + (calc.overspentCarry < 0
          ? '<span class="chip-note">' + fmt(-calc.overspentCarry) + ' overspent last month</span>'
          : (calc.unassigned < 0 ? '<span class="chip-note">over-assigned this month</span>' : ''))
      + '</div>'
      + '<div class="toolbar-actions">'
      + '<button type="button" class="btn" id="copy-budget">Copy last month</button>'
      + '<button type="button" class="btn" id="add-group">' + icon('plus', '') + 'New group</button>'
      + '</div></div>';

    if (!expenseGroups.length && !incomeGroups.length) {
      h += UI.emptyState('No categories yet', 'Create a category group, then add categories to it.', '');
    } else {
      h += '<div class="table-wrap" tabindex="0" role="region" aria-label="Budget table"><table class="budget-table" role="table"><thead role="rowgroup"><tr role="row">'
        + '<th role="columnheader" scope="col">Category</th><th role="columnheader" scope="col" class="num">Budgeted</th>'
        + '<th role="columnheader" scope="col" class="num">Activity</th><th role="columnheader" scope="col" class="num">Available</th>'
        + '</tr></thead>';

      for (const g of incomeGroups.concat(expenseGroups)) h += groupTableBody(g, calc);
      h += '</table></div>';
      h += '<form class="inline-form group-form" id="group-form" hidden>'
        + '<label class="sr-only" for="new-group-name">New group name</label>'
        + '<input id="new-group-name" maxlength="80" placeholder="New category group name">'
        + '<button type="submit" class="btn btn-primary">Create group</button>'
        + '<button type="button" class="btn" data-cancel-group>Cancel</button></form>';
    }
    main.innerHTML = h;
    wireBudget(main, calc);
  }

  function groupTableBody(g, calc) {
    const isIncome = g.isIncome;
    let h = '<tbody role="rowgroup" class="group-body" data-group="' + esc(g.id) + '">';
    h += '<tr role="row" class="group-row"><th role="rowheader" scope="rowgroup" class="group-cell"><span class="group-name">' + esc(g.name) + '</span>';
    if (!isIncome) {
      h += '<button type="button" class="icon-btn sm" data-add-category="' + esc(g.id) + '" aria-label="Add category to ' + esc(g.name) + '">' + icon('plus') + '</button>'
        + '<button type="button" class="icon-btn sm" data-edit-group="' + esc(g.id) + '" aria-label="Rename group ' + esc(g.name) + '">' + icon('edit') + '</button>'
        + '<button type="button" class="icon-btn sm" data-delete-group="' + esc(g.id) + '" aria-label="Delete group ' + esc(g.name) + '">' + icon('trash') + '</button>';
    }
    h += '</th>'
      + '<td role="cell" data-label="Budgeted" class="num">' + (isIncome ? '<span class="muted">—</span>' : fmt(g.totalBudgeted)) + '</td>'
      + '<td role="cell" data-label="Activity" class="num">' + fmt(g.totalActivity) + '</td>'
      + '<td role="cell" data-label="Available" class="num">' + (isIncome ? '<span class="muted">—</span>' : moneyCell(g.totalAvailable, false)) + '</td></tr>';

    for (const c of g.categories) {
      const label = esc(c.name) + ', ' + LB.monthLabel(calc.month);
      if (isIncome) {
        h += '<tr role="row"><td role="cell"><span class="cat-name">' + esc(c.name) + '</span></td>'
          + '<td role="cell" data-label="Budgeted" class="num muted">—</td>'
          + '<td role="cell" data-label="Activity" class="num">' + fmt(c.activity) + '</td>'
          + '<td role="cell" data-label="Available" class="num muted">—</td></tr>';
      } else {
        h += '<tr role="row"><td role="cell">'
          + '<button type="button" class="cat-name" data-edit-category="' + esc(c.id) + '" aria-label="Edit category ' + esc(c.name) + '">' + esc(c.name) + '</button>'
          + '</td>'
          + '<td role="cell" data-label="Budgeted" class="num"><button type="button" class="budget-cell" data-budget-cell="' + esc(c.id) + '" data-value="' + c.budgeted + '" data-name="' + esc(c.name) + '" aria-label="Budgeted for ' + label + ': ' + fmt(c.budgeted) + '">' + fmt(c.budgeted) + '</button></td>'
          + '<td role="cell" data-label="Activity" class="num">' + fmt(c.activity) + '</td>'
          + '<td role="cell" data-label="Available" class="num">' + moneyCell(c.available, true) + '</td></tr>';
      }
    }
    h += '</tbody>';
    return h;
  }

  /** Available money with semantic state; cell=true adds a color class. */
  function moneyCell(cents, cell) {
    const cls = cents < 0 ? ' neg' : cents === 0 ? ' zero' : '';
    return '<span class="' + (cell ? 'money' + cls : cls.trim() || 'money') + '">' + fmt(cents) + '</span>';
  }

  function wireBudget(main, calc) {
    on(main, '[data-month]', 'click', (e, btn) => {
      App.ui.month = LB.shiftMonth(App.ui.month, Number(btn.getAttribute('data-month')));
      render();
    });
    on(main, '[data-month-today]', 'click', () => {
      App.ui.month = LB.monthKeyOf(LB.todayISO());
      render();
    });

    on(main, '#copy-budget', 'click', () => {
      const res = LB.copyBudgetFromPreviousMonth(App.model, App.ui.month);
      save();
      render();
      toast(res.copied ? 'Copied ' + res.copied + ' budget amounts from ' + LB.monthLabel(LB.shiftMonth(App.ui.month, -1)) : 'Previous month has no budget amounts');
    });

    on(main, '#add-group', 'click', () => {
      const f = main.querySelector('#group-form');
      f.hidden = !f.hidden;
      if (!f.hidden) f.querySelector('input').focus();
    });
    on(main, '[data-cancel-group]', 'click', () => { main.querySelector('#group-form').hidden = true; });
    on(main, '#group-form', 'submit', (e) => {
      e.preventDefault();
      const input = main.querySelector('#new-group-name');
      const res = LB.upsertCategoryGroup(App.model, { name: input.value });
      if (!res.ok) { toast(res.error, 'danger'); return; }
      input.value = '';
      save(); render();
    });

    on(main, '[data-budget-cell]', 'click', (e, btn) => beginBudgetEdit(btn));

    on(main, '[data-add-category]', 'click', (e, btn) => {
      const tbody = btn.closest('tbody');
      let row = tbody.querySelector('.inline-row');
      if (!row) {
        row = document.createElement('tr');
        row.className = 'inline-row';
        row.setAttribute('role', 'row');
        row.innerHTML = '<td role="cell" colspan="4"><form class="inline-form">'
          + '<label class="sr-only" for="new-cat-' + esc(tbody.getAttribute('data-group')) + '">New category name</label>'
          + '<input id="new-cat-' + esc(tbody.getAttribute('data-group')) + '" maxlength="80" placeholder="New category name">'
          + '<button type="submit" class="btn btn-primary">Add</button>'
          + '<button type="button" class="btn" data-cancel-inline>Cancel</button>'
          + '</form></td></tr>';
        tbody.appendChild(row);
        on(row, 'form', 'submit', (ev, form) => {
          ev.preventDefault();
          const input = form.querySelector('input');
          const res = LB.upsertCategory(App.model, { name: input.value, groupId: tbody.getAttribute('data-group') });
          if (!res.ok) { toast(res.error, 'danger'); return; }
          save(); render();
        });
        on(row, '[data-cancel-inline]', 'click', () => { row.remove(); });
      }
      row.querySelector('input').focus();
    });

    on(main, '[data-edit-group]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-edit-group');
      const g = App.model.categoryGroups.find((x) => x.id === id);
      promptText('Rename group', 'Group name', g.name, (name) => {
        const res = LB.upsertCategoryGroup(App.model, { id, name });
        if (!res.ok) { toast(res.error, 'danger'); return false; }
        save(); render();
        return true;
      });
    });

    on(main, '[data-delete-group]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-delete-group');
      const g = App.model.categoryGroups.find((x) => x.id === id);
      UI.confirmDialog({
        title: 'Delete group',
        message: 'Delete the category group <strong>' + esc(g.name) + '</strong> and its categories? Categories with transactions block deletion.',
        confirmLabel: 'Delete group',
      }).then((ok) => {
        if (!ok) return;
        const res = LB.deleteCategoryGroup(App.model, id);
        if (!res.ok) toast(res.error, 'danger');
        else { save(); render(); }
      });
    });

    on(main, '[data-edit-category]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-edit-category');
      const hit = LB.findCategory(App.model, id);
      promptText('Edit category', 'Category name', hit.cat.name, (name) => {
        const res = LB.upsertCategory(App.model, { id, name });
        if (!res.ok) { toast(res.error, 'danger'); return false; }
        save(); render();
        return true;
      }, { label: 'Delete category', run: () => deleteCategory(id, hit.cat.name) });
    });
  }

  function deleteCategory(id, name) {
    UI.confirmDialog({
      title: 'Delete category',
      message: 'Delete the category <strong>' + esc(name) + '</strong> and its budgeted amounts? This cannot be undone.',
      confirmLabel: 'Delete category',
    }).then((ok) => {
      if (!ok) return;
      const res = LB.deleteCategory(App.model, id);
      if (!res.ok) toast(res.error, 'danger');
      else { save(); render(); toast('Category deleted'); }
    });
  }

  function beginBudgetEdit(btn) {
    const td = btn.closest('td');
    const catId = btn.getAttribute('data-budget-cell');
    const catName = btn.getAttribute('data-name');
    const current = Number(btn.getAttribute('data-value')) || 0;
    td.innerHTML = '<input type="text" inputmode="decimal" class="cell-input" value="' + LB.centsToInput(current)
      + '" aria-label="Budgeted amount for ' + esc(catName) + ', ' + LB.monthLabel(App.ui.month) + '">';
    const input = td.querySelector('input');
    input.focus();
    input.select();
    let closed = false;
    const month = App.ui.month;
    const error = document.createElement('p');
    error.className = 'form-error';
    error.id = 'cell-error';
    error.setAttribute('role', 'alert');
    const self = '[data-budget-cell="' + CSS.escape(catId) + '"]';
    const finish = (commit, next) => {
      if (closed) return;
      let v = null;
      if (commit) {
        v = LB.parseAmount(input.value);
        if (v === null) {
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', 'cell-error');
          error.textContent = 'Enter a number, such as 25.00';
          td.appendChild(error);
          return;
        }
      }
      closed = true;
      if (commit) {
        const res = LB.setBudget(App.model, month, catId, v);
        if (!res.ok) toast(res.error, 'danger');
        save();
      }
      App._refocus = next || self;
      render();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', (e) => finish(true, UI.selectorFor(e.relatedTarget)));
  }

  /** Small single-field dialog; onSubmit returns true to close. */
  function promptText(title, label, value, onSubmit, remove) {
    UI.openModal({
      title,
      body: '<form id="prompt-form" class="stack"><div class="field">'
        + '<label for="prompt-input">' + esc(label) + '</label>'
        + '<input id="prompt-input" maxlength="80" value="' + esc(value) + '" required>'
        + '</div><p class="form-error" hidden></p>'
        + '<div class="form-actions">'
        + (remove ? '<button type="button" class="btn btn-danger push-left" data-remove>' + esc(remove.label) + '</button>' : '')
        + '<button type="button" class="btn" data-cancel>Cancel</button>'
        + '<button type="submit" class="btn btn-primary">Save</button></div></form>',
      onMount(sheet) {
        const form = sheet.querySelector('#prompt-form');
        const err = sheet.querySelector('.form-error');
        on(sheet, '[data-cancel]', 'click', () => UI.closeModal());
        on(sheet, '[data-remove]', 'click', () => { UI.closeModal(); remove.run(); });
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const input = sheet.querySelector('#prompt-input');
          if (!input.value.trim()) { err.textContent = 'Name is required.'; err.hidden = false; return; }
          if (onSubmit(input.value.trim()) !== false) UI.closeModal();
        });
      },
    });
  }
  Views.promptText = promptText;

  // ============================================================= Accounts

  function renderAccounts(main) {
    const m = App.model;
    let h = '<div class="view-head"><h1>Accounts</h1></div>';
    h += '<form class="inline-form page-form" id="account-form">'
      + '<label class="sr-only" for="account-name">Account name</label>'
      + '<input id="account-name" maxlength="80" placeholder="New account name">'
      + '<button type="submit" class="btn btn-primary">' + icon('plus', '') + 'Add account</button></form>';

    if (!m.accounts.length) {
      h += UI.emptyState('No accounts', 'Add a checking or cash account. LibreBudget budgets across all of them.', '');
    } else {
      let total = 0;
      h += '<ul class="account-list">';
      for (const a of m.accounts) {
        const bal = LB.accountBalance(m, a.id);
        const cleared = LB.accountBalance(m, a.id, { clearedOnly: true });
        const txns = LB.countTxnsByAccount(m, a.id);
        total += bal;
        h += '<li class="account-row">'
          + '<div class="account-main">'
          + '<button type="button" class="account-name" data-edit-account="' + esc(a.id) + '" aria-label="Rename account ' + esc(a.name) + '">' + esc(a.name) + '</button>'
          + '<span class="account-meta">' + txns + ' transaction' + (txns === 1 ? '' : 's') + ' · cleared ' + fmt(cleared) + '</span>'
          + '</div>'
          + '<div class="account-side">'
          + '<strong class="' + (bal < 0 ? 'money neg' : 'money') + '">' + fmt(bal) + '</strong>'
          + '<button type="button" class="icon-btn sm" data-delete-account="' + esc(a.id) + '" aria-label="Delete account ' + esc(a.name) + '">' + icon('trash') + '</button>'
          + '</div></li>';
      }
      h += '</ul>';
      h += '<div class="total-row"><span>All accounts</span><strong>' + fmt(total) + '</strong></div>';
    }
    main.innerHTML = h;
    wireAccounts(main);
  }

  function wireAccounts(main) {
    on(main, '#account-form', 'submit', (e) => {
      e.preventDefault();
      const input = main.querySelector('#account-name');
      const res = LB.upsertAccount(App.model, { name: input.value });
      if (!res.ok) { toast(res.error, 'danger'); return; }
      input.value = '';
      save(); render();
    });
    on(main, '[data-edit-account]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-edit-account');
      const a = LB.findAccount(App.model, id);
      Views.promptText('Rename account', 'Account name', a.name, (name) => {
        const res = LB.upsertAccount(App.model, { id, name });
        if (!res.ok) { toast(res.error, 'danger'); return false; }
        save(); render();
        return true;
      });
    });
    on(main, '[data-delete-account]', 'click', (e, btn) => {
      const id = btn.getAttribute('data-delete-account');
      const a = LB.findAccount(App.model, id);
      const n = LB.countTxnsByAccount(App.model, id);
      const message = n > 0
        ? 'Delete <strong>' + esc(a.name) + '</strong> and its ' + n + ' transaction' + (n === 1 ? '' : 's') + '? This cannot be undone and changes past budget months.'
        : 'Delete the empty account <strong>' + esc(a.name) + '</strong>?';
      UI.confirmDialog({ title: 'Delete account', message, confirmLabel: 'Delete account' }).then((ok) => {
        if (!ok) return;
        const res = n > 0 ? LB.deleteAccountCascade(App.model, id) : LB.deleteAccount(App.model, id);
        if (!res.ok) toast(res.error, 'danger');
        else { save(); render(); toast('Account deleted'); }
      });
    });
  }

  REGISTRY.budget = renderBudget;
  REGISTRY.accounts = renderAccounts;
})();
