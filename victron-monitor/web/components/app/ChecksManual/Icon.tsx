// Small line icons for the Under the hood manual (24×24, drawn in currentColor).
const PATHS = {
  sources: 'M12 3v11m0 0-4-4m4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  calculated: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
  forecast:
    'M8 4V2.5M3.8 5.8 2.7 4.7M2.5 10H1M12.2 5.8l1.1-1.1M5 10a3 3 0 0 1 5.6-1.5M9 20h9a4 4 0 1 0-1-7.9A5 5 0 0 0 7.4 14 3 3 0 0 0 9 20Z',
  ai: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8ZM19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7Z',
  alerts: 'M6 9a6 6 0 1 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9ZM10.3 20.5a2 2 0 0 0 3.4 0',
  equipment: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  urgent: 'M6 9a6 6 0 1 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9ZM10.3 20.5a2 2 0 0 0 3.4 0M12 7v4.5M12 14v.2',
  headsups: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 7.5v.5',
  limits: 'M12 21.5s7.5-3.5 7.5-9.5V5.5L12 2.5l-7.5 3V12c0 6 7.5 9.5 7.5 9.5ZM9 12h6',
  charger: 'M5 3h14v18H5zM9 7h6M8.5 14.5l2-3h3l-2 3h2.5l-4 4 1-3z',
  battery: 'M3 7h16v10H3zM21 10.5v3M7 10v4M11 10v4',
  inverter: 'M3 5h18v14H3zM6 12c1.2-2.7 2.8-2.7 4 0s2.8 2.7 4 0 2.8-2.7 4 0',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  device: 'M4 4h16v12H4zM8 20h8M12 16v4',
  weather: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7Z',
  settings: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  app: 'M3 4h18v12H3zM8 20h8M12 16v4M7 12l3-3 2 2 4-4',
  push: 'M7 2h10v20H7zM11 18h2',
  report: 'M6 2h9l4 4v16H6zM14 2v5h5M9 13h6M9 17h6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
