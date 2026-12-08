import { LEDGER_COLLECTIONS, LEDGER_SPACE_TYPE } from '@aftermath/shared';
import type { Names } from '../storage/names.ts';

const collections = LEDGER_COLLECTIONS.map((c) => `collection=${c}`).join('&');

/** What the ledger space's policy lets member and admin do as the group: append only. */
export const ledgerWritePermission = `space:${LEDGER_SPACE_TYPE}?skey=self&${collections}&action=create`;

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
    'repo:at.afterm.preferences?action=create&action=update'
  ].join(' ');
}

/**
 * A member's group session at the group host. The host keeps only what the
 * member's roles allow: plain members get the ledger; admins also set the
 * join policy, create the ledger space and write invites.
 */
export function groupScope(n: Names): string {
  return [
    'atproto',
    ledgerWritePermission,
    `space:${LEDGER_SPACE_TYPE}?skey=self&action=read`,
    `space:${LEDGER_SPACE_TYPE}?skey=self&manage=create`,
    `space:${n.meta}?action=read`,
    `space:${n.meta}?collection=${n.config}&action=create&action=update`,
    `space:${n.members}?action=read`,
    `space:${n.inbox}?authority=*&skey=self&collection=${n.invite}&action=create`
  ].join(' ');
}
