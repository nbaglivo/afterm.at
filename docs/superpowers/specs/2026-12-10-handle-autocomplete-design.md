# Handle autocomplete on sign-in

## Why

Save people typing, and help people new to Bluesky who forget their full handle,
especially the domain part (`alice` → `alice.bsky.social`, `alice.eurosky.social`).

## Goals

- As someone types in the sign-in handle field, show matching AT Protocol accounts:
  avatar, display name, handle.
- Picking one fills the field; signing in works as before.
- Works for Eurosky and any other PDS: Bluesky's public AppView indexes the whole network
  (checked: `*.eurosky.social` handles come back).

## Non-goals

- Autocomplete anywhere else (invites, signup's provider field).
- Remembering the last handle used.
- Our own index or a server proxy.

## Anti-goals

- Sign-in must never depend on the suggestions: if they fail, the field is a plain input.

## Approaches

1. **Own React combobox, browser calls `public.api.bsky.app` directly** (picked). Matches the app's
   look and translations, no dependency, no load on our 1 GB server. Bluesky sees the visitor's IP and
   what they type.
2. `actor-typeahead` web component: fastest to wire, but its own markup is hard to style and
   translate, and it doesn't expose avatars.
3. Proxy through our server: hides visitors from Bluesky, but every keystroke hits our server.

## Decided

- Source: `GET https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=…&limit=…`.
- Search from 2 characters, ~250 ms after typing stops; a leading `@` is ignored.
- Answers arriving after the person typed more are dropped (only the latest query's results show).
- Failure (down, slow, rate-limited, bad JSON): no dropdown, no message, sign-in unaffected.
- No privacy notice; nothing stored on our side. Avatars load from Bluesky's CDN.

## Left to the builder (my calls)

- ARIA combobox pattern on the existing input (`role="combobox"`, `aria-expanded`,
  `aria-activedescendant`, listbox of options); arrow keys move, Enter picks the highlighted one
  (Enter with none highlighted submits as today), Escape closes, click picks, blur closes.
- Picking fills the field with the handle and closes the list; it does not submit.
- Up to 6 suggestions; rows reuse the existing `Avatar` and the listbox look from the Settings
  language dropdown.
- The fetch lives in its own small module, so tests stub it and the component stays plain.
- `autoComplete="username"`, `autoCapitalize="none"`, `spellCheck={false}` on the field.
