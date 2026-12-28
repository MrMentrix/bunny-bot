// The daily 6x6 sudoku: boxes are 3 wide and 2 high. A board is an array of 36 numbers, 0 = empty. Everything follows from the date, so the puzzle is the same for everyone.
export const SIZE = 6;
export const CELLS = SIZE * SIZE;

function randomFrom(text) {
  let seed = 2166136261;
  for (const ch of text) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const rowOf = (i) => Math.floor(i / SIZE);
const boxOf = (i) => Math.floor(rowOf(i) / 2) * 2 + Math.floor((i % SIZE) / 3);
const PEERS = Array.from({ length: CELLS }, (_, i) => Array.from({ length: CELLS }, (_, j) => j).filter((j) => j !== i && (rowOf(i) === rowOf(j) || i % SIZE === j % SIZE || boxOf(i) === boxOf(j))));
const optionsFor = (board, i) => [1, 2, 3, 4, 5, 6].filter((v) => PEERS[i].every((p) => board[p] !== v));

// Fills the board and calls found() for each solution, until it returns true.
function solve(board, found, order = (v) => v) {
  let best = -1;
  let options = null;
  for (let i = 0; i < CELLS; i++) {
    if (board[i]) continue;
    const own = optionsFor(board, i);
    if (!options || own.length < options.length) [best, options] = [i, own];
    if (!own.length) return false;
  }
  if (best < 0) return found([...board]);
  for (const v of order(options)) {
    board[best] = v;
    const stop = solve(board, found, order);
    board[best] = 0;
    if (stop) return true;
  }
  return false;
}
export function countSolutions(board, max = 2) {
  let n = 0;
  solve([...board], () => ++n >= max);
  return n;
}

// Hard: squares are emptied until no further one can go without a second solution. The best of a few tries (fewest clues) is used.
export function puzzleFor(date) {
  const random = randomFrom(`bunny sudoku ${date}`);
  let best = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    let solution = null;
    solve(Array(CELLS).fill(0), (board) => Boolean((solution = board)), (v) => shuffled(v, random));
    const clues = [...solution];
    for (const i of shuffled(clues.keys(), random)) {
      const value = clues[i];
      clues[i] = 0;
      if (countSolutions(clues) > 1) clues[i] = value;
    }
    if (!best || clues.filter(Boolean).length < best.clues.filter(Boolean).length) best = { clues, solution };
  }
  return best;
}

// "B3": column letter and row number, as written around the board.
export const cellName = (i) => `${"ABCDEF"[i % SIZE]}${rowOf(i) + 1}`;
