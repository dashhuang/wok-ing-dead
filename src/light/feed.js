// The light mode inside a game feed (XD Games, GAME-PROTOCOL.md v1): the feed opens the
// game's own address in an iframe and talks to it with postMessage. Messages from the feed
// carry __h: 1, ours carry __g: 1. Opened on its own (not in a frame) none of this runs.
//
// What is done: `ready` once a run can be played, `state` every half second while it is
// shown (score, best, wave as `round`, a line of status), `round` once when a run ends,
// `activity` when the player does something, `key` for the keys the feed pages with. From the
// feed: `safe` (the edges its own buttons cover; the HUD keeps clear of them), `mute`, `run`
// (false: put away, so the game pauses), `unlock` (resume the sound in a tap). There is no AI
// play: the feed lists the game with "ai": false and loads it only when someone taps to play.

export function createFeed(G, game) {
  const framed = (() => {
    try {
      return window.parent && window.parent !== window;
    } catch {
      return true;
    }
  })();
  const nil = { framed: false, ready() {}, round() {}, update() {} };
  if (!framed) return nil;

  const post = (msg) => {
    try {
      window.parent.postMessage({ __g: 1, ...msg }, "*");
    } catch {}
  };
  const root = document.documentElement.style;
  function safe(s) {
    if (!s) return;
    for (const k of ["top", "bottom", "right", "left"])
      root.setProperty("--lt-feed-" + k, Math.max(0, +s[k] || 0) + "px");
  }
  let muted = false;
  let volume = null;
  function mute(m) {
    muted = !!m;
    const A = G.audio;
    if (!A || !A.setVolume) return;
    // (the level the player saved in the full game's settings, read once)
    if (volume === null)
      try {
        volume = A.debug().volumes.volume;
      } catch {
        volume = 0.9;
      }
    A.setVolume(muted ? 0 : volume || 0.9);
  }
  const audioState = () => {
    const ctx = G.audio && G.audio.ctx;
    return ctx ? ctx.state : "none";
  };

  addEventListener("message", (e) => {
    const d = e.data;
    if (!d || d.__h !== 1 || e.source !== window.parent) return;
    switch (d.type) {
      case "init":
        safe(d.safe);
        if ("muted" in d) mute(d.muted);
        break;
      case "safe":
        safe(d.safe);
        break;
      case "mute":
        mute(d.muted);
        break;
      case "unlock":
        G.audio && G.audio.resume && G.audio.resume();
        break;
      case "run":
        if (d.on) game.resume(true);
        else game.pause(true);
        break;
    }
  });

  // the keys the feed pages and hands back with, while the focus is in here
  const PAGE = new Set([
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Escape",
  ]);
  addEventListener("keydown", (e) => {
    if (PAGE.has(e.key)) post({ type: "key", key: e.key });
  });
  let lastAct = 0;
  G.events.on("light:activity", () => {
    const t = performance.now();
    if (t - lastAct < 800) return;
    lastAct = t;
    post({ type: "activity" });
  });

  const snapshot = () => {
    const s = game.snapshot();
    return {
      score: s.score,
      best: s.best,
      round: s.wave,
      label: s.label,
      over: s.over,
      audio: audioState(),
    };
  };
  let isReady = false;
  let beat = 0;
  return {
    framed: true,
    ready() {
      if (isReady) return;
      isReady = true;
      post({ type: "ready", ...snapshot() });
    },
    round(score) {
      post({ type: "round", score: Math.max(0, Math.round(score)) });
    },
    update(dt) {
      if (!isReady) return;
      if ((beat -= dt) > 0) return;
      beat = 0.5;
      post({ type: "state", ...snapshot() });
    },
  };
}
