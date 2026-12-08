import { Link, PageHead } from './bits.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { paths } from './router.ts';
import { useT } from './i18n/index.tsx';

export function NewGroup() {
  const t = useT();
  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>{t.common.groups}</Link> / {t.common.newGroup}</>} title={t.newGroup.title} />
      <p className="muted">{t.newGroup.intro}</p>
      <CreateGroupForm />
    </div>
  );
}
