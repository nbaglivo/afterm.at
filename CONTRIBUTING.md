# Contributing

Bug reports, fixes and translations are welcome. For anything larger, open an
issue first so we can agree on the approach before you write it.

## Set up

You need Node 24+. Follow "Run it" in the [README](README.md): signing in and
using groups needs a local group host, but the tests don't.

```sh
npm ci
npm run typecheck
npm test
```

Both checks run on every pull request and must pass.

## Conventions

- Keep one logical change per commit, with a lowercase
  [conventional commit](https://www.conventionalcommits.org) message
  (`feat:`, `fix:`, `refactor:`, `chore:`).
- Add or update tests with each change in behavior.
- Text people see lives in `apps/web/src/i18n/`. Change `en.ts` and `es.ts`
  together; say so in the pull request if you need help with one of them.
- `packages/shared/src/lexicon/` is generated. Edit `lexicons/`, then run
  `npm run lex`.
- Never put real tokens, session files or people's expenses in issues, tests or
  logs.

## License

Contributions are accepted under the project's license,
[AGPL-3.0-only](LICENSE).
