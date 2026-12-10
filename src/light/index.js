// The light mode (/?mode=light): the street, the dead, the weapons, the light and the sound of
// the full game, played with a mouse or one finger. The cook stands at her stall by the
// crossroads stove and does not move; the dead come down Golden Dragon Street in waves; a
// tap (or a click) fires where it lands, holding keeps firing. Waves cleared offer a pick:
// a new weapon from the arsenal, a level, a seasoning, soup. Made for short-video game feeds
// (feed.js speaks the XD Games protocol when the page is in a frame).
//
// game.js asks this module for four things while it boots, in place of its own: the quality
// preset to start on, the input (input.js), which zombie bodies to load, and the game itself
// (createGame, in place of the state machine pT). The title page, menus, the set meal (run.js)
// and the full HUD are never built. Rules and numbers are in rules.js.
import "./light.css";
import * as L10N from "../i18n/index.js";
import { createLoadout } from "../chinatown/loadout.js";
import {
  LIGHT,
  PERKS,
  waveOf,
  waveList,
  killScore,
  comboMul,
  picksFor,
} from "./rules.js";
import { createLightInput } from "./input.js";
import { createLightHud } from "./hud.js";
import { createFeed } from "./feed.js";

export { createLightInput as createInput };

/** Before anything else: the page is a game surface, not a document (no selecting, no
 * long-press menu, no pinch or double-tap zoom, no page scroll on a drag). A game in a
 * cross-origin frame has to do this itself: the feed cannot reach in. */
export function prepare() {
  const html = document.documentElement;
  html.dataset.light = "";
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp)
    vp.content =
      "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
  const keep = (e) =>
    e.target &&
    e.target.closest &&
    e.target.closest(
      "input, textarea, [contenteditable], [data-xd-allow-save]",
    );
  for (const ev of ["contextmenu", "selectstart", "dragstart"])
    addEventListener(ev, (e) => keep(e) || e.preventDefault(), {
      capture: true,
    });
  // Safari's pinch, and its double-tap zoom where touch-action is not honoured
  for (const ev of ["gesturestart", "gesturechange", "dblclick"])
    addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  addEventListener(
    "touchmove",
    (e) => e.touches.length > 1 && e.preventDefault(),
    { passive: false },
  );
  // a desktop browser's ctrl + wheel zoom
  addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), {
    passive: false,
  });
}

/** The preset to start on when the address does not name one: a phone's own, and the middle
 * one on a computer (a feed opens many pages; this one should not be the heaviest). The full
 * game's saved choice is not used: this mode has no settings. */
export const bootQuality = (handheld) => (handheld ? "low" : "medium");

/** Which of the dead to load (zombies.js): the largest model stays home. */
export const zombieOptions = () => ({
  bodies: Object.keys(LIGHT.pool),
  pool: LIGHT.pool,
});

const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export function createGame(G) {
  const T = G.THREE;
  const V3 = T.Vector3;
  const P = G.player;
  const input = G.input;
  const cam = G.camera;
  const t = (k, v) => L10N.t(k, v);
  const rng = G.rng && G.rng.fork ? G.rng.fork() : Math.random;
  const hud = createLightHud(G);
  // the run's weapons and pools; the arsenal is loaded a moment into the first wave, not at boot
  const loadout = createLoadout(G, {}, { autoload: false, warm: false });

  const post = {
    pos: new V3(LIGHT.post.x, 0, LIGHT.post.z),
    yaw: LIGHT.post.yaw,
  };
  const S = {
    phase: "wave", // "wave" | "clear" | "pick"
    wave: 0,
    plan: null,
    queue: [],
    spawnT: 0,
    phaseT: 0,
    score: 0,
    best: 0,
    kills: 0,
    heads: 0,
    combo: 0,
    bestCombo: 0,
    comboT: 0,
    turn: 0,
    alertT: 0,
    first: true,
    mods: { damage: 1, rate: 1, reload: 1 },
    bonusHp: 0,
    lastSite: null,
    armoryAt: 0,
    over: false,
    record: false,
  };
  try {
    S.best = +localStorage.getItem(LIGHT.bestKey) || 0;
  } catch {}

  const game = {
    state: "title",
    difficulty: "standard",
    // (what other systems read of the game: audio.js looks for sirens on it)
    run: { mode: "light", relays: [], time: 0, cut: 0, wavesCleared: 0 },
    light: S,
    // where she stands (tools and screenshots may move it, then start() again)
    post,
    loadout,
    start,
    pause,
    resume,
    update,
    snapshot,
  };
  const feed = createFeed(G, game);
  G.lightGame = game;

  function setState(s) {
    const prev = game.state;
    if (s === prev) return;
    game.state = s;
    G.events.emit("game:state", { state: s, prev });
  }
  const call = (o, f, ...a) => {
    try {
      if (o && typeof o[f] === "function") return o[f](...a);
    } catch (e) {
      console.error(`[light] ${f} threw`, e);
    }
  };

  // ---------------------------------------------------------------- the stall
  // the player's own shots and the street's gas bottles do not hurt the cook: she cannot step
  // away from them
  {
    const explode = G.combat.explode;
    G.combat.explode = (...a) => {
      const was = P.invulnerable;
      P.invulnerable = true;
      try {
        return explode(...a);
      } finally {
        P.invulnerable = was;
      }
    };
  }
  P.tuning.regenRate = LIGHT.regen;
  function lightStall() {
    const o = G.level && G.level.objectives && G.level.objectives[LIGHT.stove];
    const set = o && o.object && o.object.userData.setState;
    if (set)
      try {
        set("cook");
      } catch {}
  }

  // ---------------------------------------------------------------- the view
  // Portrait screens get a taller field of view so the street is as wide as it can be.
  function fitView() {
    const a = innerWidth / Math.max(1, innerHeight);
    P.setFov(a >= 1 ? 70 : 70 + (1 - a) * 34);
  }
  addEventListener("resize", fitView);

  // ---------------------------------------------------------------- aiming
  // The shot goes where the finger is, not down the middle of the view: each frame the
  // pointer becomes a direction (snapped to the nearest head or chest close under it), the
  // camera is turned along it while the weapons update and turned back before the frame is
  // drawn. The view itself only leans a little towards it.
  const aim = {
    dir: new V3(0, 0, -1),
    on: false,
    target: null,
    point: new V3(),
  };
  const tmp = new V3();
  const tmp2 = new V3();
  const proj = new V3();
  const look = new V3();
  const q0 = new T.Quaternion();
  const headUp = () => (G.enemies.TUNE && G.enemies.TUNE.head.above) || 0.085;
  function toScreen(p, out) {
    proj.copy(p).project(cam);
    if (proj.z > 1 || proj.z < -1) return false;
    out.x = ((proj.x + 1) / 2) * innerWidth;
    out.y = ((1 - proj.y) / 2) * innerHeight;
    return true;
  }
  const scr = { x: 0, y: 0 };
  function aimFrame() {
    const a = input.aim;
    aim.on = a.seen && (!a.touch || input.holding);
    aim.target = null;
    if (!aim.on) return;
    // the nearest head or chest within reach of the pointer
    const reach =
      Math.min(innerWidth, innerHeight) *
      (a.touch ? LIGHT.assist.touch : LIGHT.assist.mouse);
    let best = reach * reach;
    for (const z of G.enemies.list) {
      if (!z.alive || !z.P || !z.P.head) continue;
      for (let k = 0; k < 2; k++) {
        if (k === 0) {
          tmp.copy(z.P.head);
          tmp.y += headUp() * (z.scale || 1);
        } else if (z.P.hips && z.P.neck)
          tmp.lerpVectors(z.P.hips, z.P.neck, 0.55);
        else continue;
        if (!toScreen(tmp, scr)) continue;
        const d = (scr.x - a.x) ** 2 + (scr.y - a.y) ** 2;
        if (d < best) {
          best = d;
          aim.target = z;
          aim.point.copy(tmp);
        }
      }
    }
    if (aim.target) {
      aim.dir.copy(aim.point).sub(cam.position).normalize();
      return;
    }
    tmp
      .set((a.x / innerWidth) * 2 - 1, -(a.y / innerHeight) * 2 + 1, 0.5)
      .unproject(cam);
    aim.dir.copy(tmp).sub(cam.position).normalize();
  }
  // the weapons fire along the camera: turned to the aim for as long as they update
  {
    const weaponUpdate = G.weapon.update;
    G.weapon.update = (dt) => {
      if (!aim.on) return weaponUpdate(dt);
      q0.copy(cam.quaternion);
      look.copy(cam.position).add(aim.dir);
      cam.lookAt(look);
      cam.updateMatrixWorld(true);
      try {
        return weaponUpdate(dt);
      } finally {
        cam.quaternion.copy(q0);
        cam.updateMatrixWorld(true);
      }
    };
  }

  // the heading: the post's, turned towards one of the dead that got round the side
  function turnFrame(dt) {
    let want = 0;
    let near = LIGHT.turnReach;
    const half =
      Math.atan(
        Math.tan(((cam.fov / 2) * Math.PI) / 180) *
          (innerWidth / Math.max(1, innerHeight)),
      ) * 0.8;
    for (const z of G.enemies.list) {
      if (!z.alive) continue;
      const dx = z.pos.x - P.pos.x;
      const dz = z.pos.z - P.pos.z;
      const d = Math.hypot(dx, dz);
      if (d >= near) continue;
      const ang = wrap(Math.atan2(-dx, -dz) - post.yaw);
      near = d;
      want =
        Math.abs(ang) > half
          ? clamp(ang, -LIGHT.turnMax, LIGHT.turnMax)
          : S.turn;
    }
    S.turn += (want - S.turn) * ease(2.5, dt);
    const baseYaw = post.yaw + S.turn;
    const basePitch = LIGHT.post.pitch;
    let yawT = baseYaw;
    let pitchT = basePitch;
    if (aim.on) {
      const yawA = Math.atan2(-aim.dir.x, -aim.dir.z);
      const pitchA = Math.asin(clamp(aim.dir.y, -1, 1));
      yawT = baseYaw + LIGHT.lean * clamp(wrap(yawA - baseYaw), -0.8, 0.8);
      pitchT = basePitch + LIGHT.lean * clamp(pitchA - basePitch, -0.6, 0.6);
    }
    // (a kick of recoil shows, then settles back)
    P.yaw += wrap(yawT - P.yaw) * ease(7, dt);
    P.pitch += (pitchT - P.pitch) * ease(7, dt);
  }

  // ---------------------------------------------------------------- the dead
  const sites = () => {
    const all = (G.level && G.level.enemySpawns) || [];
    const ok = all.filter(
      (s) =>
        s.type === "ground" &&
        s.pos.x <= LIGHT.spawnMaxX &&
        Math.hypot(s.pos.x - post.pos.x, s.pos.z - post.pos.z) >=
          LIGHT.spawnMinDist,
    );
    return ok.length ? ok : all;
  };
  let siteList = null;
  const walkable = (x, z) => {
    try {
      return G.physics.nav.isWalkable(x, z);
    } catch {
      return true;
    }
  };
  function spawnOne(kind, w, at = null, extra = {}) {
    let pos = at;
    if (!pos) {
      siteList ||= sites();
      let s = siteList[Math.floor(rng() * siteList.length)];
      if (s === S.lastSite && siteList.length > 1)
        s = siteList[Math.floor(rng() * siteList.length)];
      S.lastSite = s;
      pos = s.pos.clone();
      const ox = (rng() - 0.5) * 2.4;
      const oz = (rng() - 0.5) * 2.4;
      if (walkable(pos.x + ox, pos.z + oz)) {
        pos.x += ox;
        pos.z += oz;
      }
    }
    const brute = kind === "brute";
    let z = null;
    try {
      z = G.enemies.spawn(brute ? "brute" : "walker", pos, {
        state: "alert",
        target: P.pos,
        runner: kind === "runner" ? true : brute ? undefined : false,
        hpMul: w.hpMul,
        speedMul: w.speedMul,
        dmgMul: w.dmgMul,
        yaw: Math.atan2(P.pos.x - pos.x, P.pos.z - pos.z),
        ...extra,
      });
    } catch (e) {
      console.error("[light] spawn threw", e);
    }
    if (z) z.lightKind = kind;
    return z;
  }
  // the first few: already in the street, in view, walking up
  function opening(w) {
    const O = LIGHT.opening;
    let made = 0;
    for (let i = 0; i < 24 && made < O.count; i++) {
      const d = O.near + rng() * (O.far - O.near);
      // down the line of sight, spread across it, kept on the carriageway (z 2 to 10)
      const side = ((made + 0.5) / O.count - 0.5) * 4 + (rng() - 0.5) * 1.2;
      const sn = Math.sin(post.yaw);
      const cs = Math.cos(post.yaw);
      const pos = new V3(
        post.pos.x - sn * d + cs * side,
        0,
        clamp(post.pos.z - cs * d - sn * side, 2.6, 9.4),
      );
      if (!walkable(pos.x, pos.z)) continue;
      if (spawnOne("walker", { ...w, hpMul: O.hpMul }, pos)) made++;
    }
    return made;
  }
  function startWave(n) {
    S.wave = n;
    S.plan = waveOf(n);
    S.queue = waveList(S.plan, rng);
    S.total = S.queue.length;
    S.spawnT = 1.2;
    S.phase = "wave";
    game.run.time = 0;
    if (n === 1) {
      const made = opening(S.plan);
      S.queue.splice(0, made);
      S.spawnT = 2.5;
    } else {
      hud.banner(t("light.wave.go", { n }), 1.5, "wave");
      call(G.explosives, "reset");
    }
    call(G.audio, "setIntensity", 1);
  }
  function waveFrame(dt) {
    const w = S.plan;
    const alive = G.enemies.aliveCount();
    if (S.phase === "wave") {
      S.spawnT -= dt;
      if (S.queue.length && S.spawnT <= 0 && alive < w.maxAlive) {
        if (spawnOne(S.queue[0], w)) S.queue.shift();
        S.spawnT = w.gap * (0.7 + rng() * 0.6);
      }
      // the dead in the street all know where she is
      if ((S.alertT -= dt) <= 0) {
        S.alertT = 2;
        call(G.enemies, "alert", P.pos, 80);
      }
      if (!S.queue.length && alive === 0) {
        S.phase = "clear";
        S.phaseT = LIGHT.breather;
        game.run.wavesCleared = S.wave;
        const bonus = 250 * S.wave;
        S.score += bonus;
        hud.banner(t("light.clear", { n: bonus }), LIGHT.breather, "clear");
        P.heal(30);
        call(G.audio, "setIntensity", 0.15);
      }
    } else if (S.phase === "clear") {
      if ((S.phaseT -= dt) <= 0) offerPicks();
    }
  }

  // ---------------------------------------------------------------- picks between waves
  const short = (id) => t("weapon." + id + ".s");
  function describe(p) {
    if (p.kind === "weapon")
      return {
        ...p,
        glyph: [...short(p.id)][0],
        name: t("weapon." + p.id),
        desc: t("light.perk.weapon", { type: t("weapon." + p.id + ".type") }),
      };
    const cur = loadout.cur;
    const it = loadout.item(cur);
    const P0 = PERKS[p.kind];
    return {
      ...p,
      glyph: t("light.perk." + p.kind + ".g"),
      name: t("light.perk." + p.kind),
      desc: t("light.perk." + p.kind + ".d", {
        w: short(cur),
        n: p.kind === "level" ? ((it && it.level) || 1) + 1 : 0,
        k: Math.round((P0.add || 0) * 100),
        h: P0.max || 0,
      }),
    };
  }
  function offerPicks() {
    S.phase = "pick";
    const it = loadout.item(loadout.cur);
    const list = picksFor(
      S.wave,
      {
        have: loadout.owned(),
        levelOk: !!it && it.level < 5,
        hurt: P.health < P.maxHealth * 0.6,
        armory: !!loadout.armory,
      },
      rng,
    ).map(describe);
    input.setGameplay(false);
    hud.picks(S.wave, list, choose);
  }
  function choose(p) {
    if (game.state === "dead") return;
    const M = S.mods;
    switch (p.kind) {
      case "weapon":
        loadout.give(p.id);
        loadout.wield(p.id);
        break;
      case "level":
        loadout.upgrade(loadout.cur);
        break;
      case "damage":
      case "rate":
        M[p.kind] += PERKS[p.kind].add;
        loadout.setMods(M);
        break;
      case "reload":
        M.reload += PERKS.reload.add;
        loadout.setMods(M);
        break;
      case "soup":
        S.bonusHp += PERKS.soup.max;
        P.maxHealth = LIGHT.hp + S.bonusHp;
        P.heal(PERKS.soup.heal + PERKS.soup.max);
        break;
    }
    G.events.emit("light:pick", { kind: p.kind, id: p.id });
    if (game.state === "playing") input.setGameplay(true);
    startWave(S.wave + 1);
  }

  // ---------------------------------------------------------------- score
  G.events.on("enemy:killed", (e) => {
    if (game.state !== "playing" || !e || !e.enemy) return;
    const z = e.enemy;
    const kind =
      e.type === "brute"
        ? "brute"
        : z.lightKind === "runner" || z.runner
          ? "runner"
          : "walker";
    const head = e.part === "weak";
    S.kills++;
    if (head) S.heads++;
    S.combo++;
    S.bestCombo = Math.max(S.bestCombo, S.combo);
    S.comboT = LIGHT.comboWindow;
    const pts = killScore(kind, head, S.combo);
    S.score += pts;
    tmp2.copy(z.pos);
    tmp2.y += 1.5 * (z.scale || 1);
    if (toScreen(tmp2, scr))
      hud.float(
        scr.x,
        scr.y,
        head ? t("light.head") + " +" + pts : "+" + pts,
        head ? "head" : kind === "brute" ? "big" : "",
      );
    hud.hit("kill");
    if (S.first) {
      S.first = false;
      hud.hint("");
    }
    // the arsenal (new weapons, its blood and gore) comes in behind the first kills
    if (!loadout.armory && !S.armoryAt) S.armoryAt = 0.6;
  });
  G.events.on("impact", (e) => {
    if (!e || e.surface !== "enemy" || e.killed || game.state !== "playing")
      return;
    if (e.from && e.from !== "player") return;
    hud.hit(e.part === "weak" ? "head" : "body");
  });
  G.events.on("player:hit", () => {
    if (game.state === "playing") hud.hurt();
  });
  G.events.on("player:dead", () => {
    if (game.state !== "playing" && game.state !== "paused") return;
    S.over = true;
    input.setGameplay(false);
    hud.hidePicks();
    hud.combo(0, 1);
    S.record = S.score > S.best;
    if (S.record) {
      S.best = S.score;
      try {
        localStorage.setItem(LIGHT.bestKey, String(S.best));
      } catch {}
    }
    loadout.rest();
    feed.round(S.score);
    setState("dead");
    S.phaseT = 1.6;
  });

  // ---------------------------------------------------------------- flow
  function start() {
    call(G.enemies, "clear");
    call(G.fx, "clear");
    call(G.combat, "reset");
    call(G.weapon, "reset");
    call(G.explosives, "reset");
    Object.assign(S, {
      wave: 0,
      score: 0,
      kills: 0,
      heads: 0,
      combo: 0,
      bestCombo: 0,
      comboT: 0,
      turn: 0,
      alertT: 0,
      first: true,
      mods: { damage: 1, rate: 1, reload: 1 },
      bonusHp: 0,
      over: false,
      record: false,
      lastSite: null,
    });
    P.maxHealth = LIGHT.hp;
    P.reset({ pos: post.pos.clone(), yaw: post.yaw });
    P.pitch = LIGHT.post.pitch;
    P.enabled = true;
    fitView();
    loadout.reset();
    loadout.give("rifle");
    loadout.wield("rifle", { quick: true });
    loadout.setMods(S.mods);
    G.weapon.setVisible(true);
    hud.hideOver();
    hud.hidePicks();
    hud.paused(false);
    hud.hint(t(input.touch ? "light.hint.touch" : "light.hint.mouse"));
    lightStall();
    call(G.audio, "setPaused", false);
    input.setGameplay(true);
    setState("playing");
    startWave(1);
    feed.ready();
  }
  let feedPaused = false;
  function pause(fromFeed = false) {
    if (game.state !== "playing") return;
    feedPaused = fromFeed;
    input.setGameplay(false);
    call(G.audio, "setPaused", true);
    setState("paused");
    if (!fromFeed) hud.paused(true, () => resume());
  }
  function resume(fromFeed = false) {
    if (game.state !== "paused") return;
    if (fromFeed && !feedPaused) return; // (paused by the player: stays paused)
    hud.paused(false);
    call(G.audio, "setPaused", false);
    call(G.audio, "resume");
    setState("playing");
    if (S.phase !== "pick") input.setGameplay(true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause(feed.framed);
  });

  function snapshot() {
    return {
      score: Math.round(S.score),
      best: Math.round(Math.max(S.best, S.score)),
      wave: S.wave,
      over: S.over,
      label: S.over
        ? t("dead.title")
        : S.phase === "pick"
          ? t("light.label.pick", { n: S.wave })
          : t("light.label", { n: S.wave, k: S.kills }),
    };
  }

  function hudFrame(dt) {
    hud.update(dt);
    const left = S.queue.length + G.enemies.aliveCount();
    hud.score(Math.round(S.score), Math.round(Math.max(S.best, S.score)));
    hud.wave(S.wave, S.phase === "wave" ? left : 0, S.total || 1);
    hud.combo(S.combo, comboMul(S.combo));
    hud.health(P.health / P.maxHealth);
    const W = G.weapon;
    const reloading = W.state === "reloading";
    hud.ammo(
      Number.isFinite(W.ammo) ? `${W.ammo} / ${W.magSize}` : "",
      reloading,
    );
    hud.arms(loadout.owned(), loadout.cur, (id) => loadout.wield(id));
    const a = input.aim;
    const show =
      game.state === "playing" &&
      S.phase !== "pick" &&
      a.seen &&
      (!a.touch || input.holding);
    let x = a.x;
    let y = a.y;
    // (snapped: the reticle shows where the shot will go)
    if (aim.target && toScreen(aim.point, scr)) {
      x = scr.x;
      y = scr.y;
    }
    hud.reticle(x, y, { show, firing: input.fire });
  }

  // (the frame loop updates the input before this)
  function update(dt) {
    feed.update(dt);
    if (game.state === "title") return false;
    if (game.state === "paused") {
      hudFrame(0);
      return false;
    }
    game.run.time += dt;
    if (game.state === "dead") {
      if (S.phaseT > 0 && (S.phaseT -= dt) <= 0)
        hud.over(
          {
            score: S.score,
            best: S.best,
            record: S.record,
            wave: S.wave,
            kills: S.kills,
            heads: S.heads,
            bestCombo: S.bestCombo,
          },
          () => start(),
        );
      hudFrame(dt);
      return true;
    }
    aimFrame();
    turnFrame(dt);
    loadout.refill(); // ammunition is not a worry here: it reloads by itself, for ever
    loadout.update();
    const W = G.weapon;
    if (W.ammo <= 0 && W.state !== "reloading") input.press("reload");
    if (S.comboT > 0 && (S.comboT -= dt) <= 0) S.combo = 0;
    if (S.armoryAt > 0 && (S.armoryAt -= dt) <= 0) loadout.load();
    waveFrame(dt);
    hudFrame(dt);
    return true;
  }

  // ready before the first frame: the frame loop starts on the state left here
  fitView();
  P.enabled = false;
  G.weapon.setVisible(false);
  input.setGameplay(false);
  return game;
}
