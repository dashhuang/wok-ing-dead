// The light mode's input: a pointer and nothing else. No pointer lock, no keys to walk with.
//
// It stands in for the game's own input (game.js gE) with the same face, so the player, the
// game's two guns and the armoury read it as they read that one: move and look stay zero, fire
// is the pointer being down. What is new is `aim`: where on the screen (CSS pixels) the shot
// should go. index.js turns that into the direction the weapons fire along.
//
// Mouse: the reticle follows the cursor, the left button fires. Touch: the reticle jumps to
// the finger, fires while it is down and follows it when it drags. A quick tap still fires (the
// trigger is held at least `TAP` seconds, and for two frames however long those take).

const TAP = 0.12;

export function createLightInput(G) {
  const coarse =
    (typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches) ||
    navigator.maxTouchPoints > 0;
  const keys = new Set();
  const pressed = new Set();
  let finger = null; // pointerId of the pointer that is firing
  let holdUntil = 0;
  let tapFrames = 0; // (a tap fires on at least this many frames, however slow they come)
  let on = false;
  const now = () => performance.now() / 1000;

  const input = {
    move: { x: 0, y: 0 },
    look: { dx: 0, dy: 0 },
    fire: false,
    ads: false,
    sprint: false,
    crouch: false,
    locked: false,
    touch: coarse,
    gamepad: false,
    sensitivity: 1,
    invertY: false,
    mode: "light",
    device: coarse ? "touch" : "kbm",
    assist: 1,
    padName: "",
    // where the shot goes, CSS pixels; seen: a pointer has been over the page at all
    aim: {
      x: innerWidth / 2,
      y: innerHeight * 0.55,
      seen: false,
      touch: coarse,
    },
    /** True while the pointer is down (or a tap's minimum hold has not run out). */
    get holding() {
      return (
        finger !== null ||
        keys.has("fire") ||
        tapFrames > 0 ||
        now() < holdUntil
      );
    },
    down: (k) => on && keys.has(k),
    pressed: (k) => on && pressed.has(k),
    /** Press a key for this frame (the game uses it to reload an empty weapon). */
    press(k) {
      pressed.add(k);
    },
    uiPressed: () => false,
    rumble() {},
    requestLock() {},
    exitLock() {},
    setGameplay(v) {
      on = !!v;
      if (!on) {
        finger = null;
        holdUntil = 0;
        tapFrames = 0;
        input.fire = false;
      }
    },
    tapInteract() {},
    setPrompt() {},
    setSecondary() {},
    onModeChange() {},
    describeMode: () => "",
    update() {
      input.fire = on && input.holding;
    },
    endFrame() {
      if (tapFrames > 0) tapFrames--;
      pressed.clear();
      input.look.dx = input.look.dy = 0;
    },
  };

  const ui = (e) =>
    e.target &&
    e.target.closest &&
    e.target.closest("button, a, input, [data-light-ui]");
  const place = (e) => {
    input.aim.x = e.clientX;
    input.aim.y = e.clientY;
    input.aim.seen = true;
    input.aim.touch = e.pointerType !== "mouse";
    if (input.aim.touch !== input.touch) {
      input.touch = input.aim.touch;
      input.device = input.touch ? "touch" : "kbm";
    }
  };
  addEventListener(
    "pointerdown",
    (e) => {
      G.events.emit("light:activity", {});
      if (ui(e)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      place(e);
      finger = e.pointerId;
      holdUntil = now() + TAP;
      tapFrames = 2;
      G.events.emit("light:press", { x: e.clientX, y: e.clientY });
      try {
        e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId);
      } catch {}
    },
    { passive: true },
  );
  addEventListener(
    "pointermove",
    (e) => {
      // a mouse aims without a button down; a finger only while it is on the glass
      if (e.pointerType === "mouse" ? !ui(e) : e.pointerId === finger) place(e);
    },
    { passive: true },
  );
  const lift = (e) => {
    if (e.pointerId === finger) finger = null;
  };
  addEventListener("pointerup", lift, { passive: true });
  addEventListener("pointercancel", lift, { passive: true });
  addEventListener("blur", () => {
    finger = null;
    keys.clear();
  });
  const KEYS = { KeyR: "reload", Space: "fire" };
  addEventListener("keydown", (e) => {
    const k = KEYS[e.code];
    if (!k || e.repeat) return;
    G.events.emit("light:activity", {});
    keys.add(k);
    pressed.add(k);
    if (k === "fire") {
      holdUntil = now() + TAP;
      e.preventDefault();
    }
  });
  addEventListener("keyup", (e) => {
    const k = KEYS[e.code];
    if (k) keys.delete(k);
  });
  return input;
}
