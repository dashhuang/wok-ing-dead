// The light mode's numbers and rules (/?mode=light, see index.js): plain data and plain
// functions, no game objects and no DOM, so they can be read and tuned on their own.
//
// The loop: the cook stands at her stall and does not move; the dead come down Golden Dragon
// Street from the gate in waves. Every wave cleared offers three picks (a new weapon, a
// level for the one in hand, a seasoning for every weapon, a bowl of soup). A kill scores by
// what it was, doubles for the head, and a run of kills without a gap multiplies it.

export const LIGHT = {
  // where she stands and looks: on the pavement beside the crossroads stove (landmarks.js,
  // the first of the three), down Golden Dragon Street to the paifang gate. Turned a little
  // right of the street's axis so the taxi slewed across the crossroads stays out of a wide
  // view, and the stall's shopfront frames the right edge.
  post: { x: -3.9, z: 1.0, yaw: 1.56, pitch: -0.05 },
  stove: 0, // which of the level's stoves is her stall: lit and cooking all game
  // the dead come in from the west end of the street and the alleys off it, out of sight
  // (level.js enemySpawns), never closer than this to the stall
  spawnMinDist: 15,
  spawnMaxX: -12, // and only from this far west (the street in front of her)
  // the first few are already shambling up the street when the page opens: the first kill
  // is a tap or two away
  opening: { count: 3, near: 9, far: 14, hpMul: 0.6 },
  // seconds a run of kills holds without a new one
  comboWindow: 3,
  // the turn towards one that got round the side: within this many metres and off screen
  turnReach: 4.5,
  turnMax: 1.1, // radians either way from the post's heading
  lean: 0.22, // share of the aim's angle the view leans into (the light-gun feel)
  // a touch lands on the nearest head or chest within this share of the short screen side
  assist: { touch: 0.085, mouse: 0.035 },
  regen: 4, // health per second once she has not been hit for a while (the full game: 25)
  hp: 100,
  breather: 1.6, // seconds between "cleared" and the picks
  bestKey: "wokingdead.light.best",
  pool: { girl: 10, cop: 10, soldier: 4 }, // bodies kept (romero, the largest file, stays home)
};

export const SCORE = {
  walker: 100,
  runner: 150,
  brute: 500,
  head: 2, // multiplier for a kill to the head
  waveBonus: 250, // times the wave number
};

/** What wave n (1-based) sends: how many, how fast, how tough. */
export function waveOf(n) {
  const k = n - 1;
  return {
    n,
    count: Math.min(42, 6 + 4 * k),
    brutes: n >= 3 ? Math.min(6, Math.floor((n - 1) / 2)) : 0,
    runnerShare: Math.min(0.55, 0.07 * k),
    maxAlive: Math.min(12, 4 + n),
    gap: Math.max(0.35, 1.5 - 0.13 * k), // seconds between two arrivals
    hpMul: n === 1 ? 0.75 : 1 + 0.08 * k,
    speedMul: Math.min(1.35, 1 + 0.035 * k),
    dmgMul: Math.min(1.6, 0.8 + 0.07 * k),
  };
}

/** The arrival order of a wave: "walker" | "runner" | "brute", heavies spread through it. */
export function waveList(w, rand = Math.random) {
  const out = [];
  for (let i = 0; i < w.count; i++)
    out.push(rand() < w.runnerShare ? "runner" : "walker");
  for (let i = 0; i < w.brutes; i++)
    out[
      Math.min(
        out.length - 1,
        3 + Math.floor(((i + 0.5) * (out.length - 3)) / w.brutes),
      )
    ] = "brute";
  return out;
}

/** The multiplier a run of `combo` kills gives: x1, then half a step every five, up to x4. */
export const comboMul = (combo) =>
  1 + Math.min(6, Math.floor(Math.max(0, combo - 1) / 5)) * 0.5;

/** Points for one kill. kind: "walker" | "runner" | "brute"; head: to the head. */
export function killScore(kind, head, combo) {
  const base = SCORE[kind] || SCORE.walker;
  return Math.round(base * (head ? SCORE.head : 1) * comboMul(combo));
}

// The picks between waves. kind: what taking it does (index.js); weight: how often it is
// offered. Names, glyphs and descriptions are in the language packs (light.perk.*). Weapons are the arsenal's (loadout.js ARMS); the light mode keeps to the ones
// that read at a glance on a phone.
export const WEAPONS = [
  "shotgun",
  "smg",
  "revolver",
  "flamer",
  "crossbow",
  "lever",
  "arc",
  "firework",
  "nailgun",
];
export const PERKS = {
  level: { weight: 3 }, // the weapon in hand one level up
  damage: { weight: 2, add: 0.2 }, // every weapon hits harder
  rate: { weight: 2, add: 0.15 }, // every weapon fires faster
  reload: { weight: 1, add: 0.25 }, // every weapon reloads faster
  soup: { weight: 1, heal: 100, max: 20 }, // full health and more of it
};

/**
 * Three picks after wave n. have: weapons carried; levelOk: the weapon in hand can still go
 * up; armory: the arsenal's weapons are there to give. A new weapon is always among them while
 * there is one to give; the rest are drawn by weight without repeats.
 */
export function picksFor(
  n,
  { have = [], levelOk = true, hurt = false, armory = true },
  rand = Math.random,
) {
  const out = [];
  const fresh = armory ? WEAPONS.filter((id) => !have.includes(id)) : [];
  if (fresh.length)
    out.push({
      kind: "weapon",
      id: fresh[Math.floor(rand() * fresh.length)],
    });
  const bag = Object.entries(PERKS)
    .filter(([k]) => k !== "level" || levelOk)
    .map(([k, p]) => ({ k, w: p.weight * (k === "soup" && hurt ? 3 : 1) }));
  while (out.length < 3 && bag.length) {
    let sum = 0;
    for (const b of bag) sum += b.w;
    let r = rand() * sum;
    let i = 0;
    while (i < bag.length - 1 && (r -= bag[i].w) > 0) i++;
    out.push({ kind: bag[i].k });
    bag.splice(i, 1);
  }
  return out;
}
