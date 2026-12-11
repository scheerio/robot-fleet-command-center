import { useEffect, useState } from 'react';
import { toRow } from './fleet/rows';
import { useFleet } from './fleet/useFleet';
import { useReplay, type ReplayRequest } from './fleet/useReplay';
import { FloorMap } from './map/FloorMap';
import { AboutDialog } from './ui/AboutDialog';
import { BottomPanel } from './ui/BottomPanel';
import { FleetTable } from './ui/FleetTable';
import { KpiStrip } from './ui/KpiStrip';
import { PublicBanner } from './ui/PublicBanner';
import { ReplayBar, ReplayRobotSummary } from './ui/ReplayBar';
import { RobotPanel } from './ui/RobotPanel';
import { TopBar } from './ui/TopBar';
import { Tour } from './ui/Tour';
import { TOUR_SEEN_KEY, tourSteps } from './ui/tourSteps';

export default function App() {
  const { store, connection, uiVersion, now } = useFleet();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { replay, open: openReplay, close: closeReplay } = useReplay();
  const player = replay.status === 'ready' ? replay.player : null;
  const [aboutOpen, setAboutOpen] = useState(false);
  // First visit: the tour opens by itself once the server has said what it is (demo mode or
  // not); after that only from About.
  const [tour, setTour] = useState<'auto' | 'open' | 'closed'>(() =>
    localStorage.getItem(TOUR_SEEN_KEY) ? 'closed' : 'auto',
  );
  const tourOpen = tour === 'open' || (tour === 'auto' && store.siteId !== null);
  const closeTour = () => {
    localStorage.setItem(TOUR_SEEN_KEY, '1');
    setTour('closed');
  };

  // Incident review: the 5 minutes either side of the moment (up to now), starting 30 s
  // before it and playing, with the robots involved highlighted.
  const replayAround = (at: number, robots: string[]) => {
    const req: ReplayRequest = {
      from: at - 5 * 60_000,
      to: Math.min(at + 5 * 60_000, Date.now()),
      start: at - 30_000,
      focus: robots,
      autoplay: true,
    };
    openReplay(req);
    if (robots.length === 1) setSelectedId(robots[0]!);
  };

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
      {store.publicDemo && <PublicBanner resetEveryS={store.publicDemo.reset_every_s} />}
      <TopBar
        rows={rows}
        connection={connection}
        latencyP50={store.latency.percentile(50)}
        latencyP95={store.latency.percentile(95)}
        alarms={store.alarms}
        demo={store.demo}
        selectedId={selectedId}
        onReplay={openReplay}
        onAbout={() => setAboutOpen(true)}
      />
      <KpiStrip />
      <main className="grid min-h-0 flex-1 grid-cols-[1fr_440px]">
        <div className="grid min-h-0 grid-rows-[1fr_minmax(10rem,28%)]">
          <div className="flex min-h-0 flex-col">
            <ReplayBar state={replay} now={now} onClose={closeReplay} />
            <div data-tour="map" className="relative min-h-0 flex-1">
              <FloorMap
                store={store}
                replay={player}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            </div>
          </div>
          <div data-tour="bottom" className="grid min-h-0">
            <BottomPanel
              store={store}
              now={now}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onReplay={replayAround}
            />
          </div>
        </div>
        <aside className="flex min-h-0 flex-col border-l border-border bg-panel">
          {player && selectedId && (
            <ReplayRobotSummary player={player} robotId={selectedId} now={now} />
          )}
          {selected && (
            <RobotPanel
              track={selected}
              now={now}
              limits={store.limits}
              alarms={store.alarms.filter((a) => a.robot_id === selectedId)}
              commands={store.dispatch?.commands ?? []}
              onClose={() => setSelectedId(null)}
            />
          )}
          <div data-tour="fleet" className="grid min-h-0 flex-1">
            <FleetTable rows={rows} selectedId={selectedId} onSelect={setSelectedId} />
          </div>
        </aside>
      </main>
      <AboutDialog
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        onTour={() => {
          setAboutOpen(false);
          setTour('open');
        }}
      />
      {tourOpen && <Tour steps={tourSteps(store.demo)} onClose={closeTour} />}
    </div>
  );
}
