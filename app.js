// app.js: the screens, and what happens when you tap things.
//
// Claude's note: there is no framework here. `state` is everything saved on
// your phone, `ui` is what's temporarily on screen, and render() redraws from
// both. When something looks wrong, it is one of those three.

import * as L from './logic.js';
import { load, save as store } from './store.js';

const $ = (sel, root = document) => root.querySelector(sel);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_MS = 864e5;
const todayIdx = () => (new Date().getDay() + 6) % 7; // Monday first
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
// Names are typed by people and can arrive in a backup file, so they are
// always escaped before going into the page.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (v) => String(Math.round(v * 100) / 100);
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, '0')}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

let state = L.emptyState();
const ui = { day: todayIdx(), draft: null, lift: 'squat', range: 90, allTop: false, allPast: false };

// ---------- Small helpers ----------

const active = () => state.sessions.find((s) => s.id === state.activeId) || null;
const go = (hash) => { location.hash = hash; };
const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
const sameDay = (a, b) => midnight(a) === midnight(b);

function shortDate(t) {
  const d = new Date(t);
  const opts = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear() && Date.now() - t > 300 * DAY_MS) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts);
}
function whenLabel(t) {
  const days = Math.round((midnight(Date.now()) - midnight(t)) / DAY_MS);
  if (days === 0) return 'Earlier today';
  if (days === 1) return 'Yesterday';
  if (days >= 6 && days <= 8) return 'Last week';
  return shortDate(t);
}
/** "Pull" reads as "Pull day", but "Upper A" is left alone. */
const dayTitle = (name) => (/^\w+$/.test(name) && !/day$/i.test(name) ? `${name} day` : name);

function save() {
  store(state).catch(() => toast("Couldn't save. Export a backup now, then reopen the app."));
}
/** Every change goes through here: change it, save it, redraw. */
function commit(change) { change?.(); save(); render(); }

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 4000);
}

/**
 * A sheet that slides over the screen. Resolves with the tapped button's value
 * ('' if dismissed) and whatever was filled in.
 */
function sheet(title, body, buttons, setup) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', title);
    dlg.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${body}
      <div class="stack">${buttons.map(([value, label, cls = '']) =>
        `<button class="btn ${cls}" value="${esc(value)}" ${value ? '' : 'formnovalidate'}>${esc(label)}</button>`).join('')}</div></form>`;
    document.body.append(dlg);
    setup?.(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(''); });
    dlg.addEventListener('close', () => {
      const data = Object.fromEntries(new FormData($('form', dlg)));
      const value = dlg.returnValue;
      dlg.remove();
      resolve({ value, data });
    });
    dlg.showModal();
  });
}

const stepper = (name, value, step, unit, cls = '') => `
  <div class="step ${cls}">
    <button type="button" data-step="${-step}" aria-label="${step} less ${unit}">−${step}</button>
    <label><input name="${name}" inputmode="decimal" autocomplete="off" value="${n(value)}"
      style="--len:${n(value).length}" aria-label="${unit}"><span>${unit}</span></label>
    <button type="button" data-step="${step}" aria-label="${step} more ${unit}">+${step}</button>
  </div>`;
const readNum = (v, lo, hi, fallback) => {
  const x = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};

// ---------- Drawings ----------

const PLATE = { // height %, width, colour
  45: [100, 38, '#3F74F5'], 35: [88, 34, '#3BB273'], 25: [74, 31, '#F0645A'],
  10: [60, 28, '#F2B705'], 5: [46, 24, '#D5DBE0'], 2.5: [36, 23, '#9AA7B0'],
};
const plateText = (p) => (p.tooLight ? 'Lighter than the bar' : p.plates.length ? `Each side: ${p.plates.join(', ')}` : 'Just the bar');

function oneSide(weight) {
  const p = L.platesFor(weight);
  const total = p.plates.reduce((t, x) => t + PLATE[x][1] + 4, 0);
  const k = Math.min(1, 275 / total);
  let x = 39;
  const plates = p.plates.map((v) => {
    const [h, w, fill] = PLATE[v];
    const out = `<rect x="${x}" y="${50 - h / 2}" width="${w * k}" height="${h}" rx="5" fill="${fill}"/>
      <text x="${x + (w * k) / 2}" y="55" text-anchor="middle" font-size="${v === 2.5 ? 12 : 14}">${v}</text>`;
    x += (w + 4) * k;
    return out;
  }).join('');
  return `<svg class="bar" viewBox="0 0 332 100" role="img" aria-label="${plateText(p)}">
    <rect x="-20" y="45" width="342" height="10" rx="5" fill="#77848D"/>
    <rect x="26" y="33" width="10" height="34" rx="3" fill="#B7C1C9"/>${plates}</svg>`;
}

function wholeBar(weight) {
  const p = L.platesFor(weight);
  const total = p.plates.reduce((t, x) => t + PLATE[x][1] * 0.42 + 3, 0);
  const k = Math.min(1, 80 / total);
  let x = 84;
  const side = p.plates.map((v) => {
    const [h, w, fill] = PLATE[v];
    x -= w * 0.42 * k;
    const out = `<rect x="${x}" y="${36 - h * 0.36}" width="${w * 0.42 * k}" height="${h * 0.72}" rx="3" fill="${fill}"/>`;
    x -= 3 * k;
    return out;
  }).join('');
  return `<svg class="bar" viewBox="0 0 314 72" role="img" aria-label="${plateText(p)}">
    <rect y="33" width="314" height="6" rx="3" fill="#77848D"/>${side}
    <g transform="translate(314) scale(-1 1)">${side}</g></svg>`;
}

// ---------- Rest timer ----------
//
// The timer saves the moment your rest ENDS and works out the rest from the
// clock. Counting down once a second would stop whenever the phone sleeps.

const REST_OVER_FOR = 10 * 60; // hide "Rest over" after ten minutes

function restBar() {
  if (!state.timer) return '';
  return `<div class="rest" id="rest">
    <div class="rest-top"><span id="rest-label"></span><strong id="rest-time"></strong></div>
    <div class="rest-track"><i id="rest-fill"></i></div>
    <div class="rest-btns">
      <button data-a="rest-add" data-v="-15">−15</button>
      <button data-a="rest-add" data-v="15">+15</button>
      <button data-a="rest-skip" id="rest-skip">Skip</button>
    </div></div>`;
}
function tick() {
  const el = $('#rest');
  if (!el || !state.timer) return;
  const left = (state.timer.endsAt - Date.now()) / 1000;
  if (left < -REST_OVER_FOR) { commit(() => { state.timer = null; }); return; }
  const over = left <= 0;
  el.classList.toggle('over', over);
  $('#rest-label').textContent = over ? 'Rest over' : 'Rest';
  $('#rest-time').textContent = over ? `+${mmss(-left)}` : mmss(Math.ceil(left));
  $('#rest-fill').style.width = `${over ? 100 : Math.min(100, (left / state.timer.total) * 100)}%`;
  $('#rest-skip').textContent = over ? 'Clear' : 'Skip';
}
setInterval(tick, 250);

// ---------- Screens ----------
// Each returns { main, foot, nav }: scrolling part, pinned buttons, tab to light up.

function weekStrip() {
  const now = todayIdx();
  return `<div class="week">${DAYS.map((d, i) => {
    const w = state.workouts[state.week[i]];
    return `<button data-a="day" data-v="${i}" class="${w ? 'has' : ''} ${i === ui.day ? 'sel' : ''} ${i === now ? 'now' : ''}"
      aria-pressed="${i === ui.day}"><span>${d}</span><b>${w ? esc(w.name) : 'Rest'}</b></button>`;
  }).join('')}</div>`;
}

/** The big card: what's next, how much, and what you did last time. */
function heroCard(row, tappable) {
  const ex = state.exercises[row.exId];
  const last = L.lastTime(state, row.exId, row.workoutId, row.before);
  const next = L.prefill({ sets: row.sets, plan: row.plan }, last);
  const inner = `<div class="hero-top"><div><b>${esc(ex.name)}</b>
      <span>${plural(row.plan.sets, 'set')} of ${row.plan.reps}</span></div>
      ${next.w > 0 ? `<div class="big">${n(next.w)}<small>lb</small></div>` : ''}</div>
    ${ex.kind === 'barbell' && next.w > 0 ? wholeBar(next.w) : ''}
    <p>${last ? `${whenLabel(last.at)} you did ${L.fmtSets(last.sets)}` : 'First time, so there is nothing to compare yet'}</p>`;
  return tappable ? `<button class="card hero" data-a="log" data-v="${row.i}">${inner}</button>` : `<div class="card hero">${inner}</div>`;
}

function todayScreen() {
  const live = active();
  const now = todayIdx();
  const showLive = live && ui.day === now;
  const date = new Date(midnight(Date.now()));
  date.setDate(date.getDate() + ui.day - now);
  const heading = (title, link = '') => `${weekStrip()}
    <p class="date">${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
    <div class="title"><h1>${esc(title)}</h1>${link}</div>`;

  if (showLive) {
    const rows = live.items.map((it, i) => ({ ...it, i, workoutId: live.workoutId, before: live.startedAt }));
    const next = rows.find((r) => r.sets.length < r.plan.sets);
    const rest = rows.filter((r) => r !== next);
    return {
      nav: 'today',
      main: `${heading(dayTitle(live.name))}
        ${sameDay(live.startedAt, Date.now()) ? '' : `<p class="note">You started this ${whenLabel(live.startedAt).toLowerCase()} and haven't finished it.</p>`}
        ${next ? heroCard(next, true) : `<div class="card"><b>All sets done</b><p>Finish the workout to see how it went.</p></div>`}
        <div class="rows">${rest.map((r) => `<button data-a="log" data-v="${r.i}">
          <b>${esc(state.exercises[r.exId].name)}</b>
          <span>${r.sets.length >= r.plan.sets ? `✓ ${plural(r.sets.length, 'set')}` : `${r.sets.length} of ${r.plan.sets} sets`}</span></button>`).join('')}
          <button data-a="extra" class="add"><b>+ Add exercise</b></button></div>`,
      foot: `${restBar()}<div class="pair">
        ${next ? `<button class="btn" data-a="finish">Finish</button>
        <button class="btn primary" data-a="log" data-v="${next.i}">${rows.some((r) => r.sets.length) ? 'Keep going' : 'First set'}</button>`
        : '<button class="btn primary" data-a="finish">Finish workout</button>'}</div>`,
    };
  }

  const resume = live ? `<button class="btn primary" data-a="day" data-v="${now}">Back to ${esc(dayTitle(live.name))}</button>` : '';
  const w = state.workouts[state.week[ui.day]];
  if (!w) {
    const any = Object.keys(state.workouts).length > 0;
    return {
      nav: 'today',
      main: `${heading(any ? 'Rest day' : 'Nothing planned')}${installHint()}
        <p class="lead">${any ? `No workout is set for ${DAYS[ui.day]}.` : 'Create your first workout, such as Push, Pull or Legs, then pick the days you do it.'}</p>`,
      foot: resume || (any
        ? `<div class="pair"><button class="btn" data-a="new-workout">New workout</button><button class="btn primary" data-a="go" data-v="workouts">Choose workout</button></div>`
        : '<button class="btn primary" data-a="new-workout">Create a workout</button>'),
    };
  }
  const rows = w.items.map((it, i) => ({ exId: it.exId, plan: it, sets: [], i, workoutId: w.id }));
  const doneToday = ui.day === now && state.sessions.filter((s) => s.finishedAt && s.workoutId === w.id && sameDay(s.startedAt, Date.now())).pop();
  return {
    nav: 'today',
    main: `${heading(dayTitle(w.name), `<button class="link" data-a="go" data-v="edit/${w.id}">Edit</button>`)}
      ${doneToday ? `<button class="card done" data-a="go" data-v="summary/${doneToday.id}"><b>✓ Done today</b><span>See feedback</span></button>` : ''}
      ${rows.length ? heroCard(rows[0], false) : '<p class="lead">This workout has no exercises yet.</p>'}
      <div class="rows">${rows.slice(1).map((r) => {
        const next = L.prefill(r, L.lastTime(state, r.exId, w.id));
        return `<div><b>${esc(state.exercises[r.exId].name)}</b><span>${r.plan.sets} × ${r.plan.reps}${next.w > 0 ? ` at ${n(next.w)}` : ''}</span></div>`;
      }).join('')}</div>
      <button class="link quiet" data-a="go" data-v="workouts">All workouts</button>`,
    foot: resume || (rows.length
      ? `<button class="btn ${doneToday ? '' : 'primary'}" data-a="start" data-v="${w.id}">${doneToday ? 'Start again' : ui.day === now ? 'Start workout' : `Start ${esc(w.name)} today`}</button>`
      : `<button class="btn primary" data-a="add-ex" data-v="${w.id}">Add an exercise</button>`),
  };
}

/** Safari and the Home Screen app keep separate storage, so say so early. */
function installHint() {
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (installed || !/iPhone|iPad/.test(navigator.userAgent)) return '';
  return `<div class="card hint"><b>Add this to your Home Screen first</b>
    <p>In Safari tap Share, then Add to Home Screen, and open it from there. Workouts logged in Safari don't carry over to the Home Screen app.</p></div>`;
}

function workoutsScreen() {
  const all = Object.values(state.workouts);
  return {
    nav: 'today',
    main: `<button class="link" data-a="go" data-v="today">Back</button><h1>Workouts</h1>
      <div class="rows">${all.map((w) => {
        const days = DAYS.filter((_, i) => state.week[i] === w.id).join(', ');
        return `<div><div><b>${esc(w.name)}</b><small>${plural(w.items.length, 'exercise')}${days ? `, ${days}` : ''}</small></div>
          <div class="mini"><button data-a="go" data-v="edit/${w.id}">Edit</button>
          ${w.items.length && !active() ? `<button class="on" data-a="start" data-v="${w.id}">Start</button>` : ''}</div></div>`;
      }).join('') || '<p class="lead">No workouts yet.</p>'}</div>`,
    foot: '<button class="btn primary" data-a="new-workout">New workout</button>',
  };
}

function editScreen(id) {
  const w = state.workouts[id];
  if (!w) return null;
  return {
    nav: 'today',
    main: `<div class="top"><button class="link" data-a="go" data-v="today">Done</button><button class="link danger" data-a="del-workout" data-v="${id}">Delete</button></div>
      <div class="title"><h1>${esc(w.name)}</h1><button class="link" data-a="rename" data-v="${id}">Rename</button></div>
      <p class="label">Which days?</p>
      <div class="days">${DAYS.map((d, i) => `<button data-a="assign" data-v="${id}:${i}" aria-pressed="${state.week[i] === id}" aria-label="${d}">${d}</button>`).join('')}</div>
      <p class="label">Exercises</p>
      <div class="rows">${w.items.map((it, i) => `<div class="ex">
        <button data-a="edit-ex" data-v="${id}:${i}"><b>${esc(state.exercises[it.exId].name)}</b>
          <small>${it.sets} × ${it.reps}, ${it.rest ? `rest ${mmss(it.rest)}` : 'no timer'}</small></button>
        ${i ? `<button class="up" data-a="up" data-v="${id}:${i}" aria-label="Move ${esc(state.exercises[it.exId].name)} up">↑</button>` : ''}</div>`).join('')
        || '<p class="lead">Add the exercises you do, in the order you do them.</p>'}</div>`,
    foot: `<button class="btn primary" data-a="add-ex" data-v="${id}">Add an exercise</button>`,
  };
}

/** Fill in the big numbers when a new set comes up; leave them alone otherwise. */
function draftFor(session, idx) {
  const item = session.items[idx];
  const key = `${session.id}:${idx}:${item.sets.length}`;
  if (ui.draft?.key !== key) {
    const last = L.lastTime(state, item.exId, session.workoutId, session.startedAt);
    ui.draft = { key, edit: null, extra: false, peek: null, ...L.prefill(item, last) };
  }
  return ui.draft;
}

function logScreen(idx) {
  const session = active();
  const item = session?.items[idx];
  if (!item) return null;
  const ex = state.exercises[item.exId];
  const last = L.lastTime(state, item.exId, session.workoutId, session.startedAt);
  const d = draftFor(session, idx);
  const count = item.sets.length;
  const allDone = count >= item.plan.sets && !d.extra && d.edit === null;
  const current = d.edit ?? count;
  const chips = Math.max(item.plan.sets, count + (d.extra ? 1 : 0));
  const lastSet = last?.sets[Math.min(current, last.sets.length - 1)];
  const tip = !count && d.edit === null ? L.suggestion(item.plan, last, ex.kind) : null;
  const ramp = ex.kind === 'barbell' && !count ? L.warmups(d.w) : [];
  const nextIdx = session.items.findIndex((it) => it.sets.length < it.plan.sets);

  const chipHtml = Array.from({ length: chips }, (_, i) => {
    const s = item.sets[i];
    const cls = i === current && !allDone ? 'now' : s ? 'done' : '';
    return s
      ? `<button class="${cls}" data-a="edit-set" data-v="${i}" aria-label="Edit set ${i + 1}, ${L.fmtSet(s)}"><b>${L.fmtSet(s)}</b><span>${d.edit === i ? 'Editing' : `Set ${i + 1}`}</span></button>`
      : `<div class="${cls}"><b>Set ${i + 1}</b><span>${i === count ? 'Now' : 'Next'}</span></div>`;
  }).join('');

  const lastLine = last ? `<p class="last">${whenLabel(last.at)}: ${L.fmtSets(last.sets)}</p>` : '<p class="last">First time logging this</p>';
  const card = `<div class="card load">
      ${ex.kind === 'barbell' ? `<p id="load-label"></p><div id="load"></div>` : ''}${lastLine}
      ${tip ? `<button class="tip" data-a="tip" data-v="${tip.w}:${tip.r}">You hit every rep. Try ${tip.w > last.sets[0].w ? `${n(tip.w)} lb` : `${tip.r} reps`}</button>` : ''}</div>`;

  const compare = `<div class="card"><table><thead><tr><th>Set</th><th>Today</th><th>${last ? whenLabel(last.at) : 'Last time'}</th></tr></thead><tbody>
    ${Array.from({ length: Math.max(count, last?.sets.length || 0) }, (_, i) => `<tr><td>${i + 1}</td>
      <td><b>${item.sets[i] ? L.fmtSet(item.sets[i]) : '–'}</b></td><td>${last?.sets[i] ? L.fmtSet(last.sets[i]) : '–'}</td></tr>`).join('')}</tbody></table></div>`;

  let foot;
  if (d.edit !== null) {
    foot = `<div class="pair"><button class="btn danger" data-a="del-set">Delete</button><button class="btn primary" data-a="save-set">Save set ${d.edit + 1}</button></div>`;
  } else if (allDone) {
    const next = session.items[nextIdx];
    foot = `<div class="pair"><button class="btn" data-a="extra-set">Extra set</button>${next
      ? `<button class="btn primary" data-a="log" data-v="${nextIdx}">Next: ${esc(state.exercises[next.exId].name)}</button>`
      : '<button class="btn primary" data-a="finish">Finish workout</button>'}</div>`;
  } else {
    foot = '<button class="btn primary huge" data-a="log-set">Log set</button>';
  }

  return {
    main: `<div class="top"><button class="link" data-a="go" data-v="today">Back</button>
        <span>${lastSet && !allDone ? `${whenLabel(last.at)}: ${L.fmtSet(lastSet)}` : ''}</span></div>
      <div class="title"><h1>${esc(ex.name)}</h1><b>${allDone ? `${plural(count, 'set')} done` : `Set ${current + 1} of ${chips}`}</b></div>
      <div class="chips">${chipHtml}</div>
      ${allDone ? compare : `${card}
        ${stepper('w', d.w, L.STEP, 'lb', 'xl')}${stepper('r', d.r, 1, 'reps', 'lg')}
        ${ramp.length ? `<div class="warm"><p>Warm-up ideas. Tap one to see the plates.</p><div>${ramp.map((x) =>
          `<button data-a="peek" data-v="${x.w}" aria-pressed="false">${x.w} × ${x.r}</button>`).join('')}</div></div>` : ''}`}`,
    foot: `${restBar()}${foot}`,
    after: paintLoad,
  };
}

/** Redraws only the plates, so typing a weight never loses the keyboard. */
function paintLoad() {
  const box = $('#load');
  if (!box) return;
  const { w, peek } = ui.draft;
  const p = L.platesFor(peek ?? w);
  box.innerHTML = oneSide(peek ?? w);
  $('#load-label').textContent = peek ? `Warm-up at ${peek} lb, each side`
    : p.tooLight ? 'Lighter than the 45 lb bar'
    : p.loaded !== w ? `Closest you can load is ${n(p.loaded)} lb` : p.plates.length ? 'Load each side' : 'Just the bar';
  document.querySelectorAll('[data-a="peek"]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.v === peek)));
}

function summaryScreen(id) {
  const s = state.sessions.find((x) => x.id === id && x.finishedAt);
  if (!s) return null;
  const f = L.feedback(state, s);
  const sets = s.items.reduce((t, i) => t + i.sets.length, 0);
  const volume = s.items.reduce((t, i) => t + i.sets.reduce((u, x) => u + x.w * x.r, 0), 0);
  const mins = Math.round((s.finishedAt - s.startedAt) / 6e4);
  return {
    main: `<div class="top"><button class="link" data-a="back">Back</button><button class="link danger" data-a="del-session" data-v="${id}">Delete</button></div>
      <p class="date">${shortDate(s.startedAt)}, ${plural(sets, 'set')}${volume ? `, ${Math.round(volume).toLocaleString('en-US')} lb moved` : ''}${mins > 0 && mins < 300 ? `, ${mins} min` : ''}</p>
      <h1>${esc(dayTitle(s.name))}</h1>
      <div class="card"><b>${f.wins.length ? 'What went well' : f.first ? 'First time' : 'No new bests'}</b>${f.wins.length ? `<ul class="wins">${f.wins.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
        : `<p>${f.first ? "First one logged. Now beat it." : `Nothing beat last time. ${plural(sets, 'set')} logged.`}</p>`}</div>
      ${f.fix ? `<div class="card fix"><b>Next time</b><p>${esc(f.fix)}</p></div>` : ''}
      <div class="rows">${s.items.map((i) => `<div><b>${esc(state.exercises[i.exId]?.name || i.name)}</b>
        <span>${L.fmtSets(i.sets) || 'Skipped'}</span></div>`).join('')}</div>`,
    foot: '<button class="btn primary" data-a="go" data-v="today">Done</button>',
  };
}

function progressScreen() {
  const { points, tested } = L.progress(state, ui.lift);
  const latest = points[points.length - 1];
  const long = points.length && Date.now() - points[0].at > 90 * DAY_MS;
  const shown = points.filter((p) => p.e1 && (!long || !ui.range || Date.now() - p.at <= ui.range * DAY_MS));
  const past = state.sessions.filter((s) => s.finishedAt).sort((a, b) => b.startedAt - a.startedAt);
  const tops = [...points].reverse();
  const weeks = shown.length > 1 ? Math.max(1, Math.round((shown[shown.length - 1].at - shown[0].at) / DAY_MS / 7)) : 0;
  const more = (list, open, key) => (list.length > 3 ? `<button class="link quiet" data-a="toggle" data-v="${key}">${open ? 'Show fewer' : `Show all ${list.length}`}</button>` : '');
  return {
    nav: 'progress',
    main: `<h1>Progress</h1>
      <div class="tabs">${Object.entries(L.LIFTS).map(([k, v]) => `<button data-a="lift" data-v="${k}" aria-pressed="${k === ui.lift}">${v}</button>`).join('')}</div>
      <div class="stats"><div><span>Estimated max</span><b>${latest?.e1 ? Math.round(latest.e1) : '–'}</b></div>
        <div><span>Tested max</span><b>${tested ? n(tested) : '–'}</b></div></div>
      ${long ? `<div class="range">${[[90, '3 months'], [365, 'Year'], [0, 'All']].map(([v, t]) => `<button data-a="range" data-v="${v}" aria-pressed="${v === ui.range}">${t}</button>`).join('')}</div>` : ''}
      <div class="card chart"><b>Estimated max${weeks ? ` over ${plural(weeks, 'week')}` : ''}, lb</b>
        ${shown.length ? `<p id="readout"></p>${chart(shown)}`
          : `<p class="lead">${points.length ? 'No sets of 12 reps or fewer in this range.' : `Log a ${L.LIFTS[ui.lift].toLowerCase()} and your line starts here.`}</p>`}</div>
      ${tops.length ? `<h2>Recent top sets</h2><div class="rows">${(ui.allTop ? tops : tops.slice(0, 3)).map((p) => `<div><span>${shortDate(p.at)}</span>
        <div class="right"><b>${L.fmtSet(p.top)}</b><small>${p.e1 ? `est. ${Math.round(p.e1)}` : ''}</small></div></div>`).join('')}</div>${more(tops, ui.allTop, 'allTop')}` : ''}
      ${past.length ? `<h2>Past workouts</h2><div class="rows">${(ui.allPast ? past : past.slice(0, 3)).map((s) => `<button data-a="go" data-v="summary/${s.id}">
        <b>${esc(s.name)}</b><span>${shortDate(s.startedAt)}</span></button>`).join('')}</div>${more(past, ui.allPast, 'allPast')}` : ''}
      <h2>Backup</h2>
      <p class="lead">${state.lastBackupAt ? `Last backup: ${shortDate(state.lastBackupAt)}.` : 'No backup yet.'} Your workouts are only on this phone, so keep a copy somewhere else.</p>
      <div class="pair"><button class="btn" data-a="import">Import</button><button class="btn" data-a="export">Export backup</button></div>`,
    after: () => shown.length && wireChart(shown),
  };
}

// ---------- Chart ----------

const CH = { w: 334, h: 190, l: 40, r: 10, t: 12, b: 28 };
function chartScale(points) {
  const values = points.map((p) => p.e1);
  const ys = L.ticks(Math.min(...values), Math.max(...values));
  const [t0, t1] = [points[0].at, points[points.length - 1].at];
  const [lo, hi] = [ys[0], ys[ys.length - 1]];
  return {
    ys,
    x: (t) => (t1 === t0 ? (CH.l + CH.w - CH.r) / 2 : CH.l + 8 + ((t - t0) / (t1 - t0)) * (CH.w - CH.l - CH.r - 16)),
    y: (v) => CH.h - CH.b - ((v - lo) / (hi - lo)) * (CH.h - CH.t - CH.b),
  };
}
function chart(points) {
  const { ys, x, y } = chartScale(points);
  const line = points.map((p) => `${x(p.at).toFixed(1)},${y(p.e1).toFixed(1)}`).join(' ');
  const first = points[0], end = points[points.length - 1];
  return `<svg id="chart" viewBox="0 0 ${CH.w} ${CH.h}" tabindex="0" role="img"
      aria-label="Estimated max from ${Math.round(first.e1)} to ${Math.round(end.e1)} pounds. Use arrow keys to step through sessions.">
    ${ys.map((v) => `<line x1="${CH.l}" x2="${CH.w - CH.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="0" y="${y(v) + 5}">${v}</text>`).join('')}
    <line id="cross" y1="${CH.t}" y2="${CH.h - CH.b}" class="cross"/>
    <polyline points="${line}"/>
    ${points.length <= 30 ? points.map((p) => `<circle cx="${x(p.at)}" cy="${y(p.e1)}" r="4.5"/>`).join('') : ''}
    <circle id="dot" r="6.5"/>
    <text x="${CH.l}" y="${CH.h - 4}">${shortDate(first.at)}</text>
    ${points.length > 1 ? `<text x="${CH.w - CH.r}" y="${CH.h - 4}" text-anchor="end">${shortDate(end.at)}</text>` : ''}</svg>`;
}
/** Drag anywhere on the chart and it snaps to the nearest session. */
function wireChart(points) {
  const svg = $('#chart');
  const { x, y } = chartScale(points);
  let at = points.length - 1;
  const show = (i) => {
    at = Math.min(points.length - 1, Math.max(0, i));
    const p = points[at];
    $('#cross').setAttribute('transform', `translate(${x(p.at)})`);
    $('#dot').setAttribute('cx', x(p.at));
    $('#dot').setAttribute('cy', y(p.e1));
    $('#readout').innerHTML = `<b>${Math.round(p.e1)}</b> on ${shortDate(p.at)}, from ${L.fmtSet(p.top)}`;
  };
  const point = (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * CH.w;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.at) - px) < Math.abs(x(points[best].at) - px)) best = i; });
    show(best);
  };
  svg.addEventListener('pointerdown', point);
  svg.addEventListener('pointermove', point);
  svg.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) { e.preventDefault(); show(at + by); }
  });
  show(at);
}

// ---------- Drawing the current screen ----------

let shownHash;
function render() {
  const hash = location.hash.slice(1) || 'today';
  const [name, arg] = hash.split('/');
  const screen = { workouts: workoutsScreen, edit: editScreen, log: logScreen, summary: summaryScreen, progress: progressScreen }[name];
  // An old link, or something since deleted, falls back to Today.
  const out = screen?.(arg) || todayScreen();
  const focus = document.activeElement?.dataset;
  const focusKey = focus?.a && `[data-a="${focus.a}"]${focus.v !== undefined ? `[data-v="${focus.v}"]` : ''}`;

  $('#main').innerHTML = out.main;
  $('#foot').innerHTML = out.foot || '';
  $('#nav').hidden = !out.nav;
  document.querySelectorAll('#nav button').forEach((b) => {
    if (b.dataset.v === out.nav) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (hash !== shownHash) { $('#main').scrollTop = 0; shownHash = hash; }
  else if (focusKey) $(focusKey)?.focus({ preventScroll: true });
  out.after?.();
  tick();
}

// ---------- Exercise forms ----------

const REST_CHOICES = [0, 30, 45, 60, 75, 90, 120, 150, 180, 210, 240, 300];

/** Used for new exercises and for editing. Returns null if cancelled. */
async function exerciseForm(title, ex, plan, buttons) {
  let lift = ex.lift;
  const rests = [...new Set([...REST_CHOICES, plan.rest])].sort((a, b) => a - b);
  const { value, data } = await sheet(title, `
    <label class="field">Name<input name="name" required maxlength="60" autocomplete="off" autocapitalize="sentences" value="${esc(ex.name)}"></label>
    <div class="seg"><label><input type="radio" name="kind" value="barbell" ${ex.kind === 'barbell' ? 'checked' : ''}><span>Barbell</span></label>
      <label><input type="radio" name="kind" value="other" ${ex.kind === 'other' ? 'checked' : ''}><span>Anything else</span></label></div>
    <p class="label">Target per workout</p>
    ${stepper('sets', plan.sets, 1, 'sets')}${stepper('reps', plan.reps, 1, 'reps')}
    <p class="label">Weight to start from</p>${stepper('weight', plan.weight, 5, 'lb')}
    <label class="field">Rest between sets<select name="rest">${rests.map((s) => `<option value="${s}" ${s === plan.rest ? 'selected' : ''}>${s ? mmss(s) : 'No timer'}</option>`).join('')}</select></label>
    <label class="field">Chart it as<select name="lift"><option value="">Not a main lift</option>${Object.entries(L.LIFTS).map(([k, v]) => `<option value="${k}" ${k === lift ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`,
  buttons, (dlg) => {
    // Typing "Bench press" picks Bench for you, until you choose for yourself.
    let chosen = !!ex.name;
    const select = $('[name=lift]', dlg);
    select.addEventListener('change', () => { chosen = true; });
    $('[name=name]', dlg).addEventListener('input', (e) => { if (!chosen) select.value = L.guessLift(e.target.value) || ''; });
  });
  if (!value) return null;
  return {
    value,
    ex: { ...ex, name: data.name.trim() || ex.name || 'Unnamed', kind: data.kind === 'barbell' ? 'barbell' : 'other', lift: data.lift || null },
    plan: {
      sets: Math.round(readNum(data.sets, 1, 20, plan.sets)), reps: Math.round(readNum(data.reps, 1, 100, plan.reps)),
      weight: readNum(data.weight, 0, 2000, plan.weight), rest: +data.rest,
    },
  };
}

/** Pick one you've used before, or make a new one. */
async function chooseExercise(skip) {
  const known = Object.values(state.exercises).filter((e) => !skip.includes(e.id)).sort((a, b) => a.name.localeCompare(b.name));
  let ex = { id: uid(), name: '', kind: 'barbell', lift: null };
  if (known.length) {
    const { value } = await sheet('Add an exercise', '', [['new', 'New exercise', 'primary'], ...known.map((e) => [e.id, e.name]), ['', 'Cancel', 'quiet']]);
    if (!value) return null;
    if (value !== 'new') ex = state.exercises[value];
  }
  const past = L.lastTime(state, ex.id);
  const used = Object.values(state.workouts).flatMap((w) => w.items).find((i) => i.exId === ex.id);
  const plan = { sets: used?.sets ?? 3, reps: used?.reps ?? 8, weight: past?.sets[0].w ?? used?.weight ?? 45, rest: used?.rest ?? 120 };
  return exerciseForm(ex.name || 'New exercise', ex, plan, [['add', 'Add exercise', 'primary'], ['', 'Cancel', 'quiet']]);
}

const sessionItem = (exId, plan) => ({
  exId, name: state.exercises[exId].name,
  plan: { sets: plan.sets, reps: plan.reps, weight: plan.weight, rest: plan.rest }, sets: [],
});

// ---------- Actions: one entry per kind of button ----------

const actions = {
  go: (v) => go(v),
  back: () => (history.length > 1 ? history.back() : go('today')),
  day: (v) => { ui.day = +v; render(); },

  // Building workouts
  async 'new-workout'() {
    const day = ui.day;
    const { value, data } = await sheet('New workout', '<label class="field">Name<input name="name" required maxlength="30" autocomplete="off" placeholder="Push, Pull, Legs"></label>', [['ok', 'Create', 'primary'], ['', 'Cancel', 'quiet']]);
    if (!value || !data.name.trim()) return;
    const id = uid();
    state.workouts[id] = { id, name: data.name.trim(), items: [] };
    if (!state.week[day]) state.week[day] = id;
    save();
    go(`edit/${id}`);
  },
  async rename(id) {
    const w = state.workouts[id];
    const { value, data } = await sheet('Rename workout', `<label class="field">Name<input name="name" required maxlength="30" autocomplete="off" value="${esc(w.name)}"></label>`, [['ok', 'Save', 'primary'], ['', 'Cancel', 'quiet']]);
    if (value && data.name.trim()) commit(() => { w.name = data.name.trim(); });
  },
  assign(v) {
    const [id, i] = v.split(':');
    commit(() => { state.week[i] = state.week[i] === id ? null : id; });
  },
  async 'add-ex'(id) {
    const w = state.workouts[id];
    const got = await chooseExercise(w.items.map((i) => i.exId));
    if (!got) return;
    state.exercises[got.ex.id] = got.ex;
    w.items.push({ exId: got.ex.id, ...got.plan });
    save();
    if (location.hash === `#edit/${id}`) render(); else go(`edit/${id}`);
  },
  async 'edit-ex'(v) {
    const [id, i] = v.split(':');
    const w = state.workouts[id];
    const item = w.items[i];
    const got = await exerciseForm('Edit exercise', state.exercises[item.exId], item, [['save', 'Save', 'primary'], ['remove', 'Remove from workout', 'danger'], ['', 'Cancel', 'quiet']]);
    if (!got) return;
    commit(() => {
      if (got.value === 'remove') { w.items.splice(i, 1); L.tidy(state); return; }
      state.exercises[item.exId] = got.ex;
      Object.assign(item, got.plan);
    });
  },
  up(v) {
    const [id, i] = v.split(':');
    commit(() => { const list = state.workouts[id].items; list.splice(i - 1, 0, ...list.splice(i, 1)); });
  },
  async 'del-workout'(id) {
    const { value } = await sheet(`Delete ${state.workouts[id].name}?`, '<p>The plan goes away. Sessions you already logged stay in your history.</p>', [['yes', 'Delete workout', 'danger'], ['', 'Keep it', 'quiet']]);
    if (!value) return;
    delete state.workouts[id];
    state.week = state.week.map((w) => (w === id ? null : w));
    L.tidy(state);
    save();
    go('today');
  },

  // Training
  start(id) {
    if (active()) return;
    const w = state.workouts[id];
    const s = { id: uid(), workoutId: id, name: w.name, startedAt: Date.now(), finishedAt: null, items: w.items.map((i) => sessionItem(i.exId, i)) };
    state.sessions.push(s);
    state.activeId = s.id;
    state.timer = null;
    ui.day = todayIdx();
    save();
    go('log/0');
  },
  log: (v) => { ui.draft = null; if (location.hash === `#log/${v}`) render(); else go(`log/${v}`); },
  'log-set'() {
    const item = active().items[location.hash.split('/')[1]];
    const { w, r } = ui.draft;
    commit(() => {
      item.sets.push({ w, r, at: Date.now() });
      state.timer = item.plan.rest ? { endsAt: Date.now() + item.plan.rest * 1000, total: item.plan.rest } : null;
    });
  },
  'extra-set'() { ui.draft.extra = true; render(); },
  'edit-set'(v) {
    const item = active().items[location.hash.split('/')[1]];
    const i = +v;
    if (ui.draft.edit === i) ui.draft = null; // tap again to stop editing
    else Object.assign(ui.draft, { edit: i, peek: null, w: item.sets[i].w, r: item.sets[i].r });
    render();
  },
  'save-set'() {
    const item = active().items[location.hash.split('/')[1]];
    const { edit, w, r } = ui.draft;
    ui.draft = null;
    commit(() => { Object.assign(item.sets[edit], { w, r }); });
  },
  'del-set'() {
    const item = active().items[location.hash.split('/')[1]];
    const { edit } = ui.draft;
    ui.draft = null;
    commit(() => { item.sets.splice(edit, 1); });
  },
  tip(v) {
    const [w, r] = v.split(':').map(Number);
    Object.assign(ui.draft, { w, r, peek: null });
    render();
  },
  peek(v) { ui.draft.peek = ui.draft.peek === +v ? null : +v; paintLoad(); },
  async extra() {
    const s = active();
    const got = await chooseExercise(s.items.map((i) => i.exId));
    if (!got) return;
    const w = state.workouts[s.workoutId];
    let keep = false;
    if (w && !w.items.some((i) => i.exId === got.ex.id)) {
      const { value } = await sheet(`Add ${got.ex.name}`, '<p>Just for today, or every time you do this workout?</p>', [['today', 'Just today', 'primary'], ['always', `Every ${w.name} workout`], ['', 'Cancel', 'quiet']]);
      if (!value) return;
      keep = value === 'always';
    }
    state.exercises[got.ex.id] = got.ex;
    if (keep) w.items.push({ exId: got.ex.id, ...got.plan });
    s.items.push(sessionItem(got.ex.id, got.plan));
    save();
    ui.draft = null;
    go(`log/${s.items.length - 1}`);
  },
  async finish() {
    const s = active();
    const sets = s.items.reduce((t, i) => t + i.sets.length, 0);
    if (!sets) {
      const { value } = await sheet('Nothing logged yet', '<p>Discard this workout? It has no sets in it.</p>', [['yes', 'Discard workout', 'danger'], ['', 'Keep going', 'quiet']]);
      if (!value) return;
      state.sessions = state.sessions.filter((x) => x !== s);
      state.activeId = state.timer = null;
      L.tidy(state);
      save();
      if (['', '#today'].includes(location.hash)) render(); else go('today');
      return;
    }
    const left = s.items.reduce((t, i) => t + Math.max(0, i.plan.sets - i.sets.length), 0);
    if (left) {
      const { value } = await sheet('Finish early?', `<p>You have ${plural(left, 'planned set')} left.</p>`, [['yes', 'Finish workout', 'primary'], ['', 'Keep going', 'quiet']]);
      if (!value) return;
    }
    // A workout forgotten overnight ends at its last set, not hours later.
    const lastAt = Math.max(...s.items.flatMap((i) => i.sets.map((x) => x.at)));
    s.finishedAt = Date.now() - lastAt > 36e5 ? lastAt : Date.now();
    state.activeId = state.timer = null;
    save();
    go(`summary/${s.id}`);
  },
  async 'del-session'(id) {
    const { value } = await sheet('Delete this workout?', "<p>Its sets leave your history and charts. This can't be undone.</p>", [['yes', 'Delete workout', 'danger'], ['', 'Keep it', 'quiet']]);
    if (!value) return;
    state.sessions = state.sessions.filter((s) => s.id !== id);
    L.tidy(state);
    save();
    go('progress');
  },

  // Rest timer
  'rest-add'(v) {
    commit(() => {
      const t = state.timer;
      // +15 after time's up gives a fresh 15; -15 can only take you to zero.
      t.endsAt = Math.max(Date.now(), Math.max(t.endsAt, Date.now()) + +v * 1000);
      t.total = Math.max(1, t.total + +v, (t.endsAt - Date.now()) / 1000);
    });
  },
  'rest-skip': () => commit(() => { state.timer = null; }),

  // Progress and backups
  lift: (v) => { ui.lift = v; ui.allTop = false; render(); },
  range: (v) => { ui.range = +v; render(); },
  toggle: (v) => { ui[v] = !ui[v]; render(); },
  async export() {
    const now = Date.now();
    const d = new Date(now);
    const stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
    const file = new File([JSON.stringify(L.toBackup(state, now), null, 1)], `lift-log-${stamp}.json`, { type: 'application/json' });
    try {
      // On iPhone this opens the share sheet, where Save to Files lives.
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
    } catch (err) {
      if (err.name !== 'AbortError') toast("Couldn't export the backup. Try again.");
      return; // cancelled, so don't claim a backup was made
    }
    commit(() => { state.lastBackupAt = now; });
  },
  import: () => $('#file').click(),
};

async function importFile(file) {
  let theirs;
  try {
    theirs = L.fromBackup(JSON.parse(await file.text()));
  } catch (err) {
    toast(err instanceof SyntaxError ? "That file isn't a backup from this app." : err.message);
    return;
  }
  const mine = state.sessions.length;
  if (mine || Object.keys(state.workouts).length) {
    const { value } = await sheet('Import backup', `<p>The backup has ${plural(theirs.sessions.length, 'logged workout')}. This phone has ${mine}.</p>
      <p>Merge adds what's missing and keeps everything here. Replace wipes this phone and uses only the backup.</p>`,
    [['merge', 'Merge', 'primary'], ['replace', 'Replace everything', 'danger'], ['', 'Cancel', 'quiet']]);
    if (!value) return;
    if (value === 'merge') theirs = L.merge(state, theirs);
  }
  ui.draft = null;
  commit(() => { state = theirs; });
  toast(`Backup imported. You have ${plural(state.sessions.length, 'logged workout')}.`);
}

// ---------- Listening for taps ----------

document.addEventListener('click', (e) => {
  const step = e.target.closest('[data-step]');
  if (step) {
    const input = $('input', step.parentElement);
    const by = +step.dataset.step;
    const lo = input.name === 'w' || input.name === 'weight' ? 0 : 1;
    input.value = n(Math.max(lo, readNum(input.value, 0, 2000, 0) + by));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const b = e.target.closest('[data-a]');
  if (b) actions[b.dataset.a](b.dataset.v);
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.closest('.step')) el.style.setProperty('--len', Math.max(1, el.value.length));
  if (!ui.draft || !el.closest('#main')) return;
  // An empty box while you're typing keeps the last good number.
  if (el.name === 'w') { ui.draft.w = readNum(el.value, 0, 2000, ui.draft.w); ui.draft.peek = null; paintLoad(); }
  if (el.name === 'r') ui.draft.r = Math.round(readNum(el.value, 1, 1000, ui.draft.r));
});
// Tapping a big number selects it, so typing replaces it.
document.addEventListener('focusin', (e) => { if (e.target.matches('.step input')) e.target.select(); });
document.addEventListener('focusout', (e) => {
  if (e.target.name === 'w' || e.target.name === 'r') {
    if (ui.draft) { e.target.value = n(ui.draft[e.target.name]); e.target.style.setProperty('--len', e.target.value.length); }
  }
});
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
window.addEventListener('hashchange', () => { ui.draft = null; render(); });

// Coming back after midnight should show the new day.
let lastSeen = todayIdx();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (todayIdx() !== lastSeen) { lastSeen = ui.day = todayIdx(); if (!$('dialog')) render(); }
  tick();
});

// ---------- Start ----------

try {
  const saved = await load();
  if (saved) state = { ...L.emptyState(), ...saved };
  render();
} catch {
  // Never show an empty app here: it would look like your history was gone.
  $('#main').innerHTML = "<h1>Can't open your data</h1><p class=\"lead\">Your workouts haven't been changed. Close the app fully and open it again. Private browsing can also cause this.</p>";
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
