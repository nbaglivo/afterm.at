export type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

const rules = new Map<string, Intl.PluralRules>();

/** The form of a counted phrase that `n` takes in `language`, with `{n}` filled in. */
export function plural(language: string, n: number, forms: Forms): string {
  let r = rules.get(language);
  if (!r) rules.set(language, (r = new Intl.PluralRules(language)));
  return (forms[r.select(n)] ?? forms.other).replaceAll('{n}', String(n));
}
