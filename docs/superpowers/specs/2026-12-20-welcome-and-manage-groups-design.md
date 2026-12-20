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
- The welcome screen is linear: groups are found, connected and started inside it, without
  opening another Afterm page.
- After that, the same things live on one page, Manage groups.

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
- Each group found has its own **Connect**. Once connected, its row says so, and the
  person can connect the next one or continue.
- Other endings, each as clear as that one:
  - Nothing found: "No other groups found", and that step 2 can start or connect one.
  - Some hosts didn't answer: says so, under whatever was found.
  - The search failed: the error, **Try again** and **Continue**.
- If saving the yes fails, the offer stays with the error, and no search starts.

### 2. Add a group

- Two choices: start a new group, or connect one by handle. Someone who left step 1 during
  the search also gets the search card, which leads back to the groups found.
- Picking one shows its form right there, in the dialog, with **Back**:
  - **Start:** name and handle, then **Create a group**.
  - **Connect:** the handle or link, a preview of the group, then **Connect**.
- Afterwards the step says "Ski trip is ready" and offers to add another or continue.
- **Skip** becomes **Continue** once a group was added.

### Approving at the group's host

Starting and connecting both need the person's approval on the group host's own site.
That can't happen inside the dialog, so it opens in a new tab and Afterm stays.
(Changed by `2026-12-20-approve-in-a-new-tab-design.md`, which wins where they differ: the
bullets below describe the first plan, with the return to the step.)

- The forms say so before the person leaves.
- Coming back opens the dialog at the step they left, with the result.
- Cancelled or failed: the same step says which group isn't connected, with **Try again**.
- Not a member: the step says so, as the Connect tile does today.
- A new group already exists on its host when approval is asked for. If that is cancelled,
  the step says it was created but isn't ready, and **Try again** finishes that group
  instead of creating a second one. Going Back from the host, or a reload, says the same.
  **Back** there gives that group up and shows an empty form, to start a different one.

### 3. Use an assistant

- An example exchange, the connector URL with Copy, and what an assistant can't do.
- **Show me how** opens the guide in a new tab, so the welcome screen keeps its place.

### Ending

- Finishing closes the dialog on Home, with the new groups among the others.
- Closing early (the close button or Escape) leaves them on Home.

### When it shows

- Only on Home, and only if the account hasn't finished or closed it before.
- Not on a visit that returns from a sign-in started elsewhere or has an error to tell,
  nor while an invite waits. It shows on a later visit.
- Step 1 is left out if the search was already answered or isn't available; step 3 if
  an assistant is connected. If only step 2 is left and the person has groups, nothing
  shows.
- Coming back from a group's host always keeps the step the person left, so connecting a
  group in step 1 returns to the groups found, though the search is answered by then.
- If what it needs to know can't be loaded, or takes longer than 5 seconds, it stays closed
  for that visit, isn't marked seen, and Home tells the outcome of a sign-in.

## Manage groups

A new page at `/groups`, in one column:

1. **Find your groups on other hosts**: the offer, the search or the results. It moves
   from Home. The search and its end are marked as in the welcome screen. When the
   search is off, the offer shows here, so "off" is never a dead end.
2. **Start a new group** and **Connect a group**: the two tiles from Home.
3. **Your groups**: name, number of people, and a link to its settings, or Connect if
   it isn't connected yet.

Connecting a group from here returns here. If it worked, the list marks the group "Connected".
If not, the Connect tile opens and says what went wrong. Both name the group only if this
tab sent it to sign in. A group started from here opens its own page, as today. If it was
created but not finished, the Start tile opens with **Try again**.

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

### Adding groups

- **Forms inside the dialog** (picked): linear, and each result shows where it was asked for.
- **Remember a pick and open Manage groups at the end**: splits the choice from doing it.
- **Open Manage groups at step 2**: leaves the dialog, so many people would never reach
  step 3.

### Going to the group's host

- **Same tab, then back to the step** (first pick, replaced by a new tab: see the new-tab design): how sign-in works today, also on phones.
- **A popup**: keeps the dialog in view, but browsers block popups and phones handle them
  badly.

### Remembering it was seen

- **In Afterm's database** (picked): once per account, on every device.
- **In the browser**: no server work, but it comes back on each device.
- **In `at.afterm.preferences`**: follows the person, but that record is public.

## How it's built

- **Database:** a `welcome_seen` table in `afterm.db`: DID and when. It joins schema
  version 4, which hasn't shipped. A local database already on version 4
  doesn't get the table by itself: add it by hand, or reset the database.
- **Routes,** signed-in only:
  - `GET /api/welcome` returns `{ seen: boolean }`.
  - `PUT /api/welcome` marks it seen. Repeating it changes nothing.
- **Marking:** sent when the screen is finished or closed, without making the person
  wait. If it fails, the screen may show once more. Going to a group's host doesn't count as
  closing it. A plain reload midway
  shows it again, without the steps already answered.
- **Sign-in return** (replaced: every group sign-in now returns to `/connected`, see the new-tab design): the sign-in state records where it began: `groups` for Manage groups,
  or `welcome` with the step. The callback returns to `/groups`, or to Home with the dialog
  at that step, with the same outcomes Home has now. Only known values are accepted.
  `home` states already under way during the deploy return to `/groups`.
- **New groups:** the `create` state also records the group, so a cancelled approval can be
  retried. The group's first-time setup runs as today. The return carries `groupNotReady` when
  the approval was cancelled, and also when the setup failed after it. If the approval can't
  even start, the server still answers with the new group, and the form offers to finish it.
- **Another group approved:** if the host signs in to a different group than the one asked for,
  the sign-in fails and nothing is written or connected.
- **What the browser keeps** (now only the groups created but not finished, in `sessionStorage`; see the new-tab design): which group this tab sent to sign in, as today, so a
  crafted link can't make the dialog name another group, which groups this tab
  connected from the welcome screen, and a group it created but hasn't finished. All of it is
  forgotten on sign-out.
- **Reused parts:** the create form, the connect form and the found list are the same
  components in the dialog and on Manage groups.
- **Search state:** one shared piece of web code runs the search for both the dialog and
  Manage groups. The server already joins searches that run at the same time, so moving
  between them doesn't ask the hosts twice.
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
  ending of the search, leaving during the search, starting and connecting from the dialog
  with each sign-in outcome, retrying a created group without making a second one, the same
  outcomes on Manage groups, and no host asked without the press.

Mockup: clickable HTML, made on 2026-12-20 and not kept in the repo.
