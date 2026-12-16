// Unified 1.75px-stroke geometric SVG icon set for World Simulator.
// Replaces all raw OS emojis across Earth, Street, Person, Cell, Space, Pathogens, and Campaign UI.

const svg = (body, cls = '') =>
  `<svg class="ws-ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // Core Earth powers
  outbreak: svg('<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v3.5m0 12v3.5M2.5 12H6m12 0h3.5M5.3 5.3l2.5 2.5m8.4 8.4 2.5 2.5M18.7 5.3l-2.5 2.5M7.8 16.2l-2.5 2.5"/>'),
  disaster: svg('<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2z"/>'),
  aid: svg('<path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="5" stroke-opacity="0.35"/>'),

  // Globe specialty verbs
  tsunami: svg('<path d="M2 15c2.2-2.5 4.2-2.5 6.4 0s4.2 2.5 6.4 0 4.2-2.5 7.2 0"/><path d="M2 19.5c2.2-2 4.2-2 6.4 0s4.2 2 6.4 0 4.2-2 7.2 0"/><path d="M4 11c2.5-4.5 6.5-6.5 11-5.5-2.2 1.2-3 3-2.5 5"/>'),
  volcano: svg('<path d="M3 20l5.5-11h7L21 20H3z"/><path d="M9.5 9c0-2 1.2-3.5 2.5-5 1.3 1.5 2.5 3 2.5 5"/><path d="M12 9v3.5m-2-1.5 2 2 2-2"/>'),
  vaccine: svg('<path d="m18 2 4 4m-5.5-1.5 3 3M14 6l4 4-9.5 9.5L4 20l.5-4.5L14 6z"/><path d="m9.5 10.5 2 2m-4.5 0.5 2 2M2 22l2.5-2.5"/>'),
  quarantine: svg('<path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3z"/><rect x="9.5" y="10.5" width="5" height="4.5" rx="1"/><path d="M10.5 10.5V9a1.5 1.5 0 0 1 3 0v1.5"/>'),

  // Street & Person verbs
  smite: svg('<path d="M13 2 5 13h6l-1 9 9-12h-6l0-8z"/>'),
  bless: svg('<path d="M12 3.5c2.8 0 4.5 2 4.5 4.2 0 3.2-4.5 6.3-4.5 6.3S7.5 10.9 7.5 7.7c0-2.2 1.7-4.2 4.5-4.2z"/><path d="M12 17v4M9 19.5h6"/>'),
  infect: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.8 5.8l2.2 2.2m8 8 2.2 2.2M18.2 5.8 16 8M8 16l-2.2 2.2"/>'),
  panic: svg('<path d="M12 4 3 19h18L12 4z"/><path d="M12 10v4m0 3h.01"/>'),
  calm: svg('<path d="M3 13c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 2-1.5 3-1.5"/><path d="M3 17.5c2.5-2 5-2 7.5 0s5 2 7.5 0"/><circle cx="12" cy="7" r="2.2"/>'),

  // Cell fight verbs
  antibodies: svg('<path d="M12 19v-7m0 0L6.5 6.5M12 12l5.5-5.5"/><path d="M5 9.5 6.5 6.5 9.5 8M19 9.5 17.5 6.5 14.5 8"/>'),
  virions: svg('<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v3m0 13v3M2.5 12h3m13 0h3M5.3 5.3l2.1 2.1m9.2 9.2 2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>'),
  fever: svg('<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/><circle cx="11.5" cy="17.5" r="1.5" fill="currentColor" stroke="none"/>'),
  antiviral: svg('<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z"/><path d="m8.5 8.5 7 7"/>'),

  // Space verbs
  asteroid: svg('<circle cx="15.5" cy="15.5" r="4.5"/><path d="M4 4l7 7M7 3l4.5 4.5M3 7l4.5 4.5"/><circle cx="14.5" cy="14.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="17" cy="16.5" r="0.6" fill="currentColor" stroke="none"/>'),
  comet: svg('<circle cx="16.5" cy="15.5" r="3.5"/><path d="M3 4c4.5 2.5 8 5.5 10.5 8.5M6 3c3.5 2 6.5 4.8 9 7.5M3 7.5c3.2 2.2 6.2 4.5 9.2 7.2"/>'),
  solar_flare: svg('<circle cx="12" cy="12" r="4.2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9l2.2 2.2m9.8 9.8 2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2"/><path d="M16 8c2.2-1.5 4.5-1 5.5 1" stroke-opacity="0.7"/>'),

  // Pathogens
  virus: svg('<circle cx="12" cy="12" r="4.5"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
  bacterium: svg('<rect x="4" y="8.5" width="16" height="7" rx="3.5" transform="rotate(-28 12 12)"/><path d="M18.5 8.5c1.5-1 2.5-.5 3.5-1.5M5.5 15.5c-1.5 1-2.5.5-3.5 1.5"/>'),
  fungus: svg('<path d="M5 13a7 7 0 0 1 14 0H5z"/><path d="M10 13v6a2 2 0 0 0 4 0v-6"/><circle cx="9.5" cy="9.5" r="0.8" fill="currentColor" stroke="none"/><circle cx="14.5" cy="10" r="0.8" fill="currentColor" stroke="none"/>'),
  prion: svg('<path d="M5 7c3 0 3 10 7 10s4-10 7-10"/><path d="M5 17c3 0 3-10 7-10s4 10 7 10" stroke-opacity="0.55"/>'),

  // Campaign sides & chrome
  order: svg('<path d="M12 3 4.5 6.2v5.6c0 4.8 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.7 7.5-9.5V6.2L12 3z"/><path d="m9 12 2 2 4-4"/>'),
  disorder: svg('<circle cx="12" cy="12" r="3.5"/><path d="M12 3v4.5m0 9V21M4.2 7.5l3.9 2.3m7.8 4.4 3.9 2.3M19.8 7.5l-3.9 2.3m-7.8 4.4-3.9 2.3"/>'),
  sandbox: svg('<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  play: svg('<path d="M7 5.5 18 12 7 18.5V5.5z" fill="currentColor" stroke="none"/>'),
  reset: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
};

export function iconHtml(name, fallback = '') {
  return ICONS[name] || fallback;
}
