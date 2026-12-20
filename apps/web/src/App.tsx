import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { Authorize } from './Authorize.tsx';
import { AddExpense, PickGroup } from './AddExpense.tsx';
import { Assistants } from './Assistants.tsx';
import { ApiError, type Me, api } from './api.ts';
import { ApprovalsProvider, forgetApprovals } from './approvals.tsx';
import { forgetSignIns } from './connect.ts';
import { GroupSettings } from './GroupSettings.tsx';
import { GroupPage } from './GroupPage.tsx';
import { Connected, Connecting, Frame } from './GroupTab.tsx';
import { Home } from './Home.tsx';
import { I18nProvider, type Language, detectLanguage, pendingLanguage, useI18n } from './i18n/index.tsx';
import { ItemPage } from './ItemPage.tsx';
import { Login } from './Login.tsx';
import { ManageGroups } from './ManageGroups.tsx';
import { NewGroup } from './NewGroup.tsx';
import { Privacy, Support } from './Doc.tsx';
import { paths, route as routeOf, usePath } from './router.ts';
import { Settings } from './Settings.tsx';
import { SettleUp } from './SettleUp.tsx';
import { Shell } from './Shell.tsx';
import { Boot } from './Skeleton.tsx';
import './styles.css';

/** `landing`: the language of the signed-out page the web server sent, to hydrate. */
export function App({ landing }: { landing?: Language }) {
  return (
    <I18nProvider initial={landing}>
      <Root landing={landing} />
    </I18nProvider>
  );
}

/** Nothing of who was signed in is left for the next person. */
function forgetPerson() {
  forgetSignIns();
  forgetApprovals();
}

/** Signed in, the saved language wins over the browser's; signed out, the browser's. */
function Root({ landing }: { landing?: Language }) {
  const path = usePath();
  const { setLanguage } = useI18n();
  // The server sends a signed-out page only to requests without a session cookie.
  const [me, setMe] = useState<Me | null | undefined>(landing ? null : undefined);
  useLayoutEffect(() => {
    // Hydrated: the page is the app's now (styles.css hides the wordmark until then).
    if (landing) delete document.getElementById('root')?.dataset.landing;
  }, [landing]);
  useEffect(() => {
    // The server picks the language from the browser's first choice; this browser may prefer another.
    const wanted = pendingLanguage.get() ?? detectLanguage();
    if (landing && wanted !== landing) setLanguage(wanted);
  }, [landing, setLanguage]);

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
        setMe(m);
      },
      (e) => {
        // Not when the server couldn't say: the same person may still be signed in.
        if (e instanceof ApiError && e.status === 401) forgetPerson();
        setMe(null);
      }
    );
  }, [setLanguage]);
  useEffect(load, [load]);
  // Signing out goes back to the browser's language, unless signing in again to save one.
  const signOut = (keep?: Language) => {
    if (keep) pendingLanguage.set(keep);
    return api.logout().finally(() => {
      forgetPerson();
      setLanguage(keep ?? detectLanguage());
      setMe(null);
    });
  };

  const route = routeOf(path, location.search);
  if (me === undefined) {
    // It needs no one's data, and may leave for the host before there is an answer.
    if (route.page === 'connecting') return <Connecting />;
    return route.page === 'connected' ? <Frame /> : <Boot />;
  }
  if (route.page === 'privacy') return <Privacy />;
  if (route.page === 'support') return <Support />;
  if (route.page === 'assistants') return <Assistants />;
  if (me === null) {
    const returnTo =
      route.page === 'authorize' && route.request ? `/authorize?request=${encodeURIComponent(route.request)}` : undefined;
    return <Login signup={path === paths.signup} returnTo={returnTo} />;
  }
  if (route.page === 'authorize') return <Authorize request={route.request} />;
  if (route.page === 'connecting') return <Connecting />;
  if (route.page === 'connected') return <Connected />;
  return (
    <ApprovalsProvider>
      <Shell me={me} route={route} onSignOut={() => signOut()}>
        {route.page === 'home' && <Home me={me.did} />}
        {route.page === 'groups' && <ManageGroups />}
        {route.page === 'newGroup' && <NewGroup />}
        {route.page === 'settings' && <Settings me={me} onSignOut={signOut} />}
        {route.page === 'addExpense' &&
          (route.group ? <AddExpense key={route.group} group={route.group} me={me.did} /> : <PickGroup />)}
        {route.page === 'group' && <GroupPage key={route.group} group={route.group} me={me.did} />}
        {route.page === 'groupSettings' && <GroupSettings key={route.group} group={route.group} />}
        {route.page === 'settle' && <SettleUp key={route.group} group={route.group} me={me.did} />}
        {route.page === 'item' && <ItemPage key={route.uri} group={route.group} uri={route.uri} me={me.did} />}
      </Shell>
    </ApprovalsProvider>
  );
}
