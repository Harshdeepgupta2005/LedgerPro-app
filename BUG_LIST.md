# LedgerPro — Bug List & Fixes

**App:** LedgerPro (Electron desktop ledger)  
**Version:** 1.9.0  
**Prepared:** 2026-11-06  
**Updated:** 2026-12-06 (v1.9.0 installed: Tally-style drill-down in every report)

---

## Test results (all green)

| Suite | Result | Checks |
|-------|--------|--------|
| Unit tests (`node --test`) | ✅ PASS | 33/33 |
| ESLint | ✅ CLEAN | 0 errors |
| DOM audit (`test-dom-audit.js`) | ✅ PASS | 98/98 IDs resolve |
| Reports harness (`test-reports.js`) | ✅ REPORTS_OK | 132 checks |
| Period harness (`test-period.js`) | ✅ PERIOD_OK | 74 checks |
| Export harness (`test-export.js`) | ✅ EXPORT_OK | 48 CSV + 48 PDF |
| Persistence harness (`test-persistence.js`) | ✅ PERSISTENCE_OK | all round-trips |
| Smoke harness (`LEDGERPRO_SMOKE=1`) | ✅ SMOKE_OK | full app flow |

---

## Bugs fixed

### BUG-001 — Seed fingerprint ignores `category` and `liquid` fields ✅ FIXED
**Files:** `js/ledger-core.js`, `scripts/smoke-fixture.js`  
Added `category` and `liquid` to `SAMPLE_BOOK_FINGERPRINT.accounts` and to the comparison in `isSeededSampleBook()`. Also added matching `liquid` fields to the smoke-fixture.js accounts so the fingerprint test still passes.

### BUG-002 — `db.save()` allows `dr === cr` (self-referencing vouchers) ✅ FIXED
**File:** `db.js`  
Added `if (String(v.dr) === String(v.cr)) throw new Error(...)` to the voucher validation loop in `db.save()`.

### BUG-003 — Override-number edit: generated voucher number not echoed back ✅ FIXED
**File:** `js/app.js`  
Added `f.no.value = no;` after computing the generated voucher number in the editing branch of `submitEntry()`.

### ISSUE-001 — `state.editReturnTo` used but never declared ✅ FIXED
**File:** `js/views.js`  
Added `editReturnTo: null` to the `state` object declaration.

### ISSUE-002 — `Store.load()` marks backend `sqlite` when data came from localStorage ✅ FIXED
**File:** `js/data.js`  
Changed `this.backend = 'sqlite'` to `this.backend = 'localstorage'` in the localStorage restore branch of `load()`. The backend is correctly upgraded to `'sqlite'` by `flushNow()` only after a successful disk write.

### ISSUE-003 — Sub-paise amounts can pass voucher validation ✅ FIXED
**File:** `js/app.js`  
Added validation in `submitEntry()`: `Math.round(amount * 100) / 100 !== amount` rejects amounts with more than 2 decimal places.

### BUG-004 — P&L included opening balances instead of only the selected period ✅ FIXED
**Files:** `js/ledger-core.js`, `js/views.js`, `css/modern.css`  
`plFigures()` now uses a single period-only helper (`accountFlow` / `periodFigures`) for both line items and totals: only vouchers dated inside `[from, to]` count. Nominal openings and earlier results are carried to the Balance Sheet as a new **Brought-forward profit/loss** row alongside the current-period **Profit & Loss A/c** row, so the sheet still balances while the P&L answers exactly "how much did I earn/spend in this period?". The cash-flow profit line uses the same figure, removing the three conflicting profit definitions. Dashboard cards in period mode follow the same contract.

### BUG-005 — Sticky report headers let scrolled rows show through ✅ FIXED
**Files:** `css/modern.css`, `scripts/test-reports.js`  
The sticky `.rpt-bs-head` used a gradient ending in `transparent`, so while scrolling the Balance Sheet (and P&L), account names and amounts appeared through the fixed panel labels. The gradient now blends opaque `--primary` into opaque `--surface-2`, keeping the tint in both themes while hiding rows cleanly. Added harness checks that verify every sticky header is visually opaque.

---

## New features implemented

### Feature 1: Auto Date update system ✅ IMPLEMENTED
**Files:** `js/app.js`, `js/views.js`, `js/ui.js`  
`startAutoDate()` keeps the booking date on the current calendar day. It syncs every 30 seconds and immediately when the window regains focus or becomes visible (catching up after sleep).  
- A date explicitly chosen via the F2 booking-date modal is stored with a `bookDatePinned` flag and respected until the user sets it back to today.
- Choosing today in the dialog resumes automatic following.
- The voucher form date is updated only when it still matched the previous automatic date, so in-progress edits are never clobbered.

### Feature 2: Change voucher type without pressing Esc ✅ IMPLEMENTED
**File:** `js/app.js`  
Alt+digit (⌥1–⌥4) now switches the voucher type even while focus is inside the entry form (ledger, amount or narration) and while the ledger suggestion list is open. The suggestion list is dismissed and invalid sides are cleared safely.

### Feature 3: Search bar clears after Enter or an outside click ✅ IMPLEMENTED
**Files:** `js/app.js`, `js/views.js`  
Pressing Enter in the search box activates the highlighted result (if any) and always clears the query. Clicking anywhere outside the search box or results panel also clears it, including in the Accounts/Register filter views.

### Feature 4: Grouped Balance Sheet with category subtotals ✅ IMPLEMENTED
**Files:** `js/views.js`, `css/modern.css`, `scripts/test-reports.js`, `scripts/test-period.js`  
The Balance Sheet now presents accounts in maturity/liquidity groups with a subtotal for each group:
- **Assets:** Non-Current Assets · Current Non-Liquid Assets · Current Liquid Assets
- **Liabilities & Equity:** Non-Current Liability · Current Liability

Brought-forward profit/loss and the current-period Profit & Loss A/c rows sit inside the Non-Current Liability group, so equity is shown where it belongs and the two group subtotals on that side still reconcile to the panel total. Current-liquid classification uses the raw Cash/Bank account type, matching the cash-flow statement's definition and avoiding stale `liquid` flags on receivables.

### Feature 5: Balance Sheet drill-down (v1.8.0) ✅ IMPLEMENTED
**Files:** `js/views.js`, `js/app.js`, `js/ledger-core.js`, `index.html`, `css/modern.css`, `scripts/test-reports.js`  
Every Balance Sheet account line opens its ledger, and the **Brought-forward profit/loss** row opens an itemised panel of the nominal openings plus prior-period results behind it. Each item links to its ledger, and Esc closes the ledger/panel back to the Balance Sheet.

### Feature 6: Drill-down in every report (v1.9.0) ✅ IMPLEMENTED
**Files:** `js/views.js`, `js/app.js`, `js/ledger-core.js`, `index.html`, `css/modern.css`, `eslint.config.js`, `scripts/test-reports.js`, `test/ledger-core.test.js`  
Generalised the Balance Sheet panel into one shared `#drillModal` and wired the same interaction into Trial Balance, Profit & Loss and Cash Flow:
- Account lines open their ledger in every report.
- The Trial Balance total opens its debit/credit account split.
- The P&L net line opens the income and expenses behind it, signed so the rows sum to the printed figure.
- Cash Flow activity lines open their ledger; the profit line, activity totals, net change, and opening/closing cash balances open itemised panels.

Esc closes the ledger first and then the panel, always returning to the report that was open. New pure helpers (`trialBalanceBreakdown`, `profitLossBreakdown`) keep panel totals anchored to the same maths the reports print, and cash-flow lines now carry account ids for ledger links.

---

## Test updates

**File:** `scripts/test-persistence.js`  
Updated the persistence round-trip test to use two distinct accounts (`acc1`/`acc2`) for the voucher's debit/credit sides, since `db.save()` now correctly rejects `dr === cr`. Updated account-length assertions accordingly.

**File:** `eslint.config.js`  
Added `setInterval` and `clearInterval` to browser globals.

**Files:** `test/reports-math.test.js`, `scripts/test-reports.js`, `scripts/test-period.js`, `scripts/smoke.js`  
Rewrote the report-math contract tests for the period-only P&L / brought-forward equity model (openings never enter the P&L; Balance Sheet assets = liabilities + brought-forward + current profit + suspense). Updated the Electron harness expectations to the same contract and added checks for the new `data-total-brought` row. Added ESLint globals for the new ledger-core helpers.

The reports and period harnesses now also read `data-subtotal-<bucket>` amounts and assert that the new Balance Sheet group subtotals sum to each panel's grand total. They also verify the drill-down contract on every report: account rows open the right ledger, aggregate rows open the shared panel, panel items sum to the printed total, and Esc returns to the report. The reports harness additionally checks that sticky report headers are visually opaque (132 checks total; period harness 74 checks). New unit tests cover `profitLossBreakdown` and `trialBalanceBreakdown` (33 tests total).