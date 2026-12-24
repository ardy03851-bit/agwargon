import type { CSSProperties } from 'react';

const paths: Record<string, JSX.Element> = {
  wrench: <><path d="M14.7 6.3a3.8 3.8 0 0 0 5 5l-8.2 8.2a2.4 2.4 0 0 1-3.4-3.4l8.2-8.2a3.8 3.8 0 0 1-1.6-1.6Z" /><path d="M6.5 5.5 9 8" /></>,
  loader: <><path d="M12 4.5v4M12 15.5v4M4.5 12h4M15.5 12h4M6.7 6.7l2.8 2.8M14.5 14.5l2.8 2.8M17.3 6.7l-2.8 2.8M9.5 14.5l-2.8 2.8" /></>,
  file: <><path d="M13.5 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5L13.5 3.5Z" /><path d="M13.5 3.5v5h5" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" /></>,
  chat: <><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-4 4V6.5Z" /></>,
  folder: <><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.2l1.8 2h8A2 2 0 0 1 20.5 9.5v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /></>,
  terminal: <><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="m7.5 10 2.5 2.5-2.5 2.5M12.5 15h4" /></>,
  plug: <><path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0V8ZM12 16.5V21" /></>,
  brain: <><path d="M9.5 4.5A3 3 0 0 0 6.5 7.5 3 3 0 0 0 5 13a3 3 0 0 0 2 4.5 2.8 2.8 0 0 0 2.5 2.2V4.5ZM14.5 4.5a3 3 0 0 1 3 3A3 3 0 0 1 19 13a3 3 0 0 1-2 4.5 2.8 2.8 0 0 1-2.5 2.2V4.5Z" /></>,
  sparkles: <><path d="M12 3.5 13.6 9l5.4 1.7-5.4 1.8L12 18l-1.6-5.5L5 10.7 10.4 9 12 3.5Z" /><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z" /></>,
  chevron: <><path d="m6 9.5 6 6 6-6" /></>,
  chevronRight: <><path d="m9.5 6 6 6-6 6" /></>,
  check: <><path d="m5 12.5 4.5 4.5L19 7" /></>,
  x: <><path d="M6 6l12 12M18 6 6 18" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 6.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1.5" /></>,
  stop: <><rect x="7" y="7" width="10" height="10" rx="2" /></>,
  arrowUp: <><path d="M12 19V5M6 11l6-6 6 6" /></>,
  trash: <><path d="M4.5 7h15M9 7V5h6v2M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7" /></>,
  pin: <><path d="M9 4h6l-1 5 3.5 3.5H12v7l-1.5-7H5.5L9 9 8 4Z" /></>,
  edit: <><path d="M4 20h4l10-10-4-4L4 16v4ZM14.5 5.5l4 4" /></>,
  minus: <><path d="M5 12h14" /></>,
  square: <><rect x="5" y="5" width="14" height="14" rx="2.5" /></>,
  restore: <><rect x="4.5" y="7.5" width="11" height="11" rx="2" /><path d="M8 7.5V5.5A1.5 1.5 0 0 1 9.5 4H19a1.5 1.5 0 0 1 1.5 1.5V15a1.5 1.5 0 0 1-1.5 1.5h-2" /></>,
  activity: <><path d="M3 12h3.5L9 5l3.5 14L16 9l2 3h3" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4" /></>,
  key: <><circle cx="8" cy="15" r="3.5" /><path d="m10.5 12.5 8-8M16 4l4 4M14 6l4 4" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.8 5.4 3.8 8.5S14.5 18.1 12 20.5c-2.5-2.4-3.8-5.4-3.8-8.5S9.5 5.9 12 3.5Z" /></>,
  shield: <><path d="M12 3.5 19 6v6c0 4.2-2.8 7.4-7 8.5-4.2-1.1-7-4.3-7-8.5V6l7-2.5Z" /></>,
  layers: <><path d="m12 3.5 8.5 4.5L12 12.5 3.5 8 12 3.5ZM3.5 12 12 16.5 20.5 12M3.5 16 12 20.5 20.5 16" /></>,
  code: <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5 10.5 19" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 4.5-4.5 3.5 3 3-2.5 5 4.5" /></>,
  download: <><path d="M12 4v10M7.5 10 12 14.5 16.5 10M5 19.5h14" /></>,
  alert: <><path d="M12 4.5 21 19.5H3L12 4.5ZM12 10v4.5M12 17.2v.3" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.3" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  cpu: <><rect x="6.5" y="6.5" width="11" height="11" rx="2" /><path d="M10 3.5v3M14 3.5v3M10 17.5v3M14 17.5v3M3.5 10h3M3.5 14h3M17.5 10h3M17.5 14h3" /></>,
  external: <><path d="M14 4.5h5.5V10M19 5l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></>,
  bolt: <><path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z" /></>,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16, className, style }: { name: IconName; size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
      className={className} style={style} aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
