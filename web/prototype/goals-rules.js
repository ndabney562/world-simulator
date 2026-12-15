// Campaign mode text and layout rules (ADR 0045). Pure functions over sim.goals() and
// sim.snapshot(): the rules themselves live in Rust (core/crates/ws-sim/src/campaign.rs).

export const SIDES = {
  order: {
    name: 'Order', icon: '🛡️', powers: ['aid'],
    goal: 'Keep civilization standing for one year.',
    how: 'The world strikes with outbreaks and disasters. Send aid to cure the towns around it and calm their streets.',
    start: 'Defend the world',
  },
  disorder: {
    name: 'Disorder', icon: '☣️', powers: ['outbreak', 'disaster'],
    goal: 'Bring civilization down before the cure is ready.',
    how: 'Seed outbreaks and strike towns and cities anywhere on Earth. Responders and a cure fight back, and an outbreak left to die out ends your run.',
    start: 'Break the world',
  },
};
export const POWER_NAMES = {outbreak: 'Outbreak', disaster: 'Disaster', aid: 'Aid'};

// How one power button looks for this campaign: hidden for the other side, greyed out when short.
export function powerState(goals, power) {
  if (!goals) return {visible: true, cost: 0, affordable: true, label: ''};
  const visible = SIDES[goals.side].powers.includes(power);
  const cost = goals.costs[power];
  const affordable = goals.outcome === 'playing' && goals.points >= cost;
  const short = cost - goals.points;
  const label = !visible ? '' : affordable ? `${cost} pts` : goals.outcome !== 'playing' ? 'Over' : `${short} more`;
  return {visible, cost, affordable, label};
}

// Filled and empty point pips.
export const pips = goals => Array.from({length: goals.maxPoints}, (_, i) => i < goals.points);

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The goals panel: one progress bar, its label, and up to two short lines under it.
export function hud(goals, snap) {
  if (goals.outcome !== 'playing') {
    const won = goals.outcome === 'won';
    return {progress: goals.side === 'order' ? Math.min(1, goals.daysPlayed / goals.dayLimit) : goals.curePermille / 1000,
      label: won ? 'You won' : 'You lost', lines: [`Run over on day ${goals.daysPlayed}`], danger: !won};
  }
  const points = goals.daysToNextPoint > 0 ? `Next point in ${plural(goals.daysToNextPoint, 'day')}` : 'Points full: spend them';
  if (goals.side === 'order') {
    const left = Math.max(0, goals.nextHazardDay - goals.daysPlayed);
    return {
      progress: Math.min(1, goals.daysPlayed / goals.dayLimit),
      label: `Day ${goals.daysPlayed} of ${goals.dayLimit}`,
      lines: [left > 0 ? `Next strike in ${plural(left, 'day')}` : 'The world strikes today', points],
      danger: snap.statusLevel >= 2,
    };
  }
  const cure = Math.floor(goals.curePermille / 10);
  let first;
  if (goals.daysToEradication >= 0) first = `Outbreak dies out in ${plural(goals.daysToEradication, 'day')}: cast again`;
  else if (snap.infected === 0 && snap.dead === 0) first = 'Seed an outbreak to begin';
  else first = `Day ${goals.daysPlayed} of ${goals.dayLimit}`;
  return {progress: goals.curePermille / 1000, label: `Cure ${cure}%`, lines: [first, points],
    danger: goals.curePermille >= 700 || goals.daysToEradication >= 0};
}

const people = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} billion` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : Math.round(n).toLocaleString('en-US');

// The win or lose screen.
export function ending(goals, snap) {
  const won = goals.outcome === 'won', day = goals.daysPlayed, lost = people(snap.dead);
  if (goals.side === 'order') {
    return won
      ? {won, title: 'The world held.', text: `A full year and civilization is still standing. ${lost} lives were lost along the way.`}
      : {won, title: 'Civilization collapsed.', text: `It fell on day ${day} of ${goals.dayLimit}. ${lost} lives were lost.`};
  }
  if (won) return {won, title: 'Civilization has fallen.', text: `You brought the world down in ${plural(day, 'day')}. ${lost} lives were lost.`};
  if (goals.curePermille >= 1000) return {won, title: 'The cure got out.', text: `Doctors reached every place on day ${day}. Strike harder and wider before the research finishes.`};
  if (goals.daysToEradication === 0) return {won, title: 'The outbreak died out.', text: `Nobody was sick for 45 days, so the world recovered on day ${day}. Keep a fresh outbreak going.`};
  return {won, title: 'The world outlasted you.', text: `Two years passed and civilization still stands. ${lost} lives were lost.`};
}

// A campaign event worth a toast, or null. nameOf maps a place id to its name.
export function eventToast(ev, nameOf) {
  if (ev.kind === 'world_strikes') return `The world strikes ${nameOf(ev.subject)} with ${/disaster/i.test(ev.detail) ? 'a disaster' : 'an outbreak'}.`;
  if (ev.kind === 'responders_deployed') return `Responders reach ${nameOf(ev.subject)} and treat the sick.`;
  if (ev.kind === 'cure_deployed') return 'A cure reaches every place.';
  return null;
}
