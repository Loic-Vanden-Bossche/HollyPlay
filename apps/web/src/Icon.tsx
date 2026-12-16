const glyphs = {
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8Zm4 11a2.5 2.5 0 0 0 4 0M12 2v1',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  play: 'M7 4L20 12 7 20Z',
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  back: 'M20 12H4M11 5l-7 7 7 7',
  library: 'M4 4v16M9 4v16M14 5l6 14',
  screen: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q6 7 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  stats: 'M4 19V9m5 10V4m6 15v-7m5 7V7',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  close: 'M6 6l12 12M6 18 18 6',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  pad: 'M8 6h8c4 0 5 5 6 11 0 4-4 3-7-1H9c-3 4-7 5-7 1C3 11 4 6 8 6ZM6 11h4m-2-2v4m7-2h.1m2-2h.1',
  mouse: 'M5 10a7 7 0 1 1 14 0v4a7 7 0 1 1-14 0ZM12 7v3',
  key: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M7 14h10',
  tune: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  reset: 'M4 10a8 8 0 1 1 2 8M4 4v6h6',
  account: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 6 0 0 1 16 0',
  wifi: 'M2 8q10-8 20 0M5 12q7-6 14 0M8 16q4-3 8 0M12 20h.1',
  bluetooth: 'M5 6l13 11-6 5V2l6 5L5 18',
  usb: 'M12 21V3m-3 3 3-3 3 3M5 10v3l7 4 7-4V9',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18',
  save: 'M5 3h11l5 5v11q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM7 3v6h9V3M7 21v-8h10v8',
  tag: 'M3 4v8l9 9 9-9-9-9H4zM8 8h.1',
  people: 'M2 20v-1a6 5 0 0 1 12 0v1M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8m1 3q5 1 5 5',
  shield: 'M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5ZM8.5 12l2.5 2.5 5-5',
  star: 'm12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1z',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7.5 12l3 3 6-6',
  block: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM5 5l14 14',
  eye: 'M2 12Q12 -4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  power: 'M12 2v10M6.5 5a9 9 0 1 0 11 0',
  switch: 'M3 7h17m-4-4 4 4-4 4M21 17H4l4 4m-4-4 4-4',
  link: 'M10 14a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  speed: 'M3 18a10 10 0 1 1 18 0ZM12 14l5-6M6 11l1 1M10 7v1',
  touch: 'M8 11V5a2 2 0 1 1 4 0v6-2q3-1 4 2 5 0 5 4l-2 6H9l-6-7q1-3 5 0Z',
  alert: 'M12 3 2 21h20ZM12 10v4m0 3v.1',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5M12 7.5v.1',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  lock: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
  heart: 'M12 21 3.8 13C-2 6 6 0 12 6 18 0 26 6 20.2 13Z',
  left: 'M14 6l-6 6 6 6',
  right: 'M10 6l6 6-6 6',
};
export type IconName = keyof typeof glyphs;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" data-icon={name} className={name} fill="none">
      <path
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        fill={name === 'play' || name === 'moon' ? 'currentColor' : 'inherit'}
        d={glyphs[name]}
      />
    </svg>
  );
}

// The upstream stream toolbar lives outside the React root.
export function iconElement(name: IconName) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.icon = name;
  path.setAttribute('d', glyphs[name]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}
