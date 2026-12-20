# Welcome screen and Manage groups

## Why

Home is getting crowded: the offer to search other hosts, the assistant card and the
two group tiles sit among the balances. Setting up moves to a welcome screen shown
once, and group management to its own page. Home goes back to balances and groups.

This changes where `2026-12-19-find-my-groups-design.md` shows its offer and results.
How the search works, its limits and its privacy rules stay.

## Goals

- Everyone, new or existing, sees the welcome screen once per account.
- Every step can be skipped, and the whole screen can be closed at any point.
- It is plain that a search is running, and plain when it has ended.
- Finding, connecting and starting groups happen on one page, Manage groups.

## Non-goals

- Connecting an assistant inside the welcome screen: the guide page does that.
- Live progress such as "7 of 18 hosts". The server answers once, at the end.
- A way to open the welcome screen again.

## Anti-goals

- Asking another host before the person presses "Find my groups".
- Getting in the way of an invite or of a group sign-in that just ended.

## The welcome screen

A wide dialog over Home, with its steps listed on the left (on top on phones).

### 1. Find your groups

- Says what the search does and that each host sees the person's DID, next to
  **Find my groups**. That press is the consent.
- **Skip** saves no answer, so Manage groups still offers the search.
- After the press, the step itself becomes the search: "Looking for your groups…",
  "This can take up to 15 seconds", moving rings, and a spinner in the step list.
- **Keep going while we look** moves on. The search goes on as a card in step 2.
- When it ends, the title changes to "We found 2 of your groups", a check mark pops
  in, the groups appear one by one, and **Continue** shows. The step list gets a
  check mark.
- Other endings, each as clear as that one:
  - Nothing found: "No other groups found", and that step 2 can start or connect one.
  - Some hosts didn't answer: says so, under whatever was found.
  - The search failed: the error, **Try again** and **Continue**.
- If saving the yes fails, the offer stays with the error, and no search starts.

### 2. Add a group

- Three choices: connect the groups found (only if there are any), start a new group,
  or connect one by handle. While the search runs, the first is the search card.
- Picking one remembers it and moves on. It opens on Manage groups at the end.

### 3. Use an assistant

- An example exchange, the connector URL with Copy, and what an assistant can't do.
- **Show me how** opens the guide in a new tab, so the welcome screen keeps its place.

### Ending

- With a pick in step 2, Manage groups opens with that choice ready.
- Without one, Manage groups opens if groups were found or the search still runs.
  Otherwise the person stays on Home.
- Closing early (the close button or Escape) leaves them on Home.

### When it shows

- Only on Home, and only if the account hasn't finished or closed it before.
- Not on a visit that returns from a group's sign-in or has an error to tell, nor
  while an invite waits. It shows on a later visit.
- Step 1 is left out if the search was already answered or isn't available; step 3 if
  an assistant is connected. If only step 2 is left and the person has groups, nothing
  shows.
- If what it needs to know can't be loaded, it stays closed for that visit.

## Manage groups

A new page at `/groups`, in one column:

1. **Find your groups on other hosts**: the offer, the search or the results. It moves
   from Home. The search and its end are marked as in the welcome screen. When the
   search is off, the offer shows here, so "off" is never a dead end.
2. **Start a new group** and **Connect a group**: the two tiles from Home.
3. **Your groups**: name, number of people, and a link to its settings, or Connect if
   it isn't connected yet.

Connecting from here, or from the welcome screen's pick, returns here: the group is
marked in the list, or the Connect tile opens and says what went wrong.

`/groups/new` keeps working, for links people already have.

## Home

- Loses the search offer and results, the assistant card and both tiles.
- Gets a **Manage groups** button beside "Your groups". With no groups, it is the main
  action there.
- Invites stay.
- The sidebar's "New group" becomes "Manage groups".
- Assistants stay reachable from Settings.

## Approaches

### The welcome screen

- **Guided setup** (picked): steps always listed, and a step for people with no groups.
- **One question at a time**: smaller, but nothing for people with no groups.
- **Checklist**: any order, but leaves a button on screen until it is done.

### Showing the search

- **Stay and watch** (picked): the step becomes the search, so neither the wait nor its
  end can be missed. Leaving early is one press.
- **Status strip** over every step: always visible, but repeats the result in step 2.
- **Card in step 2** only: compact, but missed by anyone already on step 3.

### Keeping the assistant step last

- **Remember the pick** (picked): Manage groups opens once, at the end.
- **Open Manage groups at step 2** and return later: connecting leaves the site, so many
  people would never reach step 3.

### Remembering it was seen

- **In Afterm's database** (picked): once per account, on every device.
- **In the browser**: no server work, but it comes back on each device.
- **In `at.afterm.preferences`**: follows the person, but that record is public.

## How it's built

- **Database:** a `welcome_seen` table in `afterm.db`: DID and when. It joins schema
  version 4, which hasn't shipped. Local databases already on version 4 must be reset.
- **Routes,** signed-in only:
  - `GET /api/welcome` returns `{ seen: boolean }`.
  - `PUT /api/welcome` marks it seen. Repeating it changes nothing.
- **Marking:** sent when the screen is finished or closed, without making the person
  wait. If it fails, the screen may show once more. A reload midway also shows it again,
  without the steps already answered.
- **Sign-in return:** connects started here say `from: 'groups'`, and the callback returns
  to `/groups` with the same outcomes Home has now. `home` states already under way
  during the deploy are still accepted and also return to `/groups`.
- **Search state:** one shared piece of web code runs the search for both the dialog and
  Manage groups. The server already joins searches that run at the same time, so moving
  between them doesn't ask the hosts twice.
- **The pick** is passed to Manage groups in the address (`/groups?open=start`), limited
  to the known choices, then removed from it.
- **The dialog** is a native `<dialog>`, like the delete one. Focus goes to each step's
  title.
- **Accessibility:** the start and the end of the search are announced. With animations
  off, or reduced motion set, the states change without movement.
- **Privacy page:** "on the home page" becomes the welcome screen and Manage groups, and
  the database list adds that the welcome screen was seen.
- **Languages:** all new text in `en.ts` and `es.ts`.
- **Monitoring:** nothing new. The search is already measured.

## Rollout

Part of PR #14, so the crowded Home never ships. Without `DIRECTORY_URL`, the welcome
screen still shows, without step 1.

## Left to the builder

- Motion details, file and function names, and the exact Spanish wording.
- Tests, covering at least: shown once, each reason not to show, each step skipped, each
  ending of the search, leaving during the search, the pick opening at the end, both
  sign-in outcomes on Manage groups, and no host asked without the press.

Mockup: clickable HTML, made on 2026-12-20 and not kept in the repo.
