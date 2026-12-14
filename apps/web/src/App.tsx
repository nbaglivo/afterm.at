import { useCallback, useEffect, useState } from 'react';
import { Authorize } from './Authorize.tsx';
import { AddExpense, PickGroup } from './AddExpense.tsx';
import { Assistants } from './Assistants.tsx';
import { type Me, api } from './api.ts';
import { GroupSettings } from './GroupSettings.tsx';
import { GroupPage } from './GroupPage.tsx';
import { Home } from './Home.tsx';
import { I18nProvider, type Language, detectLanguage, pendingLanguage, useI18n } from './i18n/index.tsx';
import { ItemPage } from './ItemPage.tsx';
import { Login } from './Login.tsx';
import { NewGroup } from './NewGroup.tsx';
import { Privacy, Support } from './Doc.tsx';
import { paths, route as routeOf, usePath } from './router.ts';
import { Settings } from './Settings.tsx';
import { SettleUp } from './SettleUp.tsx';
import { Shell } from './Shell.tsx';
import { signedInHint } from './signed-in.ts';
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
        const pending = pendingLanguage.get();
        if (m.language) {
          setLanguage(m.language);
          pendingLanguage.clear();
        } else if (pending) {
          // Chosen in Settings before signing in again: this session may save it.
          setLanguage(pending);
          api.setLanguage(pending).then(pendingLanguage.clear, () => {});
        }
        signedInHint.set(true);
        setMe(m);
      },
      () => {
        signedInHint.set(false);
        setMe(null);
      }
    );
  }, [setLanguage]);
  useEffect(load, [load]);
  // Signing out goes back to the browser's language, unless signing in again to save one.
  const signOut = (keep?: Language) => {
    if (keep) pendingLanguage.set(keep);
    return api.logout().finally(() => {
      signedInHint.set(false);
      setLanguage(keep ?? detectLanguage());
      setMe(null);
    });
  };

  // Signed out, the landing page should not open on the app's frame.
  if (me === undefined) return signedInHint.get() ? <Boot /> : null;
  const route = routeOf(path, location.search);
  if (route.page === 'privacy') return <Privacy />;
  if (route.page === 'support') return <Support />;
  if (route.page === 'assistants') return <Assistants />;
  if (me === null) {
    const returnTo =
      route.page === 'authorize' && route.request ? `/authorize?request=${encodeURIComponent(route.request)}` : undefined;
    return <Login signup={path === paths.signup} returnTo={returnTo} />;
  }
  if (route.page === 'authorize') return <Authorize request={route.request} />;
  return (
    <Shell me={me} route={route} onSignOut={() => signOut()}>
      {route.page === 'home' && <Home me={me.did} />}
      {route.page === 'newGroup' && <NewGroup />}
      {route.page === 'settings' && <Settings me={me} onSignOut={signOut} />}
      {route.page === 'addExpense' &&
        (route.group ? <AddExpense key={route.group} group={route.group} me={me.did} /> : <PickGroup />)}
      {route.page === 'group' && <GroupPage key={route.group} group={route.group} me={me.did} />}
      {route.page === 'groupSettings' && <GroupSettings key={route.group} group={route.group} />}
      {route.page === 'settle' && <SettleUp key={route.group} group={route.group} me={me.did} />}
      {route.page === 'item' && <ItemPage key={route.uri} group={route.group} uri={route.uri} me={me.did} />}
    </Shell>
  );
}
