/* ===== ツール:計算機 / 打つと弾むテキスト / 音楽・MIDIプレイヤー =====
   パネルは閉じると消えるので、中身(式・文章・曲)はここに残しておく */

/* ---------- 計算機 ---------- */
// eval は使わず、自分で式を読む。 + - * / % ( ) と小数に対応
function calculate(text) {
  const tokens = text.match(/\d+\.?\d*(e[+-]?\d+)?|\.\d+|\S/g) ?? [];
  let i = 0;
  const factor = () => {
    const t = tokens[i++];
    if (t === "-") return -factor();
    if (t === "+") return factor();
    let value;
    if (t === "(") {
      value = expression();
      if (tokens[i] === ")") i++; // 閉じ忘れは許す
    } else {
      value = Number(t);
      if (Number.isNaN(value)) throw new Error("syntax");
    }
    while (tokens[i] === "%") { i++; value /= 100; }
    return value;
  };
  const term = () => {
    let value = factor();
    while (tokens[i] === "*" || tokens[i] === "/" || tokens[i] === "(") {
      const op = tokens[i] === "(" ? "*" : tokens[i++]; // 2(3+1) はかけ算
      value = op === "*" ? value * factor() : value / factor();
    }
    return value;
  };
  const expression = () => {
    let value = term();
    while (tokens[i] === "+" || tokens[i] === "-") {
      value = tokens[i++] === "+" ? value + term() : value - term();
    }
    return value;
  };
  const value = expression();
  if (i < tokens.length) throw new Error("syntax");
  if (!Number.isFinite(value)) throw new Error("zero");
  return Number(value.toPrecision(12)); // 0.1+0.2 の誤差を丸める
}

const calc = { text: "", result: "", done: false };
const SHOW = { "*": "×", "/": "÷", "-": "−" };
const pretty = (s) => s.replace(/(?<!e)[*/-]/g, (c) => SHOW[c]);

function showCalc(root, pop) {
  root.querySelector(".calc-text").textContent = pretty(calc.text) || "0";
  const out = root.querySelector(".calc-result");
  out.textContent = calc.result;
  if (pop && !reduceMotion.matches) out.animate(
    { scale: [0.6, 1], translate: ["0 12px", "0 0"], opacity: [0, 1] },
    { duration: 350, easing: "cubic-bezier(0.3, 1.6, 0.5, 1)" });
}

function pressCalc(root, key) {
  let pop = false;
  if (key === "C") Object.assign(calc, { text: "", result: "", done: false });
  else if (key === "back") Object.assign(calc, { text: calc.text.slice(0, -1), result: "", done: false });
  else if (key === "=") {
    if (!calc.text) return;
    try { calc.result = String(calculate(calc.text)); calc.done = true; }
    catch (e) { calc.result = e.message === "zero" ? "計算できません" : "式を確認してね"; }
    pop = true;
  } else {
    // 答えが出た後は、数字なら新しい式、記号なら答えの続き
    if (calc.done) calc.text = /[0-9.(]/.test(key) ? "" : calc.result;
    calc.done = false;
    calc.result = "";
    calc.text += key;
  }
  showCalc(root, pop);
}

addEventListener("keydown", (e) => {
  if (opened?.dataset.id !== "calc" || e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key === "Enter" ? "=" : e.key === "Backspace" ? "back" : e.key === "Delete" ? "C" : e.key;
  if (!/^([0-9.+\-*/%()=C]|back)$/.test(key)) return;
  e.preventDefault();
  pressCalc(panels.get(opened).el, key);
});

/* ---------- 打つと弾むテキスト ---------- */
let typed = "";
try { typed = localStorage.getItem("typed") ?? ""; } catch {}

const segmenter = window.Intl?.Segmenter ? new Intl.Segmenter("ja") : null;
const letters = (s) => segmenter ? [...segmenter.segment(s)].map((x) => x.segment) : Array.from(s);

function setupTyping(root) {
  const input = root.querySelector("textarea");
  const view = root.querySelector(".type-view");
  const count = root.querySelector(".type-count");
  let shown = [];

  const makeNode = (ch) => {
    if (/\s/.test(ch)) return document.createTextNode(ch);
    const span = document.createElement("span");
    span.textContent = ch;
    return span;
  };
  view.append(document.createTextNode("\u200b")); // 最後の改行の高さを確保

  // 変わった文字だけを入れ替えて、動かす
  const update = (animate) => {
    const next = letters(input.value);
    let head = 0;
    while (head < shown.length && head < next.length && shown[head] === next[head]) head++;
    let tail = 0;
    while (tail < shown.length - head && tail < next.length - head
      && shown[shown.length - 1 - tail] === next[next.length - 1 - tail]) tail++;

    const old = [...view.childNodes].slice(head, shown.length - tail);
    const after = view.childNodes[shown.length - tail];
    // 消えた文字は、下に落ちる(位置は消す前に測る)
    const ghosts = animate && !reduceMotion.matches
      ? old.filter((n) => n.nodeType === 1).slice(0, 30).map((n) => ({ text: n.textContent, x: n.offsetLeft, y: n.offsetTop }))
      : [];
    old.forEach((n) => n.remove());

    next.slice(head, next.length - tail).forEach((ch, i) => {
      const node = makeNode(ch);
      view.insertBefore(node, after);
      if (animate && node.nodeType === 1 && !reduceMotion.matches) node.animate(
        [{ opacity: 0, translate: "0 0.8em", scale: 0.3, rotate: `${Math.random() * 50 - 25}deg` },
         { opacity: 1, translate: "0 0", scale: 1, rotate: "0deg" }],
        { duration: 450, delay: Math.min(i * 20, 600), easing: "cubic-bezier(0.3, 1.8, 0.5, 1)", fill: "backwards" });
    });

    for (const { text, x, y } of ghosts) {
      const ghost = document.createElement("i");
      ghost.textContent = text;
      Object.assign(ghost.style, { left: `${x}px`, top: `${y}px` });
      view.parentElement.append(ghost);
      ghost.animate({ opacity: [1, 0], translate: ["0 0", `${Math.random() * 30 - 15}px 40px`], rotate: ["0deg", `${Math.random() * 90 - 45}deg`] },
        { duration: 450, easing: "ease-in" }).finished.finally(() => ghost.remove());
    }

    shown = next;
    count.textContent = `${next.length}文字`;
    typed = input.value;
    try { localStorage.setItem("typed", typed); } catch {}
  };

  input.value = typed;
  update(false);
  input.addEventListener("input", () => update(true));
  root.querySelector("[data-clear]").addEventListener("click", () => { input.value = ""; update(true); });
  root.querySelector("[data-copy]").addEventListener("click", async (e) => {
    const button = e.currentTarget;
    try { await navigator.clipboard.writeText(input.value); button.textContent = "コピーした！"; }
    catch { button.textContent = "コピーできません"; }
    setTimeout(() => { button.textContent = "コピー"; }, 1500);
  });
}

/* ---------- MIDIファイルの読み込み ---------- */
function parseMidi(buffer) {
  const d = new Uint8Array(buffer);
  let p = 0;
  const read = (n) => { let v = 0; while (n--) v = v * 256 + d[p++]; return v; };
  const readVar = () => { let v = 0, b; do { b = d[p++]; v = v * 128 + (b & 127); } while (b & 128); return v; };
  const tag = () => String.fromCharCode(...d.slice(p, (p += 4)));

  if (tag() !== "MThd") throw new Error("not midi");
  const headerLength = read(4);
  read(2); // 形式
  const trackCount = read(2);
  const division = read(2);
  p = 8 + headerLength;

  const events = [];
  const tempos = [{ tick: 0, tempo: 500000 }];
  for (let t = 0; t < trackCount && p + 8 <= d.length; ) {
    const name = tag();
    const length = read(4);
    const end = Math.min(p + length, d.length);
    if (name !== "MTrk") { p = end; continue; }
    let tick = 0;
    let status = 0;
    while (p < end) {
      tick += readVar();
      if (d[p] & 128) status = d[p++]; // 省略されていたら前のものを使う
      if (status === 0xff) {
        const type = d[p++];
        const size = readVar();
        if (type === 0x51) tempos.push({ tick, tempo: read(3) });
        else p += size;
      } else if (status === 0xf0 || status === 0xf7) {
        const size = readVar();
        p += size;
      } else {
        const kind = status >> 4;
        if (kind < 8 || kind > 14) throw new Error("broken");
        const a = d[p++];
        const b = kind === 12 || kind === 13 ? 0 : d[p++];
        events.push({ tick, kind, channel: status & 15, a, b, track: t });
      }
    }
    p = end;
    t++;
  }

  // tick を秒に直す
  tempos.sort((a, b) => a.tick - b.tick);
  const smpte = division & 0x8000 ? 1 / ((256 - (division >> 8)) * (division & 255)) : 0;
  let index = 0, baseTick = 0, baseTime = 0, tempo = 500000;
  const seconds = (tick) => {
    if (smpte) return tick * smpte;
    while (index < tempos.length && tempos[index].tick <= tick) {
      baseTime += ((tempos[index].tick - baseTick) * tempo) / division / 1e6;
      ({ tick: baseTick, tempo } = tempos[index++]);
    }
    return baseTime + ((tick - baseTick) * tempo) / division / 1e6;
  };

  events.sort((a, b) => a.tick - b.tick);
  const notes = [];
  const open = new Map();    // 鳴っている音
  const pedal = new Set();   // ペダルを踏んでいるチャンネル
  const held = new Map();    // ペダルで伸びている音
  const finish = (note, time) => { note.end = Math.max(time, note.start + 0.05); };
  const release = (channel, time) => {
    for (const [key, note] of held) if (note.channel === channel) { finish(note, time); held.delete(key); }
  };
  let time = 0;
  for (const e of events) {
    time = seconds(e.tick);
    const key = `${e.track}:${e.channel}:${e.a}`;
    if (e.kind === 9 && e.b > 0) {
      for (const map of [open, held]) if (map.has(key)) { finish(map.get(key), time); map.delete(key); }
      const note = { start: time, end: time, pitch: e.a, velocity: e.b / 127, channel: e.channel, track: e.track };
      notes.push(note);
      open.set(key, note);
    } else if (e.kind === 8 || e.kind === 9) {
      const note = open.get(key);
      if (!note) continue;
      open.delete(key);
      if (pedal.has(e.channel)) held.set(key, note);
      else finish(note, time);
    } else if (e.kind === 11 && e.a === 64) {
      if (e.b >= 64) pedal.add(e.channel);
      else { pedal.delete(e.channel); release(e.channel, time); }
    }
  }
  for (const note of [...open.values(), ...held.values()]) finish(note, time);
  if (!notes.length) throw new Error("empty");
  return { notes, duration: notes.reduce((m, n) => Math.max(m, n.end), 0) };
}

/* ---------- サウンドフォント(SF2)の読み込み ---------- */
const SF2_URL = "piano.sf2"; // このページと同じフォルダーに置く

function parseSf2(buffer) {
  const view = new DataView(buffer);
  const tag = (p) => String.fromCharCode(...new Uint8Array(buffer, p, 4));
  if (tag(0) !== "RIFF" || tag(8) !== "sfbk") throw new Error("not sf2");

  // LIST の中のかたまりを、名前ごとに集める
  const chunks = {};
  const walk = (p, end) => {
    while (p + 8 <= end) {
      const id = tag(p);
      const size = view.getUint32(p + 4, true);
      if (id === "LIST") walk(p + 12, Math.min(p + 8 + size, end));
      else chunks[id] = { start: p + 8, size };
      p += 8 + size + (size & 1);
    }
  };
  walk(12, buffer.byteLength);

  const records = (id, length, read) => Array.from({ length: chunks[id].size / length }, (_, i) => read(chunks[id].start + i * length));
  const u16 = (p) => view.getUint16(p, true);
  const u32 = (p) => view.getUint32(p, true);
  const presets = records("phdr", 38, (p) => ({ program: u16(p + 20), bank: u16(p + 22), bag: u16(p + 24) }));
  const instruments = records("inst", 22, (p) => ({ bag: u16(p + 20) }));
  const pbags = records("pbag", 4, u16);
  const ibags = records("ibag", 4, u16);
  const generator = (p) => ({ op: u16(p), amount: view.getInt16(p + 2, true), low: view.getUint8(p + 2), high: view.getUint8(p + 3) });
  const pgens = records("pgen", 4, generator);
  const igens = records("igen", 4, generator);
  const samples = records("shdr", 46, (p) => ({
    start: u32(p + 20), end: u32(p + 24), loopStart: u32(p + 28), loopEnd: u32(p + 32),
    rate: u32(p + 36), root: view.getUint8(p + 40), correction: view.getInt8(p + 41),
  }));

  // 番号は 43:鍵の範囲 44:強さの範囲 41:楽器 53:サンプル
  const zones = (headers, index, bags, gens, last) => {
    const result = [];
    let global = {};
    for (let b = headers[index].bag; b < headers[index + 1].bag; b++) {
      const zone = {};
      for (let g = bags[b]; g < bags[b + 1]; g++) {
        const { op, amount, low, high } = gens[g];
        zone[op] = op === 43 || op === 44 ? [low, high] : amount;
      }
      if (zone[last] !== undefined) result.push({ ...global, ...zone });
      else if (b === headers[index].bag) global = zone;
    }
    return result;
  };
  const overlap = (a = [0, 127], b = [0, 127]) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];

  // プリセット1つ分を「この鍵・強さならこのサンプル」の一覧にする
  const regions = (index) => zones(presets, index, pbags, pgens, 41).flatMap((outer) =>
    zones(instruments, outer[41] & 0xffff, ibags, igens, 53).map((inner) => {
      // プリセット側の値は、楽器側の値に足す
      const value = (op, initial) => (inner[op] ?? initial) + (outer[op] ?? 0);
      const s = samples[inner[53] & 0xffff];
      const offset = (fine, coarse) => (inner[fine] ?? 0) + (inner[coarse] ?? 0) * 32768;
      const seconds = (op) => 2 ** (value(op, -12000) / 1200);
      return {
        keys: overlap(inner[43], outer[43]),
        velocities: overlap(inner[44], outer[44]),
        sample: s,
        start: s.start + offset(0, 4),
        end: s.end + offset(1, 12),
        loopStart: s.loopStart + offset(2, 45),
        loopEnd: s.loopEnd + offset(3, 50),
        loop: (inner[54] ?? 0) & 1,
        root: inner[58] >= 0 ? inner[58] : s.root <= 127 ? s.root : 60,
        scale: value(56, 100),
        tune: value(51, 0) * 100 + value(52, 0) + s.correction, // セント
        attenuation: Math.max(value(48, 0), 0),
        pan: Math.max(-1, Math.min(value(17, 0) / 500, 1)),
        attack: seconds(34),
        hold: seconds(35),
        decay: seconds(36),
        sustain: Math.min(Math.max(value(37, 0), 0), 1000), // 下がる量(0.1dB単位)
        release: Math.min(Math.max(seconds(38), 0.08), 5),
        cutoff: value(8, 13500),
      };
    }));

  // 最後の1件は終わりの目印。ピアノは bank 0 の 0番、ドラムは bank 128
  const list = presets.slice(0, -1);
  const find = (test) => list.findIndex(test);
  let main = find((p) => p.bank === 0 && p.program === 0);
  if (main < 0) main = find((p) => p.bank !== 128);
  if (main < 0) throw new Error("no preset");
  const drum = find((p) => p.bank === 128);

  return {
    piano: regions(main),
    drums: drum < 0 ? [] : regions(drum),
    data: new Int16Array(buffer, chunks.smpl.start, chunks.smpl.size >> 1),
    cache: new Map(),
  };
}

const sound = { font: null, state: "idle", status: "" };

async function loadSoundFont(source) {
  sound.state = "loading";
  sound.status = "ピアノ音源を読み込み中…";
  try {
    let buffer;
    if (source) buffer = await source.arrayBuffer();
    else {
      const response = await fetch(SF2_URL);
      if (!response.ok) throw new Error(String(response.status));
      const total = Number(response.headers.get("content-length"));
      if (total && response.body) {
        // 大きいファイルもあるので、進み具合を出す
        const reader = response.body.getReader();
        const parts = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          got += value.length;
          sound.status = `ピアノ音源を読み込み中… ${Math.min(Math.round((got / total) * 100), 100)}%`;
        }
        buffer = await new Blob(parts).arrayBuffer();
      } else buffer = await response.arrayBuffer();
    }
    const font = parseSf2(buffer);
    pause();
    Object.assign(sound, { font, state: "ready", status: "音源:piano.sf2" });
    if (source) sound.status = `音源:${source.name}`;
  } catch {
    sound.state = sound.font ? "ready" : "failed";
    sound.status = location.protocol === "file:" && !source
      ? "ファイルを直接開くと自動で読めません。「ファイルを選ぶ」で piano.sf2 を選んでね(今は簡易音源)"
      : "サウンドフォントを読み込めませんでした(今は簡易音源)";
    if (sound.font) sound.status = "サウンドフォントを読み込めませんでした(前の音源を使います)";
  }
}

/* ---------- プレイヤー ---------- */
const player = {
  mode: null, name: "", duration: 0, volume: 0.8, playing: false, message: "",
  ctx: null, master: null, analyser: null, noise: null,
  audio: new Audio(), url: "",
  notes: [], next: 0, offset: 0, startedAt: 0, timer: 0, voices: new Set(),
};

function audioContext() {
  if (!player.ctx) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor(); // 和音で音割れしないように
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.75;
    master.gain.value = player.volume;
    master.connect(limiter).connect(analyser).connect(ctx.destination);
    ctx.createMediaElementSource(player.audio).connect(master);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    Object.assign(player, { ctx, master, analyser, noise });
  }
  if (player.ctx.state !== "running") player.ctx.resume();
  return player.ctx;
}

// サンプルは、使うときに一度だけ変換する
function sampleBuffer(region) {
  const { font } = sound;
  const key = `${region.start}:${region.end}:${region.sample.rate}`;
  let buffer = font.cache.get(key);
  if (!buffer) {
    const length = Math.max(region.end - region.start, 1);
    const rate = Math.min(Math.max(region.sample.rate, 8000), 96000);
    buffer = player.ctx.createBuffer(1, length, rate);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) out[i] = (font.data[region.start + i] ?? 0) / 32768;
    font.cache.set(key, buffer);
  }
  return buffer;
}

function sampleVoice(region, note, when, length) {
  const { ctx, master } = player;
  const buffer = sampleBuffer(region);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const cents = (note.pitch - region.root) * region.scale + region.tune;
  source.playbackRate.value = 2 ** (cents / 1200) * (region.sample.rate / buffer.sampleRate);
  if (region.loop && region.loopEnd > region.loopStart) {
    source.loop = true;
    source.loopStart = (region.loopStart - region.start) / buffer.sampleRate;
    source.loopEnd = (region.loopEnd - region.start) / buffer.sampleRate;
  }

  // 音量の変化:立ち上がり → 保持 → 減衰、鍵を離したら余韻
  const envelope = ctx.createGain();
  const release = ctx.createGain();
  const peak = 0.6 * note.velocity ** 2 * 10 ** ((-region.attenuation * 0.4) / 200);
  const held = when + region.attack + region.hold;
  envelope.gain.setValueAtTime(0, when);
  envelope.gain.linearRampToValueAtTime(peak, when + region.attack);
  envelope.gain.setValueAtTime(peak, held);
  if (region.sustain > 0 && peak > 0) envelope.gain.exponentialRampToValueAtTime(
    Math.max(peak * 10 ** (-region.sustain / 200), 0.00001), held + (region.decay * region.sustain) / 1000);
  const off = when + length;
  release.gain.setValueAtTime(1, off);
  release.gain.exponentialRampToValueAtTime(0.001, off + region.release);

  let node = source;
  if (region.cutoff < 13000) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 8.176 * 2 ** (region.cutoff / 1200);
    node = node.connect(filter);
  }
  node = node.connect(envelope).connect(release);
  if (region.pan && ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = region.pan;
    node = node.connect(panner);
  }
  node.connect(master);

  const item = { sources: [source], gain: node };
  player.voices.add(item);
  source.start(when, 0);
  source.stop(off + region.release);
  source.onended = () => { player.voices.delete(item); node.disconnect(); };

  return (at) => { // 鍵を離す
    release.gain.cancelScheduledValues(at);
    release.gain.setValueAtTime(1, at);
    release.gain.exponentialRampToValueAtTime(0.001, at + region.release);
    source.stop(at + region.release);
  };
}

// 1音を予約する。サウンドフォントが無いときは簡単な合成音(10chはドラム)
function voice(note, when, length) {
  if (sound.font) {
    const drum = note.channel === 9;
    const regions = (drum ? sound.font.drums : sound.font.piano).filter((r) =>
      note.pitch >= r.keys[0] && note.pitch <= r.keys[1]
      && note.velocity * 127 >= r.velocities[0] - 0.5 && note.velocity * 127 <= r.velocities[1] + 0.5);
    const releases = regions.map((region) => sampleVoice(region, note, when, length));
    // ドラム音源が無いサウンドフォントなら、下の簡易ドラムを使う
    if (!drum || regions.length) return (at) => releases.forEach((release) => release(at));
  }
  const { ctx, master } = player;
  const gain = ctx.createGain();
  gain.connect(master);
  const sources = [];
  let stopAt;
  if (note.channel === 9) {
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    src.buffer = player.noise;
    filter.type = note.pitch < 41 ? "lowpass" : "highpass";
    filter.frequency.value = note.pitch < 41 ? 200 : note.pitch < 50 ? 1500 : 6000;
    src.connect(filter).connect(gain);
    gain.gain.setValueAtTime(note.velocity * (note.pitch < 41 ? 0.9 : 0.25), when);
    stopAt = when + (note.pitch < 50 ? 0.18 : 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, stopAt);
    sources.push(src);
  } else {
    const freq = 440 * 2 ** ((note.pitch - 69) / 12);
    for (const [type, ratio, level] of [["triangle", 1, 1], ["sine", 2, 0.25]]) {
      const osc = ctx.createOscillator();
      const part = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * ratio;
      part.gain.value = level;
      osc.connect(part).connect(gain);
      sources.push(osc);
    }
    const peak = note.velocity * 0.22;
    const off = when + length;
    const fade = Math.max(0.4, 2.5 - (note.pitch - 36) / 30); // 高い音ほど早く減る
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(peak, when + 0.008);
    gain.gain.setTargetAtTime(peak * 0.15, when + 0.008, fade / 3);
    gain.gain.setTargetAtTime(0, off, 0.06);
    stopAt = off + 0.4;
  }
  const item = { sources, gain };
  player.voices.add(item);
  sources.forEach((s) => { s.start(when); s.stop(stopAt); });
  sources[0].onended = () => { player.voices.delete(item); gain.disconnect(); };

  return (at) => { // 鍵を離す(ドラムは鳴りきり)
    if (note.channel === 9) return;
    const t = Math.max(at, when + 0.01);
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, 0.06);
    sources.forEach((s) => s.stop(t + 0.4));
  };
}

const position = () => {
  if (player.mode === "audio") return player.audio.currentTime;
  if (!player.playing) return player.offset;
  return Math.max(player.offset, player.ctx.currentTime - player.startedAt);
};

// 少し先の音まで予約する(裏のタブではタイマーが遅くなるので長めに)
function schedule() {
  const now = position();
  while (player.next < player.notes.length && player.notes[player.next].start < now + 1.5) {
    const note = player.notes[player.next++];
    const start = Math.max(note.start, now);
    voice(note, player.startedAt + start, Math.max(note.end - start, 0.05));
  }
  if (now >= player.duration + 0.5) { pause(); player.offset = 0; }
}

function play() {
  if (!player.mode || (player.mode === "midi" && sound.state === "loading")) return;
  const ctx = audioContext();
  if (player.mode === "audio") {
    player.audio.play().catch(() => { player.message = "この形式は再生できません"; });
  } else {
    player.startedAt = ctx.currentTime + 0.05 - player.offset;
    // 途中から始めるときは、鳴っている途中の音も拾う
    player.next = player.notes.findIndex((n) => n.end > player.offset);
    if (player.next < 0) player.next = player.notes.length;
    player.playing = true;
    schedule();
    player.timer = setInterval(schedule, 100);
  }
  player.playing = true;
}

function pause() {
  if (player.mode === "audio") player.audio.pause();
  else if (player.playing) {
    player.offset = Math.min(position(), player.duration);
    clearInterval(player.timer);
    for (const { sources, gain } of player.voices) {
      gain.disconnect();
      sources.forEach((s) => { try { s.stop(); } catch {} });
    }
    player.voices.clear();
  }
  player.playing = false;
}

function seek(time) {
  if (player.mode === "audio") { player.audio.currentTime = time; return; }
  const resume = player.playing;
  pause();
  player.offset = time;
  if (resume) play();
}

player.audio.addEventListener("loadedmetadata", () => { player.duration = player.audio.duration; });
player.audio.addEventListener("ended", () => { player.playing = false; });
player.audio.addEventListener("pause", () => { if (player.mode === "audio") player.playing = false; });
player.audio.addEventListener("error", () => {
  if (player.mode === "audio") player.message = "この形式は再生できません";
});

async function loadFile(file) {
  pause();
  Object.assign(player, { mode: null, name: file.name, duration: 0, offset: 0, notes: [], message: "読み込み中…" });
  try {
    if (/\.(mid|midi)$/i.test(file.name)) {
      const { notes, duration } = parseMidi(await file.arrayBuffer());
      notes.sort((a, b) => a.start - b.start);
      Object.assign(player, { mode: "midi", notes, duration });
    } else {
      URL.revokeObjectURL(player.url);
      player.url = URL.createObjectURL(file);
      player.mode = "audio";
      player.audio.src = player.url;
    }
    player.message = "";
  } catch {
    player.message = "このファイルは読み込めませんでした";
  }
}

/* ---------- ビジュアライザー ---------- */
const COLORS = ["#4f9dff", "#ff6fa8", "#3fe0b0", "#ffc14d", "#b58cff", "#5fd8ff"];
const BLACK_KEYS = [1, 3, 6, 8, 10];

function drawPlayer(canvas, data) {
  const ratio = Math.min(devicePixelRatio, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const g = canvas.getContext("2d");
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = "#0b1020";
  g.fillRect(0, 0, w, h);

  if (player.mode === "midi") return drawNotes(g, w, h);

  // 音楽ファイル:周波数の棒グラフ
  if (player.analyser) player.analyser.getByteFrequencyData(data);
  const bars = 48;
  for (let i = 0; i < bars; i++) {
    // 低い音ほど細かく分ける
    const from = Math.floor(2 ** ((i / bars) * 8.5));
    const to = Math.max(from + 1, Math.floor(2 ** (((i + 1) / bars) * 8.5)));
    let level = 0;
    for (let n = from; n < to && n < data.length; n++) level = Math.max(level, data[n]);
    const height = Math.max(3, (level / 255) ** 1.6 * h * 0.85);
    g.fillStyle = `hsl(${200 + (i / bars) * 140} 90% 65%)`;
    g.fillRect((i * w) / bars + 1, h - height, w / bars - 2, height);
  }
}

// MIDI:上から音が降ってきて、鍵盤が光る
function drawNotes(g, w, h) {
  const now = position();
  const AHEAD = 3; // 何秒先まで見せるか
  const keyHeight = Math.min(56, h * 0.18);
  const floor = h - keyHeight;
  const whites = [];
  for (let p = 21; p <= 108; p++) if (!BLACK_KEYS.includes(p % 12)) whites.push(p);
  const unit = w / whites.length;
  const keyX = (pitch) => {
    const black = BLACK_KEYS.includes(pitch % 12);
    const i = whites.indexOf(black ? pitch - 1 : pitch);
    return black ? { x: (i + 0.68) * unit, width: unit * 0.64, black } : { x: i * unit, width: unit, black };
  };

  const active = new Map();
  for (const n of player.notes) {
    if (n.start > now + AHEAD) break;
    if (n.end < now || n.channel === 9 || n.pitch < 21 || n.pitch > 108) continue;
    const color = COLORS[(n.track + n.channel) % COLORS.length];
    if (n.start <= now) active.set(n.pitch, color);
    const bottom = floor - ((n.start - now) / AHEAD) * floor;
    const top = floor - ((n.end - now) / AHEAD) * floor;
    const { x, width } = keyX(n.pitch);
    g.fillStyle = color;
    g.fillRect(x + 0.5, top, Math.max(width - 1, 2), Math.min(bottom, floor) - top);
  }
  for (const black of [false, true]) {
    for (let p = 21; p <= 108; p++) {
      const key = keyX(p);
      if (key.black !== black) continue;
      g.fillStyle = active.get(p) ?? (black ? "#20242e" : "#f4f5f7");
      g.fillRect(key.x + 0.5, floor, key.width - 1, black ? keyHeight * 0.6 : keyHeight);
    }
  }
}

const clock = (s) => {
  const t = Number.isFinite(s) ? Math.floor(s) : 0;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function setupMusic(root) {
  const canvas = root.querySelector("canvas");
  const toggle = root.querySelector("[data-toggle]");
  const seekBar = root.querySelector("[data-seek]");
  const volume = root.querySelector("[data-volume]");
  const title = root.querySelector(".song");
  const time = root.querySelector(".time");
  const source = root.querySelector(".sound");
  if (sound.state === "idle" || sound.state === "failed") loadSoundFont();
  const data = new Uint8Array(512);
  let dragging = false;
  let icon = "";

  root.querySelector("input[type=file]").addEventListener("change", (e) => {
    const [file] = e.target.files;
    if (!file) return;
    audioContext(); // 操作した直後に音を使えるようにしておく
    if (/\.sf2$/i.test(file.name)) loadSoundFont(file);
    else loadFile(file);
    e.target.value = "";
  });
  toggle.addEventListener("click", () => (player.playing ? pause() : play()));
  seekBar.addEventListener("input", () => { dragging = true; });
  seekBar.addEventListener("change", () => { dragging = false; seek((seekBar.value / 1000) * player.duration); });
  volume.value = player.volume;
  volume.addEventListener("input", () => {
    player.volume = Number(volume.value);
    if (player.master) player.master.gain.value = player.volume;
  });

  // パネルが出ている間だけ描く。閉じても曲は流れ続ける
  const frame = () => {
    if (!root.isConnected) return;
    const now = position();
    title.textContent = player.message || player.name || "ファイルを選んでね";
    time.textContent = `${clock(now)} / ${clock(player.duration)}`;
    if (!dragging) seekBar.value = player.duration ? (now / player.duration) * 1000 : 0;
    source.textContent = sound.status;
    seekBar.disabled = !player.mode;
    toggle.disabled = !player.mode || (player.mode === "midi" && sound.state === "loading");
    const next = player.playing ? "pause" : "play";
    if (next !== icon) {
      icon = next;
      toggle.innerHTML = `<i class="fa-solid fa-${next}"></i>`;
      toggle.setAttribute("aria-label", next === "play" ? "再生" : "一時停止");
    }
    drawPlayer(canvas, data);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* ---------- キーボードピアノ(日本語キーボード前提) ---------- */
// [キーの位置(e.code), 画面に出す文字, 音の番号(60が真ん中のド)]
const PIANO_ROWS = [
  [ // 上の段:Q の列と、その上の数字の列
    ["KeyQ", "Q", 60], ["Digit2", "2", 61], ["KeyW", "W", 62], ["Digit3", "3", 63], ["KeyE", "E", 64],
    ["KeyR", "R", 65], ["Digit5", "5", 66], ["KeyT", "T", 67], ["Digit6", "6", 68], ["KeyY", "Y", 69],
    ["Digit7", "7", 70], ["KeyU", "U", 71], ["KeyI", "I", 72], ["Digit9", "9", 73], ["KeyO", "O", 74],
    ["Digit0", "0", 75], ["KeyP", "P", 76], ["BracketLeft", "@", 77], ["Equal", "^", 78],
    ["BracketRight", "[", 79], ["IntlYen", "¥", 80],
  ],
  [ // 下の段:Z の列と A の列(上の段より1オクターブ低い)
    ["KeyZ", "Z", 48], ["KeyS", "S", 49], ["KeyX", "X", 50], ["KeyD", "D", 51], ["KeyC", "C", 52],
    ["KeyV", "V", 53], ["KeyG", "G", 54], ["KeyB", "B", 55], ["KeyH", "H", 56], ["KeyN", "N", 57],
    ["KeyJ", "J", 58], ["KeyM", "M", 59], ["Comma", ",", 60], ["KeyL", "L", 61], ["Period", ".", 62],
    ["Semicolon", ";", 63], ["Slash", "/", 64], ["IntlRo", "_", 65], ["Backslash", "]", 66],
  ],
];
const PIANO_NOTES = new Map(PIANO_ROWS.flat().map(([code, , pitch]) => [code, pitch]));
const sounding = new Map(); // 押している指・キー → 鳴っている音

function noteOn(id, code) {
  if (sounding.has(id)) noteOff(id);
  const ctx = audioContext();
  const note = { pitch: PIANO_NOTES.get(code), velocity: 0.8, channel: 0 };
  sounding.set(id, { code, release: voice(note, ctx.currentTime, 600) });
  document.querySelectorAll(`.keyboard [data-code="${code}"]`).forEach((key) => key.classList.add("down"));
}

function noteOff(id) {
  const held = sounding.get(id);
  if (!held) return;
  sounding.delete(id);
  held.release(player.ctx.currentTime);
  if ([...sounding.values()].some((other) => other.code === held.code)) return;
  document.querySelectorAll(`.keyboard [data-code="${held.code}"]`).forEach((key) => key.classList.remove("down"));
}

const allNotesOff = () => [...sounding.keys()].forEach(noteOff);

addEventListener("keydown", (e) => {
  if (opened?.dataset.id !== "piano" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!PIANO_NOTES.has(e.code)) return;
  e.preventDefault();
  if (!e.repeat) noteOn(e.code, e.code);
});
addEventListener("keyup", (e) => noteOff(e.code));
addEventListener("blur", allNotesOff);
addEventListener("popstate", allNotesOff);

function setupPiano(root) {
  const keyboard = root.querySelector(".keyboard");
  for (const row of PIANO_ROWS) {
    const manual = document.createElement("div");
    manual.className = "manual";
    const whites = row.filter(([, , pitch]) => !BLACK_KEYS.includes(pitch % 12)).length;
    manual.style.setProperty("--whites", whites);
    let index = 0; // ここまでに置いた白鍵の数
    for (const [code, label, pitch] of row) {
      const key = document.createElement("div");
      key.dataset.code = code;
      key.textContent = label;
      if (BLACK_KEYS.includes(pitch % 12)) {
        key.className = "black";
        key.style.left = `${(index / whites) * 100}%`;
      } else index++;
      manual.append(key);
    }
    keyboard.append(manual);
  }

  // 画面でも弾ける(複数の指と、なぞって弾くのに対応)
  const under = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest(".keyboard [data-code]");
  keyboard.addEventListener("pointerdown", (e) => {
    const key = under(e);
    if (!key) return;
    e.preventDefault();
    keyboard.setPointerCapture(e.pointerId);
    noteOn(e.pointerId, key.dataset.code);
  });
  keyboard.addEventListener("pointermove", (e) => {
    if (!keyboard.hasPointerCapture(e.pointerId)) return;
    const code = under(e)?.dataset.code;
    if (!code) noteOff(e.pointerId);
    else if (sounding.get(e.pointerId)?.code !== code) noteOn(e.pointerId, code);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    keyboard.addEventListener(type, (e) => noteOff(e.pointerId));
  }

  // 音源の状態。自動で読めなかったときだけ、選ぶボタンを出す
  const status = root.querySelector(".sound");
  const pick = root.querySelector(".sf-pick");
  pick.querySelector("input").addEventListener("change", (e) => {
    const [file] = e.target.files;
    if (file) { audioContext(); loadSoundFont(file); }
    e.target.value = "";
  });
  if (sound.state === "idle" || sound.state === "failed") loadSoundFont();
  const watch = () => {
    if (!root.isConnected) return;
    status.textContent = sound.status;
    pick.hidden = sound.state !== "failed";
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

/* ---------- パネルが作られたときの準備(script.js から呼ぶ) ---------- */
function initTool(id, root) {
  if (id === "calc") {
    root.querySelector(".keys").addEventListener("click", (e) => {
      const key = e.target.closest("button")?.dataset.key;
      if (key) pressCalc(root, key);
    });
    showCalc(root, false);
  }
  if (id === "type") setupTyping(root);
  if (id === "music") setupMusic(root);
  if (id === "piano") setupPiano(root);
}