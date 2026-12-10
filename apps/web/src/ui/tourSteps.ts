/** The guided tour: a few stops, each pointing at one part of the console (data-tour="…"). */
export interface TourStep {
  target: string;
  title: string;
  body: string;
}

const STEPS: Array<TourStep & { demoOnly?: boolean }> = [
  {
    target: 'map',
    title: 'The live floor',
    body: 'Every robot at the ATX-1 site, drawn from 1 Hz telemetry and smoothed between samples. Squares are tote AMRs, circles humanoids; the color is the state. Click a robot to follow it.',
  },
  {
    target: 'fleet',
    title: 'The fleet table',
    body: 'The same robots as a sortable, filterable table: battery, zone, speed and Wi-Fi. Select a row to open the robot: its commands, history charts and alarms.',
  },
  {
    target: 'bottom',
    title: 'Alarms, tasks and the audit trail',
    body: 'Alarms group into incidents when several robots hit the same problem in one place. Tasks shows the dispatcher’s queue; you can assign or cancel by hand. The audit log records who did what.',
  },
  {
    target: 'replay',
    title: 'Replay',
    body: 'Rewind the floor up to 30 minutes from the database, at 1–60× speed, with alarms and operator actions marked on the timeline. Every alarm also has its own Replay button.',
  },
  {
    target: 'demo',
    title: 'Break something',
    body: 'Inject a fault (an overheating motor, a dead Wi-Fi access point, a dropped pallet) and watch the alarms, incidents and dispatcher react.',
    demoOnly: true,
  },
];

export function tourSteps(demo: boolean): TourStep[] {
  return STEPS.filter((s) => demo || !s.demoOnly).map(({ target, title, body }) => ({
    target,
    title,
    body,
  }));
}

export const TOUR_SEEN_KEY = 'rfcc.tourSeen';
