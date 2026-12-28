const apps = document.querySelector(".apps");
const gear = document.querySelector(".gear");
const template = document.getElementById("panel");
const scrim = document.querySelector(".scrim");
const panels = new Map(); // アプリごとのパネル(閉じている途中のものも含む)
let opened = null; // いま開いているアプリ
let z = 0;
let backPending = false; // history.back() の反映待ち

/* 動きは左上の設定で変えられる。初期値は下の DEFAULTS */
const Y_LEAD = 0.70; // 開くときの縦移動の速さ。小さいほど早い(1で横と同じ)
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

const coarse = matchMedia("(pointer: coarse)"); // スマホ・タブレット

// Firefoxはぼかしと大きさのアニメーションが重いので軽量化
const firefox = navigator.userAgent.includes("Firefox");
document.documentElement.classList.toggle("firefox", firefox);

// 設定(ブラウザに保存)
const DEFAULTS = { speed: 1, angle: 18, bounce: 4, parallel: true };
const prefs = { theme: "auto", layout: "tile", material: "full", motion: true, tilt: true, ...DEFAULTS };
try { Object.assign(prefs, JSON.parse(localStorage.getItem("prefs"))); } catch {}
// 軽い版かどうか。Firefoxは切り替えを出さず、これまで通り(スマホだけ軽い版)
const isLite = () => firefox ? coarse.matches : prefs.material === "lite";
const noTilt = () => reduceMotion.matches || !prefs.tilt;
const response = () => 0.8 / prefs.speed; // 大きいほどゆっくり(秒)
const damping = () => 1 - prefs.bounce * 0.055; // 小さいほど弾む
const hoverTilt = () => prefs.angle * 0.45; // カーソルを乗せたときの傾き(度)

// 最後のマウス(指)の位置。閉じるときの傾きに使う
let pointer = null;
for (const type of ["pointermove", "pointerdown"]) {
  addEventListener(type, (e) => {
    pointer = { x: e.clientX, y: e.clientY, mouse: e.pointerType === "mouse" };
  }, { capture: true, passive: true });
}

/* ===== バネ(速度を持つので、途中で向きを変えても滑らか) ===== */
const spring = (value, config) => ({ value, target: value, v: 0, ...config });

function step(s, dt) {
  const w = (2 * Math.PI) / s.response;
  s.v += (w * w * (s.target - s.value) - 2 * s.damping * w * s.v) * dt;
  s.value += s.v * dt;
}

const settled = (s) => Math.abs(s.target - s.value) < (s === bg ? 0.001 : s.eps) && Math.abs(s.v) < s.eps * 10;

const bg = spring(0, { response: response(), damping: 1, eps: 0.001 }); // 背景の奥行き
let frame = 0;
let last = 0;

function wake() {
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

function tick(now) {
  const dt = Math.min(Math.max(now - last, 0) / 1000, 1 / 30);
  last = now;
  panels.forEach((panel, app) => {
    if (app === opened) return;
    for (const [key, value] of Object.entries(visualRect(app))) panel.s[key].target = value;
    tiltClosing(panel, app);
  });
  const all = [bg, ...[...panels.values()].flatMap((panel) => Object.values(panel.s))];
  for (let i = 0; i < 4; i++) all.forEach((s) => step(s, dt / 4));
  if (reduceMotion.matches) all.forEach((s) => { s.value = s.target; s.v = 0; });

  let busy = !settled(bg);
  if (!busy) bg.value = bg.target;
  renderBackground();

  panels.forEach((panel, app) => {
    const springs = Object.values(panel.s);
    const done = !panel.dragging && springs.every(settled);
    if (done) springs.forEach((s) => { s.value = s.target; s.v = 0; });
    if (done && app !== opened) {
      // アイコンの位置に着地したら片付ける
      panel.el.remove();
      panels.delete(app);
      app.classList.remove("moving");
      return;
    }
    render(panel, done);
    if (!done) busy = true;
  });

  frame = busy ? requestAnimationFrame(tick) : 0;
}

const clamp = (n) => Math.min(Math.max(n, 0), 1);

function renderBackground() {
  const p = clamp(bg.value);
  apps.style.transform = p ? `scale(${1 - p * 0.08})` : "";
  // .apps に filter をかけるとタイルのぼかしが消えるので、幕の側でぼかす
  scrim.style.background = `rgba(0, 0, 0, ${p * 0.3})`;
  const haze = p && !isLite() && !firefox ? `blur(${p * 14}px) saturate(${1 + p * 0.3})` : "";
  scrim.style.backdropFilter = scrim.style.webkitBackdropFilter = haze;
}

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); }; // なめらかな切り替え

// 軽い版:大きさは変えず、transform と opacity だけで動かす(再レイアウトなし)
function renderLite({ el, s, w0, h0, radius }, resting) {
  const vw = document.documentElement.clientWidth;
  const vh = innerHeight;
  const sx = Math.max(s.w.value, 1) / vw;
  const sy = Math.max(s.h.value, 1) / vh;
  const p = clamp(s.p.value);
  const full = resting && el.classList.contains("open");

  Object.assign(el.style, {
    top: "0px",
    left: "0px",
    width: "100%",
    height: "100%",
    background: "var(--card)",
    // 拡大縮小でゆがまないように、角丸は倍率で割る
    borderRadius: full || !radius ? "0px" : `${radius * (1 - p) / sx}px / ${radius * (1 - p) / sy}px`,
    transform: full ? "none" : `translate(${s.cx.value - vw / 2}px, ${s.cy.value - vh / 2}px) perspective(1200px) rotateX(${s.rx.value}deg) rotateY(${s.ry.value}deg) scale(${sx}, ${sy})`,
  });

  // タイルと同じ大きさの絵を中央に置き、逆の倍率をかけてつぶれないようにする
  const k = mix(1, 1.6, p);
  const glyph = el.querySelector(".glyph");
  glyph.style.opacity = 1 - smooth(p / 0.85);
  Object.assign(glyph.style, {
    inset: "auto",
    left: `${(vw - w0) / 2}px`,
    top: `${(vh - h0) / 2}px`,
    width: `${w0}px`,
    height: `${h0}px`,
    transform: `scale(${k / sx}, ${k / sy})`,
  });

  el.querySelector(".content").style.opacity = smooth((p - 0.15) / 0.85);
  el.querySelector(".close").style.opacity = smooth((p - 0.5) / 0.5);
}

function render(panel, resting) {
  if (isLite() || firefox) return renderLite(panel, resting);
  const { el, s, tile } = panel;
  const vw = document.documentElement.clientWidth;
  const w = Math.max(s.w.value, 1);
  const h = Math.max(s.h.value, 1);
  const p = clamp(s.p.value);
  const full = resting && el.classList.contains("open");

  const solid = smooth(p / 0.12); // すぐ不透明にする
  // タイルも全画面も四角。動いている途中だけ角を丸める
  const t = clamp((h - tile) / (innerHeight - tile));
  const radius = Math.sin(Math.PI * t) * 40 + panel.radius * (1 - p); // アイコンの角丸も引き継ぐ

  Object.assign(el.style, {
    top: full ? "0px" : `${s.cy.value - h / 2}px`,
    left: full ? "0px" : `${s.cx.value - w / 2}px`,
    width: full ? "100%" : `${w}px`,
    height: full ? "100%" : `${h}px`,
    transform: full ? "none" : `perspective(1200px) rotateX(${s.rx.value}deg) rotateY(${s.ry.value}deg)`,
    borderRadius: full ? "0px" : `${radius}px`,
    background: `color-mix(in srgb, var(--card) ${clamp(p * 1.8) * 100}%, color-mix(in srgb, var(--color) ${60 + 40 * solid}%, transparent))`,
  });

  // タイルの白いふちも、少しずつ消す(戻るときは少しずつ出す)
  const glass = 1 - solid;
  el.style.backdropFilter = el.style.webkitBackdropFilter = full ? "none" : `blur(${20 * glass}px) saturate(${1 + 0.4 * glass})`;
  el.style.boxShadow = `0 ${20 * p}px ${50 * p}px rgba(0, 0, 0, ${0.25 * p}), inset 0 0 0 1px rgba(255, 255, 255, ${0.3 * glass})`;

  // 中身はウィンドウの幅に合わせて拡大縮小する
  const content = el.querySelector(".content");
  content.style.transform = full ? "" : `translateX(${(w - vw) / 2}px) scale(${w / vw})`;
  content.style.opacity = smooth((p - 0.1) / 0.7);

  // アイコンの絵は、ウィンドウと一緒に大きくなりながら消える
  const glyph = el.querySelector(".glyph");
  glyph.style.opacity = 1 - smooth(p / 0.7);
  glyph.style.transform = `scale(${mix(1, 1.6, p)})`;
  el.querySelector(".close").style.opacity = clamp((p - 0.7) / 0.3);
}

// タイルと同じ位置・大きさ
function iconRect(app) {
  const w = app.offsetWidth;
  const h = app.offsetHeight;
  if (app === gear) { // 左上に固定されているので、画面上の位置をそのまま使う
    const r = app.getBoundingClientRect();
    return { cx: r.left + w / 2, cy: r.top + h / 2, w, h, p: 0 };
  }
  return {
    cx: apps.offsetLeft + app.offsetLeft - scrollX + w / 2,
    cy: apps.offsetTop + app.offsetTop - scrollY + h / 2,
    w, h,
    p: 0,
  };
}

function visualRect(app) {
  const r = iconRect(app);
  if (app === gear) return r; // 背景と一緒には縮まない
  const k = 1 - clamp(bg.value) * 0.08;
  const ox = apps.offsetLeft + apps.offsetWidth / 2 - scrollX;
  const oy = apps.offsetTop + apps.offsetHeight / 2 - scrollY;
  return { cx: ox + (r.cx - ox) * k, cy: oy + (r.cy - oy) * k, w: r.w * k, h: r.h * k, p: 0 };
}

function screenRect() {
  const w = document.documentElement.clientWidth;
  const h = innerHeight;
  return { cx: w / 2, cy: h / 2, w, h, p: 1 };
}

// 閉じる途中はマウス側に傾き、着地に向けて正面に戻る
function tiltClosing({ s }, app) {
  let rx = 0;
  let ry = 0;
  if (pointer && !noTilt()) {
    const p = clamp(s.p.value); // 1(全画面)→0(タイル)
    const swing = Math.sin(Math.PI * p) * prefs.angle; // 中間で最大、両端で0
    rx = (0.5 - clamp(pointer.y / innerHeight)) * 2 * swing;
    ry = (clamp(pointer.x / innerWidth) - 0.5) * 2 * swing;

    // マウスがタイルの上にあれば、着地後のホバーの傾きへそのままつなぐ
    const rect = iconRect(app);
    const x = (pointer.x - rect.cx) / rect.w + 0.5;
    const y = (pointer.y - rect.cy) / rect.h + 0.5;
    if (pointer.mouse && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      const hrx = (0.5 - y) * 2 * hoverTilt();
      const hry = (x - 0.5) * 2 * hoverTilt();
      rx += hrx * (1 - p);
      ry += hry * (1 - p);
      app.style.setProperty("--mx", `${x * 100}%`);
      app.style.setProperty("--my", `${y * 100}%`);
      app.style.setProperty("--rx", `${hrx}deg`);
      app.style.setProperty("--ry", `${hry}deg`);
    } else {
      app.style.removeProperty("--rx");
      app.style.removeProperty("--ry");
    }
  }
  s.rx.target = rx;
  s.ry.target = ry;
}

// 大きさは弾ませず(歪み防止)、閉じるときの位置だけ弾ませる
function aim(panel, rect) {
  const closing = rect.p === 0;
  panel.s.cx.damping = panel.s.cy.damping = closing ? damping() : Math.min(1, damping() + 0.14);
  for (const s of [bg, ...Object.values(panel.s)]) s.response = response(); // 設定の速さを反映
  if (!closing) panel.s.cy.response *= Y_LEAD; // 開くときは縦だけ少し先に中央へ
  for (const key in rect) panel.s[key].target = rect[key];
  // 閉じるときは傾きのバネを速くして、短い移動中でもはっきり見せる
  for (const s of [panel.s.rx, panel.s.ry]) {
    s.response = closing ? response() * 0.5 : response() * 1.5;
    if (!closing) s.target = 0;
  }
  wake();
}

// 元のタイルの大きさと角丸
function tileSize(app) {
  const radius = parseFloat(getComputedStyle(app.querySelector(".face")).borderTopLeftRadius) || 0;
  return { tile: app.offsetHeight, w0: app.offsetWidth, h0: app.offsetHeight, radius };
}

// レイアウトやマテリアルを変えたら、出ているパネルを描き直す
function refreshPanels() {
  panels.forEach((panel, app) => {
    Object.assign(panel, tileSize(app));
    if (app !== gear) panel.el.dataset.layout = prefs.layout;
    // 前の描き方で付けたスタイルを消す
    const { el } = panel;
    const zIndex = el.style.zIndex;
    el.removeAttribute("style");
    el.style.setProperty("--color", app.style.getPropertyValue("--color"));
    el.style.zIndex = zIndex;
    for (const part of el.querySelectorAll(".glyph, .content, .close")) part.removeAttribute("style");
    render(panel, false);
  });
  wake();
}

function createPanel(app) {
  const el = template.content.firstElementChild.cloneNode(true);
  el.style.setProperty("--color", app.style.getPropertyValue("--color"));
  el.querySelector(".glyph").innerHTML = app.querySelector(".face").innerHTML;
  el.querySelector(".title").textContent = app.querySelector(".name").textContent;
  el.querySelector(".body").append(document.getElementById(app.dataset.id).content.cloneNode(true));
  const badge = document.createElement("div");
  badge.className = "badge";
  badge.innerHTML = app.querySelector(".icon").innerHTML;
  el.querySelector(".title").before(badge);
  el.querySelector(".close").addEventListener("click", goBack);
  el.dataset.id = app.dataset.id;
  if (app !== gear) el.dataset.layout = prefs.layout;
  syncControls(el);

  const s = {};
  for (const [key, value] of Object.entries(visualRect(app))) {
    s[key] = spring(value, { response: response(), damping: 1, eps: key === "p" ? 0.002 : 0.5 });
  }
  for (const key of ["rx", "ry"]) {
    s[key] = spring(0, { response: response() * 1.5, damping: 0.85, eps: 0.05 });
  }
  const panel = { el, s, ...tileSize(app), dragging: false };
  enableSwipe(panel);
  document.body.append(el);
  window.initTool?.(app.dataset.id, el.querySelector(".body")); // tools.js
  render(panel, false);
  return panel;
}

function openDetail(app, e) {
  if (opened) return;
  if (!prefs.parallel && panels.size) return; // 並列OFF:閉じ終わるまで待つ
  // 閉じている途中なら、そのパネルを今の位置と速度のまま開き直す
  const fresh = !panels.has(app);
  const panel = panels.get(app) ?? createPanel(app);
  panels.set(app, panel);
  opened = app;

  // 押した場所が沈んだ傾きから始めて、広がりながら正面に戻る
  if (fresh && e?.detail && !noTilt()) {
    const rect = iconRect(app);
    panel.s.rx.value = (0.5 - clamp((e.clientY - rect.cy) / rect.h + 0.5)) * 2 * prefs.angle;
    panel.s.ry.value = (clamp((e.clientX - rect.cx) / rect.w + 0.5) - 0.5) * 2 * prefs.angle;
    render(panel, false);
  }

  app.classList.add("moving");
  apps.inert = gear.inert = true;
  document.body.classList.add("opened");
  panel.el.style.zIndex = ++z; // 新しいものを手前に
  panel.el.classList.add("open");
  bg.target = 1;
  aim(panel, screenRect());
  if (!backPending) history.pushState({ detail: true }, "");
}

// 閉じる。パネルごとに別々のバネを持つので、並行して動ける
function closeDetail() {
  if (!opened) return;
  const app = opened;
  const panel = panels.get(app);
  opened = null;

  apps.inert = gear.inert = false;
  document.body.classList.remove("opened");
  panel.el.classList.remove("open");
  panel.dragging = false;
  bg.target = 0;
  aim(panel, visualRect(app));
}

// 閉じるボタン・Esc・スワイプ用(履歴も1つ戻す)
function goBack() {
  if (!opened) return;
  closeDetail();
  if (history.state?.detail && !backPending) {
    backPending = true;
    history.back();
  }
}

// 左から右へのスワイプ。指に吸い付き、離すと指の勢いを引き継ぐ
function enableSwipe(panel) {
  const { el, s } = panel;
  let start = null;
  let prev = null;
  let velocity = { x: 0, y: 0 };

  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !e.isPrimary || !el.classList.contains("open")) return;
    if (e.target.closest("input, textarea, .slider, .demo, .keys, .player, .piano")) return;
    start = prev = { x: e.clientX, y: e.clientY, time: e.timeStamp };
    velocity = { x: 0, y: 0 };
  });

  el.addEventListener("pointermove", (e) => {
    if (!start || !e.isPrimary) return;
    if (!el.classList.contains("open")) { start = null; return; }
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!panel.dragging) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (dx <= Math.abs(dy)) { start = null; return; } // 縦や左向きは無視
      panel.dragging = true;
    }
    const dt = Math.max(e.timeStamp - prev.time, 1) / 1000;
    velocity = { x: (e.clientX - prev.x) / dt, y: (e.clientY - prev.y) / dt };
    prev = { x: e.clientX, y: e.clientY, time: e.timeStamp };

    const full = screenRect();
    const progress = clamp(dx / full.w);
    const scale = 1 - progress * 0.3;
    const now = {
      cx: full.cx + Math.max(dx, 0) * 0.8,
      cy: full.cy + dy * 0.2,
      w: full.w * scale,
      h: full.h * scale,
      p: 1,
    };
    for (const key in now) Object.assign(s[key], { value: now[key], target: now[key], v: 0 });
    bg.target = 1 - progress * 0.5;
    wake();
  });

  const end = (e) => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start.x;
    start = null;
    if (!panel.dragging) return;
    panel.dragging = false;
    if (e.timeStamp - prev.time > 80) velocity = { x: 0, y: 0 }; // 止めてから離した
    s.cx.v = velocity.x * 0.8;
    s.cy.v = velocity.y * 0.2;
    if (e.type === "pointerup" && (dx > innerWidth * 0.25 || velocity.x > 500)) {
      goBack();
    } else {
      bg.target = 1;
      aim(panel, screenRect());
    }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

document.querySelectorAll(".app").forEach((app) => {
  app.addEventListener("click", (e) => openDetail(app, e));
});
addEventListener("keydown", (e) => {
  // Esc か Q で戻る(Ctrlなどと一緒のときは除く。codeなら日本語入力中も反応する)
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "KeyQ" && (opened?.dataset.id === "piano" || e.target.closest("input, textarea"))) return; // 文字入力中とピアノでは q を使う
  if (e.key === "Escape" || e.code === "KeyQ") goBack();
});
addEventListener("resize", () => {
  panels.forEach((panel, app) => aim(panel, app === opened ? screenRect() : visualRect(app)));
});
// ブラウザやAndroidの「戻る」でも閉じる
addEventListener("popstate", () => {
  if (!backPending) return closeDetail();
  backPending = false;
  if (opened) history.pushState({ detail: true }, "");
});

// カーソルのある側が奥に沈むように傾け、光もカーソルを追う

document.querySelectorAll(".app").forEach((app) => {
  app.addEventListener("pointermove", (e) => {
    // 傾いた後の見た目ではなく、元のタイルの位置を基準にする(ガタつき防止)
    const rect = iconRect(app);
    const x = clamp((e.clientX - rect.cx) / rect.w + 0.5);
    const y = clamp((e.clientY - rect.cy) / rect.h + 0.5);
    app.style.setProperty("--mx", `${x * 100}%`);
    app.style.setProperty("--my", `${y * 100}%`);
    if (noTilt()) return;
    app.style.setProperty("--rx", `${(0.5 - y) * 2 * hoverTilt()}deg`);
    app.style.setProperty("--ry", `${(x - 0.5) * 2 * hoverTilt()}deg`);
  });

  const reset = () => {
    app.style.removeProperty("--rx");
    app.style.removeProperty("--ry");
  };
  ["pointerleave", "pointercancel", "click"].forEach((type) => app.addEventListener(type, reset));
});

/* ===== 背景:流れる光の波。PCはゆっくり動き、スマホは1回だけ描く ===== */
const canvas = document.querySelector(".wallpaper");
const ctx = canvas.getContext("2d");
let width, height;

// base:高さ(画面比) amp:うねり spread:帯の太さ
const WAVES = [
  { color: "60, 140, 255", base: 0.62, amp: 0.13, spread: 0.16, phase: 0, speed: 0.16 },
  { color: "150, 80, 255", base: 0.68, amp: 0.10, spread: 0.13, phase: 2.1, speed: -0.12 },
  { color: "40, 220, 210", base: 0.57, amp: 0.08, spread: 0.08, phase: 4.2, speed: 0.1 },
];
const LINES = 36;

function drawWallpaper(time) {
  ctx.globalCompositeOperation = "source-over";
  const sky = ctx.createLinearGradient(0, 0, width * 0.4, height);
  const dark = isDark();
  const colors = dark ? ["#050818", "#161650", "#04121f"] : ["#dbe8ff", "#efe9ff", "#d7f3f4"];
  colors.forEach((color, i) => sky.addColorStop(i / 2, color));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // 線を何本も重ねて、光のリボンにする
  ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
  ctx.lineWidth = 1.2;
  for (const w of WAVES) {
    const t = time * w.speed + w.phase;
    for (let i = 0; i < LINES; i++) {
      const k = i / (LINES - 1);
      ctx.strokeStyle = `rgba(${w.color}, ${0.03 + 0.2 * Math.sin(Math.PI * k) ** 3})`;
      ctx.beginPath();
      for (let n = 0; n <= 80; n++) {
        const u = n / 80;
        const y = w.base - u * 0.18
          + Math.sin(u * 4.2 + t + k * 0.9) * w.amp
          + (k - 0.5) * w.spread * Math.sin(u * 3 - t * 0.7 + 1);
        ctx.lineTo(u * width, y * height);
      }
      ctx.stroke();
    }
  }
}

function sizeWallpaper() {
  width = innerWidth;
  height = Math.max(innerHeight, coarse.matches ? screen.height : 0);
  const ratio = firefox ? 1 : Math.min(devicePixelRatio, 2);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawWallpaper(performance.now() / 1000);
}

// 約30fps。パネルを開いている間と軽い版では止める
let drawn = 0;
function flow(now) {
  if (prefs.motion && !isLite() && !reduceMotion.matches && !opened && now - drawn > (firefox ? 64 : 32)) {
    drawn = now;
    drawWallpaper(now / 1000);
  }
  requestAnimationFrame(flow);
}

addEventListener("resize", () => {
  if (coarse.matches && innerWidth === width) return;
  sizeWallpaper();
});

/* ===== 設定 ===== */
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function isDark() {
  return prefs.theme === "dark" || (prefs.theme === "auto" && systemDark.matches);
}

// 設定パネル内のボタンを、今の設定に合わせる
function syncControls(root) {
  root.querySelectorAll("[data-theme-choice]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.themeChoice === prefs.theme));
  root.querySelectorAll("[data-set]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.value === prefs[b.dataset.set]));
  root.querySelectorAll("[data-pref]").forEach((input) => {
    if (input.type === "range") input.value = prefs[input.dataset.pref];
    else input.checked = prefs[input.dataset.pref];
  });
  root.querySelectorAll("[data-out]").forEach((out) => {
    const key = out.dataset.out;
    out.textContent = prefs[key] + ({ speed: "倍", angle: "度" }[key] ?? "");
  });
}

function applyPrefs() {
  document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  document.documentElement.dataset.layout = prefs.layout;
  document.documentElement.classList.toggle("lite", isLite());
  syncControls(document);
  if (width) drawWallpaper(performance.now() / 1000);
  try { localStorage.setItem("prefs", JSON.stringify(prefs)); } catch {}
}

// パネルは開くたびに作るので、document でまとめて受け取る
document.addEventListener("input", (e) => {
  const { pref } = e.target.dataset;
  if (!pref) return;
  prefs[pref] = e.target.type === "range" ? Number(e.target.value) : e.target.checked;
  applyPrefs();
});

// アニメーション体験:本体と同じバネで四角を動かす
function playDemo(demo) {
  const box = demo.firstElementChild;
  demo.go = !demo.go;
  demo.s ??= { x: spring(0, { eps: 0.002 }), r: spring(0, { eps: 0.05 }) };
  const { x, r } = demo.s;
  Object.assign(x, { target: demo.go ? 1 : 0, response: response(), damping: damping() });
  Object.assign(r, { response: response() * 1.5, damping: 0.85 });
  if (!noTilt()) r.value = (demo.go ? 1 : -1) * prefs.angle * 2;
  if (demo.frame) return;
  let before = performance.now();
  const move = (now) => {
    const dt = Math.min(Math.max(now - before, 0) / 1000, 1 / 30);
    before = now;
    for (let i = 0; i < 4; i++) { step(x, dt / 4); step(r, dt / 4); }
    const done = reduceMotion.matches || (settled(x) && settled(r));
    if (done) { x.value = x.target; r.value = 0; x.v = r.v = 0; }
    const room = demo.clientWidth - box.offsetWidth - 24;
    box.style.transform = `translateX(${x.value * room}px) perspective(400px) rotateY(${r.value}deg)`;
    demo.frame = done ? 0 : requestAnimationFrame(move);
  };
  demo.frame = requestAnimationFrame(move);
}
document.addEventListener("click", (e) => {
  const demo = e.target.closest(".demo");
  if (demo) playDemo(demo);
  if (e.target.closest(".reset")) {
    Object.assign(prefs, DEFAULTS);
    applyPrefs();
  }
});

// テーマは、押した場所から丸く広がって切り替わる(対応ブラウザのみ)
let themeChanging = null;
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-theme-choice]");
  if (!button) return;
  const change = () => { prefs.theme = button.dataset.themeChoice; applyPrefs(); };
  if (!document.startViewTransition || reduceMotion.matches || isLite()) return change();
  const r = button.getBoundingClientRect();
  const x = e.clientX || r.left + r.width / 2;
  const y = e.clientY || r.top + r.height / 2;
  themeChanging?.skipTransition();
  themeChanging = document.startViewTransition(change);
  themeChanging.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(150vmax at ${x}px ${y}px)`] },
      { duration: 600, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
  }).catch(() => {});
});
// レイアウトとマテリアルの切り替え
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-set]");
  if (!button) return;
  prefs[button.dataset.set] = button.dataset.value;
  applyPrefs();
  refreshPanels();
});
systemDark.addEventListener("change", applyPrefs);

applyPrefs();
sizeWallpaper();
requestAnimationFrame(flow);
/* ===== ホームのスクロールバー ===== */
const homebar = document.querySelector(".homebar");
const root = document.documentElement;

function updateHomebar() {
  const view = root.clientHeight;
  const max = root.scrollHeight - view;
  homebar.hidden = max <= 1; // スクロールできないときは出さない
  if (homebar.hidden) return;
  const size = Math.max(view * view / root.scrollHeight, 48);
  homebar.style.height = `${size}px`;
  homebar.style.translate = `0 ${clamp(scrollY / max) * (view - size)}px`;
}

let grab = null; // つまんだときの位置
homebar.addEventListener("pointerdown", (e) => {
  grab = { y: e.clientY, scroll: scrollY };
  homebar.setPointerCapture(e.pointerId);
  e.preventDefault();
});
homebar.addEventListener("pointermove", (e) => {
  if (!grab) return;
  const view = root.clientHeight;
  const ratio = (root.scrollHeight - view) / (view - homebar.offsetHeight);
  scrollTo(0, grab.scroll + (e.clientY - grab.y) * ratio);
});
for (const type of ["pointerup", "pointercancel"]) homebar.addEventListener(type, () => { grab = null; });

addEventListener("scroll", updateHomebar, { passive: true });
addEventListener("resize", updateHomebar);
new ResizeObserver(updateHomebar).observe(document.body);
updateHomebar();
/* ===== イースターエッグ:情報のアイコンを連打 ===== */
const TAPS = 5;        // 何回連打で出すか
const TAP_GAP = 600;   // この時間(ミリ秒)より空いたら数え直し
const RANDOM_FROM = 7; // 何回目の表示からランダムにするか
const ANNOYED = ["しつこいな、いい加減にせえよ。", "何回やるん？", "疲れる", "いい加減にせぇよまじで！"];
let taps = 0;
let tappedAt = 0;
let shown = 0; // ページを読み込み直すと0に戻る
let lastLine = "";
let toastTimer = 0;
const toast = document.createElement("div");
toast.className = "toast";
toast.setAttribute("role", "status");
toast.innerHTML = '<img src="image.png" alt=""><span></span>';
document.body.append(toast);

function showToast(text) {
  toast.lastElementChild.textContent = text;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
}

document.addEventListener("click", (e) => {
  const avatar = e.target.closest("img.avatar");
  if (!avatar) return;
  taps = e.timeStamp - tappedAt > TAP_GAP ? 1 : taps + 1;
  tappedAt = e.timeStamp;
  if (!reduceMotion.matches) avatar.animate({ scale: [0.85, 1] }, { duration: 150 });
  if (taps < TAPS) return;
  taps = 0;
  shown++;
  let text = "ビルド番号感覚で連打すな笑";
  if (shown >= RANDOM_FROM) {
    const choices = ANNOYED.filter((line) => line !== lastLine); // 同じのは続けて出さない
    text = lastLine = choices[Math.floor(Math.random() * choices.length)];
  }
  if (!reduceMotion.matches) avatar.animate(
    { rotate: ["0deg", "-20deg", "380deg", "360deg"], scale: [1, 1.3, 1.15, 1] },
    { duration: 700, easing: "ease-in-out" });
  showToast(text);
});

/* ===== 起動アニメーション:文字が出て、中央からタイルが広がる ===== */
const BOOT_HOLD = 1400;   // 文字を見せる時間(ミリ秒)
const BOOT_SPREAD = 900;  // タイルが広がる時間(ミリ秒)

function playBoot() {
  const boot = document.querySelector(".boot");
  if (!boot) return;
  if (reduceMotion.matches) return boot.remove(); // 動きを減らす設定なら出さない

  const [name, sub] = boot.children;
  name.animate({ opacity: [0, 1], scale: [0.94, 1] }, { duration: 700, delay: 150, easing: "ease-out", fill: "forwards" });
  sub.animate({ opacity: [0, 0.6] }, { duration: 700, delay: 300, fill: "forwards" });

  let started = false;
  const spread = () => {
    if (started) return;
    started = true;
    const ease = "cubic-bezier(0.2, 0.85, 0.15, 1)";
    const cx = document.documentElement.clientWidth / 2;
    const cy = innerHeight / 2;

    // 中央に近いタイルから順に、元の位置へ飛び出す
    // (透明度はタイルにかけない。磨りガラスが一瞬消えてしまうため)
    const tiles = [...apps.querySelectorAll(".app"), gear].map((app) => {
      const r = app.getBoundingClientRect();
      const x = cx - (r.left + r.width / 2);
      const y = cy - (r.top + r.height / 2);
      return { app, x, y, d: Math.hypot(x, y) };
    }).sort((a, b) => a.d - b.d);
    const moves = tiles.map(({ app, x, y }, i) => app.animate(
      { translate: [`${x}px ${y}px`, "0px 0px"], scale: [0.2, 1] },
      { duration: BOOT_SPREAD, delay: i * 50, easing: ease, fill: "backwards" }));

    apps.querySelector(".start").animate({ opacity: [0, 1], translate: ["0 24px", "0 0"] },
      { duration: BOOT_SPREAD, delay: 150, easing: ease, fill: "backwards" });
    name.animate({ opacity: 0, scale: 1.15 }, { duration: 300, fill: "forwards" });
    boot.animate({ opacity: [1, 0] }, { duration: 500, delay: 100, easing: "ease-in-out", fill: "forwards" });

    Promise.allSettled(moves.map((m) => m.finished)).then(() => boot.remove());
  };

  setTimeout(spread, BOOT_HOLD);
  boot.addEventListener("click", spread); // タップで飛ばせる
}
playBoot();