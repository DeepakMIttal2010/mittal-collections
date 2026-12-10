// Snake rules: pure functions, no React, no timers, no Math.random (the RNG is passed in), so the
// whole game can be tested deterministically. States are never mutated; every function returns a new one.
//
// Finalized spec: 20x20 board, start length 3, start 180 ms per move, every 5 foods 10 ms faster down
// to 100 ms, +10 per food, wall or own body = game over (no wrap-around), full board = win, 450 points = win,
// a 180-degree reverse is ignored. There are NO levels here (not owner-approved yet).

export const GRID_SIZE = 20;
export const START_LENGTH = 3;
export const START_TICK_MS = 180;
export const MIN_TICK_MS = 100;
export const TICK_STEP_MS = 10;
export const FOODS_PER_SPEEDUP = 5;
export const POINTS_PER_FOOD = 10;
export const BEST_SCORE_KEY = "mc-snake-best-score";

// Levels: one per 50 points, 9 in all. They change NOTHING about the speed rule above (that keeps stepping every
// 5 foods); Level 9 starts at 400 points, which is also where the speed reaches its 100 ms floor. Completing
// Level 9 (450 points) wins the game.
export const LEVEL_COUNT = 9;
export const POINTS_PER_LEVEL = 50;
export const WIN_SCORE = LEVEL_COUNT * POINTS_PER_LEVEL;

export const levelForScore = (score) => Math.min(LEVEL_COUNT, Math.floor(Math.max(0, score) / POINTS_PER_LEVEL) + 1);

const DELTAS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };

const same = (a, b) => a.x === b.x && a.y === b.y;

// Interval between moves after `foodsEaten` foods: 180 ms, 10 ms less every 5 foods, floor 100 ms.
export const tickInterval = (foodsEaten) =>
  Math.max(MIN_TICK_MS, START_TICK_MS - Math.floor(foodsEaten / FOODS_PER_SPEEDUP) * TICK_STEP_MS);

// A random free cell (never one the snake occupies), or null when the board is full.
// rng() returns a number in [0, 1). Cells are listed row by row, so rng 0 picks the first free cell.
function spawnFood(snake, rng) {
  const taken = new Set(snake.map((c) => `${c.x},${c.y}`));
  const free = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (!taken.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (free.length === 0) return null;
  const index = Math.min(free.length - 1, Math.floor(rng() * free.length));
  return free[index];
}

export function createGame(rng) {
  const midY = Math.floor(GRID_SIZE / 2);
  const headX = Math.floor(GRID_SIZE / 2);
  const snake = Array.from({ length: START_LENGTH }, (_, i) => ({ x: headX - i, y: midY }));
  return {
    snake, // head first
    dir: "right", // direction of the last move
    queued: null, // direction chosen since the last move, applied on the next one
    food: spawnFood(snake, rng),
    score: 0,
    foodsEaten: 0,
    status: "ready", // ready | running | paused | over | won
    reason: null, // why it is over: "wall" | "self"
  };
}

export const startGame = (state) => (state.status === "ready" ? { ...state, status: "running" } : state);

export const pauseGame = (state) => (state.status === "running" ? { ...state, status: "paused" } : state);

export function togglePause(state) {
  if (state.status === "running") return { ...state, status: "paused" };
  if (state.status === "paused") return { ...state, status: "running" };
  return state;
}

// Remember the player's next direction. A reverse of the direction the snake last MOVED in is ignored,
// so two quick key presses inside one tick (up, then left) can never fold the snake onto itself.
export function turn(state, direction) {
  if (!DELTAS[direction]) return state;
  if (direction === OPPOSITE[state.dir]) return state;
  if (state.queued === direction) return state;
  return { ...state, queued: direction };
}

export function step(state, rng) {
  if (state.status !== "running") return state;

  const dir = state.queued || state.dir;
  const delta = DELTAS[dir];
  const head = state.snake[0];
  const next = { x: head.x + delta.x, y: head.y + delta.y };

  if (next.x < 0 || next.y < 0 || next.x >= GRID_SIZE || next.y >= GRID_SIZE) {
    return { ...state, dir, queued: null, status: "over", reason: "wall" };
  }

  const eating = state.food !== null && same(next, state.food);
  // The tail cell is free again after this move, unless the snake grows and keeps it.
  const body = eating ? state.snake : state.snake.slice(0, -1);
  if (body.some((c) => same(c, next))) {
    return { ...state, dir, queued: null, status: "over", reason: "self" };
  }

  const snake = [next, ...body];
  if (!eating) return { ...state, snake, dir, queued: null };

  const score = state.score + POINTS_PER_FOOD;
  const foodsEaten = state.foodsEaten + 1;
  if (score >= WIN_SCORE) {
    return { ...state, snake, dir, queued: null, food: null, score, foodsEaten, status: "won", reason: "levels" };
  }
  const food = spawnFood(snake, rng);
  if (food === null) {
    return { ...state, snake, dir, queued: null, food: null, score, foodsEaten, status: "won" };
  }
  return { ...state, snake, dir, queued: null, food, score, foodsEaten };
}

// ---- best score (browser storage; every call survives blocked/odd storage) ----

export function readBestScore(storage) {
  try {
    const value = Number(storage?.getItem(BEST_SCORE_KEY));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

// Stores `score` only if it beats the saved best; returns the best score either way.
export function saveBestScore(storage, score) {
  const best = Math.max(readBestScore(storage), score);
  if (best > readBestScore(storage)) {
    try {
      storage.setItem(BEST_SCORE_KEY, String(best));
    } catch {
      // not remembered, the game still works
    }
  }
  return best;
}

// What to do once the game has ended. Game Over and You Win both save the best score, but only a real
// Game Over is reported as snake_game_over (a win is not a game over).
export function gameEndEffects(status) {
  return {
    saveBest: status === "over" || status === "won",
    reportGameOver: status === "over",
  };
}
