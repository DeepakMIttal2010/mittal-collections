// /play and /hi/play wiring: path helpers, language-from-URL, and the places that must treat the game
// routes specially (no PageVisit record, no floating widgets, no welcome popup, bot HTML noindex).
//   node --test scripts/play-route-helpers.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { isGamePath, isBilingualPath, initialLanguage, urlLanguage } from "../src/utils/languageFromPath.js";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("isGamePath: only /play and /hi/play (optional trailing slash)", () => {
  for (const p of ["/play", "/play/", "/hi/play", "/hi/play/"]) assert.equal(isGamePath(p), true, p);
  for (const p of ["/", "/hi", "/playground", "/hi/playground", "/play/extra", "/category/play", "/product/play", "/hindi/play", "", undefined]) {
    assert.equal(isGamePath(p), false, String(p));
  }
});

test("the game routes exist in both languages, so the URL decides the language", () => {
  assert.equal(isBilingualPath("/play"), true);
  assert.equal(isBilingualPath("/hi/play"), true);
  assert.equal(urlLanguage("/hi/play"), "hi");
  for (const saved of [null, "en", "hi"]) {
    assert.equal(initialLanguage("/hi/play", saved), "hi", `/hi/play saved=${saved}`);
    assert.equal(initialLanguage("/play", saved), "en", `/play saved=${saved}`);
  }
  // Not widened by accident:
  assert.equal(isBilingualPath("/playground"), false);
  assert.equal(isBilingualPath("/hi/playground"), false);
});

test("hindiPath.js: footer/menu links follow the URL on the game routes", () => {
  const src = read("src/utils/hindiPath.js");
  assert.match(src, /play\\\/\?\$/);
});

test("routes: /play and /hi/play are lazy-loaded, registered before the catch-all", () => {
  const src = read("src/routes/AppRoutes.jsx");
  assert.match(src, /lazyWithReload\(\(\) => import\("\.\.\/pages\/PlaySnake"\)\)/);
  assert.doesNotMatch(src, /^import PlaySnake/m); // never a static import
  const play = src.indexOf('path="/play"');
  const hiPlay = src.indexOf('path="/hi/play"');
  const catchAll = src.indexOf('path="*"');
  assert.ok(play > -1 && hiPlay > -1 && catchAll > -1);
  assert.ok(play < catchAll && hiPlay < catchAll);
});

test("no other module imports the game (it stays in its own chunk)", () => {
  const importers = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(new URL(`../src/${dir}`, import.meta.url), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`.replace(/^\//, "");
      if (e.isDirectory()) walk(rel);
      else if (/\.(jsx?|mjs)$/.test(e.name) && !/PlaySnake|snakeEngine/.test(e.name)) {
        const text = read(`src/${rel}`);
        if (/snakeEngine|PlaySnake/.test(text.replace(/\/\/.*$/gm, ""))) importers.push(rel);
      }
    }
  };
  walk("");
  assert.deepEqual(importers.filter((f) => f !== "routes/AppRoutes.jsx"), []);
});

test("VisitTracker does not record game routes", () => {
  const src = read("src/components/VisitTracker.jsx");
  assert.match(src, /isGamePath\(pathname\)/);
});

test("App.jsx hides the floating widgets on the game routes", () => {
  const src = read("src/App.jsx");
  assert.match(src, /isGamePath\(pathname\)/);
  for (const widget of ["BackToTopButton", "WhatsAppButton", "CompareBar"]) {
    assert.match(src, new RegExp(`!isGamePage[^\\n]*<${widget}`), widget);
  }
});

test("WelcomeBenefitsPopup stays away from the game routes (and does not use up its 24h slot there)", () => {
  const src = read("src/components/WelcomeBenefitsPopup.jsx");
  assert.match(src, /isGamePath\(pathname\)/);
  assert.match(src, /if \(onGamePage\) return;/);
});

test("analytics: the snake events carry exactly the approved, non-personal parameters", () => {
  const src = read("src/utils/analytics.js");
  const events = {
    snake_game_start: "{ language }",
    snake_game_over: "{ score, language, duration_seconds: durationSeconds }",
    snake_game_restart: "{ score, language }",
    snake_milestone: "{ milestone_score: milestoneScore, language }",
    snake_coupon_shown: "{ score, language }",
    snake_shop_click: "{ score, language, destination }",
  };
  for (const [name, params] of Object.entries(events)) {
    const line = src.split("\n").find((l) => l.includes(`"${name}"`));
    assert.ok(line, name + " is missing");
    assert.ok(line.includes(params), name + " params should be " + params + " but the line is: " + line.trim());
  }
  // Nothing personal, and the WhatsApp share event belongs to the NEXT PR:
  const snakeBlock = src.slice(src.indexOf("// Snake game (/play"));
  const snakeCode = snakeBlock.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"); // the comment names the forbidden things
  assert.doesNotMatch(snakeCode, /pincode|phone|email|customerId|userId|message_text|snake_whatsapp_share/i);
});

test("GA4: the page decides what to save and report through gameEndEffects, and reports Game Over exactly once", () => {
  const src = read("src/pages/PlaySnake.jsx");
  assert.match(src, /gameEndEffects\(game\.status\)/);
  assert.match(src, /effects\.saveBest\) setBest\(saveBestScore\(getStorage\(\), game\.score\)\)/);
  assert.match(src, /effects\.reportGameOver\) trackSnakeGameOver\(/);
  assert.equal((src.match(/trackSnakeGameOver\(/g) || []).length, 1);
  assert.doesNotMatch(src, /trackSnakeGameWon|snake_game_won/);
});

test("footer links to the game in the current language", () => {
  const src = read("src/components/Footer/Footer.jsx");
  assert.match(src, /\/play/);
  assert.match(src, /isHindi \? "\/hi\/play" : "\/play"/);
});

// ---- bot-rendered HTML (api/render.js) -----------------------------------------------------------
const API = "https://api.test";
process.env.VITE_API_URL = API;
const { default: handler } = await import("../api/render.js");
const SITE = "https://www.mittalcollections.com";
const SHELL = read("index.html");
globalThis.fetch = async (url) => {
  url = String(url);
  const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (url === `${SITE}/index.html`) return { ok: true, status: 200, text: async () => SHELL };
  return json({ success: true, settings: {} });
};
async function bot(path) {
  let status = 200;
  let body = "";
  const res = { setHeader() {}, status(c) { status = c; return res; }, send(b) { body = b; }, redirect(c, u) { status = c; body = u; } };
  await handler(
    { query: { path }, headers: { "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)", host: "www.mittalcollections.com" } },
    res,
  );
  return { status, body };
}

test("bot HTML: /cart (existing private route) is 200 + noindex — control for the two checks below", async () => {
  const r = await bot("/cart");
  assert.equal(r.status, 200);
  assert.match(r.body, /<meta name="robots" content="noindex, nofollow"/);
});

test("bot HTML: /play and /hi/play are 200 and noindex, nofollow", async () => {
  for (const path of ["/play", "/hi/play"]) {
    const r = await bot(path);
    assert.equal(r.status, 200, path);
    assert.match(r.body, /<meta name="robots" content="noindex, nofollow"/, path);
  }
});

test("the game routes are not in the sitemap and not disallowed in robots.txt", () => {
  assert.doesNotMatch(read("api/sitemap.js"), /\/play/);
  assert.doesNotMatch(read("public/robots.txt"), /play/i);
});
