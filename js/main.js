// 화면(view)과 규칙(rules), 참가자 진행(session)을 잇는다.
// 참가자:  주소 그대로(아이디 입력) 또는 ?p=아이디(미리 채움). 정해진 순서로 판마다 한 번씩. 창을 닫아도 그 자리에서 이어진다
// 시험용:  ?level=N_105  판 하나를 골라 두기. &seed=123 손패 고정, &test=0 아래 줄 숨김. 기록하지 않는다
import { BOARDS } from "./boards.js";
import { PARTICIPANTS } from "./participants.js";
import { practiceGame } from "./practice.js";
import { replay } from "./rules.js";
import { Session } from "./session.js";
import { View } from "./view.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let game, clock = 0, pumping = false, run = 0;
let onEnd = () => {}, onPlacement = null;
const elapsed = () => Math.round(performance.now() - clock);      // 이 판을 연 뒤의 시간(닫혀 있던 시간은 빼고)

const view = new View($("cv"), {
  isOpen: (c) => game.board.isOpen(c),
  goalPoint: () => {
    const g = $("goal").getBoundingClientRect(), c = $("cv").getBoundingClientRect();
    return [g.left + g.width / 2 - c.left, g.top + g.height / 2 - c.top];
  },
  onDrop: (slot, cell, info) => {
    if (!game.canPlace(slot, cell)) { view.sendBack(slot); return; }
    const { dealt } = game.place(slot, cell, { t: elapsed(), ...info });
    view.land(slot, cell);
    if (dealt) view.setHand(game.hand);
    pump();
  },
});

/** 연출을 하나씩 보여 주고 규칙을 한 걸음씩 진행한다. 도는 동안에도 놓을 수 있다. */
async function pump() {
  if (pumping) return;
  pumping = true;
  const me = run;
  if (game.current) await view.tween(0.1);          // 놓은 스택이 바닥에 닿은 뒤 시작
  while (me === run && game.current) {
    if (!(await view.play(game.current))) break;
    game.advance();
    showScore();
  }
  if (me !== run) return;
  pumping = false;
  if (!game.status) return;
  view.stop();
  onEnd();
}

function showScore() {
  $("goalText").textContent = `${game.score}/${game.goal}`;
  $("fill").style.width = `${Math.min(100, (100 * game.score) / game.goal)}%`;
}

/** 안내 창. 버튼을 누르면 닫히고, 누른 버튼(true = 첫 번째)을 돌려준다 */
function card(title, html, main, sub = "") {
  $("cardTitle").textContent = title;
  $("cardText").innerHTML = html;                   // 이 파일 안의 고정 문구만 넣는다
  $("cardMain").textContent = main;
  $("cardMain").hidden = !main;
  $("cardSub").textContent = sub;
  $("cardSub").hidden = !sub;
  $("card").hidden = false;
  return new Promise((res) => {
    const done = (v) => { $("card").hidden = true; res(v); };
    $("cardMain").onclick = () => done(true);
    $("cardSub").onclick = () => done(false);
  });
}

function open(name, seed, moves = []) {
  const level = BOARDS.find((b) => b.name === name);
  if (!level) throw new Error(`없는 판입니다: ${name}`);
  show(replay(level, seed, moves.map(([k, slot, cell]) => ({ k, slot, cell })), { gameQueue: true }),
       moves.length ? moves[moves.length - 1][3] : 0);
}

function show(g, t = 0) {
  run++;
  pumping = false;
  game = g;
  // 이미 판에 반영된 이동은 다시 보여 주지 않는다
  while (game.current?.type === "move") game.advance();
  game.onPlacement = onPlacement;
  clock = performance.now() - t;
  showScore();
  view.load(game.level, game.board.st);
  view.setHand(game.hand);
  view.enabled = true;
  window.__puzzle = { game, view };                 // 시험용
  if (game.current || game.status) pump();
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const resultText = () => (game.status === "clear" ? ["클리어!", "목표를 채웠습니다"] : ["실패", "놓을 칸이 없습니다"]);

// ── 참가자 ──
/** 테스터 아이디를 받고 그 사람의 진행을 불러온다. 링크에 아이디가 있으면 미리 채워 둔다 */
async function signIn() {
  let id = params.get("p") ?? "", note = "";
  while (true) {
    const p = card("퍼즐 맞추기", `<p>받은 테스터 아이디를 입력해 주세요.</p>
      <input id="pid" aria-label="테스터 아이디" placeholder="테스터 아이디" maxlength="20" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
      <p id="note" role="alert"></p>`, "시작하기");
    $("pid").value = id;
    $("note").textContent = note;
    $("pid").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) $("cardMain").click(); };
    await p;
    id = $("pid").value.trim().toLowerCase();
    $("pid").blur();
    if (!Object.hasOwn(PARTICIPANTS, id)) { note = id ? "없는 아이디입니다. 다시 확인해 주세요." : "아이디를 입력해 주세요."; continue; }
    card("잠시만 기다려 주세요", "<p>기록을 확인하고 있습니다.</p>", "");
    const s = new Session(id, PARTICIPANTS[id]);
    try { await s.restore(); } catch (e) { console.error(e); note = "기록 서버에 연결하지 못했습니다. 인터넷을 확인하고 다시 눌러 주세요."; continue; }
    // 새로고침하거나 주소를 저장해도 같은 아이디로 이어지게
    const u = new URL(location.href);
    u.searchParams.set("p", id);
    history.replaceState(null, "", u);
    $("card").hidden = true;
    return s;
  }
}

/** 짧은 연습 판. 목표를 채울 때까지 다시 한다. 둔 수는 기록하지 않고, 걸린 시간과 횟수만 돌려준다 */
async function practice() {
  const t0 = performance.now();
  $("pos").textContent = "연습 · 노란 스택을 노란 스택 옆에 놓으세요";
  for (let tries = 1; ; tries++) {
    const ended = new Promise((r) => { onEnd = r; });
    show(practiceGame());
    await ended;
    await wait(500);
    if (game.status === "clear") return { tries, placements: game.placements.length, t: Math.round(performance.now() - t0) };
    await card("다시 해 볼까요?", "<p>빈 칸이 없어지면 실패입니다. 같은 색 옆에 놓아 보세요.</p>", "다시 하기");
  }
}

async function participant() {
  $("goal").hidden = true;
  const s = await signIn();
  window.__session = s;
  if (s.finished) return goodbye(s);
  s.log("session", { ua: /iPhone|iPad/.test(navigator.userAgent) ? "ios" : /Android/.test(navigator.userAgent) ? "android" : "other",
                     w: innerWidth, h: innerHeight, dpr: devicePixelRatio, memoryOnly: s.memoryOnly, done: s.state.done });
  // 같은 링크를 다른 창에서도 열면 기록이 섞이므로 먼저 연 창을 멈춘다
  window.addEventListener("storage", (e) => {
    if (e.key !== s.key) return;
    view.enabled = false;
    run++;
    s.flush = async () => false;
    s.save = () => {};
    card("다른 창에서 열렸습니다", "<p>이 창은 닫아 주세요.</p>", "");
  });
  $("goal").hidden = false;
  $("pos").hidden = false;
  let practiced;
  if (s.state.done === 0 && !s.state.moves.length) {
    practiced = await practice();
    await card("연습 끝!", `<ul><li>같은 색 10장이 모이면 사라집니다.</li><li>위쪽 목표를 채우면 클리어, 빈 칸이 없어지면 실패입니다.</li>
                 <li>판마다 한 번만 합니다. 모두 ${s.total}판입니다.</li></ul>`, "1번째 판 시작");
  } else await card("이어서 하기", `<p>${s.total}판 중 ${s.state.done}판을 마쳤습니다.</p>`, "이어서 하기");
  document.addEventListener("visibilitychange", () => { if (!game.status) s.log(document.hidden ? "hide" : "show", { t: elapsed() }); });
  onPlacement = (rec) => s.placed({ ...rec, hand: rec.newColors ? game.actions.at(-1) : undefined });

  while (!s.finished) {
    const { level, seed } = s.current, moves = s.state.moves;
    $("pos").textContent = `${s.state.done + 1} / ${s.total}`;
    const ended = new Promise((r) => { onEnd = r; });
    open(level, seed, moves);
    s.log(moves.length ? "resume" : "start", { seed, moves: moves.length, board: moves.length ? undefined : game.boardStart,
                                               hand: moves.length ? undefined : game.actions[0], practice: practiced });
    practiced = undefined;
    await ended;
    s.ended({ result: game.status, score: game.score, goal: game.goal, placements: game.placements.length, t: elapsed(),
              seed, gameQueue: true, actionLog: game.actionLog(), finalBoard: game.board.snapshot() });
    await wait(600);
    if (s.finished) break;
    const [title, text] = resultText();
    await card(title, `<p>${text}</p><p>${s.state.done} / ${s.total}판 완료. 쉬었다 해도 됩니다. 같은 아이디로 다시 들어오면 이어집니다.</p>`, "다음 판");
  }
  await goodbye(s);
}

async function goodbye(s) {
  while (!(await s.flushAll())) {
    await card("마지막 기록을 보내지 못했습니다", "<p>인터넷을 확인한 뒤 다시 보내 주세요. 창을 닫지 말아 주세요.</p>", "다시 보내기");
  }
  card("모두 끝났습니다", `<p>${s.total}판을 모두 마쳤습니다. 감사합니다.</p><p>이제 창을 닫아도 됩니다.</p>`, "");
}

// ── 시험용 ──
function tester() {
  const go = (name) => {
    const u = new URL(location.href);
    u.searchParams.set("level", name);
    u.searchParams.delete("seed");
    history.replaceState(null, "", u);
    begin(name);
  };
  const begin = (name, seed) => {
    seed = seed ?? String(crypto.getRandomValues(new Uint32Array(1))[0]);
    $("card").hidden = true;
    open(name, seed);
    $("level").value = name;
    $("info").textContent = `시드 ${seed}`;
  };
  const again = () => begin(game.level.name, new URLSearchParams(location.search).get("seed"));
  onEnd = async () => {
    const me = run;
    await wait(600);
    if (me !== run) return;
    const [title, text] = resultText();
    if (await card(title, `<p>${text}</p>`, "다시 하기", "다음 판")) again();
    else go(BOARDS[(BOARDS.indexOf(game.level) + 1) % BOARDS.length].name);
  };
  $("test").hidden = params.get("test") === "0";
  for (const b of BOARDS) $("level").add(new Option(`${b.name} (${b.colors.length + b.milestones.length}색)`, b.name));
  $("level").onchange = (e) => go(e.target.value);
  $("again").onclick = again;
  begin(params.get("level"), params.get("seed"));
}

try {
  if (params.has("level")) tester();
  else {
    $("test").hidden = true;
    await participant();
  }
} catch (e) {
  $("err").textContent = e.message;
  $("err").hidden = false;
  console.error(e);
}
