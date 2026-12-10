// The light mode's screen: score, wave, the run of kills, health, the reticle under the
// finger, points rising off the dead, the picks between waves and the bill at the end.
// DOM only; index.js tells it what to show. Words come from the language packs (light.*).
import * as L10N from "../i18n/index.js";

const t = (k, v) => L10N.t(k, v);
const num = (n) => L10N.fmtNum(Math.round(n));
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

export function createLightHud(G) {
  const root = document.createElement("div");
  root.className = "lt";
  root.innerHTML = `
    <div class="lt-hurt" data-k="hurt"></div>
    <div class="lt-floats" data-k="floats"></div>
    <div class="lt-reticle" data-k="reticle"><i class="lt-ring"></i><i class="lt-dot"></i><i class="lt-x"></i></div>
    <div class="lt-top">
      <div class="lt-score"><b data-k="score">0</b><small data-k="best"></small></div>
      <div class="lt-wave"><span data-k="wave"></span><i class="lt-bar"><i data-k="left"></i></i></div>
    </div>
    <div class="lt-combo" data-k="combo"><b></b><small></small></div>
    <div class="lt-banner" data-k="banner"></div>
    <div class="lt-hint" data-k="hint"></div>
    <div class="lt-bottom">
      <div class="lt-arms" data-k="arms" data-light-ui></div>
      <div class="lt-hp"><i data-k="hp"></i></div>
      <div class="lt-ammo" data-k="ammo"></div>
    </div>
    <div class="lt-sheet lt-pick" data-k="pick" hidden></div>
    <div class="lt-sheet lt-over" data-k="over" hidden></div>
    <div class="lt-sheet lt-pause" data-k="pause" hidden></div>`;
  (document.getElementById("ui") || document.body).appendChild(root);
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  const el = {};
  for (const k of [
    "hurt",
    "floats",
    "reticle",
    "score",
    "best",
    "wave",
    "left",
    "combo",
    "banner",
    "hint",
    "arms",
    "hp",
    "ammo",
    "pick",
    "over",
    "pause",
  ])
    el[k] = $(k);

  let shown = { score: -1, best: -1, wave: "", left: -1, hp: -1, ammo: "" };
  let bannerT = 0;
  let comboK = 0;
  const restart = (node, cls) => {
    node.classList.remove(cls);
    void node.offsetWidth; // (so the animation runs again)
    node.classList.add(cls);
  };

  const hud = {
    root,
    score(score, best) {
      if (score !== shown.score) {
        el.score.textContent = num(score);
        if (score > shown.score && shown.score >= 0) restart(el.score, "bump");
        shown.score = score;
      }
      if (best !== shown.best) {
        el.best.textContent = t("light.best", { n: num(best) });
        shown.best = best;
      }
    },
    wave(n, left, total) {
      const w = t("light.wave", { n });
      if (w !== shown.wave) el.wave.textContent = shown.wave = w;
      const k = total > 0 ? left / total : 0;
      if (Math.abs(k - shown.left) > 0.001) {
        el.left.style.transform = `scaleX(${k.toFixed(3)})`;
        shown.left = k;
      }
    },
    combo(n, mul) {
      if (n < 2) {
        if (comboK) el.combo.classList.remove("on");
        comboK = 0;
        return;
      }
      if (n === comboK) return;
      comboK = n;
      el.combo.querySelector("b").textContent = t("light.combo", { n });
      el.combo.querySelector("small").textContent =
        mul > 1 ? "×" + mul.toFixed(1).replace(/\.0$/, "") : "";
      el.combo.classList.add("on");
      el.combo.classList.toggle("hot", mul >= 2);
      restart(el.combo, "pop");
    },
    banner(text, seconds = 1.6, kind = "") {
      el.banner.textContent = text;
      el.banner.className = "lt-banner on " + kind;
      restart(el.banner, "on");
      bannerT = seconds;
    },
    hint(text) {
      el.hint.textContent = text || "";
      el.hint.classList.toggle("on", !!text);
    },
    /** Points rising off a kill at screen position x, y (CSS pixels). */
    float(x, y, text, kind = "") {
      const f = el.floats;
      while (f.childElementCount > 10) f.firstChild.remove();
      const d = document.createElement("div");
      d.className = "lt-float " + kind;
      d.textContent = text;
      d.style.left = x.toFixed(0) + "px";
      d.style.top = y.toFixed(0) + "px";
      f.appendChild(d);
      setTimeout(() => d.remove(), 1100);
    },
    reticle(x, y, { show = true, firing = false } = {}) {
      const r = el.reticle;
      r.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      r.classList.toggle("on", show);
      r.classList.toggle("firing", firing);
    },
    /** A hit under the reticle: "body" | "head" | "kill". */
    hit(kind) {
      el.reticle.classList.remove("hit-body", "hit-head", "hit-kill");
      restart(el.reticle, "hit-" + kind);
    },
    hurt() {
      restart(el.hurt, "on");
    },
    health(k) {
      k = Math.max(0, Math.min(1, k));
      if (Math.abs(k - shown.hp) < 0.002) return;
      shown.hp = k;
      el.hp.style.transform = `scaleX(${k.toFixed(3)})`;
      el.hp.parentNode.classList.toggle("low", k < 0.35);
    },
    ammo(text, reloading) {
      const s = text + (reloading ? "r" : "");
      if (s === shown.ammo) return;
      shown.ammo = s;
      el.ammo.textContent = text;
      el.ammo.classList.toggle("reloading", !!reloading);
    },
    /** The weapons carried, as chips to switch with; cur is the one in hand. */
    arms(list, cur, onPick) {
      const key = list.join(",") + "|" + cur;
      if (el.arms.dataset.key === key) return;
      el.arms.dataset.key = key;
      el.arms.innerHTML =
        list.length < 2
          ? ""
          : list
              .map(
                (id) =>
                  `<button type="button" class="lt-arm${id === cur ? " on" : ""}" data-id="${esc(id)}">${esc(t("weapon." + id + ".s"))}</button>`,
              )
              .join("");
      for (const b of el.arms.querySelectorAll("button"))
        b.onclick = () => onPick(b.dataset.id);
    },
    /** The three picks after a wave. Each: { kind, id?, glyph, name, desc }. */
    picks(n, list, onChoose) {
      const p = el.pick;
      p.innerHTML = `
        <div class="lt-card-head"><b>${esc(t("light.pick.title"))}</b><small>${esc(t("light.pick.sub", { n }))}</small></div>
        <div class="lt-cards">${list
          .map(
            (c, i) => `
          <button type="button" class="lt-card ${c.kind === "weapon" ? "weapon" : ""}" data-i="${i}">
            <i class="lt-glyph">${esc(c.glyph)}</i>
            <b>${esc(c.name)}</b>
            <small>${esc(c.desc)}</small>
          </button>`,
          )
          .join("")}</div>`;
      p.hidden = false;
      restart(p, "in");
      for (const b of p.querySelectorAll(".lt-card"))
        b.onclick = () => {
          p.hidden = true;
          onChoose(list[+b.dataset.i]);
        };
    },
    hidePicks() {
      el.pick.hidden = true;
    },
    over(s, onRetry) {
      const o = el.over;
      o.innerHTML = `
        <div class="lt-bill">
          <small class="lt-kicker">${esc(t("dead.kicker"))}</small>
          <b class="lt-title">${esc(t("dead.title"))}</b>
          <div class="lt-total"><small>${esc(t("dead.score"))}</small><b>${num(s.score)}</b>${s.record ? `<i>${esc(t("dead.record"))}</i>` : ""}</div>
          <dl>
            <dt>${esc(t("dead.best"))}</dt><dd>${num(s.best)}</dd>
            <dt>${esc(t("light.reached"))}</dt><dd>${esc(t("light.wave", { n: s.wave }))}</dd>
            <dt>${esc(t("dead.kills"))}</dt><dd>${num(s.kills)}</dd>
            <dt>${esc(t("light.heads"))}</dt><dd>${num(s.heads)}</dd>
            <dt>${esc(t("light.bestCombo"))}</dt><dd>${num(s.bestCombo)}</dd>
          </dl>
          <button type="button" class="lt-go">${esc(t("act.retry"))}</button>
        </div>`;
      o.hidden = false;
      restart(o, "in");
      o.querySelector(".lt-go").onclick = onRetry;
    },
    hideOver() {
      el.over.hidden = true;
    },
    paused(show, onResume) {
      const p = el.pause;
      if (!show) {
        p.hidden = true;
        return;
      }
      p.innerHTML = `<button type="button" class="lt-go">${esc(t("light.resume"))}</button>`;
      p.hidden = false;
      p.querySelector(".lt-go").onclick = onResume;
    },
    update(dt) {
      if (bannerT > 0 && (bannerT -= dt) <= 0) el.banner.classList.remove("on");
    },
  };
  return hud;
}
