// Small inline icon set (24×24, stroke-based) so the app doesn't depend on emoji rendering.
const PATHS: Record<string, string[]> = {
  home: ["M3 10.5 12 3l9 7.5", "M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"],
  wallet: ["M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1", "M3 7v10a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-3", "M3 7a2 2 0 0 0 2 2h14a1 1 0 0 1 1 1v3h-4a2 2 0 0 1 0-4h4"],
  income: ["M12 3v12", "m7 10 5 5 5-5", "M5 21h14"],
  expenses: ["M6 3h12v18l-3-2-3 2-3-2-3 2z", "M9 8h6", "M9 12h6", "M9 16h3"],
  tax: ["M3 21h18", "M5 21V10", "M19 21V10", "M9 21V10", "M15 21V10", "M2.5 10 12 4l9.5 6z"],
  piggy: ["M19 11c0-3.3-3.1-6-7-6S5 7.7 5 11c0 1.7.8 3.2 2 4.3V19h3v-2h4v2h3v-3.7c.8-.7 1.4-1.5 1.7-2.3H21v-3h-1.6c-.1-.4-.2-.7-.4-1", "M15 10h.01", "M9 5.5 7.5 3"],
  heart: ["M19.5 12.6 12 20l-7.5-7.4A4.8 4.8 0 1 1 12 6.6a4.8 4.8 0 1 1 7.5 6", "M7 12h2.5l1.5-2 2 4 1.5-2H17"],
  shield: ["M12 3 4 6v6c0 4.4 3.4 8.2 8 9 4.6-.8 8-4.6 8-9V6z", "m9 12 2 2 4-4"],
  chart: ["M3 3v18h18", "m7 15 4-4 3 3 5-6"],
  bitcoin: ["M9 5v14", "M12 5V3", "M12 21v-2", "M9 5h5.5a3 3 0 0 1 0 6H9", "M9 11h6.5a3.5 3.5 0 0 1 0 7H9"],
  gift: ["M4 11h16v10H4z", "M3 7h18v4H3z", "M12 7v14", "M12 7S10.5 3 8 3a2 2 0 0 0 0 4", "M12 7s1.5-4 4-4a2 2 0 0 1 0 4"],
  trophy: ["M8 21h8", "M12 17v4", "M7 4h10v5a5 5 0 0 1-10 0z", "M7 6H4v1a3 3 0 0 0 3 3", "M17 6h3v1a3 3 0 0 1-3 3"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  sidebar: ["M4 4h16v16H4z", "M9 4v16"],
  sun: ["M12 4V2", "M12 22v-2", "m4.9 4.9 1.4 1.4", "m17.7 17.7 1.4 1.4", "M2 12h2", "M20 12h2", "m4.9 19.1 1.4-1.4", "m17.7 6.3 1.4-1.4", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0"],
  moon: ["M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5"],
  eye: ["M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12", "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"],
  eyeOff: ["M3 3l18 18", "M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4", "M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6", "M9.9 9.9a3 3 0 0 0 4.2 4.2"],
  upload: ["M12 15V3", "m7 8 5-5 5 5", "M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"],
  download: ["M12 3v12", "m7 10 5 5 5-5", "M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"],
  check: ["m5 12 5 5L20 7"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  chevronRight: ["m9 6 6 6-6 6"],
  chevronDown: ["m6 9 6 6 6-6"],
  grid: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
  trendUp: ["m3 17 6-6 4 4 8-8", "M15 7h6v6"],
  trendDown: ["m3 7 6 6 4-4 8 8", "M15 17h6v-6"],
  cloud: ["M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8a4 4 0 0 1 0 10z"],
  sparkles: ["M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z", "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"],
  info: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20", "M12 16v-4", "M12 8h.01"],
  plus: ["M12 5v14", "M5 12h14"],
  pencil: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"],
};

export type IconName = keyof typeof PATHS;

export default function Icon({ name, className = "w-5 h-5", strokeWidth = 1.75 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name].map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
