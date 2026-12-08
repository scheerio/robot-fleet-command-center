import { useEffect, useState } from 'react';
import { toRow } from './fleet/rows';
import { useFleet } from './fleet/useFleet';
import { FloorMap } from './map/FloorMap';
import { FleetTable } from './ui/FleetTable';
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
  const rows = [...store.tracks.values()].map(toRow);
  const selected = selectedId ? store.tracks.get(selectedId) : undefined;

  return (
    <div className="flex h-screen flex-col font-sans">
      <TopBar
        rows={rows}
        connection={connection}
        latencyP50={store.latency.percentile(50)}
        latencyP95={store.latency.percentile(95)}
      />
      <main className="grid min-h-0 flex-1 grid-cols-[1fr_440px]">
        <FloorMap store={store} selectedId={selectedId} onSelect={setSelectedId} />
        <aside className="flex min-h-0 flex-col border-l border-border bg-panel">
          {selected && (
            <RobotPanel track={selected} now={now} onClose={() => setSelectedId(null)} />
          )}
          <FleetTable rows={rows} selectedId={selectedId} onSelect={setSelectedId} />
        </aside>
      </main>
    </div>
  );
}
