import { useState } from 'react';
import { STATE_STYLE, type DisplayState } from '../fleet/states';

const KEY = 'rfcc.legendOpen';
const STATES: DisplayState[] = ['NAVIGATING', 'WORKING', 'IDLE', 'CHARGING', 'FAULT', 'OFFLINE'];

/** Tiny SVG swatches drawn like the canvas draws them, so the key matches the map. */
const Swatch = ({ children }: { children: React.ReactNode }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0">
    {children}
  </svg>
);

const ROWS: Array<[React.ReactNode, string]> = [
  [<rect key="r" x="2" y="2" width="10" height="10" rx="2" fill="#8b98a8" />, 'Tote AMR'],
  [<circle key="c" cx="7" cy="7" r="5" fill="#8b98a8" />, 'Humanoid'],
  [
    <circle key="a" cx="7" cy="7" r="5" fill="none" stroke="#f85149" strokeWidth="1.5" />,
    'Active alarm',
  ],
  [
    <g key="p" stroke="rgba(139,152,168,0.5)" fill="rgba(139,152,168,0.07)">
      <rect x="0.5" y="4.5" width="13" height="5" />
      <path d="M5 5v4M9 5v4" />
    </g>,
    'Parking',
  ],
  [
    <rect
      key="ch"
      x="2.5"
      y="2.5"
      width="9"
      height="9"
      fill="none"
      stroke="#a371f7"
      strokeWidth="1.5"
    />,
    'Charger (CH)',
  ],
  [
    <rect key="st" x="2.5" y="2.5" width="9" height="9" fill="none" stroke="#8b98a8" />,
    'Pick (PS) / pack (PK)',
  ],
  [
    <rect
      key="dk"
      x="2.5"
      y="2.5"
      width="9"
      height="9"
      fill="none"
      stroke="#8b98a8"
      strokeDasharray="2 2"
    />,
    'Dock (DK)',
  ],
  [
    <g key="ap" stroke="#5b6878" fill="none" strokeWidth="1.3">
      <path d="M3.5 8a5 5 0 0 1 7 0M5.3 9.8a2.4 2.4 0 0 1 3.4 0" />
      <circle cx="7" cy="11.5" r="0.9" fill="#5b6878" />
    </g>,
    'Wi-Fi access point',
  ],
];

/**
 * The map key, collapsed to one small button by default so it never covers the floor; the
 * open/closed choice is remembered. Plain HTML over the canvas, so it's keyboard-reachable
 * and screen readers can read it.
 */
export function Legend() {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) === '1');
  const toggle = () => {
    localStorage.setItem(KEY, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <div className="absolute top-2 right-2 z-10 flex flex-col items-end gap-1 text-xs">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="map-legend"
        className="rounded border border-border bg-panel/90 px-2 py-0.5 text-muted hover:text-text"
      >
        Legend {open ? '▴' : '▾'}
      </button>
      {open && (
        <div
          id="map-legend"
          className="grid grid-cols-2 gap-x-4 gap-y-1 rounded border border-border bg-panel/95 p-2 shadow-lg"
        >
          <ul className="space-y-1">
            {STATES.map((s) => (
              <li key={s} className="flex items-center gap-1.5">
                <Swatch>
                  {s === 'OFFLINE' ? (
                    <rect
                      x="2"
                      y="2"
                      width="10"
                      height="10"
                      rx="2"
                      fill="none"
                      stroke="#8b98a8"
                      strokeDasharray="2 1.5"
                    />
                  ) : (
                    <rect x="2" y="2" width="10" height="10" rx="2" fill={STATE_STYLE[s].color} />
                  )}
                </Swatch>
                {STATE_STYLE[s].label}
              </li>
            ))}
            <li className="pt-0.5 text-muted">
              <span className="font-mono">A05 +2</span>: 2 labels hidden nearby
            </li>
          </ul>
          <ul className="space-y-1">
            {ROWS.map(([icon, label]) => (
              <li key={label} className="flex items-center gap-1.5">
                <Swatch>{icon}</Swatch>
                {label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
