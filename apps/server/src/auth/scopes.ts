import { LEDGER_SPACE_TYPE } from '@aftermath/shared';
import type { Names } from '../storage/names.ts';

/** A person's own session at their PDS: inbox, confirmation, join and leave, and their preferences record. */
export function personalScope(n: Names): string {
  return [
    'atproto',
    `space:${n.inbox}?action=read&manage=create`,
    `space:${n.members}?authority=*&collection=${n.confirmation}&action=create&action=delete`,
    `rpc:${n.requestJoin}?aud=*`,
    `rpc:${n.leaveGroup}?aud=*`,
    `rpc:${n.getActorInvites}?aud=*`,
    `rpc:${n.getActorGroups}?aud=*`,
    `rpc:${n.createGroup}?aud=*`,
    'repo:at.afterm.preferences?action=create&action=update',
    'space:at.afterm.history?action=read&action=create&action=update&manage=create&collection=at.afterm.historyEntry'
  ].join(' ');
}

/**
 * A member's group session at the group host. The host keeps only what the
 * member's roles allow: plain members get to read the old ledger space (it
 * is copied into the app's database on first use); admins also set the join
 * policy and write invites.
 */
export function groupScope(n: Names): string {
  return [
    'atproto',
    `space:${LEDGER_SPACE_TYPE}?skey=self&action=read`,
    `space:${n.meta}?action=read`,
    `space:${n.meta}?collection=${n.config}&action=create&action=update`,
    `space:${n.members}?action=read`,
    `space:${n.inbox}?authority=*&skey=self&collection=${n.invite}&action=create`
  ].join(' ');
}
