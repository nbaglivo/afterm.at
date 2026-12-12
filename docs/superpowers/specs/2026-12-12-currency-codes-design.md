# Currency codes next to amounts

## Why

USD and ARS both print as "$", so in a group with both (a trip to Bariloche paid
partly in dollars) you can't tell amounts apart.

## What

Every displayed amount shows the ISO code in place of the symbol: `ARS 42.500,00`,
`USD 214.00`, `EUR 41,20`, `JPY 500`. Chosen from HTML mocks (style B).

- The number keeps its currency's own convention (decimal and thousands
  separators from `CURRENCY_LOCALE`, decimals from `currencyDecimals`).
- The code always comes first, for every currency, EUR included.
- It applies everywhere `money()` is used: home headline, tiles and "others" line,
  group card chips, group "spent" line, ledger, balances, settle up, expense form
  shares, expense page summary and history, delete dialog.
- Code and number are joined by a non-breaking space, so they never wrap apart.

## Non-goals

- The big amount field in the expense form keeps its symbol (`currencySymbol`): the
  currency picker sits right next to it.
- Assistant (MCP) replies are unchanged; they already write `42500.00 ARS`.
- No styling change: the code is plain text in the amount's own font.

## Approaches

- **Change `money()` in `apps/web/src/look.ts`** (picked): one place, every screen
  follows. Format with `Intl.NumberFormat` as today, then drop the currency part
  and its spacing from `formatToParts` and prefix the code.
- A second helper used only on some screens: rejected, the point is consistency.
- `currencyDisplay: 'code'`: rejected, it puts the code after the number in
  es-ES / es-AR (`41,20 EUR`), not first.

## Left to the builder

- Update `look.test.ts` expectations and any page tests that match formatted
  amounts.
