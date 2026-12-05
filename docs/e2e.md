# End-to-end check against the local group host

Not yet run. In the session that built v1, the reference group host could
not be built or started: `just dev` needs Rust, an alpha atproto dev-env
build, and portless's https proxy on port 443 (sudo). The six scenarios below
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
   `GET /api/groups/<did>` answers 403 `NotAMember`. Reading the ledger space
   directly with harbor's credentials answers `SpaceNotFound`.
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

Also confirm the storage README's "Not yet verified live" items.
