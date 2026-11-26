// Report-aggregation contract tests.
//
// views.js renders the trial balance, P&L, balance sheet and cash flow from
// ledger-core primitives. These tests replicate that exact aggregation on
// hand-computed fixtures and assert the invariants an accountant takes for
// granted:
//   1. a trial balance must balance (total debits == total credits),
//   2. the P&L counts ONLY vouchers inside the selected period — no openings,
//   3. nominal openings and earlier results go to the Balance Sheet as
//      brought-forward profit/loss, so assets == liabilities + brought + profit,
//   4. the cash-flow profit line is that same period-only P&L net, and the
//      statement reconciles: (A+B+C) == change == closing-opening.
//
// The fixture deliberately puts a non-zero OPENING on an income account: it
// must never leak into the current period's P&L, but it must still show up on
// the Balance Sheet.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const core = require('../js/ledger-core.js');
const {
  accountBalance,
  accountFlow,
  periodFigures,
  nominalOpeningEquity,
  broughtForwardProfit,
  round2,
  cashFlowStatement,
} = core;

const ACC = (id, group, opening, extra = {}) => ({ id, group, opening, type: 'Other', ...extra });

// Balanced opening set that INCLUDES an income account opening:
//   debit-normal openings   350 (cash)
//   credit-normal openings  300 (capital) + 50 (sales) = 350 ✓
function fixtureAccounts() {
  return [
    ACC('acc-cash', 'Assets', 350, { type: 'Cash', category: 'Current Assets', liquid: true }),
    ACC('acc-capital', 'Liabilities', 300, { category: 'Equity' }),
    ACC('acc-sales', 'Income', 50, { category: 'Revenue from Operations' }),
    ACC('acc-rent', 'Expenses', 0, { category: 'Other Expenses' }),
  ];
}

const FIXTURE_VOUCHERS = [
  // rent paid in cash (January)
  { id: 'v1', dr: 'acc-rent', cr: 'acc-cash', amount: 100, date: '2026-01-05', type: 'Payment' },
  // cash sale (February)
  { id: 'v2', dr: 'acc-cash', cr: 'acc-sales', amount: 200, date: '2026-02-05', type: 'Receipt' },
  // asset-to-asset movement (must not disturb any of the four totals)
  { id: 'v3', dr: 'acc-cash', cr: 'acc-cash', amount: 0, date: '2026-03-01', type: 'Contra' },
];

const FEB = { from: '2026-02-01', to: '2026-02-28' };

function expectedBalances(accounts, vouchers, opts) {
  const bal = {};
  for (const a of accounts) bal[a.id] = accountBalance(vouchers, a, opts);
  return bal;
}

test('round2: two-decimal, sign-aware, dust-free', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1308900.0000000003), 1308900);
  assert.equal(round2(-100.00000000012), -100);
  assert.equal(round2(0.005), 0.01);
  assert.equal(round2(-0.005), -0.01); // half away from zero — matches Intl halfExpand
  assert.equal(round2(1.9999999999), 2);
});

test('trial balance balances even with an opening on an income account', () => {
  const accounts = fixtureAccounts();
  const vouchers = FIXTURE_VOUCHERS;
  const bals = expectedBalances(accounts, vouchers);

  let debitTotal = 0;
  let creditTotal = 0;
  for (const a of accounts) {
    const bal = bals[a.id];
    if (round2(bal) === 0) continue; // views.js hides zero-printing rows
    const isDr = core.isDebitNormal(a) ? bal >= 0 : bal < 0;
    if (isDr) debitTotal += Math.abs(round2(bal));
    else creditTotal += Math.abs(round2(bal));
  }
  const dr = round2(debitTotal);
  const cr = round2(creditTotal);

  // cash 450 (Dr) + rent 100 (Dr) = 550 ; capital 300 (Cr) + sales 250 (Cr) = 550
  assert.equal(dr, 550);
  assert.equal(cr, 550);
  assert.ok(Math.abs(dr - cr) <= 0.01, 'trial balance must balance');
});

test('P&L counts only the selected period — openings stay off the statement', () => {
  const accounts = fixtureAccounts();
  const vouchers = FIXTURE_VOUCHERS;

  // All time: sale 200 (NOT 250 — the 50 opening is prior-period), rent 100.
  assert.deepEqual(periodFigures(accounts, vouchers), { income: 200, expense: 100, net: 100 });
  assert.deepEqual(periodFigures(accounts, vouchers, null), { income: 200, expense: 100, net: 100 });

  // February window: only the 200 cash sale; January's rent is not included.
  assert.deepEqual(periodFigures(accounts, vouchers, FEB), { income: 200, expense: 0, net: 200 });

  // January window: only the 100 rent expense, shown as a negative net.
  assert.deepEqual(periodFigures(accounts, vouchers, { from: '2026-01-01', to: '2026-01-31' }), {
    income: 0,
    expense: 100,
    net: -100,
  });

  // Future window with no vouchers is broken-even, not opening-driven.
  assert.deepEqual(periodFigures(accounts, vouchers, { from: '2031-01-01', to: '2031-01-31' }), {
    income: 0,
    expense: 0,
    net: 0,
  });
});

test('accountFlow matches the P&L line and handles reversals', () => {
  const accounts = fixtureAccounts();
  const vouchers = [
    ...FIXTURE_VOUCHERS,
    // A sales return in February reduces the month's income.
    { id: 'v4', dr: 'acc-sales', cr: 'acc-cash', amount: 25, date: '2026-02-10', type: 'Receipt' },
  ];

  const sales = accounts.find((a) => a.group === 'Income');
  const rent = accounts.find((a) => a.group === 'Expenses');
  assert.equal(accountFlow(sales, vouchers, FEB), 175); // 200 credit − 25 debit
  assert.equal(accountFlow(rent, vouchers, FEB), 0);

  const figs = periodFigures(accounts, vouchers, FEB);
  assert.equal(figs.income, accountFlow(sales, vouchers, FEB));
  assert.equal(figs.expense, accountFlow(rent, vouchers, FEB));
  assert.equal(figs.net, 175);
  assert.equal(accountFlow(null, vouchers, FEB), 0);
});

test('brought-forward profit carries openings AND earlier periods to the Balance Sheet', () => {
  const accounts = fixtureAccounts();
  const vouchers = FIXTURE_VOUCHERS;

  assert.equal(nominalOpeningEquity(accounts), 50); // Sales opening only
  assert.equal(broughtForwardProfit(accounts, vouchers), 50); // all time → openings only
  // February: 50 opening + January's ₹100 rent = −50 brought into the period.
  assert.equal(broughtForwardProfit(accounts, vouchers, FEB), -50);
  // An Expenses opening reduces brought-forward profit just like an expense.
  const withExpenseOpening = accounts.map((a) =>
    a.group === 'Expenses' ? { ...a, opening: 20 } : a
  );
  assert.equal(nominalOpeningEquity(withExpenseOpening), 30);
  assert.equal(broughtForwardProfit(withExpenseOpening, vouchers, FEB), -70);
});

test('balance sheet identity holds with period-only profit + brought-forward', () => {
  const accounts = fixtureAccounts();
  const vouchers = FIXTURE_VOUCHERS;

  const bals = expectedBalances(accounts, vouchers);
  const assets = round2(accounts.filter((a) => a.group === 'Assets').reduce((s, a) => s + bals[a.id], 0));
  const liabilities = round2(
    accounts.filter((a) => a.group === 'Liabilities').reduce((s, a) => s + bals[a.id], 0)
  );

  // All time: brought 50 + current profit 100 = the full nominal effect (150).
  const allTime = periodFigures(accounts, vouchers);
  assert.equal(round2(broughtForwardProfit(accounts, vouchers) + allTime.net), 150);
  assert.equal(round2(liabilities + 50 + allTime.net), assets); // 300 + 50 + 100 = 450

  // February window: −50 brought + 200 current profit = the same 150 position.
  const feb = periodFigures(accounts, vouchers, FEB);
  assert.equal(round2(broughtForwardProfit(accounts, vouchers, FEB) + feb.net), 150);
  assert.equal(
    round2(liabilities + broughtForwardProfit(accounts, vouchers, FEB) + feb.net),
    round2(
      accounts
        .filter((a) => a.group === 'Assets')
        .reduce((s, a) => s + accountBalance(vouchers, a, { to: FEB.to }), 0)
    )
  );
});

test('balance sheet exposes the opening gap via suspense (split profit rows intact)', () => {
  // Deliberately UNBALANCED opening set: cash opens at 300 instead of 350, so
  // the book is short by exactly 50 (like real books started with partial
  // openings). The BS presentation contract is:
  //   liabilities + brought-forward + current P&L + Opening Difference == assets
  const accounts = fixtureAccounts().map((a) => (a.id === 'acc-cash' ? { ...a, opening: 300 } : a));
  const vouchers = FIXTURE_VOUCHERS;
  const bals = expectedBalances(accounts, vouchers);

  const assets = round2(accounts.filter((a) => a.group === 'Assets').reduce((s, a) => s + bals[a.id], 0));
  const liabilities = round2(
    accounts.filter((a) => a.group === 'Liabilities').reduce((s, a) => s + bals[a.id], 0)
  );
  const brought = round2(broughtForwardProfit(accounts, vouchers));
  const profit = periodFigures(accounts, vouchers).net;
  const suspense = round2(assets - round2(liabilities + brought + profit));

  assert.equal(assets, 400);
  assert.equal(brought, 50); // carried in full, never inside the P&L
  assert.equal(profit, 100); // current-period figure intact and explicit
  assert.equal(suspense, -50); // exactly the opening gap (Tally-style line)
  assert.equal(round2(liabilities + brought + profit + suspense), assets);

  let openImb = 0;
  for (const a of accounts) openImb += core.isDebitNormal(a) ? Number(a.opening) || 0 : -(Number(a.opening) || 0);
  assert.equal(round2(openImb), -50);
});

test('cash flow uses the P&L profit line and reconciles (all time and windowed)', () => {
  const accounts = fixtureAccounts();
  const vouchers = FIXTURE_VOUCHERS;
  const cashAccounts = accounts.filter((a) => a.group === 'Assets' && a.type === 'Cash');

  for (const range of [null, FEB]) {
    const cf = cashFlowStatement(accounts, vouchers, range);
    const from = range ? range.from : null;
    const to = range ? range.to : null;
    const opening = round2(
      cashAccounts.reduce(
        (s, a) =>
          s + (from ? accountBalance(vouchers, a, { to: core.prevDate(from) }) : Number(a.opening) || 0),
        0
      )
    );
    const closing = round2(
      cashAccounts.reduce((s, a) => s + accountBalance(vouchers, a, to ? { to } : {}), 0)
    );

    assert.equal(cf.netProfit, periodFigures(accounts, vouchers, range).net);
    assert.equal(cf.balanced, true);
    assert.equal(round2(cf.cfo + cf.cfi + cf.cff), round2(cf.cashChange));
    assert.equal(round2(cf.cashChange), round2(closing - opening));
  }
});
