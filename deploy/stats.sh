#!/usr/bin/env bash
# Usage statistics for a deployed Afterm.at: users who have a saved sign-in, and
# the groups on the group host with their members and activity. Read-only.
# Activity and confirmations come from afterm.db; groups not yet carried over to
# it use the group host's counts.
#
#   deploy/stats.sh [ssh-host]
#
# ssh-host defaults to $STATS_HOST, then "hetzner". AFTERM_DATA and
# GROUP_HOST_DATA override the data folders on the server.
set -euo pipefail

host="${1:-${STATS_HOST:-hetzner}}"

ssh "$host" \
  AFTERM_DATA="${AFTERM_DATA:-/var/lib/afterm}" \
  GROUP_HOST_DATA="${GROUP_HOST_DATA:-/var/lib/group-host}" \
  python3 - <<'PY'
import json, os, sqlite3, urllib.request
from concurrent.futures import ThreadPoolExecutor

afterm = os.environ["AFTERM_DATA"]
group_host = os.environ["GROUP_HOST_DATA"]

def handle(did):
    try:
        with urllib.request.urlopen(f"https://plc.directory/{did}", timeout=10) as r:
            aka = json.load(r).get("alsoKnownAs", [])
        return aka[0].removeprefix("at://") if aka else did
    except Exception:
        return did

with open(f"{afterm}/oauth-sessions.json") as f:
    sessions = json.load(f)
users = sorted({key.split(":", 1)[1].split(":did:")[0] for key in sessions})

db = sqlite3.connect(f"file:{group_host}/host.sqlite?mode=ro", uri=True)
ledger_path = f"{afterm}/afterm.db"
ledger = None
migrated = set()
if os.path.exists(ledger_path):
    ledger = sqlite3.connect(f"file:{ledger_path}?mode=ro", uri=True)
    migrated = {row[0] for row in ledger.execute("select group_did from migrated_groups")}

groups = []
for did, name, created in db.execute("select did, handle, created_at from account order by created_at"):
    spaces = f"at:space/{did}/%"
    members = [row[0] for row in db.execute(
        "select distinct substr(path, instr(path, '/') + 1) from space_record "
        "where space like ? and path like 'org.atgrp.membership/%'", (spaces,))]
    if ledger is not None and did in migrated:
        counts = dict(ledger.execute(
            "select substr(collection, length('at.afterm.') + 1), count(*) "
            "from ledger_entries where group_did = ? group by 1", (did,)))
    else:
        counts = dict(db.execute(
            "select substr(path, length('at.afterm.') + 1, instr(path, '/') - length('at.afterm.') - 1), count(*) "
            "from space_record where space like ? and path like 'at.afterm.%' group by 1", (spaces,)))
    groups.append((name, members, counts))

dids = set(users) | {m for _, members, _ in groups for m in members}
with ThreadPoolExecutor(8) as pool:
    handles = dict(zip(dids, pool.map(handle, dids)))

in_group = {m for _, members, _ in groups for m in members}
print(f"Users with a saved sign-in: {len(users)}")
for did in sorted(users, key=lambda d: handles[d]):
    print(f"  {handles[did]}" + ("" if did in in_group else "  (in no group)"))

has_confirmations = ledger is not None and ledger.execute(
    "select 1 from sqlite_master where type = 'table' and name = 'confirmations'").fetchone()
if has_confirmations:
    confirmed, not_in_history = ledger.execute(
        "select count(*), coalesce(sum(history_uri is null), 0) from confirmations").fetchone()
    print(f"\nConfirmations: {confirmed} ({not_in_history} not yet in the person's history)")

print(f"\nGroups: {len(groups)}")
for name, members, counts in groups:
    activity = ", ".join(f"{n} {kind}{'' if n == 1 else 's'}" for kind, n in sorted(counts.items()) if kind != "revision") or "no activity"
    print(f"  {name}")
    print(f"    members: {', '.join(handles[m] for m in members) or 'none'}")
    print(f"    {activity}")
PY
