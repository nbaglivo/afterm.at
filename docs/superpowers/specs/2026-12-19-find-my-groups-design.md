# Find my groups on other hosts

## Why

Home lists the groups a person has on Afterm's own host, plus the ones they
connected by handle. People also have groups on other hosts, and shouldn't have to
know a handle to bring those in.

gin (the group directory, directory.nbaglivo.dev) knows the hosts but never who is
in a group. A host tells a person which groups they're in on it, through
`org.atgrp.internal.getActorGroups`. Put together, Afterm can find them.

This replaces the "Listing groups automatically" non-goal of
`2026-12-13-connect-a-group-design.md`. The rest of that design stands.

## Goals

- After a one-time yes, Home shows the groups a person is in on every host gin
  lists, each with a Connect button.
- Connecting by handle, DID or link stays as it is, for everything the search misses.
- Home is never slower because of the search.

## Non-goals

- Browsing or joining public groups the person isn't in.
- A "my groups" endpoint in gin, or any membership data in gin.
- Connecting groups without the person pressing Connect.
- Changing which groups the assistant (MCP) tools see.

## Anti-goals

- Asking any other host before the person said yes.
- Showing a group the person isn't in.
- Keeping found groups in the database, logs or metrics.
- Writing confirmations, or using `listSpaces`.

## What people see

Superseded by `2026-12-20-welcome-and-manage-groups-design.md`: the offer and results now live in the welcome screen and on Manage groups. What follows is how they first looked.

### The offer

Under the group cards on Home, until the person answers:

> **Find your groups on other hosts**
> We'll ask every group host we know of, including ones added later, which groups
> you're in. Each host will see your account's address (DID), even if you have no
> groups there. You can turn this off in Settings.
> [Find my groups] [Not now]

- **Find my groups** turns the search on and starts it.
- **Not now** hides the offer for good. Settings can still turn the search on.

### The results

    Found on other hosts
      Film club     on groups.grain.social    [Connect]
      Band fund     on grp.zeens.social       [Connect]

- The section sits between the group cards and the two tiles.
- It loads after Home, with its own skeleton.
- Hosts take turns: the first group of each host by name, then the second of each,
  and so on, so one host can't take all the first rows.
- The first 5 groups show. "Show {n} more" shows the rest.
- Connect uses the existing sign-in (`from: 'home'`), and the same outcomes: the
  card rises into "Your groups", or the Connect tile opens and says what went wrong.
- Nothing found: "No other groups found." right after the person turns the search
  on; on later visits the section is absent.
- Some hosts failed: "Some hosts didn't answer. You can still connect a group with
  its handle." Right after the person turns the search on; on later visits only next
  to found groups.
- The tile's line "We show you groups hosted on ... automatically" stays.

### Settings

A switch, "Find my groups on other hosts", with one line on what is shared. Turning
it off removes the results and stops the search.

### Privacy page

Says what the search sends, to whom, that it is off until turned on, and that the
choice is stored but the groups found are only held in memory for up to an hour.

All new text goes in `en.ts` and `es.ts`.

## Approaches

- **Ask live, remember for an hour** (picked): gin lists its hosts; Afterm asks them
  while Home loads. No membership data is saved. The search repeats after an hour
  or a restart.
- **Save matches in the database**: instant, but Afterm would hold a list of each
  person's groups, which goes stale and must be deleted on opt-out.
- **Leave gin alone** and collect hosts from `searchGroups`: downloads the whole
  directory to get a short list.
- **A "my groups" endpoint in gin**: a host gives the full list only to the person
  themselves, so gin would need their tokens or its own sign-in, and would handle
  membership data it promises never to hold. Worth its own design if several apps
  need it.

## How it's built

### gin

- New `GET /xrpc/dev.nbaglivo.directory.listHosts`, returning
  `{ hosts: [{ host: "https://...", groups: 3 }] }`, most groups first.
- It counts visible groups only, so `BLOCKED_HOSTS`, `BLOCKED_DIDS` and failed
  groups are respected.
- `limit` (1 to 100, default 50) and `cursor`, as in the other lists.
- Lexicon, README, landing page and the known-methods list are updated.

### Afterm server

- **Setting:** `DIRECTORY_URL`, optional. Without it there is no offer, no switch
  and no search.
- **The choice:** a new table in `afterm.db`, one row per person: DID, on or off,
  when. No row means "not asked". It isn't in `at.afterm.preferences`, because that
  record is public.
- **Host list:** fetched from gin and kept for an hour. If gin fails, the last list
  is used. With no list at all, the result is marked incomplete.
- **Asking a host:**
  - Afterm's own host is skipped, since `/api/groups` already asks it.
  - `describeServer` gives the host's service DID, which is cached until listing from
    the host fails or the host leaves the list.
  - `getActorGroups` goes through the person's PDS, proxied to `<that DID>#atgrp`.
    The personal scope already allows it (`aud=*`), so nobody signs in again.
  - Hosts are asked in random order, and those that timed out the last time go after
    all the others. At most 100 hosts a search; with more, the result is incomplete.
  - 5 seconds per host, 6 hosts at a time, 15 seconds in total, and at most 100
    groups from one host.
  - A host's answers are limited once unpacked, before parsing: 256 kB a page and 1 MB
    in total. Over a limit, the host counts as failed.
  - A host that doesn't serve the method (404 or 501) is skipped quietly. Timeouts
    and other failures mark the result incomplete.
- **Checking a match:** a host can claim anything, so Afterm resolves each group's
  DID and keeps the group only if its PDS is the host that reported it. Handles come
  from that resolution. Names are cut to 64 characters, without control characters and
  bidi controls; a name with nothing visible is dropped, so the handle shows.
- **Already there:** groups the person has connected, or that Afterm's own host
  lists, are left out on every read, so a new connection disappears from the
  results at once.
- **Cache:** in memory, per person, one hour; 5 minutes when incomplete. Two visits
  at once share one search. Turning the search off, signing out or leaving a group
  clears it, and a search still running then must not fill it again.
- **Routes,** outside `/api/groups/*`:
  - `GET /api/found-groups` returns `{ search: "unavailable" | "ask" | "on" | "off",
    groups, incomplete }`. Only "on" searches.
  - `PUT /api/group-search` with `{ on: boolean }` saves the choice.

### Monitoring

- Counter and duration of the hosts asked, with the outcome (ok, unsupported, timeout,
  error). Only the counter names the host: the first 50 hosts since the server started,
  then `other`. Hosts outside the fetched list never become labels.
- A failed gin fetch is logged as a warning.
- No DIDs, group names or per-person counts in metrics or logs.

### Rollout

1. With the owner's account, make one signed-in `getActorGroups` call to another
   host. So far this was only checked signed out: 17 of 18 hosts serve the method.
   If hosts refuse it, stop and revisit this design.
2. Ship gin's `listHosts`.
3. Ship Afterm, then set `DIRECTORY_URL=https://directory.nbaglivo.dev`.

Clearing `DIRECTORY_URL` switches the feature off.

## Known limits

- `getActorGroups` is `internal` to group-host and may change. If it goes, the
  search finds less and the handle still works.
- gin only learns of a host once it has a public group, so a host with only private
  groups is never asked.
- Any host can get into gin and learn the DIDs of people who turned this on. Each
  token works for one host and one method, and `BLOCKED_HOSTS` cuts a host off.
- A host can claim the person is in one of its own groups when they aren't. That shows
  only after connecting.
- Someone with more than 100 groups on one host connects the rest by handle.

## Left to the builder

- Layout details and motion of the offer and results, within the app's existing look.
- File and function names, and the exact Spanish wording.
- Tests, covering at least: no host asked without a yes, a false claim dropped, slow
  and unsupported hosts, gin down, opting out mid-search, and each Home state.
