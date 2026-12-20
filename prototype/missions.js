// Goal loop front-end controller (ADR 0049 item 4): 3 active missions at a time, live score &
// 1-3 stars, persistent best/star progress, and unlocked bonus verbs on the power dock.
// Self-starts once app.js publishes globalThis.worldSim.
import {
  UNLOCKS, createRun, recordCast, recordScale, evaluateMissions,
  unlockedVerbs, nextUnlock, parseProgress, mergeProgress, starsForScore,
} from './missions-rules.js';

const STORAGE_KEY = 'worldsim.progress.v1';
const POLL_MS = 350;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter(k => k != null));
  return e;
}

function toast(msg, ms = 3400) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

function starNodes(count, max = 3) {
  return Array.from({length: max}, (_, i) => el('span', {class: i < count ? 'on' : 'off'}, '★'));
}

export function initMissions(w) {
  const {sim, plague, sfx, fx} = w;
  const readStore = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  const writeStore = p => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch {} };

  let progress = parseProgress(readStore());
  let currentSide = () => w.goals?.side || 'explore';
  let run = createRun(currentSide());
  let lastUnlockedIds = new Set(unlockedVerbs(progress.totalStars, 0).map(u => u.id));
  let lastRenderKey = '';
  let activeBonus = null;
  let endStamped = false;

  // ---- compact 3-mission strip inside #status ----
  const starsEl = el('span', {class: 'ms-stars', 'aria-label': 'Stars'});
  const scoreEl = el('span', {class: 'ms-score'});
  const nextEl = el('span', {class: 'ms-next'});
  const startCollapsed = typeof matchMedia === 'function' && matchMedia('(max-width:600px)').matches;
  const toggleBtn = el('button', {type: 'button', class: 'ms-toggle', 'aria-label': 'Toggle missions'}, startCollapsed ? '▸' : '▾');
  const listEl = el('ul', {class: 'ms-list'});
  const headEl = el('div', {class: 'ms-head', onclick: () => {
    panel.classList.toggle('collapsed');
    toggleBtn.textContent = panel.classList.contains('collapsed') ? '▸' : '▾';
    syncStatusBottom();
  }}, starsEl, scoreEl, nextEl, toggleBtn);
  const panel = el('div', {id: 'missions', class: startCollapsed ? 'collapsed' : ''}, headEl, listEl);
  document.getElementById('status')?.append(panel);

  function syncStatusBottom() {
    const st = document.getElementById('status');
    if (st) document.documentElement.style.setProperty('--status-bottom', `${Math.ceil(st.getBoundingClientRect().bottom)}px`);
  }

  // ---- bonus verb buttons on #powers (Explore mode) ----
  const powersEl = document.getElementById('powers');
  const bonusBtns = new Map();
  function syncBonusButtons() {
    if (!powersEl) return;
    const inCampaign = !!w.goals?.side;
    const unlocked = unlockedVerbs(progress.totalStars, run.score);
    const unlockedSet = new Set(unlocked.map(u => u.id));
    for (const u of UNLOCKS) {
      let btn = bonusBtns.get(u.id);
      if (unlockedSet.has(u.id) && !btn) {
        btn = el('button', {
          type: 'button',
          class: 'ms-bonus',
          'data-bonus': u.id,
          'aria-pressed': 'false',
          title: u.desc,
          onclick: () => {
            if (activeBonus?.id === u.id) { activeBonus = null; plague.arm(null); }
            else { activeBonus = u; plague.arm(u.basePower); toast(`${u.icon} ${u.name}: ${u.desc}`, 2600); }
            paintBonusPressed();
          },
        }, el('span', {class: 'ico'}, u.icon), u.name, el('span', {class: 'ms-tag'}, 'Bonus'));
        powersEl.append(btn);
        bonusBtns.set(u.id, btn);
      }
      if (btn) btn.hidden = inCampaign || !unlockedSet.has(u.id);
    }
    paintBonusPressed();
  }
  function paintBonusPressed() {
    for (const [id, btn] of bonusBtns) btn.setAttribute('aria-pressed', String(activeBonus?.id === id && !!plague.armed));
  }

  // ---- run summary stamp on end screens (#goals-end and #gameover) ----
  function stampEndScreen(sheetId) {
    const sheet = document.getElementById(sheetId);
    if (!sheet || sheet.hidden) return false;
    const card = sheet.querySelector('.goals-card, .card');
    if (!card) return false;
    let box = card.querySelector('.ms-summary');
    if (!box) {
      box = el('div', {class: 'ms-summary'});
      const actions = card.querySelector('.goals-actions, button');
      if (actions) card.insertBefore(box, actions); else card.append(box);
    }
    const stars = starsForScore(run.score);
    const unlocked = unlockedVerbs(progress.totalStars, run.score);
    box.replaceChildren(
      el('div', {class: 'ms-summary-stars'}, ...starNodes(stars, 3)),
      el('div', {class: 'ms-summary-meta'}, `Score ${run.score.toLocaleString('en-US')} · ${run.completed.size} missions · Best ${Math.max(progress.bestScore, run.score).toLocaleString('en-US')}`),
      unlocked.length ? el('div', {class: 'ms-summary-unlocks'}, `Unlocked: ${unlocked.map(u => `${u.icon} ${u.name}`).join(' · ')}`) : null,
    );
    return true;
  }

  function render(ev) {
    const nxt = nextUnlock(progress.totalStars, run.score);
    const key = [
      ev.score, ev.stars, nxt ? nxt.id : 'all', !!w.goals?.side,
      ...ev.active.map(m => `${m.id}:${m.label}`),
    ].join('|');
    if (key === lastRenderKey) return;
    lastRenderKey = key;

    starsEl.replaceChildren(...starNodes(ev.stars, 3));
    scoreEl.textContent = `${ev.score.toLocaleString('en-US')} pts`;
    nextEl.textContent = nxt ? `Next: ${nxt.icon} ${nxt.starsRequired}★` : 'All unlocked ★';
    listEl.replaceChildren(...ev.active.map(m =>
      el('li', {class: 'ms-item', title: m.hint},
        el('span', {class: 'ms-item-bar', style: `width:${Math.round(m.pct * 100)}%`}),
        el('div', {class: 'ms-item-row'},
          el('span', {class: 'ms-item-title'}, m.title),
          el('span', {class: 'ms-item-val'}, m.label)),
        el('div', {class: 'ms-item-hint'}, m.hint))));
    syncBonusButtons();
    syncStatusBottom();
  }

  function checkProgress() {
    // Reset run if campaign side changed.
    const side = currentSide();
    if (side !== run.side) { run = createRun(side); endStamped = false; lastRenderKey = ''; }

    if (w.space?.active) recordScale(run, 'space');
    if (w.micro?.active) recordScale(run, 'micro');
    if (w.streets?.active) recordScale(run, 'street');

    const snap = plague.snapshot || sim.snapshot?.() || {};
    const ev = evaluateMissions(run, snap);

    if (ev.newlyCompleted.length) {
      const m = ev.newlyCompleted[ev.newlyCompleted.length - 1];
      sfx?.play?.('mission');
      toast(`★ Mission complete: ${m.title} (+${m.points})`, 3200);
      panel.classList.remove('ms-pop'); void panel.offsetWidth; panel.classList.add('ms-pop');
      // Persist improved best score / total stars immediately so progress is never lost.
      const prevStars = progress.totalStars;
      const runStars = ev.stars;
      if (run.score > progress.bestScore || runStars > prevStars) {
        progress = {...progress, bestScore: Math.max(progress.bestScore, run.score), totalStars: Math.max(progress.totalStars, runStars)};
        writeStore(progress);
      }
      // Check for newly unlocked verbs!
      const nowUnlocked = unlockedVerbs(progress.totalStars, run.score);
      for (const u of nowUnlocked) {
        if (!lastUnlockedIds.has(u.id)) {
          lastUnlockedIds.add(u.id);
          sfx?.play?.('unlock');
          toast(`🔓 Unlocked ${u.icon} ${u.name}! Try it on the power bar.`, 4200);
        }
      }
    }

    render(ev);

    // Stamp end screen once when a run finishes.
    const ended = (!document.getElementById('goals-end')?.hidden) || (!document.getElementById('gameover')?.hidden);
    if (ended && !endStamped) {
      endStamped = true;
      progress = mergeProgress(progress, run.score, ev.stars);
      writeStore(progress);
      stampEndScreen('goals-end');
      stampEndScreen('gameover');
    } else if (!ended) {
      endStamped = false;
    }
  }

  // Observe every cast (and trigger bonus verb super-effects when a bonus verb was armed).
  plague.onCast?.((power, lat, lon, placeId, meta) => {
    recordCast(run, power);
    // A Body cast counts toward missions but never spends an armed Globe bonus.
    if (activeBonus && meta?.source !== 'body') {
      const b = activeBonus;
      activeBonus = null;
      paintBonusPressed();
      if (b.fxKind) sfx?.play?.(b.fxKind);
      if (b.doubleCast && sim && lat != null && lon != null) {
        // Secondary regional surge slightly offset for Miracle / Bio-Surge.
        if (b.basePower === 'aid') sim.aid?.(lat + 0.8, lon + 0.8);
        else if (b.basePower === 'outbreak') sim.castOutbreak?.(lat + 0.8, lon + 0.8);
        fx?.cast?.(b.basePower, lat + 0.8, lon + 0.8, placeId, plague.snapshot);
      }
    }
    checkProgress();
  });

  plague.onReset?.(() => {
    run = createRun(currentSide());
    activeBonus = null;
    endStamped = false;
    lastRenderKey = '';
    checkProgress();
  });

  checkProgress();
  setInterval(checkProgress, POLL_MS);

  return {
    get run() { return run; },
    get progress() { return progress; },
    checkProgress,
    // Record bonus score and mission casts from scale verbs (Street, Cell, Space).
    recordAction(kind, bonusPoints = 0) {
      if (kind) recordCast(run, kind);
      if (bonusPoints > 0) run.score += Math.round(bonusPoints);
      checkProgress();
    },
  };
}

// Self-start once app.js publishes globalThis.worldSim.
if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.missions = initMissions(w);
  }, 120);
}
