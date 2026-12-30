// 참가자 한 명의 진행 상황과 기록. 화면과 규칙은 모른다.
// 진행 = done(끝낸 판 수) + moves(지금 판에 둔 수). 휴대폰(localStorage)과 기록 서버 중 더 앞선 쪽을 쓴다.
// 기록(이벤트)은 휴대폰에 먼저 쌓고, 서버가 받았다고 답한 것만 지운다.
import { LOG_URL } from "./config.js";

const FLUSH_MS = 10000, BATCH = 60;

export class Session {
  constructor(code, info) {
    this.code = code;
    this.info = info;
    this.key = `puzzle.${code}`;
    this.state = { done: 0, moves: [], queue: [] };
    this.memoryOnly = false;
    this.sending = null;
  }

  _read() {
    try {
      const s = localStorage.getItem(this.key);
      return s ? JSON.parse(s) : null;
    } catch { this.memoryOnly = true; return null; }
  }

  save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.state)); this.memoryOnly = false; }
    catch { this.memoryOnly = true; }
  }

  /** 저장된 진행을 불러온다. 휴대폰에도 서버에도 물어볼 수 없으면 오류(처음인지 알 수 없으므로 시작하지 않는다) */
  async restore() {
    const local = this._read();
    if (local) this.state = local;
    let remote = null;
    try {
      const r = await fetch(`${LOG_URL}?p=${this.code}`, { signal: AbortSignal.timeout?.(10000), cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      remote = await r.json();
      if (!Number.isInteger(remote.done)) throw new Error("bad reply");
    } catch (e) {
      if (!local) throw new Error("기록 서버에 연결하지 못했습니다. 인터넷을 확인하고 다시 열어 주세요.", { cause: e });
    }
    const s = this.state;
    if (remote && (remote.done > s.done || (remote.done === s.done && remote.moves.length > s.moves.length))) {
      s.done = remote.done;
      s.moves = remote.moves;
    }
    this.save();
    setInterval(() => this.flush(), FLUSH_MS);
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.flush(true); });
    window.addEventListener("online", () => this.flush());
  }

  get total() { return this.info.order.length; }
  get finished() { return this.state.done >= this.total; }
  get current() { const [level, seed] = this.info.order[this.state.done]; return { level, seed }; }

  log(type, data = {}) {
    const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    const pos = Math.min(this.state.done, this.total - 1);
    this.state.queue.push({ id, p: this.code, pid: this.info.id, type, pos: this.state.done + 1,
                            level: this.info.order[pos][0], at: new Date().toISOString(), ...data });
    this.save();
  }

  /** 한 수: 진행과 기록을 한 번에 저장(그래서 새로고침해도 무를 수 없다) */
  placed(rec) {
    this.state.moves.push([rec.k, rec.slot, rec.cell, rec.t]);
    this.log("place", rec);
  }

  ended(data) {
    this.log("end", data);
    this.state.done++;
    this.state.moves = [];
    this.save();
    this.flush();
  }

  get unsent() { return this.state.queue.length; }

  /** leaving: 화면이 가려지는 순간. 답을 기다릴 수 없으므로 지우지 않는다(서버가 id로 중복을 거른다) */
  flush(leaving = false) {
    const batch = this.state.queue.slice(0, BATCH);
    if (!batch.length) return Promise.resolve(true);
    const body = JSON.stringify({ events: batch });
    if (leaving) { navigator.sendBeacon?.(LOG_URL, body); return Promise.resolve(false); }
    this.sending ??= (async () => {
      try {
        // 머리글을 붙이지 않아야(text/plain) 구글 Apps Script가 받는다
        const r = await fetch(LOG_URL, { method: "POST", body, signal: AbortSignal.timeout?.(30000) });
        const ok = r.ok && (await r.json()).ok === true;
        if (ok) {
          const sent = new Set(batch.map((e) => e.id));
          this.state.queue = this.state.queue.filter((e) => !sent.has(e.id));
          this.save();
        }
        return ok;
      } catch { return false; } finally { this.sending = null; }
    })();
    return this.sending;
  }

  async flushAll() {
    while (this.unsent) if (!(await this.flush())) return false;
    return true;
  }
}
