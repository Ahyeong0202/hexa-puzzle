// 화면과 손가락 입력. 규칙은 전혀 모르고 Game(rules.js)에 묻기만 한다.
// 크기·색·시간은 게임(PuzzleClientConfiguration.asset, PuzzleConfiguration.cs, BaseHex.prefab)의 값을 옮긴 것.

const DX = 1.67, DZ = 1.93;               // 칸 간격 (TILE_X_OFFSET, TILE_Z_OFFSET)
const CH = 0.3;                           // 칩 한 장 두께 (0.2 × 1.2/0.8)
const TILT = (65 * Math.PI) / 180;        // 카메라가 내려다보는 각도
const SY = Math.sin(TILT), CY = Math.cos(TILT);
const R_CELL = 1.08, R_CHIP = 0.98;       // 바닥 칸·칩 반지름
const PLATE = 0.32;                       // 바닥 칸 두께
const DRAG_Y = 2;                         // 끄는 동안 떠 있는 높이
const DROP_RANGE = 2;                     // 손가락에서 칸 가운데까지 이 거리 안이면 놓을 수 있음
const T = {                               // 초
  move: 0.45, stagger: 0.03, staggerMin: 0.01, staggerMax: 0.05, arc: 1.5, startUp: 0.25,
  pop: 0.15, popGap: 0.04, deal: 0.3, drop: 0.1, dropH: 0.9, back: 0.2, pick: 0.16,
};
const PICK_SCALE = 1.12, HOVER_LIFT = 0.12;

// 게임 재질의 _BaseColor. 순서 = 색 번호: 파랑 노랑 빨강(분홍) 초록 주황 보라 흰색 검정
export const COLORS = [[119, 170, 221], [251, 223, 109], [255, 170, 187], [187, 204, 51],
                       [238, 136, 102], [170, 68, 153], [242, 242, 242], [53, 53, 53]];
const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.round(v * k)).join(",")})`;
const shade = (c) => ({
  top: rgb(c), side: [rgb(c, 0.66), rgb(c, 0.8), rgb(c, 0.6)], line: rgb(c, 0.45),
  text: c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 130 ? "#22292d" : "#fff",
});
const CHIP = COLORS.map(shade);
CHIP[7].line = "#8a8a8a";                 // 검은 칩은 어두운 선이 안 보여 밝은 선으로
const CELL = shade([200, 208, 212]), CELL_ON = shade([255, 241, 178]);

const HEX = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)]);
const outQuad = (t) => 1 - (1 - t) * (1 - t);
const inQuad = (t) => t * t;
const outBack = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class View {
  /** hooks: onDrop(slot, cell, info), goalPoint() → 목표 바의 화면 좌표 */
  constructor(canvas, hooks) {
    this.cv = canvas;
    this.g = canvas.getContext("2d");
    this.hooks = hooks;
    this.tweens = new Set();
    this.raf = 0;
    this.now = 0;
    this.cells = [];
    this.hand = [];
    this.fly = [];
    this.dots = [];
    this.drag = null;
    this.epoch = 0;
    this.enabled = false;
    this.frame = this.frame.bind(this);
    canvas.addEventListener("pointerdown", (e) => this.down(e));
    canvas.addEventListener("pointermove", (e) => this.move(e));
    canvas.addEventListener("pointerup", (e) => this.up(e, true));
    canvas.addEventListener("pointercancel", (e) => this.up(e, false));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // iOS 사파리: 끌 때 화면이 따라 움직이거나 확대되지 않게
    canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  // ── 판 준비 ──
  /** stacks: 이어 할 때의 판 (없으면 처음 판) */
  load(level, stacks = null) {
    this.epoch++;
    for (const t of this.tweens) t.done(false);
    this.tweens.clear();
    this.fly = []; this.dots = []; this.drag = null;
    this.level = level;
    this.cells = level.cells.map(([idx, st0], c) => {
      const st = stacks ? stacks[c] : st0;
      const col = idx % level.cols, row = Math.floor(idx / level.cols);
      return { x: col * DX, z: row * DZ + (col % 2 ? DZ / 2 : 0), chips: st.map((c) => ({ c, s: 1 })),
               y: 0, lift: 0, bump: 0, leaving: false };
    });
    const xs = this.cells.map((c) => c.x), zs = this.cells.map((c) => c.z);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    for (const c of this.cells) c.x -= mx;
    this.halfW = (Math.max(...xs) - Math.min(...xs)) / 2 + R_CELL;
    this.z0 = Math.min(...zs); this.z1 = Math.max(...zs);
    this.order = this.cells.map((_, i) => i).sort((a, b) => this.cells[a].z - this.cells[b].z);
    this.hand = [];
    this.resize();
  }

  setHand(stacks) {
    const ep = this.epoch;
    this.hand = stacks.map((s) => s && { chips: s.map((c) => ({ c, s: 1 })), scale: 0.01, shown: false,
                                         x: 0, z: 0, y: 0, home: true, tilt: 0, ax: 0, az: 0 });
    this.hand.forEach((h, i) => {
      if (!h) return;
      this.placeHome(h, i);
      this.tween(0, null, i * T.deal).then((ok) => {
        if (!ok || ep !== this.epoch) return;
        h.shown = true;
        this.tween(T.deal, (p) => { if (!h.held) h.scale = 0.01 + 0.99 * outQuad(p); });
      });
    });
    this.wake();
  }

  placeHome(h, i) { h.x = this.slotX(i); h.z = this.handZ; h.y = 0; }
  slotX(i) { return (i - (this.level.slots - 1) / 2) * this.slotGap; }

  resize() {
    const r = this.cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    if (!this.level) return;
    // 위: 맨 윗줄에 높은 스택이 들어갈 자리, 아래: 손패 자리. 단위 = 게임의 월드 길이
    const above = R_CELL * SY + 12 * CH * CY, boardH = (this.z1 - this.z0) * SY;
    const handGap = R_CELL * SY + R_CHIP * SY + 6 * CH * CY + 0.55, below = R_CHIP * SY + 0.45;
    this.u = Math.min((this.w - 20) / (2 * this.halfW), this.h / (above + boardH + handGap + below), 48);
    const spare = this.h - this.u * (above + boardH + handGap + below);
    this.ox = this.w / 2;
    this.oy = this.u * above + spare * 0.4 - this.z0 * SY * this.u;
    this.handZ = this.z1 + (handGap + (spare * 0.3) / this.u) / SY;
    this.slotGap = Math.min(2.9, (this.w / this.u - 2 * R_CHIP - 0.4) / 2);
    this.hand.forEach((h, i) => { if (h && h.home) this.placeHome(h, i); });
    this.wake();
  }

  px(x, y, z) { return [this.ox + x * this.u, this.oy + (z * SY - y * CY) * this.u]; }
  ground(sx, sy) { return [(sx - this.ox) / this.u, (sy - this.oy) / this.u / SY]; }

  // ── 시간 ──
  tween(dur, fn, delay = 0) {
    return new Promise((res) => {
      const t = { t0: performance.now() / 1000 + delay, dur, fn, done: res };
      this.tweens.add(t);
      this.wake();
    });
  }
  wake() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
  frame() {
    this.raf = 0;
    const now = performance.now() / 1000;
    for (const t of [...this.tweens]) {
      if (now < t.t0) continue;
      const p = t.dur > 0 ? Math.min(1, (now - t.t0) / t.dur) : 1;
      if (t.fn) t.fn(p);
      if (p >= 1) { this.tweens.delete(t); t.done(true); }
    }
    this.now = now;
    this.draw();
    if (this.tweens.size || this.drag) this.wake();
  }

  // ── 연출 ──
  async play(ev) {
    const ep = this.epoch;
    if (ev.type === "move") {
      for (const m of ev.moves) {
        await this.transfer(m);
        if (ep !== this.epoch) return false;
      }
    } else {
      await Promise.all(ev.cells.map((c) => this.remove(c)));
    }
    return ep === this.epoch;
  }

  async transfer({ from, to, n, color }) {
    const a = this.cells[from], b = this.cells[to], base = b.chips.length;
    const gap = clamp(T.stagger / n, T.staggerMin, T.staggerMax);
    const len = Math.hypot(b.x - a.x, b.z - a.z), jobs = [];
    a.leaving = true;
    for (let i = 0; i < n; i++) {
      const y0 = (a.chips.length - 1) * CH, y1 = (base + i) * CH;
      a.chips.pop();
      const mid = Math.max(y0 + T.startUp, y1 + CH * (i + 1)) + T.arc;
      const f = { c: color, x: a.x, y: y0, z: a.z, ang: 0, ax: (b.z - a.z) / len, az: -(b.x - a.x) / len };
      this.fly.push(f);
      jobs.push(this.tween(T.move, (p) => {
        const e = outQuad(p), k = 4 * e * (1 - e);
        f.x = a.x + (b.x - a.x) * e;
        f.z = a.z + (b.z - a.z) * e;
        f.y = y0 + (y1 - y0) * e + (mid - (y0 + y1) / 2) * k;
        f.ang = Math.PI * p;
        if (p >= 1) { this.fly.splice(this.fly.indexOf(f), 1); b.chips.push({ c: color, s: 1 }); }
      }, i * gap));
    }
    await Promise.all(jobs);
    a.leaving = false;
    if (this.drag) this.hover();
  }

  async remove({ c, n }) {
    const cell = this.cells[c], chips = cell.chips.slice(-n).reverse(), color = chips[0].c;
    cell.popping = true;
    await Promise.all(chips.map((ch, i) => this.tween(T.pop, (p) => { ch.s = 1 - inQuad(p); }, i * T.popGap)));
    cell.chips.length -= n;
    cell.popping = false;
    // 목표 바로 날아가는 점 (게임의 잉크 모으기, 최대 5개)
    const [x0, y0] = this.px(cell.x, cell.chips.length * CH + 1, cell.z), [x1, y1] = this.hooks.goalPoint();
    for (let i = 0; i < 5; i++) {
      const d = { color, x: x0, y: y0, a: 0 }, side = (i - 2) * 22;
      this.dots.push(d);
      this.tween(0.5, (p) => {
        const e = inQuad(p);
        d.a = 1; d.x = x0 + (x1 - x0) * e + side * Math.sin(Math.PI * p); d.y = y0 + (y1 - y0) * e;
        d.r = 7 - 4 * p;
        if (p >= 1) this.dots.splice(this.dots.indexOf(d), 1);
      }, i * 0.04);
    }
  }

  /** 놓은 스택을 칸에 붙인다: 살짝 떨어지고 바닥이 눌렸다 올라옴 */
  land(slot, c) {
    const h = this.hand[slot], cell = this.cells[c];
    this.hand[slot] = null;
    cell.chips = h.chips;
    this.tween(T.drop, (p) => { cell.y = T.dropH * (1 - inQuad(p)); }).then(() =>
      this.tween(0.45, (p) => { cell.bump = p >= 1 ? 0 : -0.16 * Math.exp(-5 * p) * Math.cos(p * 13); }));
  }

  // ── 입력 ──
  isFree(c) {
    const v = this.cells[c];
    return !v.chips.length && !v.leaving && this.hooks.isOpen(c);
  }

  local(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  down(e) {
    if (this.drag || !this.enabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    const [sx, sy] = this.local(e);
    // 손패 칸 전체를 잡는 자리로 쓴다(작은 화면에서 빗나가지 않게)
    const top = this.px(0, 6 * CH, this.handZ)[1] - (R_CHIP * SY + 0.3) * this.u;
    if (sy < top) return;
    let slot = -1, best = (this.slotGap / 2) * this.u;
    this.hand.forEach((h, i) => {
      const d = Math.abs(sx - this.px(this.slotX(i), 0, 0)[0]);
      if (h && h.shown && h.home && d <= best) { slot = i; best = d; }
    });
    if (slot < 0) return;
    e.preventDefault();
    this.cv.setPointerCapture(e.pointerId);
    const h = this.hand[slot];
    h.home = false; h.held = true;
    this.drag = { id: e.pointerId, slot, sx, sy, cell: -1, t0: performance.now() };
    this.tween(T.pick, (p) => { if (h.held) h.scale = 1 + (PICK_SCALE - 1) * outBack(p); });
    this.follow();
  }

  move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    [d.sx, d.sy] = this.local(e);
    this.follow();
  }

  follow() {
    const d = this.drag, h = this.hand[d.slot];
    [h.x, h.z] = this.ground(d.sx, d.sy);
    h.y = DRAG_Y;
    this.hover();
    this.wake();
  }

  /** 게임과 같은 판정: 손가락에서 가장 가까운 칸 하나를 고르고, 그 칸이 비어 있을 때만 놓을 자리가 된다 */
  hover() {
    const d = this.drag, h = this.hand[d.slot];
    let c = -1, best = DROP_RANGE;
    this.cells.forEach((v, i) => {
      const r = Math.hypot(v.x - h.x, v.z - h.z);
      if (r < best) { best = r; c = i; }
    });
    d.cell = c >= 0 && this.isFree(c) ? c : -1;
  }

  up(e, ok) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (ok) { [d.sx, d.sy] = this.local(e); this.follow(); }
    this.drag = null;
    const h = this.hand[d.slot];
    h.held = false;
    if (ok && d.cell >= 0 && this.enabled) {
      this.hooks.onDrop(d.slot, d.cell, { dragMs: Math.round(performance.now() - d.t0) });
      this.wake();
      return;
    }
    this.sendBack(d.slot);
  }

  sendBack(slot) {
    const h = this.hand[slot], { x, y, z } = h, s = h.scale;
    this.tween(T.back, (p) => {
      const e = outQuad(p);
      h.x = x + (this.slotX(slot) - x) * e; h.z = z + (this.handZ - z) * e; h.y = y * (1 - e);
      h.scale = s + (1 - s) * e;
      if (p >= 1) h.home = true;
    });
  }

  /** 판이 끝났을 때: 들고 있던 스택도 제자리로 */
  stop() {
    this.enabled = false;
    if (!this.drag) return;
    const { slot } = this.drag;
    this.drag = null;
    this.hand[slot].held = false;
    this.sendBack(slot);
  }

  // ── 그리기 ──
  poly(pts, fill, line) {
    const g = this.g;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = fill; g.fill();
    if (line) { g.strokeStyle = line; g.stroke(); }
  }

  /** 똑바로 선 육각 기둥. (x, y, z) = 밑면 가운데 */
  prism(x, y, z, r, th, m) {
    const lo = HEX.map(([a, b]) => this.px(x + a * r, y, z + b * r));
    const hi = HEX.map(([a, b]) => this.px(x + a * r, y + th, z + b * r));
    for (const i of [0, 2, 1]) {                       // 앞쪽 세 면
      const j = i + 1;
      this.poly([lo[i], lo[j], hi[j], hi[i]], m.side[i], m.side[i]);
    }
    this.poly(hi, m.top, m.line);
    const g = this.g;
    g.beginPath();                                     // 아래 테두리: 겹친 칩이 한 장씩 보이게
    g.moveTo(...lo[0]); for (const i of [1, 2, 3]) g.lineTo(...lo[i]);
    g.strokeStyle = m.line; g.stroke();
  }

  /** 뒤집히며 날아가는 칩: 축 (ax, 0, az)으로 ang만큼 돌린 기둥 */
  flip(f) {
    const { ax, az, ang, x, y, z } = f, co = Math.cos(ang), si = Math.sin(ang), m = CHIP[f.c];
    const pt = (px, py, pz) => {
      const d = (ax * px + az * pz) * (1 - co);
      return this.px(x + px * co - az * py * si + ax * d,
                     y + CH / 2 + py * co + (az * px - ax * pz) * si,
                     z + pz * co + ax * py * si + az * d);
    };
    const lo = HEX.map(([a, b]) => pt(a * R_CHIP, -CH / 2, b * R_CHIP));
    const hi = HEX.map(([a, b]) => pt(a * R_CHIP, CH / 2, b * R_CHIP));
    const area = (p) => p.reduce((s, [x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length]; return s + x0 * y1 - x1 * y0; }, 0);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, q = [hi[i], hi[j], lo[j], lo[i]];
      if (area(q) > 0) this.poly(q, m.side[1], m.line);
    }
    this.poly(area(hi) > 0 ? hi : lo, m.top, m.line);
  }

  stack(chips, x, y, z, scale, label) {
    chips.forEach((ch, i) => {
      if (ch.s <= 0.01) return;
      const s = ch.s * scale;
      this.prism(x, y + i * CH * scale + (CH * scale * (1 - ch.s)) / 2, z, R_CHIP * s, CH * s, CHIP[ch.c]);
    });
    if (!label || !chips.length) return;
    const top = chips[chips.length - 1].c;             // 맨 위 같은 색 장수 (게임 기본 설정과 같음)
    let n = 0;
    while (n < chips.length && chips[chips.length - 1 - n].c === top) n++;
    const g = this.g, [tx, ty] = this.px(x, y + chips.length * CH * scale, z);
    g.fillStyle = CHIP[top].text;
    g.font = `800 ${Math.round(0.82 * this.u * scale)}px system-ui, sans-serif`;
    g.fillText(n, tx, ty + this.u * 0.04);
  }

  draw() {
    const g = this.g;
    if (!this.level || !this.w) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.lineJoin = "round"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 1;
    const target = this.drag ? this.drag.cell : -1;
    for (const i of this.order) {
      const c = this.cells[i];
      c.lift = i === target ? HOVER_LIFT : 0;
      this.prism(c.x, c.lift + c.bump - PLATE, c.z, R_CELL * 0.97, PLATE, i === target ? CELL_ON : CELL);
      if (i === target) {
        g.lineWidth = 3;
        const pts = HEX.map(([a, b]) => this.px(c.x + a * R_CELL * 0.94, c.lift, c.z + b * R_CELL * 0.94));
        this.poly(pts, CELL_ON.top, "#e08a00");
        g.lineWidth = 1;
      }
    }
    for (const i of this.order) {
      const c = this.cells[i];
      if (c.chips.length) this.stack(c.chips, c.x, c.y + c.lift + c.bump, c.z, 1, !c.popping);
    }
    for (const f of [...this.fly].sort((a, b) => a.y - b.y)) this.flip(f);
    this.hand.forEach((h, i) => {
      if (h && h.shown && !(this.drag && this.drag.slot === i)) this.stack(h.chips, h.x, h.y, h.z, h.scale, true);
    });
    if (this.drag) {
      const h = this.hand[this.drag.slot];
      this.stack(h.chips, h.x, h.y, h.z, h.scale, true);
    }
    for (const d of this.dots) {
      if (!d.a) continue;
      g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fillStyle = CHIP[d.color].top; g.fill();
    }
  }
}
