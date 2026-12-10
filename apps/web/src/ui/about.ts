/** Content of the About dialog: what each part is built with, and why. */

export const PIPELINE = [
  'Robot simulator',
  'MQTT broker',
  'Fleet server',
  'TimescaleDB',
  'Live console',
] as const;

export interface AboutItem {
  name: string;
  why: string;
}

export interface AboutSection {
  title: string;
  where?: string;
  items: AboutItem[];
}

export const SECTIONS: AboutSection[] = [
  {
    title: 'Interface',
    where: 'apps/web',
    items: [
      { name: 'React 19 + TypeScript', why: 'strict mode throughout, built with Vite' },
      {
        name: 'Canvas 2D floor map',
        why: 'chosen over SVG by measurement: 60 fps with 200 robots, smoothed between 1 Hz samples',
      },
      {
        name: 'Hand-drawn SVG charts',
        why: 'small multiples with one shared crosshair and alarm limits; no chart library needed',
      },
      { name: 'Tailwind CSS', why: 'utility classes on a small design-token theme' },
    ],
  },
  {
    title: 'Fleet server',
    where: 'services/fleet · Go',
    items: [
      {
        name: 'Go standard library',
        why: 'net/http and log/slog; a handful of small, well-kept modules for the rest',
      },
      {
        name: 'Alarm engine',
        why: 'limit rules with hysteresis, event rules, and incidents that group robots with the same problem in one zone',
      },
      {
        name: 'Dispatcher',
        why: 'eligibility rules in order (capability, battery reserve, reachability), drive times by BFS on the floor grid, nearest robot first',
      },
      {
        name: 'One owner for task state',
        why: 'a single goroutine plus version-checked writes and a unique index: no robot is ever double-assigned',
      },
      {
        name: 'coder/websocket',
        why: 'pushes only what changed every 100 ms; a slow console is dropped, never waited for',
      },
    ],
  },
  {
    title: 'Robot simulation',
    where: 'sim · Python',
    items: [
      { name: 'Python 3.14 + uv', why: 'fast, locked installs; Ruff and mypy keep it tidy' },
      {
        name: 'Seeded robot models',
        why: 'motion with acceleration, batteries, motor heat, Wi-Fi and localization, so faults look like the real thing',
      },
      {
        name: 'Fault injection',
        why: 'overheating motors, dead access points, blocked aisles, crashes: each heals on its own',
      },
      { name: 'Pydantic', why: 'every message in and out is a typed, validated model' },
    ],
  },
  {
    title: 'Messages and data',
    items: [
      {
        name: 'MQTT (Mosquitto + paho)',
        why: 'how real robots talk: QoS 1 for commands, a Last Will that marks a crashed robot offline',
      },
      {
        name: 'TimescaleDB (pgx)',
        why: 'Postgres with time-series tables: batched COPY writes, a 1-minute rollup for charts, history, audit and replay',
      },
      {
        name: 'JSON Schema contracts',
        why: 'one set of message formats, tested in Go, Python and TypeScript; the console checks every message',
      },
    ],
  },
  {
    title: 'Where it runs',
    items: [
      { name: 'Docker Compose', why: 'the whole system on one machine, locally and in production' },
      {
        name: 'Caddy',
        why: 'automatic HTTPS and a strict Content-Security-Policy in front of the server',
      },
      {
        name: 'AWS Lightsail + Terraform',
        why: 'one small instance; the firewall keeps the database and broker private',
      },
      {
        name: 'Public demo guards',
        why: 'per-visitor rate limits, and paused or e-stopped robots reset every 30 minutes',
      },
    ],
  },
  {
    title: 'How it’s checked',
    items: [
      {
        name: 'Table-driven tests',
        why: 'every alarm and dispatch rule; go test -race, pytest and Vitest',
      },
      {
        name: 'Real-database tests',
        why: 'integration tests run against TimescaleDB, not a mock',
      },
      {
        name: 'Load-tested',
        why: '200 robots at 2 Hz to 20 consoles: p95 latency 145 ms, 6 % of one CPU core',
      },
    ],
  },
];
