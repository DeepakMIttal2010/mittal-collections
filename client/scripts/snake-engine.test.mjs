// Snake game engine (src/game/snakeEngine.js): pure rules, no React, no timers, injected RNG.
// Finalized spec: 20x20 board, start length 3, start 180 ms, every 5 foods 10 ms faster down to 100 ms,
// +10 per food, wall = game over (no wrap), self hit = game over, full board = win,
// 180-degree reverse blocked. Levels are NOT part of this engine (not owner-approved yet).
//   node --test scripts/snake-engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import {
  GRID_SIZE,
  START_LENGTH,
  START_TICK_MS,
  MIN_TICK_MS,
  POINTS_PER_FOOD,
  createGame,
  tickInterval,
  startGame,
  togglePause,
  pauseGame,
  turn,
  step,
  readBestScore,
  saveBestScore,
  gameEndEffects,
  LEVEL_COUNT,
  POINTS_PER_LEVEL,
  WIN_SCORE,
  levelForScore,
} from "../src/game/snakeEngine.js";

// Small deterministic RNG (mulberry32) so every run is the same.
const seeded = (seed) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const cellKey = (c) => `${c.x},${c.y}`;
const running = (overrides = {}) => ({ ...startGame(createGame(() => 0.5)), ...overrides });

test("constants match the finalized spec", () => {
  assert.equal(GRID_SIZE, 20);
  assert.equal(START_LENGTH, 3);
  assert.equal(START_TICK_MS, 180);
  assert.equal(MIN_TICK_MS, 100);
  assert.equal(POINTS_PER_FOOD, 10);
});

test("new game: 3 blocks, moving right, score 0, ready, food off the snake", () => {
  const g = createGame(seeded(1));
  assert.equal(g.snake.length, 3);
  assert.equal(g.dir, "right");
  assert.equal(g.score, 0);
  assert.equal(g.foodsEaten, 0);
  assert.equal(g.status, "ready");
  const [head, second] = g.snake;
  assert.equal(second.x, head.x - 1);
  assert.equal(second.y, head.y);
  assert.ok(!g.snake.some((c) => cellKey(c) === cellKey(g.food)));
});

test("speed: 180 ms, 10 ms faster every 5 foods, never below 100 ms", () => {
  assert.equal(tickInterval(0), 180);
  assert.equal(tickInterval(4), 180);
  assert.equal(tickInterval(5), 170);
  assert.equal(tickInterval(9), 170);
  assert.equal(tickInterval(10), 160);
  assert.equal(tickInterval(40), 100);
  assert.equal(tickInterval(41), 100);
  assert.equal(tickInterval(500), 100);
});

test("a step moves the snake one cell and keeps its length", () => {
  const g = running();
  const next = step(g, () => 0.5);
  assert.equal(next.snake.length, g.snake.length);
  assert.equal(next.snake[0].x, g.snake[0].x + 1);
  assert.equal(next.snake[0].y, g.snake[0].y);
  assert.equal(cellKey(next.snake[1]), cellKey(g.snake[0]));
  assert.notStrictEqual(next, g); // immutable
  assert.equal(g.snake[0].x, 10); // input untouched
});

test("no movement unless the game is running", () => {
  for (const status of ["ready", "paused", "over", "won"]) {
    const g = { ...createGame(() => 0.5), status };
    assert.strictEqual(step(g, () => 0.5), g, status);
  }
});

test("eating food: +10 score, grows by one, speed counter moves, new food off the snake", () => {
  const base = running();
  const head = base.snake[0];
  const g = { ...base, food: { x: head.x + 1, y: head.y } };
  const next = step(g, seeded(7));
  assert.equal(next.score, 10);
  assert.equal(next.foodsEaten, 1);
  assert.equal(next.snake.length, 4);
  assert.ok(!next.snake.some((c) => cellKey(c) === cellKey(next.food)));
  assert.equal(next.status, "running");
});

test("food never spawns on the snake, whatever the random numbers are", () => {
  for (let seed = 1; seed <= 60; seed++) {
    let g = running();
    const rng = seeded(seed);
    for (let i = 0; i < 40 && g.status === "running"; i++) {
      // Aim the snake at the food each tick so it keeps eating and growing.
      const head = g.snake[0];
      g = { ...g, food: { x: head.x + (g.dir === "right" ? 1 : g.dir === "left" ? -1 : 0), y: head.y + (g.dir === "down" ? 1 : g.dir === "up" ? -1 : 0) } };
      g = step(g, rng);
      if (g.status === "running") {
        assert.ok(!g.snake.some((c) => cellKey(c) === cellKey(g.food)), `seed ${seed} tick ${i}`);
      }
    }
  }
});

test("food spawn picks from the free cells only (rng 0 -> first free cell, rng ~1 -> last free cell)", () => {
  const g = createGame(() => 0);
  assert.deepEqual(g.food, { x: 0, y: 0 });
  const last = createGame(() => 0.999999);
  assert.deepEqual(last.food, { x: 19, y: 19 });
});

test("turning: sideways is accepted, a 180-degree reverse is ignored", () => {
  let g = running();
  g = turn(g, "left"); // moving right: reverse -> ignored
  assert.equal(step(g, () => 0.5).dir, "right");
  g = turn(running(), "up");
  const moved = step(g, () => 0.5);
  assert.equal(moved.dir, "up");
  assert.equal(moved.snake[0].y, g.snake[0].y - 1);
});

test("two quick turns inside one tick cannot reverse the snake onto itself", () => {
  // Moving right: 'up' then 'left' before the tick. Left is the reverse of the CURRENT direction -> ignored.
  let g = running();
  g = turn(g, "up");
  g = turn(g, "left");
  const moved = step(g, () => 0.5);
  assert.equal(moved.dir, "up");
  assert.equal(moved.status, "running");
});

test("wall hit is game over on every side (no wrap-around)", () => {
  const cases = [
    { dir: "right", head: { x: 19, y: 10 }, body: [{ x: 18, y: 10 }, { x: 17, y: 10 }] },
    { dir: "left", head: { x: 0, y: 10 }, body: [{ x: 1, y: 10 }, { x: 2, y: 10 }] },
    { dir: "up", head: { x: 10, y: 0 }, body: [{ x: 10, y: 1 }, { x: 10, y: 2 }] },
    { dir: "down", head: { x: 10, y: 19 }, body: [{ x: 10, y: 18 }, { x: 10, y: 17 }] },
  ];
  for (const c of cases) {
    const g = running({ dir: c.dir, snake: [c.head, ...c.body], food: { x: 5, y: 5 } });
    const next = step(g, () => 0.5);
    assert.equal(next.status, "over", c.dir);
    assert.equal(next.reason, "wall", c.dir);
    assert.deepEqual(next.snake, g.snake, `${c.dir}: snake stays where it hit`);
  }
});

test("hitting its own body is game over", () => {
  // A hook shape: head moving left runs into the body.
  const snake = [
    { x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 3, y: 5 },
  ];
  // (4,5) is a body cell that is NOT the tail (the tail is (3,5)), so the move left is a collision.
  const g = running({ dir: "left", snake, food: { x: 15, y: 15 } });
  const next = step(g, () => 0.5);
  assert.equal(next.status, "over");
  assert.equal(next.reason, "self");
});

test("moving into the cell the tail is leaving is allowed (not a collision)", () => {
  // 2x2 loop: head (5,5) moving down into (5,6)... tail currently at (5,6)? build a tight square of 4.
  const snake = [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }, { x: 5, y: 6 }];
  const g = running({ dir: "down", snake, food: { x: 15, y: 15 } });
  const next = step(g, () => 0.5);
  assert.equal(next.status, "running");
  assert.deepEqual(next.snake[0], { x: 5, y: 6 });
});

test("filling the whole board is a win", () => {
  // Serpentine path over all 400 cells; snake covers the first 399, food on the last one.
  const path = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let i = 0; i < GRID_SIZE; i++) path.push({ x: y % 2 === 0 ? i : GRID_SIZE - 1 - i, y });
  }
  const snake = path.slice(0, 399).reverse(); // head = path[398], tail = path[0]
  const head = snake[0];
  const food = path[399];
  assert.deepEqual(head, { x: 1, y: 19 });
  assert.deepEqual(food, { x: 0, y: 19 });
  const g = running({ snake, dir: "left", food, score: 3980, foodsEaten: 398 });
  const next = step(g, () => 0.5);
  assert.equal(next.status, "won");
  assert.equal(next.snake.length, 400);
  assert.equal(next.score, 3990);
  assert.strictEqual(step(next, () => 0.5), next); // nothing moves after a win
});

test("pause and resume only work on a game in progress", () => {
  const r = running();
  const p = togglePause(r);
  assert.equal(p.status, "paused");
  assert.equal(togglePause(p).status, "running");
  assert.equal(pauseGame(r).status, "paused");
  const over = { ...r, status: "over" };
  assert.strictEqual(togglePause(over), over);
  assert.strictEqual(pauseGame(over), over);
  const ready = createGame(() => 0.5);
  assert.strictEqual(pauseGame(ready), ready);
  assert.equal(startGame(ready).status, "running");
});

test("restart (a fresh game) resets score and snake", () => {
  const dirty = { ...running(), score: 120, foodsEaten: 12, status: "over" };
  const fresh = createGame(() => 0.5);
  assert.equal(fresh.score, 0);
  assert.equal(fresh.snake.length, 3);
  assert.equal(fresh.status, "ready");
  assert.notEqual(dirty.score, fresh.score);
});

test("same random numbers give the same game (deterministic)", () => {
  const play = () => {
    const rng = seeded(42);
    let g = startGame(createGame(rng));
    const trail = [];
    for (let i = 0; i < 30; i++) {
      if (i === 5) g = turn(g, "down");
      if (i === 12) g = turn(g, "left");
      g = step(g, rng);
      trail.push(cellKey(g.snake[0]) + "|" + cellKey(g.food) + "|" + g.status);
    }
    return trail.join(";");
  };
  assert.equal(play(), play());
});

test("best score: reads safely, only ever goes up, survives broken storage", () => {
  const mem = () => {
    const data = {};
    return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
  };
  const s = mem();
  assert.equal(readBestScore(s), 0);
  assert.equal(saveBestScore(s, 50), 50);
  assert.equal(saveBestScore(s, 30), 50);
  assert.equal(readBestScore(s), 50);
  assert.equal(saveBestScore(s, 80), 80);
  const junk = mem();
  junk.setItem("mc-snake-best-score", "not a number");
  assert.equal(readBestScore(junk), 0);
  junk.setItem("mc-snake-best-score", "-5");
  assert.equal(readBestScore(junk), 0);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readBestScore(broken), 0);
  assert.equal(saveBestScore(broken, 40), 40); // does not throw
  assert.equal(readBestScore(null), 0);
});

test("game end: Game Over saves the best score AND reports snake_game_over; You Win saves the best score but is NOT a Game Over", () => {
  assert.deepEqual(gameEndEffects("over"), { saveBest: true, reportGameOver: true });
  assert.deepEqual(gameEndEffects("won"), { saveBest: true, reportGameOver: false });
  for (const status of ["ready", "running", "paused"]) {
    assert.deepEqual(gameEndEffects(status), { saveBest: false, reportGameOver: false }, status);
  }
});

test("levels: 9 levels, one per 50 points, Level 9 from 400 (clamped, never a 10th)", () => {
  assert.equal(LEVEL_COUNT, 9);
  assert.equal(POINTS_PER_LEVEL, 50);
  assert.equal(WIN_SCORE, 450);
  const expected = [[0, 1], [10, 1], [49, 1], [50, 2], [99, 2], [100, 3], [149, 3], [150, 4], [350, 8], [399, 8], [400, 9], [449, 9], [450, 9], [9999, 9]];
  for (const [score, level] of expected) assert.equal(levelForScore(score), level, "score " + score);
});

test("speed rule is untouched by levels: 180 ms start, -10 ms per 5 foods, 100 ms floor (reached at 40 foods = 400 points = Level 9)", () => {
  assert.equal(tickInterval(0), 180);
  assert.equal(tickInterval(5), 170);
  assert.equal(tickInterval(39), 110);
  assert.equal(tickInterval(40), 100);
  assert.equal(tickInterval(45), 100);
});

test("Level 9 is reached at 400 but the game is only won at 450 (Level 9 complete)", () => {
  const base = running();
  const head = base.snake[0];
  const eatNext = (score) => step({ ...base, score, foodsEaten: score / 10, food: { x: head.x + 1, y: head.y } }, seeded(3));
  const at400 = eatNext(390);
  assert.equal(at400.score, 400);
  assert.equal(levelForScore(at400.score), 9);
  assert.equal(at400.status, "running");
  const at440 = eatNext(430);
  assert.equal(at440.score, 440);
  assert.equal(at440.status, "running");
  const won = eatNext(440);
  assert.equal(won.score, 450);
  assert.equal(won.status, "won");
  assert.equal(won.reason, "levels");
  assert.equal(won.snake.length, base.snake.length + 1);
  assert.strictEqual(step(won, () => 0.5), won); // nothing moves after the win
  assert.deepEqual(gameEndEffects(won.status), { saveBest: true, reportGameOver: false }); // a win is not a Game Over
});
