import { useCallback, useEffect, useState } from 'react';
import { AddExpense, PickGroup } from './AddExpense.tsx';
import { type Me, api } from './api.ts';
import { GroupPage } from './GroupPage.tsx';
import { Home } from './Home.tsx';
import { ItemPage } from './ItemPage.tsx';
import { Login } from './Login.tsx';
import { NewGroup } from './NewGroup.tsx';
import { paths, route as routeOf, usePath } from './router.ts';
import { SettleUp } from './SettleUp.tsx';
import { Shell } from './Shell.tsx';
import { Boot } from './Skeleton.tsx';
import './styles.css';

export function App() {
  const path = usePath();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const load = useCallback(() => {
    api.me().then(setMe, () => setMe(null));
  }, []);
  useEffect(load, [load]);

  if (me === undefined) return <Boot />;
  if (me === null) return <Login signup={path === paths.signup} />;

  const route = routeOf(path);
  return (
    <Shell me={me} route={route} onSignOut={() => api.logout().finally(() => setMe(null))}>
      {route.page === 'home' && <Home me={me.did} />}
      {route.page === 'newGroup' && <NewGroup />}
      {route.page === 'addExpense' &&
        (route.group ? <AddExpense key={route.group} group={route.group} me={me.did} /> : <PickGroup />)}
      {route.page === 'group' && <GroupPage key={route.group} group={route.group} me={me.did} />}
      {route.page === 'settle' && <SettleUp key={route.group} group={route.group} me={me.did} />}
      {route.page === 'item' && <ItemPage key={route.uri} group={route.group} uri={route.uri} me={me.did} />}
    </Shell>
  );
}
