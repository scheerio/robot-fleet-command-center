import { useState } from 'react';
import type { FleetStore } from '../fleet/store';
import { summarize } from '../fleet/alarms';
import { AlarmBoard } from './AlarmBoard';
import { AuditPanel } from './AuditPanel';
import { cx } from './cx';
import { TasksPanel } from './TasksPanel';

type Tab = 'alarms' | 'tasks' | 'audit';

/** Alarms, tasks and the audit trail share the space under the map. */
export function BottomPanel({
  store,
  now,
  selectedId,
  onSelect,
  onReplay,
}: {
  store: FleetStore;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Replay the floor around a moment, highlighting these robots. */
  onReplay: (at: number, robots: string[]) => void;
}) {
  const [tab, setTab] = useState<Tab>('alarms');
  const sum = summarize(store.alarms);
  const queued = store.dispatch?.tasks.filter((t) => t.status === 'queued').length ?? 0;
  const tabs: Array<{ id: Tab; label: string; badge?: string }> = [
    { id: 'alarms', label: 'Alarms', badge: sum.unacked ? `${sum.unacked}` : undefined },
    { id: 'tasks', label: 'Tasks', badge: queued ? `${queued} queued` : undefined },
    { id: 'audit', label: 'Audit log' },
  ];

  return (
    <section className="flex min-h-0 flex-col border-t border-border bg-panel">
      <div
        role="tablist"
        aria-label="Operations"
        className="flex gap-1 border-b border-border px-2 pt-1"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`ops-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`ops-panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cx(
              '-mb-px cursor-pointer border-b-2 px-2 py-1 text-sm',
              tab === t.id
                ? 'border-accent font-semibold text-text'
                : 'border-transparent text-muted hover:text-text',
            )}
          >
            {t.label}
            {t.badge && (
              <span className="ml-1.5 rounded-full bg-white/10 px-1.5 text-[10px] font-normal">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`ops-panel-${tab}`}
        aria-labelledby={`ops-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {tab === 'alarms' && (
          <AlarmBoard
            alarms={store.alarms}
            incidents={store.incidents}
            now={now}
            selectedId={selectedId}
            onSelect={onSelect}
            onReplay={onReplay}
          />
        )}
        {tab === 'tasks' && (
          <TasksPanel
            dispatch={store.dispatch}
            tracks={[...store.tracks.values()]}
            now={now}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        )}
        {tab === 'audit' && <AuditPanel selectedId={selectedId} onSelect={onSelect} />}
      </div>
    </section>
  );
}
