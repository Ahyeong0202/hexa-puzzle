// 헥사소트 규칙 (화면과 무관). 파이썬 구현의 FastBoard, DealState, play와 같은 이름과 순서로 옮김.
// 같은 규칙인지는 check_parity.py가 확인한다. 규칙을 고치면 반드시 다시 돌릴 것.
//
// 칸 번호 c = 압축 번호(레벨 index 오름차순), idx = 레벨 index(row * cols + col).
// 스택 = 아래→위 색 번호 배열. 빈 배열 = 빈 칸.
import { PyRandom } from "./rng.js";

export const MATCH_TARGET = 10;
export const MAX_HEX_COUNT = 6;
export const COLOR_CODE = "BYRGOPWK";   // 게임 로그의 색 기호 (ChipColorIndex 순서)
export const encode = (s) => s.map((c) => COLOR_CODE[c]).join("");

/** engine.build_neighbors: 왼쪽, 왼쪽 대각, 오른쪽, 오른쪽 대각, row+1, row-1 (순서도 규칙이다) */
function buildNeighbors(cols, rows, idxs) {
  const pos = new Map(idxs.map((k, c) => [k, c]));
  return idxs.map((k) => {
    const i = Math.floor(k / cols), j = k % cols, out = [];
    const diag = j % 2 === 1 ? i + 1 : i - 1;
    const add = (r, c) => {
      if (r < 0 || r >= rows || c < 0 || c >= cols) return;
      const p = pos.get(r * cols + c);
      if (p !== undefined) out.push(p);
    };
    add(i, j - 1); add(diag, j - 1);
    add(i, j + 1); add(diag, j + 1);
    add(i + 1, j); add(i - 1, j);
    return out;
  });
}

/** fast.FastBoard */
export class Board {
  /** gameQueue: 게임과 같은 재검사(모으는 동안 비워진 칸에 놓은 스택을 한 번 더 검사). false = 시뮬레이터와 같음 */
  constructor(cols, rows, cells, trace = null, gameQueue = false) {
    this.gameQueue = gameQueue;
    this.idx = cells.map((c) => c[0]);
    this.nb = buildNeighbors(cols, rows, this.idx);
    this.st = cells.map((c) => c[1].slice());
    this.n = this.idx.length;
    this.tc = new Array(this.n).fill(-1);
    this.tl = new Array(this.n).fill(0);
    for (let c = 0; c < this.n; c++) this._top(c);
    this.score = 0;
    this.q = [];
    this.pf = null;      // 이동 연출 중: 끝나면 큐에 들어갈 칸
    this.pfull = null;   // 제거 연출 중: 끝나면 지울 칸
    this.trace = trace;
  }

  _top(c) {
    const s = this.st[c];
    if (!s.length) { this.tc[c] = -1; this.tl[c] = 0; return; }
    const col = s[s.length - 1];
    let n = 1;
    while (n < s.length && s[s.length - 1 - n] === col) n++;
    this.tc[c] = col; this.tl[c] = n;
  }

  isOpen(c) { return this.st[c].length === 0; }
  openCount() { let n = 0; for (const s of this.st) if (!s.length) n++; return n; }
  busy() { return this.pf !== null || this.pfull !== null; }
  _same(c) { return this.nb[c].filter((n) => this.tc[n] === this.tc[c]); }

  _transfer(s, d, moves) {
    const n = this.tl[s];
    if (n === 0) return;
    const color = this.tc[s];
    for (let i = 0; i < n; i++) this.st[d].push(color);
    this.tl[d] += n;
    this.st[s].length -= n;
    this._top(s);
    moves.push({ from: s, to: d, n, color });
    if (this.trace) this.trace(`T ${s} ${d} ${n} ${color}`);
  }

  _hybrid02(start) {
    const tl = this.tl, moves = [];
    if (tl[start] <= 0) return [moves, []];
    const nbs = this._same(start);
    if (!nbs.length) return [moves, []];
    let dest = start;
    if (nbs.length === 1) {
      const nb = nbs[0];
      if (tl[start] < tl[nb] || (tl[start] === tl[nb] && this._same(nb).length >= 1)) dest = nb;
    }
    const parent = new Map([[dest, -1]]), order = [dest];
    for (let i = 0; i < order.length; i++) {
      for (const nb of this._same(order[i])) {
        if (!parent.has(nb)) { parent.set(nb, order[i]); order.push(nb); }
      }
    }
    for (let k = order.length - 1; k > 0; k--) this._transfer(order[k], parent.get(order[k]), moves);
    return [moves, this.gameQueue ? order : order.filter((h) => tl[h] > 0)];
  }

  _commitFull(full) {
    for (const c of full) {
      const n = this.tl[c];
      this.st[c].length -= n;
      this._top(c);
      this.score += n;
      if (this.trace) this.trace(`R ${c} ${n}`);
      if (this.st[c].length) this.q.push(c);
    }
  }

  /**
   * 다음 멈춤 지점(= 연출이 도는 동안, 다음 수가 끼어들 수 있는 순간)까지 진행.
   * 반환: {type:"move", moves:[{from,to,n,color}]} | {type:"remove", cells:[{c,n}]} | null(연쇄 끝)
   * move는 이미 판에 반영된 상태, remove는 다음 step()에서 반영된다.
   */
  step() {
    if (this.pf) { this.q.push(...this.pf.filter((c) => this.tl[c] > 0)); this.pf = null; }
    if (this.pfull) { const f = this.pfull; this.pfull = null; this._commitFull(f); }
    while (this.q.length) {
      const [moves, fu] = this._hybrid02(this.q.shift());
      if (moves.length) { this.pf = fu; return { type: "move", moves }; }
      this.q.push(...fu);
    }
    const full = [];
    for (let c = 0; c < this.n; c++) if (this.tl[c] >= MATCH_TARGET) full.push(c);
    if (full.length) {
      this.pfull = full;
      return { type: "remove", cells: full.map((c) => ({ c, n: this.tl[c] })) };
    }
    return null;
  }

  put(c, stack) {
    this.st[c] = stack.slice();
    this._top(c);
    this.q.push(c);
  }

  /** 게임 로그 판 기호: "칸:상태색" */
  snapshot() {
    return this.idx.map((k, c) => `${k}:${this.st[c].length ? "h" + encode(this.st[c]) : "o"}`).join(",");
  }
}

/** sim.DealState: 손패 지급(C# GetInfo)과 점수에 따른 새 색 추가(CheckScore) */
export class Dealer {
  constructor(level, rng) {
    this.lv = level;
    this.rng = rng;
    this.colors = level.colors.slice();
    this.single = level.single[0];
    this.distinct = level.distinct[0];
  }

  update(score) {
    const { thresholds, milestones, single, distinct } = this.lv, added = [];
    thresholds.forEach((th, i) => {
      if (th > score) return;
      this.single = single[Math.min(i, single.length - 1)];
      this.distinct = distinct[Math.min(i, distinct.length - 1)];
      if (!this.colors.includes(milestones[i])) { this.colors.push(milestones[i]); added.push(milestones[i]); }
    });
    return added;
  }

  stack() {
    const rng = this.rng;
    // C#: ranNum <= (int)(SingleRate * 100), SingleRate는 float
    const check = Math.trunc(Math.fround(Math.fround(this.single) * 100));
    let n = 1;
    if (rng.below(100) > check) {
      const hi = Math.max(2, this.distinct + 1);
      n = hi <= 2 ? 2 : rng.range(2, hi);
    }
    const amounts = new Array(n).fill(1);
    for (let i = 0; i < MAX_HEX_COUNT - n; i++) {
      if (rng.random() < 0.3) break;
      amounts[rng.below(n)]++;
    }
    const cols = this.colors.slice();
    rng.shuffle(cols);
    const out = [];
    for (let i = 0; i < Math.min(n, cols.length); i++) for (let k = 0; k < amounts[i]; k++) out.push(cols[i]);
    return out;
  }

  hand() { return Array.from({ length: this.lv.slots }, () => this.stack()); }
}

/**
 * 한 판 (sim.play와 같은 순서). 부활·아이템·미리 보기 없음, 첫 실패 = 실패.
 *
 * 쓰는 법: place(slot, cell) → current에 재생할 연출이 있으면 보여 준 뒤 advance() → current가 null이 될 때까지 반복.
 * 연출 중에도 place()를 부를 수 있다. 손패는 (레벨, 시드)로만 정해진다.
 * placements의 (k, slot, cell)만 있으면 replay()로 같은 판을 그대로 되살릴 수 있다(연쇄 중 놓기 포함).
 */
export class Game {
  constructor(level, seed, { trace = null, onPlacement = null, gameQueue = false } = {}) {
    this.level = level;
    this.seed = String(seed);
    this.trace = trace;
    this.onPlacement = onPlacement;
    this.board = new Board(level.cols, level.rows, level.cells, trace, gameQueue);
    this.boardStart = this.board.snapshot();
    this.dealer = new Dealer(level, new PyRandom(seed));
    this.status = null;       // null | "clear" | "fail"
    this.current = null;      // 지금 보여 줄 연출(Board.step의 반환값)
    this.placements = [];
    this.actions = [];        // 게임 action_log 토큰
    this.steps = 0;           // 직전 놓기 뒤로 advance()한 횟수
    this._deal();
  }

  get score() { return this.board.score; }
  get goal() { return this.level.total; }

  _deal() {
    this.hand = this.dealer.hand();
    this.actions.push("deal:" + this.hand.map(encode).join(","));
    if (this.trace) this.trace("D " + this.hand.map(encode).join(","));
  }

  canPlace(slot, cell) {
    return !this.status && !!this.hand[slot] && this.board.st[cell]?.length === 0;
  }

  place(slot, cell, extra = {}) {
    if (!this.canPlace(slot, cell)) throw new Error(`놓을 수 없음: slot ${slot}, cell ${cell}`);
    const b = this.board, stack = this.hand[slot], wasBusy = b.busy();
    const rec = { n: this.placements.length + 1, k: this.steps, slot, cell, idx: b.idx[cell], stack: encode(stack),
                  midChain: wasBusy, score: b.score, empty: b.openCount(), ...extra };
    this.steps = 0;
    this.hand[slot] = null;
    this.actions.push(`p:${slot + 1}→${b.idx[cell]}`);
    if (this.trace) this.trace(`P ${cell} ${encode(stack)}`);
    b.put(cell, stack);
    let dealt = false;
    if (this.hand.every((h) => h === null)) {
      // 3개를 다 놓은 순간 지급: 이번 수의 연쇄가 돌기 전 점수로 새 색을 정한다
      rec.newColors = this.dealer.update(b.score);
      if (this.trace) this.trace("U " + rec.newColors.join(","));
      this._deal();
      dealt = true;
    }
    this.placements.push(rec);
    if (!wasBusy) this._step();
    if (this.onPlacement) this.onPlacement(rec);
    return { dealt };
  }

  /** 지금 연출이 끝났음을 알리고 다음 연출을 받는다 */
  advance() {
    if (!this.board.busy()) return null;
    this.steps++;
    return this._step();
  }

  _step() {
    const b = this.board;
    this.current = b.step();
    if (this.trace) this.trace(`S ${this.current ? 1 : 0} ${b.score} ${b.snapshot()}`);
    if (!this.current) {
      // JudgeEnd: 연쇄가 다 끝난 뒤 한 번. 클리어를 먼저 본다
      if (b.score >= this.level.total) this.status = "clear";
      else if (b.openCount() === 0) this.status = "fail";
    }
    return this.current;
  }

  actionLog() { return this.actions.join(" | "); }
}

/** 기록된 수 [{k, slot, cell}]를 다시 두어 같은 상태의 Game을 만든다 (이어 하기·검증용) */
export function replay(level, seed, moves, opts) {
  const g = new Game(level, seed, opts);
  for (const m of moves) {
    for (let i = 0; i < m.k; i++) g.advance();
    g.place(m.slot, m.cell);
  }
  return g;
}
