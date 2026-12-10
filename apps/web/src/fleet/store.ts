import type {
  Alarm,
  DispatchState,
  Incident,
  Limit,
  RobotView,
  ServerMessage,
} from '../contracts/ws';
import { robotAlarms, type RobotAlarm } from './alarms';
import { ClockOffset, INTERP_DELAY_MS, type Sample } from './interp';
import { RollingStats } from './stats';

export interface Track {
  view: RobotView;
  /** Recent poses, oldest first, for interpolation. */
  samples: Sample[];
}

const SAMPLES_KEPT = 6;
/**
 * Right after (re)connecting, the first deltas wait in the socket while the page is still
 * starting up, so their latency measures page load, not the system. Skip them.
 */
export const LATENCY_WARMUP_MS = 2000;

/**
 * The console's copy of the fleet. Plain TypeScript, not React state: the map reads it 60 times
 * a second, so it must not trigger re-renders. React views subscribe to `uiVersion`, which
 * changes at most a few times per second (see useFleet).
 */
export class FleetStore {
  readonly tracks = new Map<string, Track>();
  readonly clock = new ClockOffset();
  /** Robot publish → browser receive, ms (one machine: real end-to-end latency). */
  readonly latency = new RollingStats(300);
  siteId: string | null = null;
  /** Demo controls enabled on the server. */
  demo = false;
  /** Set on the shared public demo (rate limits, periodic reset). */
  publicDemo: { reset_every_s: number } | null = null;
  limits: Limit[] = [];
  alarms: Alarm[] = [];
  incidents: Incident[] = [];
  /** Tasks, recent commands and chargers; the server always sends the whole thing. */
  dispatch: DispatchState | null = null;
  /** Worst active alarm per robot, derived from `alarms` (the map reads it every frame). */
  robotAlarms = new Map<string, RobotAlarm>();
  private connectedAt = -Infinity;
  /** Bumped on every applied message. */
  version = 0;

  apply(msg: ServerMessage, receivedAt: number): void {
    if (msg.type === 'snapshot') {
      this.tracks.clear(); // a fresh connection: start from the server's truth
      this.siteId = msg.site_id;
      this.demo = msg.demo;
      this.publicDemo = msg.public;
      this.limits = msg.limits;
      this.connectedAt = receivedAt;
    }
    if (msg.type === 'snapshot' || msg.type === 'alarms') {
      // The server always sends the whole board, so replacing it is always correct.
      this.alarms = msg.alarms;
      this.incidents = msg.incidents;
      this.robotAlarms = robotAlarms(msg.alarms);
    }
    if (msg.type === 'snapshot' || msg.type === 'dispatch') {
      this.dispatch = msg.dispatch;
    }
    if (msg.type === 'alarms' || msg.type === 'dispatch') {
      this.version++;
      return;
    }
    for (const view of msg.robots) {
      const tel = view.telemetry;
      const track = this.tracks.get(tel.robot_id);
      const sample = { t: tel.t, x: tel.pose.x, y: tel.pose.y, theta: tel.pose.theta };
      if (!track) {
        this.tracks.set(tel.robot_id, { view, samples: [sample] });
      } else {
        track.view = view;
        const last = track.samples.at(-1);
        if (!last || tel.t > last.t) {
          track.samples.push(sample);
          if (track.samples.length > SAMPLES_KEPT) track.samples.shift();
        }
      }
      // Snapshot data can be old by design, so only live deltas count toward latency.
      if (msg.type === 'robots') {
        this.clock.observe(receivedAt - tel.t);
        if (receivedAt - this.connectedAt >= LATENCY_WARMUP_MS) {
          this.latency.add(receivedAt - tel.t);
        }
      }
    }
    this.version++;
  }

  /** The robot-clock time the map should draw for browser time `now`. */
  renderTime(now: number): number {
    return now - this.clock.offsetMs - INTERP_DELAY_MS;
  }
}
