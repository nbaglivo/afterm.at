import { useEffect, useState } from 'react';

export function navigate(path: string) {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

const g = (group: string) => `/groups/${encodeURIComponent(group)}`;

export const paths = {
  home: '/',
  signup: '/signup',
  privacy: '/privacy',
  support: '/support',
  assistants: '/assistants',
  settings: '/settings',
  groups: '/groups',
  newGroup: '/groups/new',
  /** The new tab, before a group's host and after it. */
  connecting: '/connecting',
  connected: '/connected',
  addExpense: (group?: string) => (group ? `${g(group)}/expenses/new` : '/expenses/new'),
  group: g,
  settle: (group: string) => `${g(group)}/settle`,
  groupSettings: (group: string) => `${g(group)}/settings`,
  item: (group: string, uri: string) => `${g(group)}/items/${encodeURIComponent(uri)}`
};

export type Route =
  | { page: 'home' }
  | { page: 'groups' }
  | { page: 'newGroup' }
  | { page: 'connecting' }
  | { page: 'connected' }
  | { page: 'settings' }
  | { page: 'addExpense'; group?: string }
  | { page: 'group'; group: string }
  | { page: 'settle'; group: string }
  | { page: 'groupSettings'; group: string }
  | { page: 'item'; group: string; uri: string }
  | { page: 'authorize'; request: string }
  | { page: 'privacy' }
  | { page: 'support' }
  | { page: 'assistants' };

export function route(path: string, search = ''): Route {
  if (path === '/authorize') return { page: 'authorize', request: new URLSearchParams(search).get('request') ?? '' };
  if (path === '/privacy' || path === '/privacy/') return { page: 'privacy' };
  if (path === '/support' || path === '/support/') return { page: 'support' };
  if (path === '/assistants' || path === '/assistants/') return { page: 'assistants' };
  if (path === '/groups' || path === '/groups/') return { page: 'groups' };
  if (path === '/groups/new') return { page: 'newGroup' };
  if (path === '/connecting' || path === '/connecting/') return { page: 'connecting' };
  if (path === '/connected' || path === '/connected/') return { page: 'connected' };
  if (path === '/settings' || path === '/settings/') return { page: 'settings' };
  if (path === '/expenses/new') return { page: 'addExpense' };
  const m = /^\/groups\/([^/]+)(?:\/(expenses\/new|settle|settings|items\/([^/]+)))?\/?$/.exec(path);
  if (!m) return { page: 'home' };
  const group = decodeURIComponent(m[1]!);
  if (m[2] === 'expenses/new') return { page: 'addExpense', group };
  if (m[2] === 'settle') return { page: 'settle', group };
  if (m[2] === 'settings') return { page: 'groupSettings', group };
  if (m[3]) return { page: 'item', group, uri: decodeURIComponent(m[3]) };
  return { page: 'group', group };
}
