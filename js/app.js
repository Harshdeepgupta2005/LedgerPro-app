const PAGE_META = {
  dashboard: { title: 'Dashboard', sub: 'Overview of your books' },
  vouchers: { title: 'Voucher Entry', sub: 'Pick a type, enter both sides, save and continue' },
  accounts: { title: 'Accounts', sub: 'Groups, types and editable ledgers' },
  register: { title: 'Voucher Register', sub: 'Every entry, newest first' },
  reports: { title: 'Reports', sub: 'Choose a statement, then view it' },
  settings: { title: 'Settings', sub: 'Preferences and local data' },
};

const THEME_KEY = 'ledgerpro.theme';

const OVERLAY_COLORS = {
  light: { color: '#f1f3f9', symbolColor: '#0f172a' },
  dark: { color: '#0a1020', symbolColor: '#e7ecf5' },
};

function syncTitleBarOverlay(resolved) {
  const api = window.ledger;
  if (!api || typeof api.setTitleBarOverlay !== 'function') return;
  const c = OVERLAY_COLORS[resolved] || OVERLAY_COLORS.light;
  api.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor });
}

const NAV_KEYS = { d: 'dashboard', v: 'vouchers', a: 'accounts', g: 'register', r: 'reports', s: 'settings' };

function applyTheme(choice) {
  const resolved =
    choice === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : choice;
  document.documentElement.dataset.theme = resolved;
  syncTitleBarOverlay(resolved);
  $$('#themeSegment button').forEach((b) => {
    b.classList.toggle('active', b.dataset.themeChoice === choice);
  });
}

function initTheme() {
  const choice = localStorage.getItem(THEME_KEY) || 'light';
  applyTheme(choice);

  $('#themeToggle').addEventListener('click', () => {
    const current = localStorage.getItem(THEME_KEY) || 'light';
    const resolvedDark = document.documentElement.dataset.theme === 'dark';
    const next = current === 'system' ? (resolvedDark ? 'light' : 'dark') : resolvedDark ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });

  $$('#themeSegment button').forEach((b) => {
    b.addEventListener('click', () => {
      localStorage.setItem(THEME_KEY, b.dataset.themeChoice);
      applyTheme(b.dataset.themeChoice);
    });
  });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if ((localStorage.getItem(THEME_KEY) || 'light') === 'system') applyTheme('system');
  });
}

function showView(name) {
  if (!PAGE_META[name]) return;
  state.view = name;

  if (!$('#exitModal').hidden) closeModal($('#exitModal'));

  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));

  const meta = PAGE_META[name];
  $('#pageTitle').textContent = meta.title;
  $('#pageSub').textContent = meta.sub;

  if (name === 'reports') state.report = null;
  hideLedgerSuggestions();
  hideGlobalResults();

  renderCurrent();
}

function entryChain() {
  const f = $('#entryForm');
  return [f.no, f.date, f.dr, f.cr, f.amount, f.narration, $('#saveEntryBtn')];
}

function advanceField(el) {
  const chain = entryChain();
  const i = chain.indexOf(el);
  const next = i >= 0 ? chain[i + 1] : null;
  if (next) next.focus();
}

function retreatField(el) {
  const chain = entryChain();
  const i = chain.indexOf(el);
  if (i > 0) chain[i - 1].focus();
}

function focusFirstLedger() {
  $('#entryForm').dr.focus();
}

function goToEntry() {
  closeLedger();
  if (state.editingId) resetEntryForm();
  showView('vouchers');
}

function openDateModal() {
  $('#bookDateInput').value = getBookDate();
  $('#dateModalError').hidden = true;
  openModal('dateModal');
}

function openPeriodModal() {
  const p = state.period;
  $('#periodFromInput').value = p ? p.from : '';
  $('#periodToInput').value = p ? p.to : '';
  $('#periodModalError').hidden = true;
  openModal('periodModal');
}

function openExitConfirm() {
  openModal('exitModal');
}

function closeExitConfirm() {
  closeModal($('#exitModal'));
}

function quitApp() {
  const finish = () => {
    if (window.ledger && typeof window.ledger.quit === 'function') window.ledger.quit();
    else window.close();
  };
  // Persist the pending debounced write before asking the main process to quit.
  if (typeof Store !== 'undefined' && typeof Store.flushNow === 'function') {
    Store.flushNow().then(finish, finish);
  } else {
    finish();
  }
}

function syncBookDateToToday() {
  if (state.bookDatePinned) return;
  const today = todayISO();
  if (state.bookDate === today) return;
  const previous = state.bookDate;
  state.bookDate = today;
  Prefs.setBookDate(today);
  renderTopbarCal();
  // Keep the entry form's date in step, but never overwrite a date the user
  // typed by hand or the date of a voucher that is currently being edited.
  if (!state.editingId) {
    const f = $('#entryForm');
    if (f && f.date && f.date.value === previous) f.date.value = today;
  }
}

function startAutoDate() {
  // Follow the calendar automatically. A date explicitly chosen with the F2
  // booking-date dialog is "pinned" and respected until the user sets it back
  // to today. The quick sync on focus/visibility is what makes this reliable
  // after the machine wakes from sleep, when interval timers may be throttled.
  syncBookDateToToday();
  setInterval(syncBookDateToToday, 30000);
  window.addEventListener('focus', syncBookDateToToday);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncBookDateToToday();
  });
}

function ensureSelectOption(select, value) {
  if (!value) return;
  const exists = Array.from(select.options).some((o) => o.value === value);
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value;
    select.appendChild(opt);
  }
  select.value = value;
}

function populateCategoryOptions(group, selected, allowExtra) {
  const select = $('#accountForm').category;
  const list = categoriesFor(group);
  select.innerHTML = '';
  for (const c of list) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    select.appendChild(opt);
  }
  if (allowExtra && selected && !list.includes(selected)) {
    const opt = document.createElement('option');
    opt.value = selected;
    opt.textContent = selected;
    select.appendChild(opt);
  }
  if (selected) select.value = selected;
}

function syncLiquidField() {
  const f = $('#accountForm');
  const isCurrent = f.group.value === 'Assets' && f.category.value === 'Current Assets';
  $('#liquidField').hidden = !isCurrent;
  if (isCurrent && f.liquid.value === '') {
    f.liquid.value = isLiquidType(f.type.value) ? '1' : '0';
  }
}

function openAccountModal(id) {
  const form = $('#accountForm');
  const err = $('#accountError');
  err.hidden = true;
  form.reset();

  if (id) {
    const a = Store.account(id);
    if (!a) return;
    form.id.value = a.id;
    form.name.value = a.name;
    ensureSelectOption(form.group, a.group);
    ensureSelectOption(form.type, a.type);
    populateCategoryOptions(a.group, a.category || defaultCategory(a.group, a.type), true);
    form.opening.value = Number(a.opening) || 0;
    form.liquid.value = (typeof a.liquid === 'boolean' ? a.liquid : isLiquidType(a.type)) ? '1' : '0';
    $('#accountModalTitle').textContent = 'Edit Account';
    $('#accountSaveBtn').textContent = 'Update Account';
    $('#openingField').hidden = false;
  } else {
    form.id.value = '';
    populateCategoryOptions(form.group.value, defaultCategory(form.group.value, form.type.value), false);
    form.liquid.value = isLiquidType(form.type.value) ? '1' : '0';
    $('#accountModalTitle').textContent = 'Add Account';
    $('#accountSaveBtn').textContent = 'Save Account';
    $('#openingField').hidden = false;
  }

  syncLiquidField();
  openModal('accountModal');
}

function rejectEntry(message, field) {
  const err = $('#entryError');
  err.textContent = message;
  err.hidden = false;
  if (field) field.focus();
  return false;
}

function submitEntry() {
  const f = $('#entryForm');
  $('#entryError').hidden = true;

  if (!Store.db.accounts.length) {
    return rejectEntry('Create at least one account first.');
  }

  const drId = resolveLedger('dr', { commit: true });
  const crId = resolveLedger('cr', { commit: true });
  const mode = numberingMode();
  const typedNo = () => f.no.value.trim();
  const noExists = (no) => Store.db.vouchers.some((v) => v.no === no && v.id !== state.editingId);

  if (!state.editingId && mode === 'manual') {
    if (!typedNo()) return rejectEntry('Type a voucher number.', f.no);
    if (noExists(typedNo())) return rejectEntry(`Voucher number ${typedNo()} already exists.`, f.no);
  }
  if (!state.editingId && mode === 'override') {
    const typed = typedNo();
    if (typed && noExists(typed)) return rejectEntry(`Voucher number ${typed} already exists.`, f.no);
  }

  if (!f.date.value) return rejectEntry('Choose a date for this voucher.', f.date);
  if (!drId) {
    return rejectEntry(
      f.dr.value.trim() ? ledgerSideError('dr', f.dr.value) : 'Choose a debit account.',
      f.dr
    );
  }
  if (!crId) {
    return rejectEntry(
      f.cr.value.trim() ? ledgerSideError('cr', f.cr.value) : 'Choose a credit account.',
      f.cr
    );
  }
  if (drId === crId) {
    return rejectEntry('Debit and credit accounts must be different.', f.dr);
  }

  const amount = parseFloat(f.amount.value);
  if (!Number.isFinite(amount) || amount <= 0) return rejectEntry('Enter a valid amount.', f.amount);
  if (Math.round(amount * 100) / 100 !== amount) return rejectEntry('Amount cannot have more than 2 decimal places.', f.amount);

  let no;
  if (state.editingId) {
    const typed = typedNo();
    if (mode === 'manual' && !typed) return rejectEntry('Type a voucher number.', f.no);
    const pool = Store.db.vouchers.filter((v) => v.id !== state.editingId);
    no = typed || nextVoucherNo(pool, state.entryType);
    f.no.value = no;
    if (noExists(no)) return rejectEntry(`Voucher number ${no} already exists.`, f.no);
  } else if (mode === 'auto') {
    no = Store.nextVoucherNo(state.entryType);
  } else {
    no = typedNo() || Store.nextVoucherNo(state.entryType);
    f.no.value = no;
  }

  const payload = {
    no,
    date: f.date.value,
    type: state.entryType,
    dr: drId,
    cr: crId,
    amount,
    narration: f.narration.value.trim(),
  };
  if (!state.editingId) payload.createdAt = new Date().toISOString();

  if (state.editingId) {
    Store.updateVoucher(state.editingId, payload);
    hideLastSaved();
    toast('Voucher updated');
    const ret = state.editReturnTo;
    resetEntryForm();
    renderCurrent();
    if (ret && PAGE_META[ret]) showView(ret);
  } else {
    const saved = { id: Store.nextVoucherId(), ...payload };
    Store.addVoucher(saved);
    state.lastSaved = { id: saved.id, no, amount };
    if (state.lastSavedTimer) clearTimeout(state.lastSavedTimer);
    state.lastSavedTimer = setTimeout(hideLastSaved, 12000);
    resetEntryForm();
    renderCurrent();
    toast('Voucher saved');
  }

  focusFirstLedger();
  return true;
}

function wireEvents() {
  $('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn) {
      showView(btn.dataset.view);
      // Mouse clicks leave the button focused, which then shows a stale focus
      // ring once the user switches sections with a keyboard shortcut.
      if (e.detail > 0) btn.blur();
    }
  });

  $('#reportCards').addEventListener('click', (e) => {
    const card = e.target.closest('[data-report]');
    if (card) openReport(card.dataset.report);
  });
  $('#reportBack').addEventListener('click', closeReport);

  $('#accountTable thead').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    if (state.accountSort.key === key) state.accountSort.dir *= -1;
    else state.accountSort = { key, dir: 1 };
    renderCurrent();
  });

  document.addEventListener('click', (e) => {
    const goto = e.target.closest('[data-goto]');
    if (goto) {
      showView(goto.dataset.goto);
      return;
    }

    const close = e.target.closest('[data-close]');
    if (close) {
      closeModal(close);
      return;
    }

    const editV = e.target.closest('[data-edit-voucher]');
    if (editV) {
      startEditVoucher(editV.dataset.editVoucher);
      return;
    }

    const delV = e.target.closest('[data-delete-voucher]');
    if (delV) {
      if (!confirm('Delete this voucher?')) return;
      const wasEditing = state.editingId === delV.dataset.deleteVoucher;
      Store.deleteVoucher(delV.dataset.deleteVoucher);
      if (state.lastSaved && state.lastSaved.id === delV.dataset.deleteVoucher) hideLastSaved();
      if (wasEditing) {
        const ret = state.editReturnTo;
        resetEntryForm();
        if (ret && PAGE_META[ret]) showView(ret);
      }
      renderCurrent();
      toast('Voucher deleted');
      return;
    }

    const editA = e.target.closest('[data-edit-account]');
    if (editA) {
      e.stopPropagation();
      openAccountModal(editA.dataset.editAccount);
      return;
    }

    const delA = e.target.closest('[data-delete-account]');
    if (delA) {
      e.stopPropagation();
      if (!confirm('Delete this account and its vouchers?')) return;
      Store.deleteAccount(delA.dataset.deleteAccount);
      if (state.ledgerId === delA.dataset.deleteAccount) closeLedger();
      renderCurrent();
      toast('Account deleted');
      return;
    }

    const drill = e.target.closest('[data-drill]');
    if (drill) {
      openDrilldown(drill.dataset.drill, drill.dataset.drillValue);
      return;
    }

    const reportAccount = e.target.closest('[data-report-account]');
    if (reportAccount) {
      // A line inside the drill-down panel: close it first so Escape from the
      // ledger lands back on the report, not on the panel behind it.
      const overlay = reportAccount.closest('.modal-overlay');
      if (overlay) closeModal(overlay);
      openLedger(reportAccount.dataset.reportAccount);
      return;
    }

    const row = e.target.closest('[data-ledger]');
    if (row) {
      openLedger(row.dataset.ledger);
    }
  });

  $$('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
  });

  $('#ledgerOverlay').addEventListener('mousedown', (e) => {
    if (e.target.id === 'ledgerOverlay') closeLedger();
  });
  $('#ledgerClose').addEventListener('click', closeLedger);
  $('#ledgerExportCSV').addEventListener('click', exportLedgerCSV);
  $('#ledgerExportPDF').addEventListener('click', exportLedgerPDF);
  $('#ledgerEditAccount').addEventListener('click', () => {
    if (state.ledgerId) openAccountModal(state.ledgerId);
  });
  $('#ledgerNewEntry').addEventListener('click', goToEntry);
  $('#exitYesBtn').addEventListener('click', quitApp);
  $('#exitNoBtn').addEventListener('click', closeExitConfirm);

  $('#saveLedgerOpening').addEventListener('click', () => {
    const a = Store.account(state.ledgerId);
    if (!a) return;
    const value = parseFloat($('#ledgerOpening').value) || 0;
    Store.updateAccount(a.id, { opening: value });
    renderCurrent();
    toast('Opening balance updated');
  });

  document.addEventListener('keydown', (e) => {
    const modalOpen = $$('.modal-overlay').some((o) => !o.hidden);
    const typing =
      !!document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('#searchInput').focus();
      $('#searchInput').select();
      return;
    }

    if (!$('#exitModal').hidden) {
      if (e.key === 'y' || e.key === 'Y') {
        quitApp();
      } else if (e.key === 'n' || e.key === 'N' || e.key === 'Escape') {
        closeExitConfirm();
      }
      return;
    }

    if (e.code === 'F2') {
      if (modalOpen || !$('#ledgerOverlay').hidden || state.suggest.side) return;
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) openPeriodModal();
      else openDateModal();
      return;
    }

    if (!$('#globalResults').hidden) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveGlobalResults(1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveGlobalResults(-1);
        return;
      }
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        activateGlobalResult();
        return;
      }
    }

    if (e.key === 'Escape') {
      if (modalOpen) {
        $$('.modal-overlay').forEach((o) => {
          if (!o.hidden) closeModal(o);
        });
        return;
      }
      if (!$('#ledgerOverlay').hidden) {
        closeLedger();
        return;
      }
      if (state.view === 'reports' && state.report) {
        closeReport();
        return;
      }
      if (state.suggest.side) {
        hideLedgerSuggestions();
        return;
      }
      if (!$('#globalResults').hidden) {
        hideGlobalResults();
        return;
      }
      if (state.rowIndex >= 0) {
        clearRowNav();
        return;
      }
      if (typing) {
        // An input has (auto)focus — drop it first so the sidebar letter
        // shortcuts work again; don't navigate on this press. This runs before
        // the edit-cancel branch so Escape inside a field never wipes unsaved
        // form work in one stroke; blur first, cancel on the second press.
        e.preventDefault();
        document.activeElement.blur();
        return;
      }
      if (state.editingId) {
        const ret = state.editReturnTo;
        resetEntryForm();
        if (ret && PAGE_META[ret]) {
          showView(ret);
          return;
        }
        // If we came from the vouchers view (or don't know), just clear the form.
        return;
      }
      e.preventDefault();
      // Escape always returns straight to the dashboard (never one-by-one),
      // and on the dashboard it asks to shut the app down.
      if (state.view === 'dashboard') openExitConfirm();
      else showView('dashboard');
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
      if (modalOpen) return;
      e.preventDefault();
      goToEntry();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      if (modalOpen) {
        e.preventDefault();
        const overlay = $$('.modal-overlay').find((o) => !o.hidden);
        const form = overlay && overlay.querySelector('form');
        if (form) form.requestSubmit();
        return;
      }
      if (state.view !== 'vouchers') return;
      e.preventDefault();
      submitEntry();
      return;
    }

    if (!typing && !modalOpen && !state.suggest.side) {
      const rows = navRows();
      if (rows.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (state.rowIndex < 0) state.rowIndex = e.key === 'ArrowDown' ? 0 : rows.length - 1;
          else
            state.rowIndex = Math.max(
              0,
              Math.min(rows.length - 1, state.rowIndex + (e.key === 'ArrowDown' ? 1 : -1))
            );
          setRowNav(rows);
          return;
        }
        if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          state.rowIndex = e.key === 'Home' ? 0 : rows.length - 1;
          setRowNav(rows);
          return;
        }
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          if (state.rowIndex >= 0) {
            e.preventDefault();
            activateRowNav(rows[state.rowIndex]);
            return;
          }
        }
      }

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (state.view === 'vouchers' && !state.editingId) {
          e.preventDefault();
          focusFirstLedger();
          return;
        }
      }

      if (e.key && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!$('#ledgerOverlay').hidden) return;
        const view = NAV_KEYS[e.key.toLowerCase()];
        if (view) {
          const ae = document.activeElement;
          if (ae && typeof ae.closest === 'function' && ae.closest('.nav-item')) ae.blur();
          showView(view);
          return;
        }
      }
    }

    // Letter shortcuts (d/v/g/r/a/s) also work while focus is inside a form
    // field — blur the active element first so the user never has to press Esc
    // just to switch sections. This only applies when the active element is not
    // a text input/textarea/select where the character would be typed (e.g.
    // narration, ledger search, voucher number).
    if (
      !modalOpen &&
      !state.suggest.side &&
      e.key &&
      e.key.length === 1 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      typing
    ) {
      const ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
      const view = NAV_KEYS[e.key.toLowerCase()];
      if (view && $('#ledgerOverlay').hidden) {
        if (ae && typeof ae.blur === 'function') ae.blur();
        showView(view);
        return;
      }
    }

    // Alt+digit switches voucher type. It must keep working while the user is
    // mid-typing an account name (or any other entry field) — Alt+digit never
    // inserts a printable character, so there is nothing to protect from the
    // combo. Ignore it in unrelated text fields (e.g. the global search box),
    // while editing an existing voucher, or while a modal is open.
    const activeEl = document.activeElement;
    const inEntryForm =
      !!activeEl && typeof activeEl.closest === 'function' && !!activeEl.closest('#entryForm');
    if (
      e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      state.view === 'vouchers' &&
      !state.editingId &&
      !modalOpen &&
      (!typing || inEntryForm)
    ) {
      let idx = -1;
      if (e.code && /^Digit[1-4]$/.test(e.code)) idx = Number(e.code.slice(5)) - 1;
      else if (['1', '2', '3', '4'].includes(e.key)) idx = Number(e.key) - 1;
      if (idx >= 0) {
        e.preventDefault();
        hideLedgerSuggestions();
        setEntryType(['Payment', 'Receipt', 'Contra', 'Journal'][idx], { keepValid: true });
      }
    }
  });

  $('#newAccountBtn').addEventListener('click', () => openAccountModal());

  $('#calDateBtn').addEventListener('click', openDateModal);
  $('#calPeriodBtn').addEventListener('click', openPeriodModal);

  $('#dateForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('#bookDateInput').value;
    if (!val) {
      $('#dateModalError').textContent = 'Choose a date.';
      $('#dateModalError').hidden = false;
      return;
    }
    state.bookDate = val;
    // Choosing today means "follow the calendar again"; any other date is an
    // explicit pin that the auto-date sync must leave alone.
    state.bookDatePinned = val !== todayISO();
    Prefs.setBookDate(val);
    Prefs.setBookDatePinned(state.bookDatePinned);
    const entryForm = $('#entryForm');
    if (!state.editingId) entryForm.date.value = val;
    closeModal($('#dateModal'));
    renderTopbarCal();
    toast(
      state.bookDatePinned
        ? `Booking date pinned to ${fmtDate(val)}`
        : 'Booking date follows today'
    );
  });

  $('#dateTodayBtn').addEventListener('click', () => {
    $('#bookDateInput').value = todayISO();
  });

  $('#periodForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const from = $('#periodFromInput').value;
    const to = $('#periodToInput').value;
    if (!from || !to) {
      $('#periodModalError').textContent = 'Choose both start and end dates.';
      $('#periodModalError').hidden = false;
      return;
    }
    if (from > to) {
      $('#periodModalError').textContent = '“From” must be before “To”.';
      $('#periodModalError').hidden = false;
      return;
    }
    state.period = { from, to };
    Prefs.setPeriod(state.period);
    // Clear any validation error a failed attempt left visible — a successful
    // submit must not keep the stale "out of range" message in the modal for
    // the next time it opens.
    $('#periodModalError').hidden = true;
    closeModal($('#periodModal'));
    renderTopbarCal();
    renderCurrent();
    toast(`Reporting period ${fmtDate(from)} – ${fmtDate(to)}`);
  });

  $('#periodClearBtn').addEventListener('click', () => {
    state.period = null;
    Prefs.setPeriod(null);
    closeModal($('#periodModal'));
    renderTopbarCal();
    renderCurrent();
    toast('Reporting period cleared — All time');
  });

  $('#periodThisMonthBtn').addEventListener('click', () => {
    const now = new Date();
    const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const lastOfMonth = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${lastDay.getDate()}`;
    $('#periodFromInput').value = firstOfMonth;
    $('#periodToInput').value = lastOfMonth;
    state.period = { from: firstOfMonth, to: lastOfMonth };
    Prefs.setPeriod(state.period);
    closeModal($('#periodModal'));
    renderTopbarCal();
    renderCurrent();
    toast(`Reporting period ${fmtDate(firstOfMonth)} – ${fmtDate(lastOfMonth)}`);
  });

  $('#periodLastMonthBtn').addEventListener('click', () => {
    const now = new Date();
    // Previous month, not the current one: (month - 1) — JS normalises month
    // -1 to December of the previous year. (This previously produced
    // {from: 1st of current month, to: last of previous month} — a reversed,
    // invalid range — whenever the window ran, mid-month.)
    const firstOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDayOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    const firstLastMonth = `${firstOfLastMonth.getFullYear()}-${String(firstOfLastMonth.getMonth() + 1).padStart(2, '0')}-01`;
    const lastLastMonth = `${lastDayOfLastMonth.getFullYear()}-${String(lastDayOfLastMonth.getMonth() + 1).padStart(2, '0')}-${lastDayOfLastMonth.getDate()}`;
    $('#periodFromInput').value = firstLastMonth;
    $('#periodToInput').value = lastLastMonth;
    state.period = { from: firstLastMonth, to: lastLastMonth };
    Prefs.setPeriod(state.period);
    closeModal($('#periodModal'));
    renderTopbarCal();
    renderCurrent();
    toast(`Reporting period ${fmtDate(firstLastMonth)} – ${fmtDate(lastLastMonth)}`);
  });

  $('#voucherTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.vtab');
    if (!tab || state.editingId) return;
    setEntryType(tab.dataset.type, { keepValid: true });
  });

  $('#entryForm').addEventListener('input', (e) => {
    const el = e.target;
    if (el.name === 'amount') {
      const amount = parseFloat(el.value);
      $('#amountWords').textContent = amount > 0 ? `Rupees ${numToWords(amount)} Only` : '';
    }
    if (el.name === 'dr' || el.name === 'cr') {
      resolveLedger(el.name);
      renderSideSuggestions(el.name);
    }
    updateBalanceHints();
  });

  for (const side of ['dr', 'cr']) {
    const inp = sideInput(side);
    inp.addEventListener('focus', () => renderSideSuggestions(side));
    inp.addEventListener('blur', () => {
      setTimeout(() => {
        if (state.suggest.side === side) hideLedgerSuggestions();
      }, 130);
    });
  }

  $('#entryForm').addEventListener('mousedown', (e) => {
    const item = e.target.closest('.suggest-item[data-suggest-id]');
    if (!item) return;
    e.preventDefault();
    const idx = state.suggest.list.findIndex((a) => a.id === item.dataset.suggestId);
    if (idx >= 0) state.suggest.index = idx;
    selectSideSuggestion();
  });

  $('#entryForm').addEventListener('mouseover', (e) => {
    const item = e.target.closest('.suggest-item[data-suggest-id]');
    if (!item || state.suggest.index < 0) return;
    const idx = state.suggest.list.findIndex((a) => a.id === item.dataset.suggestId);
    if (idx >= 0 && state.suggest.index !== idx) {
      state.suggest.index = idx;
      highlightSuggestIndex();
    }
  });

  $('#entryForm').addEventListener('change', (e) => {
    const el = e.target;
    if (el.name === 'dr' || el.name === 'cr') {
      resolveLedger(el.name, { commit: true });
    }
    updateBalanceHints();
  });

  $('#entryForm').addEventListener('keydown', (e) => {
    const el = e.target;

    if (state.suggest.side) {
      const list = state.suggest.list;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.suggest.index = Math.min(list.length - 1, state.suggest.index + 1);
        highlightSuggestIndex();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.suggest.index = Math.max(0, state.suggest.index - 1);
        highlightSuggestIndex();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        selectSideSuggestion();
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        hideLedgerSuggestions();
        return;
      }
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        selectSideSuggestion();
        return;
      }
    }

    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON') return;
      e.preventDefault();
      advanceField(el);
      return;
    }

    if (e.key === 'Backspace' && el.tagName !== 'BUTTON') {
      if (String(el.value || '') === '') {
        e.preventDefault();
        retreatField(el);
      }
    }
  });

  $('#entryForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitEntry();
  });

  $('#clearEntry').addEventListener('click', () => {
    resetEntryForm();
    focusFirstLedger();
  });

  $('#undoLast').addEventListener('click', () => {
    const s = state.lastSaved;
    if (!s) return;
    const v = Store.db.vouchers.find((x) => x.id === s.id);
    hideLastSaved();
    if (v) {
      Store.deleteVoucher(v.id);
      state.editingId = null;
      $('#entryError').hidden = true;
      $('#saveEntryBtn').textContent = 'Save Entry';
      setEntryType(v.type, { resetAccounts: false });
      const f = $('#entryForm');
      f.no.value = v.no;
      f.date.value = v.date;
      setSide('dr', v.dr);
      setSide('cr', v.cr);
      f.amount.value = v.amount;
      f.narration.value = v.narration || '';
      $('#amountWords').textContent = v.amount > 0 ? `Rupees ${numToWords(v.amount)} Only` : '';
      updateBalanceHints();
    }
    renderCurrent();
    toast('Entry undone — edit and save again');
    focusFirstLedger();
  });

  $('#accountForm').group.addEventListener('change', () => {
    const f = $('#accountForm');
    populateCategoryOptions(f.group.value, defaultCategory(f.group.value, f.type.value), false);
    f.liquid.value = isLiquidType(f.type.value) ? '1' : '0';
    syncLiquidField();
  });

  $('#accountForm').category.addEventListener('change', syncLiquidField);

  $('#accountForm').type.addEventListener('change', () => {
    const f = $('#accountForm');
    populateCategoryOptions(f.group.value, defaultCategory(f.group.value, f.type.value), false);
    f.liquid.value = isLiquidType(f.type.value) ? '1' : '0';
    syncLiquidField();
  });

  $('#accountForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('#accountError');
    const name = f.name.value.trim();
    const id = f.id.value;

    err.hidden = true;
    if (!name) {
      err.textContent = 'Enter an account name.';
      err.hidden = false;
      return;
    }
    if (Store.db.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase() && a.id !== id)) {
      err.textContent = 'An account with this name already exists.';
      err.hidden = false;
      return;
    }

    if (id) {
      Store.updateAccount(id, {
        name,
        group: f.group.value,
        type: f.type.value,
        category: f.category.value || defaultCategory(f.group.value, f.type.value),
        liquid: f.liquid.value === '1',
        opening: Number.isFinite(parseFloat(f.opening.value)) ? parseFloat(f.opening.value) : 0,
      });
      toast('Account updated');
    } else {
      Store.addAccount({
        id: Store.nextAccountId(),
        name,
        group: f.group.value,
        type: f.type.value,
        category: f.category.value || defaultCategory(f.group.value, f.type.value),
        liquid: f.liquid.value === '1',
        opening: Number.isFinite(parseFloat(f.opening.value)) ? parseFloat(f.opening.value) : 0,
      });
      toast('Account created');
    }

    closeModal($('#accountModal'));
    syncLedgerFields({ preserve: true });
    renderCurrent();
  });

  $('#accountChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.accountFilter = chip.dataset.filter;
    $$('#accountChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderAccounts();
  });

  $('#registerChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.reportFilter = chip.dataset.filter;
    $$('#registerChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderRegister();
  });

  $('#searchInput').addEventListener('input', (e) => {
    state.search = e.target.value.trim();
    if (state.view === 'accounts' || state.view === 'register') renderCurrent();
    renderGlobalResults();
  });

  $('#searchInput').addEventListener('focus', renderGlobalResults);

  // Enter activates the highlighted result (when there is one) and always
  // clears the box. This also covers filter views, where the results panel is
  // hidden but the query is still filtering the list below.
  $('#searchInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (!$('#globalResults').hidden) activateGlobalResult();
    else clearGlobalSearch();
    $('#searchInput').blur();
  });

  $('#searchClear').addEventListener('click', () => {
    clearGlobalSearch();
    $('#searchInput').focus();
  });

  $('#globalResults').addEventListener('mousedown', (e) => {
    e.preventDefault();
    const acc = e.target.closest('[data-result-account]');
    if (acc) {
      clearGlobalSearch();
      openLedger(acc.dataset.resultAccount);
      return;
    }
    const vch = e.target.closest('[data-result-voucher]');
    if (vch) {
      clearGlobalSearch();
      startEditVoucher(vch.dataset.resultVoucher);
    }
  });

  // The results panel is a body-level fixed element, so it also needs an
  // explicit "click outside clears it" rule — clicking a dashboard card or any
  // other control must not leave a query (and its floating panel) behind.
  // Hide on mousedown (so the panel never covers the click), but only clear
  // on click: clearing re-renders filtered lists, which must happen after the
  // clicked control has received its own click event.
  document.addEventListener('mousedown', (e) => {
    const searchBox = $('#searchBox');
    if (searchBox && searchBox.contains(e.target)) return;
    const results = $('#globalResults');
    if (results && results.contains(e.target)) return;
    hideGlobalResults();
  });
  document.addEventListener('click', (e) => {
    const searchBox = $('#searchBox');
    if (searchBox && searchBox.contains(e.target)) return;
    const results = $('#globalResults');
    if (results && results.contains(e.target)) return;
    const input = $('#searchInput');
    if (!state.search && (!input || !input.value)) return;
    clearGlobalSearch();
  });

  // The panel is anchored to the search box rect; re-anchor when the window
  // is resized while results are showing.
  window.addEventListener('resize', () => {
    const box = $('#globalResults');
    if (box && !box.hidden) anchorGlobalResults();
  });

  $('#numberingSegment').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-numbering]');
    if (!btn) return;
    Prefs.setNumbering(btn.dataset.numbering);
    renderNumberingSetting();
    applyNoFieldState();
    assignVoucherNo({ clear: true });
    toast('Numbering mode updated');
  });

  $('#renumberBtn').addEventListener('click', () => {
    if (!Store.db.vouchers.length) {
      toast('No vouchers to rearrange');
      return;
    }
    if (!confirm('Rearrange all voucher numbers in date order? Existing numbers will be replaced.')) {
      return;
    }
    const count = Store.renumberAll();
    if (state.editingId) {
      const v = Store.db.vouchers.find((x) => x.id === state.editingId);
      if (v) $('#entryForm').no.value = v.no;
    } else {
      assignVoucherNo({ clear: false });
    }
    renderCurrent();
    toast(`${count} voucher numbers rearranged`);
  });

  $('#backupDataBtn').addEventListener('click', async () => {
    if (!window.ledger || !window.ledger.backupData) {
      toast('Backup is available in the desktop app', 'error');
      return;
    }
    const res = await window.ledger.backupData();
    if (res && res.ok) toast('Backup saved to ' + (res.path || 'file'), 'success');
    else if (res && res.error) toast('Backup failed: ' + res.error, 'error');
  });

  $('#restoreDataBtn').addEventListener('click', async () => {
    if (!window.ledger || !window.ledger.restoreData) {
      toast('Restore is available in the desktop app', 'error');
      return;
    }
    if (!confirm('Restore from a backup file? Current books will be replaced after a safety copy is kept.')) {
      return;
    }
    await Store.flushNow();
    const res = await window.ledger.restoreData();
    if (res && res.ok) {
      toast('Backup restored — reloading');
      setTimeout(() => window.location.reload(), 700);
    } else if (res && res.error) {
      toast('Restore failed: ' + res.error, 'error');
    }
  });
}

function init() {
  Store.notify = toast;
  const platform = (window.ledger && window.ledger.platform) || '';
  if (platform) document.documentElement.classList.add(`platform-${platform}`);
  window.addEventListener('pagehide', () => {
    if (typeof Store.flushNow === 'function') Store.flushNow();
  });
  const versionLabel = document.getElementById('appVersionLabel');
  if (versionLabel) {
    const v = window.ledger && window.ledger.appVersion;
    versionLabel.textContent = v ? `v${v}` : 'dev';
  }
  Store.load();
  const storageLabel = document.getElementById('appStorageLabel');
  if (storageLabel) {
    storageLabel.textContent = Store.backend === 'sqlite' ? 'Local SQLite' : 'LocalStorage mode';
  }
  const pinnedDate = Prefs.bookDate();
  state.bookDatePinned = Prefs.bookDatePinned() && !!pinnedDate;
  state.bookDate = (state.bookDatePinned && pinnedDate) || todayISO();
  state.period = Prefs.period();
  initTheme();
  wireEvents();
  syncLedgerFields({ preserve: false });
  renderTopbarCal();
  resetEntryForm();
  startAutoDate();
  showView('dashboard');
}

document.addEventListener('DOMContentLoaded', init);
