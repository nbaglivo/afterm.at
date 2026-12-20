# Approve a group in a new tab

Changes how groups are started and connected in
`2026-12-20-welcome-and-manage-groups-design.md`, before that ships. Where they differ, this one wins.

## Why

Starting or connecting a group sends the page to the group's host and back. Afterm disappears,
then comes back reloaded, which is confusing. Reopening the right step with the right outcome also
took the most code and caused the most bugs.

## What people see

1. They press Connect, Create or Join. A new tab opens at once, saying "Taking you to
   groups.grain.social…", then shows the host's approval.
2. Afterm stays as it was. The group says "Waiting for you to approve it in the other tab", with
   **Open again** and **Cancel**. Everything else keeps working, including connecting another group.
3. They approve. The new tab says "Film club is connected. You can close this tab." and closes itself
   if the browser lets it.
4. In Afterm the group turns to "Connected", and the change is announced to screen readers. Focus and
   anything typed stay where they were.

When it doesn't go well:

- **They refuse, or it fails:** the new tab says so, and Afterm shows today's messages with
  **Try again**, which opens a new tab.
- **They close the new tab:** Afterm can't tell, so it keeps waiting until they press Open again or
  Cancel. Cancel only stops waiting. If they approve later, the group still connects.
- **The browser blocks the new tab:** the group shows a link to its host to press instead.
- **The Afterm tab is gone:** the new tab has a "Go to Afterm.at" link.
- **Creating fails,** as with a handle already taken: the new tab closes, and the form says why.

## Where it applies

Every place that sends someone to a group's host: the welcome screen, Manage groups,
`/groups/new`, a group's own Connect button, and accepting an invite. Afterwards:

- Welcome screen and Manage groups: the group is marked where it is.
- `/groups/new` and accepting an invite: Afterm opens the group's page.
- A group's own page: it loads.

Signing in to Afterm itself still uses the same tab.

## How it works

- **Opening:** the tab opens during the press, on a small page of ours, so it isn't blocked. The
  Afterm tab then makes the request it makes today and sends the new tab to the host.
- **The host can't reach back:** the link from the new tab to Afterm's tab is cut before it goes to
  the host, so a host can't send Afterm's tab elsewhere.
- **Coming back:** every group sign-in returns to one page, `/connected`, with the outcome. It tells
  the other Afterm tabs through `BroadcastChannel`.
- **Nothing is taken on trust:** anyone can make a link to `/connected`. A tab only listens for groups
  it is waiting for, and shows "Connected" only once `/api/groups` says so. `/connected` itself names
  a group only if it is in the person's own list.
- **If the message is missed:** when the Afterm tab is shown again, it asks `/api/groups` about the
  groups it is waiting for.

No WebSocket: both tabs are in the same browser. It would only help when approving on another device.

## What goes away

- The return places (`from`), `/?welcome=…`, and the return handling on Home and Manage groups.
- Reopening the welcome screen at a step, and its records in the browser of which group was sent to
  sign in and which were connected.

What stays: a new group is never created twice. The tab still remembers one that was created but not
finished, so a reload offers Try again. Retrying still runs its first-time setup. A sign-in that comes
back for another group is still refused. Sign-ins already under way during the deploy end on
`/connected`.

## Approaches considered

- **A new tab, with a message between tabs (chosen).**
- **A new tab, with a WebSocket:** also works across devices, but adds a live connection to run and
  secure for a case nobody has asked for.
- **A small popup window:** keeps Afterm in view on a computer, but is blocked more often, and phones
  show it as a tab anyway.
- **Keeping the redirect on phones:** two flows to build and test. Only if phones turn out to need it.

## Left for later

Each group still needs its own approval. Whether one approval could cover several depends on what the
hosts allow.

## Before shipping

Try it with a real host in Safari on an iPhone and in Chrome on Android. If it doesn't work well there,
we revisit phones before release.
