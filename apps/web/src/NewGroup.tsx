import { Link, PageHead } from './bits.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { navigate, paths } from './router.ts';
import { useT } from './i18n/index.tsx';

export function NewGroup() {
  const t = useT();
  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>{t.common.groups}</Link> / {t.common.newGroup}</>} title={t.newGroup.title} />
      <p className="muted">{t.newGroup.intro}</p>
      {/* Its page opens once it is connected, if the person is still here. */}
      <CreateGroupForm place="new" onConnected={(g) => navigate(paths.group(g.did))} />
    </div>
  );
}
