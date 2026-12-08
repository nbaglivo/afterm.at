import { useCallback, useEffect, useState } from 'react';
import { AddExpense, PickGroup } from './AddExpense.tsx';
import { type Me, api } from './api.ts';
import { GroupPage } from './GroupPage.tsx';
import { Home } from './Home.tsx';
import { I18nProvider, detectLanguage, useI18n } from './i18n/index.tsx';
import { ItemPage } from './ItemPage.tsx';
import { Login } from './Login.tsx';
import { NewGroup } from './NewGroup.tsx';
import { paths, route as routeOf, usePath } from './router.ts';
import { Settings } from './Settings.tsx';
import { SettleUp } from './SettleUp.tsx';
import { Shell } from './Shell.tsx';
import { Boot } from './Skeleton.tsx';
import './styles.css';

export function App() {
  return (
    <I18nProvider>
      <Root />
    </I18nProvider>
  );
}

/** Signed in, the saved language wins over the browser's; signed out, the browser's. */
function Root() {
  const path = usePath();
  const { setLanguage } = useI18n();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const load = useCallback(() => {
    api.me().then(
      (m) => {
        if (m.language) setLanguage(m.language);
        setMe(m);
      },
      () => setMe(null)
    );
  }, [setLanguage]);
  useEffect(load, [load]);
  const signOut = () =>
    api.logout().finally(() => {
      setLanguage(detectLanguage());
      setMe(null);
    });

  if (me === undefined) return <Boot />;
  if (me === null) return <Login signup={path === paths.signup} />;

  const route = routeOf(path);
  return (
    <Shell me={me} route={route} onSignOut={signOut}>
      {route.page === 'home' && <Home me={me.did} />}
      {route.page === 'newGroup' && <NewGroup />}
      {route.page === 'settings' && <Settings onSignOut={signOut} />}
      {route.page === 'addExpense' &&
        (route.group ? <AddExpense key={route.group} group={route.group} me={me.did} /> : <PickGroup />)}
      {route.page === 'group' && <GroupPage key={route.group} group={route.group} me={me.did} />}
      {route.page === 'settle' && <SettleUp key={route.group} group={route.group} me={me.did} />}
      {route.page === 'item' && <ItemPage key={route.uri} group={route.group} uri={route.uri} me={me.did} />}
    </Shell>
  );
}
