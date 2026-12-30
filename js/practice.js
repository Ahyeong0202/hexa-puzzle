// 연습 판: 두 번 놓으면 끝나는 아주 작은 판. 기록하지 않고 몇 번이든 다시 할 수 있다. 손패는 항상 같다.
import { Game } from "./rules.js";

const Y = 1, R = 2, B = 0;
const LEVEL = {
  name: "연습", cols: 3, rows: 3, slots: 3, total: 10,
  cells: [[1, []], [3, [R, R, Y, Y, Y, Y]], [4, []], [5, [B, B]], [6, []], [7, []], [8, []]],
  colors: [Y, R, B], single: [0.4], distinct: [2], thresholds: [], milestones: [],
};
const HAND = [[Y, Y, Y], [B, B], [Y, Y, Y]];

export function practiceGame() {
  const g = new Game(LEVEL, 0, { gameQueue: true });
  g.dealer.hand = () => HAND.map((s) => s.slice());
  g.hand = g.dealer.hand();
  return g;
}
