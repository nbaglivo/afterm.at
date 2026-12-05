import { l } from '@atproto/lex';
import { at } from './lexicon/index.ts';

// Declared by hand, not generated: the alpha's `lex build` emits a space type
// of several collections that TypeScript cannot type (bluesky-social/atproto#6085).
// Mirrors lexicons/at/afterm/ledger.json.
export const ledgerSpace = l.space('literal:self', 'at.afterm.ledger', [
  at.afterm.expense.main,
  at.afterm.payment.main,
  at.afterm.revision.main
]);

export const LEDGER_SPACE_TYPE = 'at.afterm.ledger';
export const LEDGER_COLLECTIONS = [
  at.afterm.expense.$type,
  at.afterm.payment.$type,
  at.afterm.revision.$type
] as const;
