// The spec's names and the old opensocial.fyi deployment's. The reference
// host (bluesky-social/group-host) serves the spec's, org.atgrp.*.
export type Namespace = 'org.atgrp' | 'fyi.opensocial';

export type Names = {
  meta: string;
  members: string;
  inbox: string;
  config: string;
  about: string;
  membership: string;
  confirmation: string;
  invite: string;
  policy: string;
  requestJoin: string;
  leaveGroup: string;
  getActorInvites: string;
  getActorGroups: string;
  createGroup: string;
};

export function namesFor(ns: Namespace): Names {
  return {
    meta: `${ns}.meta`,
    members: `${ns}.members`,
    inbox: `${ns}.inbox`,
    config: `${ns}.config`,
    about: `${ns}.about`,
    membership: `${ns}.membership`,
    confirmation: ns === 'fyi.opensocial' ? 'fyi.opensocial.acceptance' : 'org.atgrp.confirmation',
    invite: `${ns}.invite`,
    policy: ns === 'fyi.opensocial' ? 'fyi.opensocial.access' : 'org.atgrp.policy',
    requestJoin: `${ns}.requestJoin`,
    leaveGroup: `${ns}.leaveGroup`,
    getActorInvites: `${ns}.internal.getActorInvites`,
    getActorGroups: `${ns}.internal.getActorGroups`,
    createGroup: `${ns}.internal.createGroup`
  };
}

/** `at:space/<authority>/<type>/<skey>` */
export const spaceRef = (authority: string, type: string, skey = 'self') =>
  `at:space/${authority}/${type}/${skey}`;
