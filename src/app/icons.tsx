// The icons of the app, drawn as in the samples (docs/ui-samples): one line weight, round ends. An icon never
// stands alone: the word beside it says what it is, so the picture itself is hidden from a screen reader.
const DRAWN = {
  cases: <path d="M3.5 7.5a2 2 0 0 1 2-2h3.7l2 2.2h7.3a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  ask: <><path d="M4 5h16v11H10l-5 4v-4H4z" /><path d="M8 9h8M8 12h5" /></>,
  calculations: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8.5 7.5h7M8.5 12h.1M12 12h.1M15.5 12h.1M8.5 16h.1M12 16h.1M15.5 16h.1" /></>,
  library: <path d="M4 5.5C6 4.5 9 4.5 12 6c3-1.5 6-1.5 8-.5V19c-2-1-5-1-8 .5-3-1.5-6-1.5-8-.5zM12 6v13.5" />,
  doc: <path d="M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 15.5h6" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  claims: <path d="M12 4v16M7 20h10M5 7h14M5 7l-2.5 6a3 3 0 005 0zM19 7l-2.5 6a3 3 0 005 0z" />,
  tag: <><path d="M3.5 12.5V4.5h8l9 9-8 8z" /><circle cx="8" cy="9" r="1.4" /></>,
  scenarios: <path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.2l3.3 2" /></>,
  question: <><circle cx="12" cy="12" r="9" /><path d="M9.3 9.4c.3-1.5 1.4-2.4 2.9-2.4 1.6 0 2.8 1 2.8 2.5 0 2.2-2.9 2.3-2.9 4.4M12.1 17.2v.2" /></>,
  person: <><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6" /></>,
  building: <path d="M5 21V5.5L14 3v18M14 9l5 1.5V21M3 21h18M8 8h2M8 12h2M8 16h2" />,
  shield: <><path d="M12 3l7 2.6v5.2c0 4.6-2.9 8.1-7 9.7-4.1-1.6-7-5.1-7-9.7V5.6z" /><path d="M9 12l2.2 2.2L15.2 10" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  review: <path d="M5 21V4M5 4.5h12l-2.5 4 2.5 4H5" />,
  coins: <><ellipse cx="12" cy="7" rx="7" ry="3" /><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  users: <><circle cx="8.5" cy="8.5" r="3" /><path d="M2.5 19.5c.5-3.4 2.9-5 6-5s5.5 1.6 6 5" /><circle cx="16.5" cy="7.5" r="2.5" /><path d="M15.5 13.6c3.2-.4 5.5 1.3 6 4.9" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="M11 12l8.5-8.5M16 7l2.5 2.5" /></>,
  house: <><path d="M3.5 11.5L12 4l8.5 7.5M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>,
  users3: <><circle cx="12" cy="7.5" r="2.8" /><path d="M6.8 19.5c.4-3.3 2.4-5 5.2-5s4.8 1.7 5.2 5" /><circle cx="4.8" cy="9.5" r="2" /><path d="M1.5 17.5c.3-2 1.4-3.2 3.2-3.4" /><circle cx="19.2" cy="9.5" r="2" /><path d="M22.5 17.5c-.3-2-1.4-3.2-3.2-3.4" /></>,
  equal: <><rect x="4" y="6" width="7" height="12" rx="1" /><rect x="13" y="6" width="7" height="12" rx="1" /></>,
  unequal: <><rect x="4" y="6" width="10" height="12" rx="1" /><rect x="16" y="10" width="4" height="8" rx="1" /></>,
  docOld: <><path d="M12 21H7V3h7l4 4v5M14 3v4h4" /><circle cx="17" cy="17.5" r="3.5" /><path d="M17 16v1.7l1.1.8" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  pencil: <path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14.5 6.5l3 3" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  replay: <path d="M4 12a8 8 0 1 0 8-8M4 5v4.5h4.5" />,
  square: <rect x="4.5" y="4.5" width="15" height="15" rx="3" />,
  print: <><path d="M7 8V3.5h10V8M7 17H4.5V10a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7H17" /><path d="M7 14h10v6.5H7z" /></>,
  bank: <path d="M3.5 9.5 12 4l8.5 5.5zM5.5 10v8M10 10v8M14 10v8M18.5 10v8M3.5 20.5h17" />,
  safe: <><rect x="4" y="4.5" width="16" height="14" rx="2" /><circle cx="12" cy="11.5" r="3" /><path d="M12 8.5v1.2M7.5 18.5v2M16.5 18.5v2" /></>,
};
export type IconName = keyof typeof DRAWN;

// The same picture as a part of a drawing: it stands at a place of the sheet, in the colour of its group.
export function Glyph({ name, x, y, scale = 1, className }: { name: IconName; x: number; y: number; scale?: number; className?: string }) {
  return <g transform={`translate(${x},${y}) scale(${scale})`} fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>{DRAWN[name]}</g>;
}

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {DRAWN[name]}
    </svg>
  );
}
