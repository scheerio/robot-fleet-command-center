import { useEffect, useState } from 'react';
import { toRow } from './fleet/rows';
import { useFleet } from './fleet/useFleet';
import { FloorMap } from './map/FloorMap';
import { AlarmBoard } from './ui/AlarmBoard';
import { FleetTable } from './ui/FleetTable';
import { KpiStrip } from './ui/KpiStrip';
import { RobotPanel } from './ui/RobotPanel';
import { TopBar } from './ui/TopBar';

export default function App() {
  const { store, connection, uiVersion, now } = useFleet();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  // Recomputed whenever uiVersion ticks (a few times a second); `uiVersion` is what makes this
  // component re-render, the data itself lives in the store.
  void uiVersion;
  const rows = [...store.tracks.values()].map((t) =>
    toRow(t, store.robotAlarms.get(t.view.telemetry.robot_id)?.severity ?? null),
  );
  const selected = selectedId ? store.tracks.get(selectedId) : undefined;

  return (
    <div className="flex h-screen flex-col font-sans">
      <TopBar
        rows={rows}
        connection={connection}
        latencyP50={store.latency.percentile(50)}
        latencyP95={store.latency.percentile(95)}
        alarms={store.alarms}
        demo={store.demo}
        selectedId={selectedId}
      />
      <KpiStrip />
      <main className="grid min-h-0 flex-1 grid-cols-[1fr_440px]">
        <div className="grid min-h-0 grid-rows-[1fr_minmax(9rem,30%)]">
          <FloorMap store={store} selectedId={selectedId} onSelect={setSelectedId} />
          <AlarmBoard
            alarms={store.alarms}
            incidents={store.incidents}
            now={now}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        </div>
        <aside className="flex min-h-0 flex-col border-l border-border bg-panel">
          {selected && (
            <RobotPanel
              track={selected}
              now={now}
              limits={store.limits}
              alarms={store.alarms.filter((a) => a.robot_id === selectedId)}
              onClose={() => setSelectedId(null)}
            />
          )}
          <FleetTable rows={rows} selectedId={selectedId} onSelect={setSelectedId} />
        </aside>
      </main>
    </div>
  );
}
