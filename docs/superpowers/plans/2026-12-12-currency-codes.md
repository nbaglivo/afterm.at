# Currency Codes Next to Amounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every amount the web app displays reads `CODE number`, like `ARS 42.500,00`, instead of a symbol.

**Architecture:** All displayed amounts go through `money()` in `apps/web/src/look.ts`. Change only that function: format with `Intl.NumberFormat` as today, drop the currency symbol and the spacing around it from `formatToParts`, and put the ISO code plus a non-breaking space in front.

**Tech Stack:** TypeScript, React, Vitest, `Intl.NumberFormat`.

**Spec:** `docs/superpowers/specs/2026-12-12-currency-codes-design.md`

## Global Constraints

- Output shape: `${currency} ${number}`, with the code always first, EUR included.
- The number keeps its currency's convention: separators from `CURRENCY_LOCALE` (fallback `en`), decimals from `currencyDecimals`.
- `currencySymbol()` stays as it is (the big amount field keeps the symbol).
- Server and MCP formatting (`formatAmount`) are not touched.

## Review Focus

- Negative amounts: `money(-543, 'EUR')` must keep the sign, as `EUR -5,43`, not drop it or give `EUR - 5,43`.
- Zero: `money(0, 'ARS')` gives `ARS 0,00` (home tiles show zero).
- No-decimal currencies: `money(500, 'JPY')` gives `JPY 500`.
- Currencies outside `CURRENCY_LOCALE` whose locale already prints the code (KWD): no doubled code, `KWD 1.234`.
- Text built around amounts (`you lent …`, `Record … payment`, `Te deben …`) still reads right: covered by updating the page tests' expected strings.

---

### Task 1: `money()` prints the code first

**Files:**
- Modify: `apps/web/src/look.ts` (`money`, and its doc comment)
- Test: `apps/web/src/look.test.ts`, `apps/web/src/pages.test.tsx:383-388,561-562,571,647`, `apps/web/src/group.test.tsx:88,92,136-137,190`

**Interfaces:**
- Produces: `money(minor: number, currency: string): string`, same signature, new output.

- [ ] **Step 1: Rewrite the `money` tests in `look.test.ts`**

Keep the `plain` helper (it turns any whitespace, the NBSP included, into a space).

```ts
it('puts the code first, keeping the currency own number convention', () => {
  expect(plain(money(123450, 'USD'))).toBe('USD 1,234.50');
  expect(plain(money(123450, 'ARS'))).toBe('ARS 1.234,50');
  expect(plain(money(543, 'EUR'))).toBe('EUR 5,43');
});
it('joins code and number with a non-breaking space', () => {
  expect(money(543, 'EUR')).toBe('EUR 5,43');
});
it('handles zero, negatives, no-decimal and unlisted currencies', () => {
  expect(plain(money(0, 'ARS'))).toBe('ARS 0,00');
  expect(plain(money(-543, 'EUR'))).toBe('EUR -5,43');
  expect(plain(money(500, 'JPY'))).toBe('JPY 500');
  expect(plain(money(1500, 'GBP'))).toBe('GBP 15.00');
  expect(plain(money(1234, 'KWD'))).toBe('KWD 1.234');
});
```

Keep the `CURRENCY_LOCALE` and `currencySymbol` assertions unchanged.

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run apps/web/src/look.test.ts`
Expected: FAIL, with received values like `$1,234.50`.

- [ ] **Step 3: Change `money` in `look.ts`**

Build the number from `formatToParts`, leaving out the `currency` and `literal` parts and trimming the result, then return `` `${currency} ${number}` ``. Update the doc comment examples to `"USD 1,234.50", "ARS 1.234,50", "EUR 54,30", "JPY 500"`.

- [ ] **Step 4: Run them and watch them pass**

Run: `npx vitest run apps/web/src/look.test.ts`
Expected: PASS.

- [ ] **Step 5: Update the page tests' expected amounts**

In `pages.test.tsx` and `group.test.tsx`, rewrite each formatted amount in the lines listed above into the new form. For example, `'96,20 €'` becomes `'EUR 96,20'`, `'+ $5.00'` becomes `'+ USD 5.00'`, `'Te deben $96.20'` becomes `'Te deben USD 96.20'`, and `'Record 3,00 € payment'` becomes `'Record EUR 3,00 payment'`. Where the test matches plain text with a normal space, use ` ` between code and number (or the regex/normaliser the file already uses).

- [ ] **Step 6: Run the whole suite and the type check**

Run: `npm test && npm run typecheck`
Expected: all tests pass, no type errors.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/look.ts apps/web/src/look.test.ts apps/web/src/pages.test.tsx apps/web/src/group.test.tsx
git commit -m "feat: show the currency code before every amount"
```
