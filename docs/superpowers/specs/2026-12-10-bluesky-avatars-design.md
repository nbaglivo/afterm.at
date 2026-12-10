# Bluesky avatars across the app

## Intent

Show each person's real Bluesky profile picture wherever the app shows an
avatar (group pages, ledger, settle-up, expense form, the sidebar "me" chip), so
people recognise each other at a glance. Today every avatar is coloured initials.

## Goals

- Real avatars everywhere the `Avatar` component or the sidebar chip renders.
- Coloured initials stay as the fallback: no profile picture, lookup failed, or
  the image fails to load.

## Non-goals

- Display names (handles stay the names shown).
- Storing avatars or profiles on our side beyond a short in-memory cache.
- Changing the sign-in typeahead, which already shows avatars.

## Anti-goals

- A page that waits on, or breaks because of, Bluesky's AppView.

## Approaches

- **Server adds avatar URLs to the responses (picked).** One
  `app.bsky.actor.getProfiles` call to the public AppView per view, batched by
  25, cached; the browser gets everything in one response, nothing pops in.
- Browser fetches profiles itself, like the typeahead. No server change, but
  every view sends member DIDs to Bluesky from the browser and avatars pop in
  after render.

## Design

- Server: a small profile lookup module calling
  `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles` in chunks of 25.
  - 1.5 s timeout for the whole lookup; on timeout or error, no avatars for the
    missing DIDs and one warning in the log. The page response never fails
    because of it.
  - In-memory cache per DID, 10 minutes, caching "no avatar" too.
- `GET /api/groups/:group` adds `avatars: Record<did, string>` next to
  `people` (only DIDs that have one). `GET /api/me` adds `avatar?: string`.
- Web: `Avatar` takes an optional `src`; when set it renders an `<img alt="">`
  filling the circle, and falls back to the initials on image error. Call sites
  pass `view.avatars[did]`; the sidebar chip uses `me.avatar`.
- Images load from Bluesky's CDN as returned by the AppView.

## My calls

- A separate `avatars` map rather than changing `people`'s shape, so the name
  helpers (`look.ts`, `names.ts`) stay untouched.
- 25-per-chunk calls run in parallel under the same 1.5 s budget.
