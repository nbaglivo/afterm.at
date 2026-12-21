# End-to-end check against the local group host

Not yet run. In the session that built v1, the reference group host could
not be built or started: `just dev` needs Rust, an alpha atproto dev-env
build, and portless's https proxy on port 443 (sudo). Scenarios 1 to 6 below
pass in `apps/server/src/routes/app.test.ts` against an in-memory host. Run
them by hand once the real host is up.

Setup: `just dev` in a group-host checkout, then start the backend and the
SPA as the README says. Use three accounts: alice.test, bob.test and
harbor.test (password `password`).

1. **An invited user is a member only after accepting.** Sign in as alice,
   press "Create a group" and approve at the host. On the group page, invite
   `bob.test`. Sign in as bob: the group isn't in his list, and opening its page
   says he isn't a member. Under Invites, press Accept and approve at the host.
   The group page now loads.
2. **A non-admin can't invite.** As bob, the invite form isn't shown.
   `POST /api/groups/<did>/invites` answers 403, and so does the host if called
   directly.
3. **A non-member can't read the ledger.** As harbor, connect to the group
   (`POST /api/groups/<did>/connect`): the host grants nothing, and
   `GET /api/groups/<did>` answers 403 `NotAMember`. The ledger is in the
   backend's `afterm.db`, so there is no ledger space to read directly any more.
4. **One member edits and deletes another member's expense, and both show in
   history.** As alice, add "Taxi 9 EUR" split equally. As bob, edit it to 12
   EUR, then delete it. History shows created by alice, edited by bob, deleted by
   bob. Balances drop it.
5. **A member records a payment between two others.** Invite and admit harbor.
   As alice, record a payment from bob to harbor. It lists createdBy alice,
   from bob, to harbor.
6. **A member who leaves still counts in balances.** As harbor, add an expense
   shared with alice. Then `POST /api/leave/<did>` as harbor (no UI in v1). As
   alice, balances still include harbor's expense, and harbor shows by handle.
7. **The ledger survives an upgrade and a restart.** For a group made before
   the ledger moved to `afterm.db`, open it after the upgrade: its expenses
   and payments appear (copied once from the old space). Add an expense,
   restart the backend, and it is still there.
8. **A confirmed expense lands in the person's private history.** As alice, add
   "Dinner 30 EUR" split equally with bob. It is already in alice's history (she
   added it). As bob, the group page shows it as "unconfirmed" with a Confirm
   button; the first time, approve the extra history scope at bob's PDS and
   confirm again. The badge goes away, and bob's PDS has an
   `at.afterm.historyEntry` in `at:space/<bob did>/at.afterm.history/self`, key
   the expense's tid, with `myShare` 1500 and `status` `active`. Read it with
   bob's session. Then call `com.atproto.space.getRecord` on bob's PDS for that
   record with no authorization: it answers 401 `AuthMissing`. As alice, edit
   the amount: bob sees "changed", confirms, and his record keeps the old
   version in `previous`. Delete it as alice: bob sees "removed", acknowledges,
   and the record's `status` is `deleted`.
9. **Past expenses are added in batches.** For a group with expenses from
   before this feature, open Settings, "Past expenses", and press "Add past
   expenses": it shows "Added n, m to go" as the count falls 10 at a time, then
   "Done". A second run writes nothing.
10. **Assistants connect, add expenses and can be revoked.** Needs a deployed
    `https://afterm.at/mcp`.
    1. In claude.ai, Settings, Connectors, Add custom connector:
       `https://afterm.at/mcp`. Approve it on the `/authorize` page.
    2. Ask "Add 10 euros for Beer to household": the reply gives the new
       balance. It needs a connected group with that name.
    3. Do the same in ChatGPT (developer mode connector).
    4. In Settings, "Connected assistants", disconnect one. Its next tool call
       asks to reconnect.
    5. Re-add it in claude.ai: Settings shows one row for it, not two.
    6. Optional: the browser-based MCP Inspector sends an `Origin` header, and
       `/mcp` refuses any Origin other than the app's own. Use the Inspector's
       proxy mode, which works because the proxy sends no `Origin` header, or rely on claude.ai and ChatGPT.
11. **The welcome screen finds, connects and starts groups.** Needs a
    `DIRECTORY_URL` and a group on another host.
    1. Sign in as an account that has never seen it: the welcome screen opens
       over Home, with "Find your groups" first.
    2. Press "Find my groups": it shows the search, then the groups found. Press
       Connect on one: a new tab opens on the host while the dialog stays, saying
       it waits. Approve there: the tab says it is connected, and the row turns
       "Connected" in Afterm, with the focus where it was.
    3. Go to step 2, "Add a group", open "Connect a group" there and enter a
       handle. Cancel at the host: the new tab says so, and the step says which
       group isn't connected, with "Try again", which opens another tab.
    4. Press Connect, then close the new tab: Afterm keeps waiting. Press "Open
       again", or Cancel. Block pop-ups in the browser and press Connect: the row
       shows a link to the host instead.
    5. Connect two groups at once, in two tabs: each turns Connected on its own.
    6. Press "Start a new group", give it a name and handle, and approve at the
       host in the new tab. The step says the group is ready. Repeat, but reload
       Afterm before approving: the dialog opens at the same form, says the group
       was created but isn't ready, and "Try again" never makes a second one.
       "Back" there shows an empty form, and forgets that group. Make the setup
       fail once, press Back, then connect the group from Manage groups: it is
       set up then ("invite only" at the host), without Try again.
    7. Finish: the dialog closes on Home with the new groups. Reload: it does
       not show again. Manage groups at `/groups` still lists them.
    8. Open `/connected` with no parameters, and `/connecting?host=<script>`: both
       show a plain page, with a link to Afterm.at.

Also confirm the storage README's "Not yet verified live" items.
