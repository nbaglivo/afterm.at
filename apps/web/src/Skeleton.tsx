import type { CSSProperties } from 'react';
import { useT } from './i18n/index.tsx';

// No imports beyond React and the i18n module (React only): vite.config.ts renders
// <Boot /> into index.html at build time, in English until the app takes over.

const CARD = ['#FFE4EE', '#DDF4EB', '#ECE6FF', '#FFE8D9'];

/** A shimmering placeholder bar. */
export function Bone({ w = '100%', h = 14, r = 8, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <span className="bone" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Group cards while the list loads. */
export function GroupCardsSkeleton({ count = 3, chips = true }: { count?: number; chips?: boolean }) {
  const t = useT();
  return (
    <div className="group-grid" aria-busy="true" aria-label={t.common.loadingGroups}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="group-card" style={{ background: CARD[i % CARD.length] }}>
          <div className="group-card-top">
            <Bone w="55%" h={22} />
            {chips && <Bone w={56} h={13} />}
          </div>
          {chips && (
            <div className="chip-row">
              <Bone w={150} h={30} r={999} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Sidebar group links while the list loads. */
export function SideGroupsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="side-link" aria-hidden="true">
          <Bone w={12} h={12} r={4} />
          <Bone w={`${70 - i * 12}%`} h={13} />
        </span>
      ))}
    </>
  );
}

/** A group page while its ledger loads. */
export function GroupPageSkeleton() {
  const t = useT();
  return (
    <div className="stack" aria-busy="true" aria-label={t.common.loadingGroup}>
      <header className="hero hero-pink">
        <div className="hero-text" style={{ flex: '1 1 280px' }}>
          <Bone w={160} h={14} />
          <Bone w="60%" h={48} r={12} />
          <div className="members">
            <div className="avatar-stack">
              {[0, 1, 2].map((i) => (
                <Bone key={i} w={32} h={32} r={999} style={i ? { marginLeft: -8 } : undefined} />
              ))}
            </div>
            <Bone w={180} h={14} />
          </div>
        </div>
        <div className="hero-actions">
          <Bone w={150} h={48} r={999} />
          <Bone w={120} h={48} r={999} />
        </div>
      </header>
      <div className="columns">
        <section className="card ledger-card stack-sm">
          <Bone w={140} h={26} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bone-row">
              <Bone w={36} h={36} r={12} />
              <Bone w={`${60 - i * 8}%`} h={14} />
              <Bone w={70} h={14} style={{ marginLeft: 'auto' }} />
            </div>
          ))}
        </section>
        <aside className="card stack-sm" style={{ padding: 24 }}>
          <Bone w={120} h={26} />
          <Bone h={14} />
          <Bone w="70%" h={14} />
        </aside>
      </div>
    </div>
  );
}

/** Any other group page (add expense, settle up, an item) while the group loads. */
export function PageSkeleton() {
  const t = useT();
  return (
    <div className="stack" aria-busy="true" aria-label={t.common.loading}>
      <div className="page-head">
        <Bone w={200} h={14} />
        <Bone w="50%" h={44} r={12} />
      </div>
      <section className="card notice">
        <Bone w="40%" h={18} />
        <Bone h={46} r={14} />
        <Bone w="70%" h={46} r={14} />
      </section>
    </div>
  );
}

/** The first paint: the app's frame, before we know who is signed in. */
export function Boot() {
  const t = useT();
  return (
    <div className="shell" aria-busy="true" aria-label={t.common.loadingApp}>
      <aside className="sidebar boot">
        <div className="side-head">
          <span className="brand">
            Afterm<span className="at">.at</span>
            <span className="alpha">alpha</span>
          </span>
          <span className="side-toggle" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="3" y="4" width="18" height="16" rx="4" />
              <path d="M9.5 4v16" />
            </svg>
          </span>
        </div>
        <div className="side-body">
          <div className="side-inner">
            <Bone h={46} r={999} />
            <div className="side-scroll">
              <div className="side-list">
                <SideGroupsSkeleton count={1} />
              </div>
              <div className="side-list">
                <span className="eyebrow">{t.common.groups}</span>
                <SideGroupsSkeleton />
              </div>
            </div>
          </div>
        </div>
      </aside>
      <div className="content">
        <main className="stack">
          <section className="hero">
            <div className="hero-text" style={{ flex: '1 1 280px' }}>
              <Bone w={170} h={15} />
              <Bone w="65%" h={52} r={12} />
            </div>
          </section>
          <div className="tiles">
            {['#DDF4EB', '#FFE8D9', '#ECE6FF'].map((bg) => (
              <div key={bg} className="tile" style={{ background: bg }}>
                <Bone w={110} h={14} />
                <Bone w={130} h={28} />
              </div>
            ))}
          </div>
          <section className="stack-sm">
            <Bone w={170} h={26} />
            <GroupCardsSkeleton />
          </section>
        </main>
      </div>
    </div>
  );
}
