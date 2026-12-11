import { useEffect, useRef } from 'react';
import { poseAt } from '../fleet/interp';
import { displayState } from '../fleet/states';
import type { Telemetry } from '../contracts/ws';
import type { FleetStore } from '../fleet/store';
import type { ReplayPlayer } from '../fleet/useReplay';
import { SITE } from '../site';
import { SEVERITY_STYLE } from '../fleet/alarms';
import {
  drawAlarmRing,
  drawFloor,
  drawPath,
  drawRobot,
  drawRobotLabel,
  fitView,
  labelBox,
  toFloor,
  type RobotDraw,
  type View,
} from './draw';
import { placeLabels, type Box } from './labels';
import { Legend } from './Legend';

interface Props {
  store: FleetStore;
  /** When set, the map shows the replay instead of the live fleet. */
  replay?: ReplayPlayer | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

/** Ring color for the robots a replay is about (accent: not an alarm color). */
const FOCUS_COLOR = '#4fc3f7';

/**
 * Turn off the labels that would overlap; the selected and highlighted robots' labels win, and
 * a shown label counts the ones it hid ("A05 +2").
 */
function declutter(
  view: View,
  robots: RobotDraw[],
  important: (id: string) => boolean,
  fixed: readonly Box[],
): void {
  // The floor's own text (station ids) goes in first as fixed boxes, so robot labels never
  // print over "PK-1". The selected robot's label still wins over everything else.
  const shown = placeLabels([
    ...fixed.map((b, i) => ({ id: `#${i}`, ...b, priority: 3 })),
    ...robots.map((r) => ({
      id: r.id,
      ...labelBox(view, r),
      priority: r.selected ? 4 : important(r.id) ? 1 : 0,
    })),
  ]);
  for (const r of robots) {
    r.label = shown.has(r.id);
    r.more = shown.get(r.id) ?? 0;
  }
}

/** Clicks within this distance of a robot select it. */
const HIT_RADIUS_M = 1.0;

/**
 * The live floor map, drawn on a <canvas> every animation frame straight from the store (no
 * React re-render per frame). The static floor is drawn once into an offscreen canvas and copied
 * each frame, so a frame only costs the robots.
 */
export function FloorMap({ store, replay = null, selectedId, onSelect }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View | null>(null);
  const selectedRef = useRef(selectedId);
  const replayRef = useRef(replay);
  // Last drawn positions, for click hit-testing.
  const drawnRef = useRef<Array<{ id: string; x: number; y: number }>>([]);

  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);
  useEffect(() => {
    replayRef.current = replay;
  }, [replay]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let floor: HTMLCanvasElement | null = null;
    let floorText: Box[] = [];
    let dpr = 1;

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      const { width, height } = wrap.getBoundingClientRect();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const view = fitView(SITE, width, height);
      viewRef.current = view;
      floor = document.createElement('canvas');
      floor.width = canvas.width;
      floor.height = canvas.height;
      const fctx = floor.getContext('2d')!;
      fctx.scale(dpr, dpr);
      floorText = drawFloor(fctx, SITE, view);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const view = viewRef.current;
      if (!view || !floor) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(floor, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const drawn: Array<{ id: string; x: number; y: number }> = [];
      const now = Date.now();
      const player = replayRef.current;
      if (player) {
        // Replay: the recorded fleet at the playback time. No alarm rings (the board stays
        // live); the robots the replay is about get a highlight ring instead.
        const t = player.clock.time(now);
        const robots: RobotDraw[] = [];
        for (const r of player.model.robots) {
          const pose = player.model.poseAt(r, t);
          const status = player.model.statusAt(r, t);
          if (!pose || !status) continue;
          drawn.push({ id: r.id, x: pose.x, y: pose.y });
          robots.push({
            id: r.id,
            model: r.model,
            state: status.state,
            ...pose,
            selected: r.id === selectedRef.current,
          });
        }
        for (const r of robots) {
          if (player.focus.has(r.id)) drawAlarmRing(ctx, view, r, FOCUS_COLOR, false, now, true);
        }
        declutter(view, robots, (id) => player.focus.has(id), floorText);
        for (const r of robots) drawRobot(ctx, view, r);
        for (const r of robots) drawRobotLabel(ctx, view, r);
        drawnRef.current = drawn;
        return;
      }

      const t = store.renderTime(now);
      const robots: Array<RobotDraw & { path: Telemetry['path'] }> = [];
      for (const [id, track] of store.tracks) {
        const pose = poseAt(track.samples, t);
        if (!pose) continue;
        drawn.push({ id, x: pose.x, y: pose.y });
        robots.push({
          id,
          model: track.view.telemetry.model,
          state: displayState(track.view),
          x: pose.x,
          y: pose.y,
          theta: pose.theta,
          selected: id === selectedRef.current,
          path: track.view.telemetry.path,
        });
      }
      // Route first, so robots draw on top of it.
      const sel = robots.find((r) => r.selected);
      if (sel) drawPath(ctx, view, sel, sel.path);
      for (const r of robots) {
        const alarm = store.robotAlarms.get(r.id);
        if (alarm) {
          const color = SEVERITY_STYLE[alarm.severity].color;
          drawAlarmRing(ctx, view, r, color, alarm.unacked, now, motion.matches);
        }
      }
      declutter(view, robots, (id) => store.robotAlarms.has(id), floorText);
      for (const r of robots) drawRobot(ctx, view, r);
      for (const r of robots) drawRobotLabel(ctx, view, r);
      drawnRef.current = drawn;
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [store]);

  const robotAt = (clientX: number, clientY: number): string | null => {
    const view = viewRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!view || !rect) return null;
    const [fx, fy] = toFloor(view, clientX - rect.left, clientY - rect.top);
    let best: string | null = null;
    let bestD = HIT_RADIUS_M;
    for (const p of drawnRef.current) {
      const d = Math.hypot(p.x - fx, p.y - fy);
      if (d < bestD) [best, bestD] = [p.id, d];
    }
    return best;
  };

  return (
    <div ref={wrapRef} className="relative h-full min-h-0 w-full">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={
          replay
            ? `Floor map of ${SITE.name} replaying recorded robot positions. Use the replay bar to play, pause and move through time.`
            : `Floor map of ${SITE.name} showing live robot positions; robots with alarms have a red or amber ring. Use the fleet table or alarm board to select a robot with the keyboard.`
        }
        className="absolute inset-0"
        onClick={(e) => onSelect(robotAt(e.clientX, e.clientY))}
        onMouseMove={(e) => {
          e.currentTarget.style.cursor = robotAt(e.clientX, e.clientY) ? 'pointer' : 'default';
        }}
      />
      <Legend />
    </div>
  );
}
