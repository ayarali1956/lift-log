// logic.js: the thinking part of the app. No screens and no storage in here.
//
// Claude's note: I like to keep rules like these apart from the interface.
// Everything below takes data in and gives an answer back, so tests/tests.html
// can check it without anyone tapping through screens. If you want the app to
// coach you differently, this is the only file you need to change.

export const BAR = 45;
export const PLATES = [45, 35, 25, 10, 5, 2.5];
export const STEP = 5; // smallest jump on a barbell: a 2.5 on each side
export const LIFTS = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };

// ---------- Plates and warm-ups ----------

/** Plates for ONE side of the bar, heaviest first. */
export function platesFor(weight) {
  if (weight < BAR) return { plates: [], loaded: weight, tooLight: true };
  let side = (weight - BAR) / 2;
  const plates = [];
  for (const p of PLATES) {
    while (side >= p) { plates.push(p); side -= p; }
  }
  // `loaded` can be under `weight` if someone types a number like 252.
  return { plates, loaded: weight - side * 2, tooLight: false };
}

/** A short ramp up to the working weight. Suggested only, never logged. */
export function warmups(weight) {
  if (weight <= BAR) return [];
  const ramp = [{ w: BAR, r: 10 }];
  if (weight >= 95) {
    for (const [share, r] of [[0.5, 5], [0.7, 3], [0.85, 1]]) {
      const w = Math.round((weight * share) / STEP) * STEP;
      if (w > ramp[ramp.length - 1].w && w < weight) ramp.push({ w, r });
    }
  }
  return ramp;
}

// ---------- Estimated one-rep max ----------

/**
 * Epley: weight x (1 + reps / 30).
 * A single is not an estimate, it IS the max, so it comes back unchanged.
 * Above 12 reps the formula drifts badly, so I return null instead of a guess.
 */
export function e1rm(w, r) {
  if (!(w > 0) || r < 1 || r > 12) return null;
  return r === 1 ? w : w * (1 + r / 30);
}

const bestE1 = (sets) => Math.max(0, ...sets.map((s) => e1rm(s.w, s.r) || 0));

/** The set that best shows strength; falls back to the heaviest set. */
export function topSet(sets) {
  return [...sets].sort((a, b) =>
    (e1rm(b.w, b.r) || 0) - (e1rm(a.w, a.r) || 0) || b.w - a.w || b.r - a.r)[0];
}

// ---------- Looking back ----------

const finished = (state) =>
  state.sessions.filter((s) => s.finishedAt).sort((a, b) => b.startedAt - a.startedAt);

/** Every past outing for one exercise, newest first. */
export function pastFor(state, exId, before = Infinity) {
  const out = [];
  for (const s of finished(state)) {
    if (s.startedAt >= before) continue;
    const item = s.items.find((i) => i.exId === exId && i.sets.length);
    if (item) out.push({ at: s.startedAt, workoutId: s.workoutId, sets: item.sets });
  }
  return out;
}

/**
 * "What I did last time". If you bench on two different days, heavy and light,
 * the same workout is the fair comparison, so that one is preferred.
 */
export function lastTime(state, exId, workoutId, before) {
  const past = pastFor(state, exId, before);
  return past.find((p) => workoutId && p.workoutId === workoutId) || past[0] || null;
}

/**
 * You hit every rep last time at one weight, so offer a small step up.
 * Barbells go up 5 lb. On a 30 lb curl that would be a 17% jump, so everything
 * else earns two extra reps per set first, and then the 5 lb.
 */
export function suggestion(plan, last, kind) {
  if (!last || last.sets.length < plan.sets) return null;
  const w = last.sets[0].w;
  if (!last.sets.every((s) => s.w === w && s.r >= plan.reps)) return null;
  const low = Math.min(...last.sets.map((s) => s.r));
  const heavier = w > 0 && (kind === 'barbell' || low >= plan.reps + 2); // bodyweight only adds reps
  return heavier ? { w: w + STEP, r: plan.reps } : { w, r: low + 1 };
}

/** What to show in the big numbers before the next set. */
export function prefill(item, last) {
  const i = item.sets.length;
  const prev = item.sets[i - 1];
  if (!last) return { w: prev ? prev.w : item.plan.weight, r: item.plan.reps };
  const at = (n) => last.sets[Math.min(n, last.sets.length - 1)];
  // If you went 5 heavier than last time on set 1, stay 5 heavier on set 2.
  const shift = prev ? prev.w - at(i - 1).w : 0;
  const w = Math.max(0, at(i).w + shift);
  if (shift) return { w, r: item.plan.reps };
  // Same idea for reps: one more than last time on set 1 means one more on set 2.
  return { w, r: at(i).r + (prev ? Math.max(0, prev.r - at(i - 1).r) : 0) };
}

// ---------- Feedback ----------

const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`;
const num = (n) => String(Math.round(n * 100) / 100);
export const fmtSet = (s) => (s.w > 0 ? `${num(s.w)} × ${s.r}` : `${s.r} reps`);
/** "250 × 5, 5, 4" rather than repeating the weight every time. */
export const fmtSets = (sets) => sets.map((s, i) => (i && s.w > 0 && s.w === sets[i - 1].w ? s.r : fmtSet(s))).join(', ');
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const oneWeight = (sets) => sets.length > 0 && sets.every((s) => s.w === sets[0].w);

/** Average gap between logged sets, in seconds, or null if it isn't believable. */
function averageGap(sets) {
  if (sets.length < 2) return null;
  const gap = (sets[sets.length - 1].at - sets[0].at) / 1000 / (sets.length - 1);
  return gap >= 20 && gap <= 1200 ? gap : null;
}

function winFor(name, item, last, past) {
  const now = item.sets;
  const best = bestE1(now);
  const before = Math.max(0, ...past.map((p) => bestE1(p.sets)));
  if (before && Math.round(best) > Math.round(before)) {
    return `${name}: new best. Estimated max ${Math.round(best)} lb, up ${Math.round(best) - Math.round(before)}.`;
  }
  const a = topSet(now), b = topSet(last.sets);
  if (a.w > b.w && a.r >= b.r) return `${name}: went heavier. ${fmtSet(a)}, was ${fmtSet(b)}.`;
  if (oneWeight(now) && oneWeight(last.sets) && now[0].w === last.sets[0].w) {
    const more = sum(now, (s) => s.r) - sum(last.sets, (s) => s.r);
    if (more > 0) return `${name}: ${more} more ${more === 1 ? 'rep' : 'reps'} than last time${now[0].w ? ` at ${num(now[0].w)} lb` : ''}.`;
  }
  const v = sum(now, (s) => s.w * s.r), pv = sum(last.sets, (s) => s.w * s.r);
  if (pv && v >= pv * 1.025) return `${name}: ${Math.round((v / pv - 1) * 100)}% more weight moved.`;
  return null;
}

/**
 * Wins first, then the ONE most useful thing to fix.
 *
 * Claude's note: picking one is deliberate. A list of five faults is easy to
 * ignore. The checks run from "work you didn't do" down to "ready for more",
 * and the first that applies is the only one shown. Each quotes your own
 * numbers, so you can disagree with it. You asked for a blunt coach: it is
 * blunt about the numbers, never about you.
 */
export function feedback(state, session) {
  const rows = session.items.map((item) => ({
    item,
    name: state.exercises[item.exId]?.name || item.name,
    lift: state.exercises[item.exId]?.lift,
    kind: state.exercises[item.exId]?.kind,
    last: lastTime(state, item.exId, session.workoutId, session.startedAt),
    past: pastFor(state, item.exId, session.startedAt),
  }));
  const done = rows.filter((r) => r.item.sets.length);
  const compared = done.filter((r) => r.last);

  const wins = compared.map((r) => winFor(r.name, r.item, r.last, r.past)).filter(Boolean);
  if (rows.length && rows.every((r) => r.item.sets.length >= r.item.plan.sets)) {
    wins.push('Every planned set done.');
  }
  return { first: compared.length === 0, wins, fix: findFix(rows, done, compared) };
}

function findFix(rows, done, compared) {
  // 1. Planned work that didn't happen.
  const skipped = rows.filter((r) => !r.item.sets.length).map((r) => r.name);
  if (skipped.length) {
    if (skipped.length === 1) return `You skipped ${skipped[0]}. Do it first next time, or cut it from the plan.`;
    return `You skipped ${skipped.slice(0, -1).join(', ')} and ${skipped[skipped.length - 1]}. Make time for them, or cut them from the plan.`;
  }

  // 2. Reps falling away at the same weight.
  const drop = (r) => r.item.sets[0].r - r.item.sets[r.item.sets.length - 1].r;
  const faded = done
    .filter((r) => r.item.sets.length > 1 && oneWeight(r.item.sets) && drop(r) >= 2
      && r.item.sets[r.item.sets.length - 1].r < r.item.plan.reps)
    .sort((a, b) => drop(b) - drop(a))[0];
  if (faded) {
    const { sets } = faded.item;
    const gap = averageGap(sets);
    const what = `${faded.name} fell apart: ${sets.map((s) => s.r).join(', ')}${sets[0].w ? ` at ${num(sets[0].w)} lb` : ''}.`;
    if (gap && gap >= 180) return `${what} Rest wasn't the problem, you took about ${clock(gap)}. ${sets[0].w > STEP ? 'Drop 5 lb' : 'Lower the rep target'}.`;
    return gap
      ? `${what} Sets were only ${clock(gap)} apart. Rest longer.`
      : `${what} Rest longer.`;
  }

  // 3. Fewer sets than planned.
  const short = done.find((r) => r.item.sets.length < r.item.plan.sets);
  if (short) return `${short.name}: ${short.item.sets.length} of ${short.item.plan.sets} sets. Finish all ${short.item.plan.sets} before you add weight.`;

  // 4. Clearly weaker than last time.
  const down = compared.find((r) => {
    const a = bestE1(r.item.sets), b = bestE1(r.last.sets);
    return a && b && a < b * 0.975;
  });
  if (down) return `${down.name} was down: ${fmtSet(topSet(down.item.sets))}, after ${fmtSet(topSet(down.last.sets))} last time. One off day is nothing. Match it before going heavier.`;

  // 5. Every rep hit, so it's time for more. Main lifts get first say.
  const ready = [...done].sort((a, b) => !!b.lift - !!a.lift)
    .map((r) => ({ r, s: suggestion(r.item.plan, r.item, r.kind) })).find((x) => x.s);
  if (ready) {
    const { r, s } = ready;
    return s.w > r.item.sets[0].w ? `${r.name} was too easy. ${num(s.w)} lb next time.` : `You hit every ${r.name} rep. ${s.r} per set next time.`;
  }

  // 6. Same top set three times running, still short of the target.
  const same = (a, b) => a.w === b.w && a.r === b.r;
  const stuck = compared.find((r) => r.past.length >= 2
    && r.past.slice(0, 2).every((p) => same(topSet(p.sets), topSet(r.item.sets))));
  if (stuck) return `${stuck.name} is stuck at ${fmtSet(topSet(stuck.item.sets))}, three times in a row. Drop 10% and build back up.`;

  return null;
}

// ---------- Progress ----------

/** One point per session for a main lift, oldest first. */
export function progress(state, lift) {
  const points = [];
  let tested = 0;
  for (const s of finished(state).reverse()) {
    const sets = s.items
      .filter((i) => state.exercises[i.exId]?.lift === lift)
      .flatMap((i) => i.sets);
    if (!sets.length) continue;
    for (const x of sets) if (x.r === 1) tested = Math.max(tested, x.w);
    const top = topSet(sets);
    points.push({ at: s.startedAt, top, e1: e1rm(top.w, top.r) });
  }
  return { points, tested: tested || null };
}

/** Round, evenly spaced axis numbers that contain the data. */
export function ticks(min, max) {
  const step = [5, 10, 20, 50, 100, 200, 500].find((s) => (max - min) / s <= 3) || 1000;
  let lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (lo === hi) { lo = Math.max(0, lo - step); hi += step; }
  const out = [];
  for (let t = lo; t <= hi; t += step) out.push(t);
  return out;
}

/** Guess the main lift from a name. Exact names only: a front squat isn't a squat. */
export function guessLift(name) {
  const n = name.trim().toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/^(barbell |back |low bar |high bar )*squats?$/.test(n)) return 'squat';
  if (/^(barbell |flat )*bench( press)?$/.test(n)) return 'bench';
  if (/^(barbell |conventional |sumo )*dead ?lifts?$/.test(n)) return 'deadlift';
  return null;
}

// ---------- Data shape, backups, merging ----------

export const emptyState = () => ({
  version: 1, exercises: {}, workouts: {}, week: Array(7).fill(null),
  sessions: [], activeId: null, timer: null, lastBackupAt: null,
});

export function toBackup(state, now = Date.now()) {
  return { app: 'lift-log', version: 1, exportedAt: now, data: { ...state, timer: null } };
}

/**
 * Read a backup carefully. A file can be damaged, edited, or not ours at all,
 * so every field is rebuilt from scratch and nothing is trusted as it stands.
 */
export function fromBackup(raw) {
  if (!raw || raw.app !== 'lift-log' || typeof raw.data !== 'object' || !raw.data) {
    throw new Error("That file isn't a backup from this app.");
  }
  if (raw.version !== 1) throw new Error('That backup comes from a newer version of this app.');
  const d = raw.data;
  const id = (v) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && v !== '__proto__' ? v : null);
  const text = (v) => String(v ?? '').trim().slice(0, 60) || 'Unnamed';
  const n = (v, lo, hi, fallback) => (v !== null && v !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : fallback);
  const list = (v) => (Array.isArray(v) ? v : []);
  const values = (v) => (v && typeof v === 'object' ? Object.values(v) : []);
  const when = (v) => n(v, 0, 8e15, null);
  const plan = (p) => ({
    sets: Math.round(n(p?.sets, 1, 20, 3)), reps: Math.round(n(p?.reps, 1, 100, 5)),
    weight: n(p?.weight, 0, 2000, 0), rest: Math.round(n(p?.rest, 0, 900, 120)),
  });

  const out = emptyState();
  for (const e of values(d.exercises)) {
    const key = id(e?.id);
    if (key) out.exercises[key] = {
      id: key, name: text(e.name), kind: e.kind === 'barbell' ? 'barbell' : 'other',
      lift: Object.hasOwn(LIFTS, e.lift ?? '') ? e.lift : null,
    };
  }
  const known = (x) => id(x?.exId) && Object.hasOwn(out.exercises, x.exId);
  for (const w of values(d.workouts)) {
    const key = id(w?.id);
    if (key) out.workouts[key] = {
      id: key, name: text(w.name), items: list(w.items).filter(known).map((i) => ({ exId: i.exId, ...plan(i) })),
    };
  }
  out.week = Array.from({ length: 7 }, (_, i) => {
    const key = id(list(d.week)[i]);
    return key && Object.hasOwn(out.workouts, key) ? key : null;
  });
  const seen = new Set();
  for (const s of list(d.sessions)) {
    const key = id(s?.id), startedAt = when(s?.startedAt);
    if (!key || !startedAt || seen.has(key)) continue;
    seen.add(key);
    out.sessions.push({
      id: key, workoutId: id(s.workoutId), name: text(s.name), startedAt, finishedAt: when(s.finishedAt),
      items: list(s.items).filter(known).map((i) => ({
        exId: i.exId, name: text(i.name), plan: plan(i.plan),
        sets: list(i.sets)
          .map((x) => ({ w: n(x?.w, 0, 2000, null), r: Math.round(n(x?.r, 0, 1000, 0)), at: when(x?.at) || startedAt }))
          .filter((x) => x.w !== null && x.r >= 1),
      })),
    });
  }
  const active = out.sessions.find((s) => s.id === d.activeId && !s.finishedAt);
  out.activeId = active ? active.id : null;
  out.sessions = out.sessions.filter((s) => s.finishedAt || s === active);
  out.lastBackupAt = when(raw.exportedAt);
  return out;
}

/** Add what the phone is missing. The phone wins any disagreement. */
export function merge(mine, theirs) {
  const out = structuredClone(mine);
  // The same lift can have different ids on two phones, so match on name too.
  const link = (ours, incoming) => {
    const map = {};
    for (const x of Object.values(incoming)) {
      const twin = ours[x.id] || Object.values(ours).find((y) => y.name.toLowerCase() === x.name.toLowerCase());
      map[x.id] = twin ? twin.id : x.id;
    }
    return map;
  };
  const ex = link(mine.exercises, theirs.exercises);
  const wk = link(mine.workouts, theirs.workouts);
  for (const e of Object.values(theirs.exercises)) if (!out.exercises[ex[e.id]]) out.exercises[e.id] = e;
  for (const w of Object.values(theirs.workouts)) {
    if (!out.workouts[wk[w.id]]) out.workouts[w.id] = { ...w, items: w.items.map((i) => ({ ...i, exId: ex[i.exId] })) };
  }
  out.week = out.week.map((w, i) => w || (theirs.week[i] ? wk[theirs.week[i]] : null));
  const have = new Set(out.sessions.map((s) => s.id));
  for (const s of theirs.sessions) {
    if (have.has(s.id)) continue;
    const times = s.items.flatMap((i) => i.sets.map((x) => x.at));
    if (!s.finishedAt && !times.length) continue;
    out.sessions.push({
      ...s, workoutId: wk[s.workoutId] || s.workoutId,
      finishedAt: s.finishedAt || Math.max(...times),
      items: s.items.map((i) => ({ ...i, exId: ex[i.exId] })),
    });
  }
  return out;
}

/** Forget exercises that no workout or session uses any more. */
export function tidy(state) {
  const used = new Set([
    ...Object.values(state.workouts).flatMap((w) => w.items.map((i) => i.exId)),
    ...state.sessions.flatMap((s) => s.items.map((i) => i.exId)),
  ]);
  for (const id of Object.keys(state.exercises)) if (!used.has(id)) delete state.exercises[id];
}
