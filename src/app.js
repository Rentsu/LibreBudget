/*
 * LibreBudget — application infrastructure.
 * State, persistence, theming, money formatting, modal/toast system and the
 * small DOM helpers shared by the view modules. No feature logic lives here.
 */
'use strict';

(function () {
  const App = {
    model: null,
    corruptRaw: null, // raw localStorage payload kept if parsing ever fails
    ui: {
      view: 'budget',
      month: LB.monthKeyOf(LB.todayISO()),
      txFilters: { text: '', accountId: '', categoryId: '', period: 'this' },
    },
  };

  // ------------------------------------------------------------ rendering

  /** A selector that finds the same control again after a re-render. */
  function selectorFor(el) {
    if (!el || !el.getAttribute) return null;
    if (el.id) return '#' + CSS.escape(el.id);
    const attr = Array.from(el.attributes).find((a) => a.name.startsWith('data-') && a.name !== 'data-value' && a.name !== 'data-name');
    if (attr) return '[' + attr.name + '="' + CSS.escape(attr.value) + '"]';
    if (el.name) return '[name="' + CSS.escape(el.name) + '"][value="' + CSS.escape(el.value) + '"]';
    return null;
  }

  function render() {
    Views.render();
  }

  // ---------------------------------------------------------- persistence

  function save() {
    try {
      localStorage.setItem(LB.STORAGE_KEY, LB.serializeModel(App.model));
    } catch (e) {
      toast('Could not save data: ' + e.message, 'danger');
    }
  }

  function loadSaved() {
    let raw = null;
    try { raw = localStorage.getItem(LB.STORAGE_KEY); } catch (e) { /* private mode etc. */ }
    if (!raw) return null;
    const res = LB.parseModelJson(raw);
    if (res.ok) return res.model;
    App.corruptRaw = raw;
    return null;
  }

  // --------------------------------------------------------------- theme

  const THEMES = ['light', 'dark', 'oled'];
  const THEME_LABEL = { light: 'light', dark: 'dark', 'oled': 'OLED black' };

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const systemTheme = () => (darkQuery.matches ? 'dark' : 'light');

  /** An empty or unknown preference follows the operating system. */
  function applyTheme(preference) {
    const chosen = THEMES.indexOf(preference) !== -1;
    App.model.settings.theme = chosen ? preference : '';
    const theme = chosen ? preference : systemTheme();
    document.documentElement.setAttribute('data-theme', theme);
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
      btn.setAttribute('aria-label', 'Switch to ' + THEME_LABEL[next] + ' theme');
      btn.innerHTML = icon(theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'star');
    }
  }

  function cycleTheme() {
    const next = THEMES[(THEMES.indexOf(document.documentElement.getAttribute('data-theme')) + 1) % THEMES.length];
    applyTheme(next);
    save();
  }

  // -------------------------------------------------------------- helpers

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function fmt(cents) {
    return LB.formatCents(cents, { symbol: App.model.settings.currencySymbol || '' });
  }

  /** Event delegation helper: runs handler(evt, target) for matches under root. */
  function on(root, selector, event, handler) {
    root.addEventListener(event, (e) => {
      const t = e.target.closest(selector);
      if (t && root.contains(t)) handler(e, t);
    });
  }

  // ---------------------------------------------------------------- icons

  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    edit: '<path d="M4 20l4.5-1L20 7.5 16.5 4 5 15.5 4 20z"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    down: '<path d="M12 4v12M6 10l6 6 6-6"/>',
    up: '<path d="M12 20V8M6 14l6-6 6 6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    star: '<path d="M12 3l2.7 5.9 6.3.7-4.7 4.3 1.3 6.1L12 16.8l-5.6 3.2 1.3-6.1L3 9.6l6.3-.7z"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M15.8 15.8L20.5 20.5"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M15.5 14.5H18"/>',
    swap: '<path d="M7 8.5h10.5M14.5 5l3.5 3.5-3.5 3.5M17 15.5H6.5M9.5 12L6 15.5 9.5 19"/>',
    chart: '<path d="M4 20v-9M10 20V4M16 20v-6M21.5 20H2.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19.5 7"/>',
    gear: '<circle cx="12" cy="12" r="3.4"/><path d="M12 2.9v2.8M12 18.3v2.8M3.6 7.4l2.4 1.4M18 15.2l2.4 1.4M3.6 16.6L6 15.2M18 8.8l2.4-1.4"/>',
  };

  function icon(name, label) {
    const a = label
      ? ' role="img" aria-label="' + esc(label) + '"'
      : ' aria-hidden="true"';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8'
      + '" stroke-linecap="round" stroke-linejoin="round" class="icon"' + a + '>' + ICONS[name] + '</svg>';
  }

  // ---------------------------------------------------------------- toast

  let toastTimer = null;
  function toast(message, kind) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast' + (kind ? ' toast-' + kind : '');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }

  // ---------------------------------------------------------------- modal

  const modal = { sheet: null, lastFocus: null };

  function focusables(container) {
    return Array.from(container.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )).filter((el) => !el.disabled && el.offsetParent !== null);
  }

  function onModalKeydown(e) {
    if (!modal.sheet) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Tab') {
      const list = focusables(modal.sheet);
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function openModal(opts) {
    closeModal();
    modal.lastFocus = document.activeElement;
    modal.lastSelector = selectorFor(modal.lastFocus);
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML =
      '<div class="sheet' + (opts.wide ? ' sheet-wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="dlg-title">'
      +   '<div class="sheet-head"><h2 id="dlg-title">' + esc(opts.title) + '</h2>'
      +     '<button type="button" class="icon-btn" data-close aria-label="Close dialog">' + icon('x') + '</button>'
      +   '</div>'
      +   '<div class="sheet-body">' + opts.body + '</div>'
      + '</div>';
    document.body.appendChild(overlay);
    document.body.classList.add('no-scroll');
    modal.sheet = overlay.firstElementChild;
    let dirty = false;
    overlay.addEventListener('input', () => { dirty = true; });
    overlay.addEventListener('mousedown', (e) => {
      if (e.target !== overlay) return;
      e.preventDefault();
      if (!dirty) closeModal();
    });
    on(overlay, '[data-close]', 'click', () => closeModal());
    document.addEventListener('keydown', onModalKeydown);
    if (opts.onMount) opts.onMount(modal.sheet);
    const target = modal.sheet.querySelector('[autofocus], input, select, textarea, button:not([data-close])');
    if (target) target.focus();
    return modal.sheet;
  }

  function closeModal() {
    if (!modal.sheet) return;
    const sheet = modal.sheet;
    modal.sheet = null;
    document.removeEventListener('keydown', onModalKeydown);
    document.body.classList.remove('no-scroll');
    sheet.closest('.overlay').remove();
    const back = modal.lastFocus && document.contains(modal.lastFocus) ? modal.lastFocus
      : (modal.lastSelector && document.querySelector(modal.lastSelector)) || document.getElementById('main');
    if (back) back.focus();
  }

  /** Promise-based destructive-action confirmation. */
  function confirmDialog(opts) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; closeModal(); resolve(v); } };
      openModal({
        title: opts.title,
        body:
          '<p class="confirm-message">' + opts.message + '</p>'
          + '<div class="form-actions">'
          + '<button type="button" class="btn" data-cancel>Cancel</button>'
          + '<button type="button" class="btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger') + '" data-ok>'
          + esc(opts.confirmLabel || 'Delete') + '</button></div>',
        onMount(sheet) {
          on(sheet, '[data-ok]', 'click', () => finish(true));
          on(sheet, '[data-cancel]', 'click', () => finish(false));
        },
      });
      modal.sheet.querySelector('[data-close]').addEventListener('click', () => finish(false));
    });
  }

  // ------------------------------------------------------------- download

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function emptyState(title, body, actionHtml) {
    return '<div class="empty"><h2>' + esc(title) + '</h2><p>' + body + '</p>' + (actionHtml || '') + '</div>';
  }

  // ----------------------------------------------------------------- init

  function init() {
    App.model = loadSaved() || LB.emptyModel();
    if (App.corruptRaw) {
      // Keep the broken payload; let the user copy it out before anything overwrites it.
      setTimeout(() => {
        openModal({
          title: 'Stored data could not be read',
          body: '<p>LibreBudget found data in this browser that does not match its schema. '
            + 'It has <strong>not</strong> been overwritten. You can copy it below before starting fresh.</p>'
            + '<textarea class="raw-json" readonly rows="8">' + esc(App.corruptRaw) + '</textarea>'
            + '<div class="form-actions">'
            + '<button type="button" class="btn" id="copy-raw">Copy to clipboard</button>'
            + '<button type="button" class="btn btn-primary" id="wipe-raw">Close and start fresh</button></div>',
          onMount(sheet) {
            on(sheet, '#copy-raw', 'click', () => {
              const raw = App.corruptRaw || '';
              if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(raw).then(() => toast('Copied'), () => toast('Copy failed — select the text manually', 'danger'));
              } else toast('Clipboard unavailable — select the text manually', 'danger');
            });
            on(sheet, '#wipe-raw', 'click', () => { closeModal(); });
          },
        });
      }, 150);
    }

    applyTheme(App.model.settings.theme);
    darkQuery.addEventListener('change', () => { if (!App.model.settings.theme) applyTheme(''); });
    wireChrome();
    render();
  }

  function wireChrome() {
    on(document, '[data-nav]', 'click', (e, btn) => {
      App.ui.view = btn.getAttribute('data-nav');
      render();
    });
    const themeBtn = document.getElementById('theme-toggle');
    if (themeBtn) themeBtn.addEventListener('click', cycleTheme);
  }

  // exports ----------------------------------------------------------------

  window.UI = {
    App, selectorFor, render, save, loadSaved, applyTheme, cycleTheme,
    esc, fmt, icon, on, toast, openModal, closeModal, confirmDialog,
    download, emptyState,
  };

  window.Views = {};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
