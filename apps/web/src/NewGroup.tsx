import { Link, PageHead } from './bits.tsx';
import { CreateGroupForm } from './CreateGroupForm.tsx';
import { paths } from './router.ts';

export function NewGroup() {
  return (
    <div className="narrow stack">
      <PageHead crumbs={<><Link to={paths.home}>Groups</Link> / New group</>} title="Start a group" />
      <p className="muted">The group gets its own handle and keeps its own private ledger. You can invite people once it exists.</p>
      <CreateGroupForm />
    </div>
  );
}
