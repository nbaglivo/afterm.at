import { useCallback, useEffect, useState } from 'react';
import { ApiError, type Me, api } from './api.ts';
import { GroupPage } from './GroupPage.tsx';
import { Home } from './Home.tsx';
import { Login } from './Login.tsx';
import { navigate, usePath } from './router.ts';
import './styles.css';

export function App() {
  const path = usePath();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const load = useCallback(() => {
    api.me().then(setMe, (e) => {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setMe(null);
    });
  }, []);
  useEffect(load, [load]);

  if (me === undefined) return <p className="muted">Loading…</p>;
  if (me === null) return <Login />;

  const group = /^\/groups\/([^/]+)$/.exec(path)?.[1];
  return (
    <div className="app">
      <header>
        <a href="/" onClick={(e) => (e.preventDefault(), navigate('/'))} className="brand">
          Afterm.at
        </a>
        <span className="muted">{me.handle ? `@${me.handle}` : me.did}</span>
        <button
          className="link"
          onClick={() => api.logout().finally(() => setMe(null))}
        >
          Sign out
        </button>
      </header>
      <main>{group ? <GroupPage group={decodeURIComponent(group)} me={me.did} /> : <Home />}</main>
    </div>
  );
}
