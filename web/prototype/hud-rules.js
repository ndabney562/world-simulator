// One HUD (#228): what the player can do right now, as one short line for the context slot. Pure function.
// state: {ready, where: 'earth'|'person'|'space'|'micro', side: null|'order'|'disorder', over, affordable, goalLines, started}
export function nextStep(s) {
  if (!s.ready || s.over) return '';
  if (s.where === 'space') return 'Zoom back to Earth for powers, or fling below';
  if (s.where === 'micro') return 'Zoom out to the street to use your powers';
  if (s.where === 'person') return 'Tap + to look inside their cells';
  const [first = '', points = ''] = s.goalLines || [];
  if (s.side === 'disorder') {
    if (/^Outbreak dies out/.test(first)) return first;
    if (!s.started) return s.affordable ? 'Pick Outbreak, then tap a city to begin' : points;
    return s.affordable ? 'Pick a power, then tap a city' : points;
  }
  if (s.side === 'order') {
    if (s.started && s.affordable) return 'Pick Aid, then tap a sick city';
    return first;
  }
  return 'Pick a power below, then tap a place';
}

// A tap on the zoom rail (not a drag) goes to the named stop nearest the tap.
export const RAIL_DRAG_PX = 8;
export function nearestStop(L, stops) {
  let best = null;
  for (const s of stops) if (best === null || Math.abs(s - L) < Math.abs(best - L)) best = s;
  return best;
}
