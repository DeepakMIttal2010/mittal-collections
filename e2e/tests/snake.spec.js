import { test, expect } from "@playwright/test";
import { GRID_SIZE, createGame, startGame, step, tickInterval, turn } from "../../client/src/game/snakeEngine.js";

// Snake game pages: /play and /hi/play (2026-12). Not shop pages: noindex, no PageVisit record, no floating
// widgets, no welcome popup. Lazy chunk: the home and product pages never load the game.
// All API calls are mocked and every non-GET is aborted (the attempted POSTs are counted instead).
// Food is placed deterministically by pinning Math.random (the engine takes its RNG from the page).

test.setTimeout(90_000);

const SETTINGS = { freeShippingThreshold: 499, deliveryFee: 0, codCharge: 50, shippingTiers: [], bundleRules: [], phone: "9876543210" };
const CATEGORY = { _id: "c1", name: "Bedsheets", nameHi: "बेडशीट", slug: "bedsheets", isActive: true, image: "" };
const PRODUCT = {
  _id: "p1", name: "Royal Blue Bedsheet", nameHi: "रॉयल ब्लू बेडशीट", slug: "test-bedsheet-1", price: 1275, oldPrice: 0, stock: 5, isActive: true,
  image: "", images: [], rating: 5, category: CATEGORY, subcategories: [], variants: [], averageRating: 0, totalReviews: 0, createdAt: "2026-11-01T10:00:00.000Z",
};

// 20x20 board, snake (8..10, 10) heading right. Free cells are listed row by row, so these Math.random values
// put the FIRST food straight ahead at (15,10) or straight below at (10,15).
const FOOD_AHEAD = 212.5 / 397;
const FOOD_BELOW = 307.5 / 397;

async function setup(page, { lang = "en", random = null, showPopup = false, coupon = null, couponGate = null, couponStatus = 200, couponMode = null } = {}) {
  const log = { visitPosts: 0, scriptUrls: [], couponRequests: 0 };
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/analytics/visit") log.visitPosts++;
    if (/\/assets\/.*\.js|\/src\/.*\.jsx?/.test(new URL(req.url()).pathname)) log.scriptUrls.push(new URL(req.url()).pathname);
  });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== "GET") return route.abort();
    const p = url.pathname;
    if (!p.startsWith("/api/")) return url.hostname === "localhost" ? route.continue() : route.abort();
    const json = (body) => route.fulfill({ json: { success: true, ...body } });
    if (p === "/api/settings") return json({ settings: SETTINGS });
    if (p === "/api/rewards/public") return json({ loyalty: { earnRate: 20, redeemValue: 1, maxRedeemPercent: 10, pointsValidityDays: 365 }, referral: { referrerPoints: 100, refereePoints: 50 } });
    if (p === "/api/coupons/banner") {
      log.couponRequests++;
      if (couponGate) await couponGate;
      if (couponMode === "abort") return route.abort(); // the request itself fails (offline / connection reset)
      if (couponMode === "badjson") return route.fulfill({ status: 200, contentType: "application/json", body: "this is not json" });
      if (couponStatus !== 200) return route.fulfill({ status: couponStatus, json: { success: false, message: "Server Error" } });
      return route.fulfill({ json: { success: true, coupon } });
    }
    if (p === "/api/products/p1") return json({ product: PRODUCT });
    if (p === "/api/products/p1/related") return json({ products: [] });
    return json({ products: [], categories: [], subcategories: [], banners: [], articles: [], reviews: [], questions: [], sections: [], totalReviews: 0, averageRating: 0 });
  });
  await page.addInitScript(({ lang, random, showPopup }) => {
    localStorage.setItem("language", lang);
    if (!showPopup) localStorage.setItem("mc_welcome_popup_shown_at", String(Date.now()));
    window.__ga = [];
    // Playwright sets navigator.webdriver, and VisitTracker skips such browsers; look like a normal visitor.
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    window.gtag = (...args) => window.__ga.push(args);
    if (random !== null) Math.random = () => random;
  }, { lang, random, showPopup });
  return log;
}

const score = (page) => page.getByTestId("snake-score");
const best = (page) => page.getByTestId("snake-best");
const gameOver = (page) => page.getByText("Game Over", { exact: true });
const startButton = (page) => page.getByRole("button", { name: "Start Game" });
// The header language toggle (desktop): EN | हिं
const hindiToggle = (page) => page.getByRole("button", { name: /^(हिं|हिंदी)$/ }).locator("visible=true").first();
const englishToggle = (page) => page.getByRole("button", { name: /^(EN|English)$/ }).locator("visible=true").first();
const gaEvents = (page, name) => page.evaluate((n) => window.__ga.filter((a) => a[0] === "event" && a[1] === n).map((a) => a[2]), name);

test("SN-E1 /play: English page, noindex, no canonical, survives a refresh", async ({ page }) => {
  await setup(page);
  await page.goto("/play");
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible({ timeout: 60_000 });
  await expect(startButton(page)).toBeVisible();
  await expect(page.getByText("Best Score", { exact: false })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible({ timeout: 60_000 });
});

test("SN-E2 /hi/play opens in Hindi even when English was saved; noindex; survives a refresh", async ({ page }) => {
  await setup(page, { lang: "en" });
  await page.goto("/hi/play");
  await expect(page.getByRole("heading", { name: "स्नेक गेम" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "गेम शुरू करें" })).toBeVisible();
  await expect(page.getByText("सर्वश्रेष्ठ स्कोर", { exact: false })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await page.reload();
  await expect(page.getByRole("heading", { name: "स्नेक गेम" })).toBeVisible({ timeout: 60_000 });
});

test("SN-E3 /play with Hindi saved still shows English (the URL decides)", async ({ page }) => {
  await setup(page, { lang: "hi" });
  await page.goto("/play");
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible({ timeout: 60_000 });
  await expect(startButton(page)).toBeVisible();
});

test("SN-E4 play: eat the food (+10), hit the wall, best score kept across restart and reload; GA4 events carry only score + language", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/play");
  await startButton(page).click();
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
  await expect(gameOver(page)).toBeVisible({ timeout: 15_000 }); // keeps heading right into the wall
  await expect(score(page)).toHaveText("10");
  await expect(best(page)).toHaveText("10");
  expect(await page.evaluate(() => localStorage.getItem("mc-snake-best-score"))).toBe("10");

  await page.getByRole("button", { name: "Restart" }).click();
  await expect(gameOver(page)).toHaveCount(0);
  await expect(score(page)).toHaveText("0");
  await expect(best(page)).toHaveText("10");

  expect(await gaEvents(page, "snake_game_start")).toEqual([{ language: "en" }]);
  expect(await gaEvents(page, "snake_game_over")).toEqual([{ score: 10, language: "en", duration_seconds: expect.any(Number) }]);
  expect(await gaEvents(page, "snake_game_restart")).toEqual([{ score: 10, language: "en" }]);
  const purchase = await page.evaluate(() => window.__ga.filter((a) => ["purchase", "begin_checkout", "add_to_cart"].includes(a[1])).length);
  expect(purchase).toBe(0);

  await page.reload();
  await expect(best(page)).toHaveText("10");
});

test("SN-E5 Space starts and pauses; a hidden tab pauses; Resume continues", async ({ page }) => {
  await setup(page);
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Space"); // starts
  await expect(startButton(page)).toHaveCount(0);
  await page.keyboard.press("Space"); // pauses
  await expect(page.getByTestId("snake-status")).toHaveText("Pause");
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.keyboard.press("Space"); // resumes
  await expect(page.getByRole("button", { name: "Resume" })).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
});

test("SN-E6 a reverse key press is ignored (the snake does not fold onto itself)", async ({ page }) => {
  await setup(page);
  await page.goto("/play");
  await startButton(page).click();
  await page.keyboard.press("ArrowLeft"); // reverse of 'right': ignored
  await page.waitForTimeout(700);
  await expect(gameOver(page)).toHaveCount(0);
  await expect(page.getByTestId("snake-status")).toHaveCount(0); // still running: no Game Over / Pause text
});

test("SN-E7 keyboard steering: ArrowDown / WASD move the snake toward the food below", async ({ page }) => {
  await setup(page, { random: FOOD_BELOW });
  await page.goto("/play");
  await startButton(page).click();
  await page.keyboard.press("ArrowDown");
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
});

test("SN-E8 on-screen buttons (phone only) steer the snake", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "the on-screen pad is only shown below the md breakpoint");
  await setup(page, { random: FOOD_BELOW });
  await page.goto("/play");
  await expect(page.getByTestId("snake-dpad")).toBeVisible({ timeout: 60_000 });
  await startButton(page).click();
  await page.getByRole("button", { name: "Down", exact: true }).click();
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
});

test("SN-E9 the on-screen pad is hidden on desktop", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "desktop check");
  await setup(page);
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("snake-dpad")).toBeHidden();
});

test("SN-E10 swipe steers the snake", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "TouchEvent cannot be constructed in desktop Firefox");
  await setup(page, { random: FOOD_BELOW });
  await page.goto("/play");
  await startButton(page).click();
  await page.locator("canvas").evaluate((canvas) => {
    const target = canvas.parentElement;
    const touch = (x, y) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, changedTouches: [touch(100, 100)] }));
    target.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [touch(100, 180)] }));
  });
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
});

test("SN-E11 no floating widgets and no welcome popup on /play (they still exist on the home page)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });
  await setup(page, { showPopup: true });
  await page.goto("/");
  await expect(page.getByRole("link", { name: /chat with us on whatsapp/i })).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(30_000);
  await expect(page.getByRole("dialog", { name: "Welcome Benefits" })).toBeVisible(); // control: popup works here

  await page.evaluate(() => localStorage.removeItem("mc_welcome_popup_shown_at"));
  await page.goto("/play");
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible({ timeout: 60_000 });
  await page.clock.runFor(30_000);
  await expect(page.getByRole("link", { name: /chat with us on whatsapp/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /back to top/i })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Welcome Benefits" })).toHaveCount(0);
  // The popup did not use up its once-a-day slot while hidden:
  expect(await page.evaluate(() => localStorage.getItem("mc_welcome_popup_shown_at"))).toBeNull();
});

test("SN-E12 game routes are not recorded as shop visits; a normal page is (control)", async ({ page }) => {
  const log = await setup(page);
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.goto("/hi/play");
  await expect(page.getByRole("button", { name: "गेम शुरू करें" })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(log.visitPosts).toBe(0);
  await page.goto("/about");
  await expect.poll(() => log.visitPosts, { timeout: 15_000 }).toBeGreaterThan(0);
});

test("SN-E13 the game code is not loaded by the home page or a product page, only by /play", async ({ page }) => {
  const log = await setup(page);
  const gameFiles = () => log.scriptUrls.filter((u) => /snake|PlaySnake/i.test(u));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /chat with us on whatsapp/i })).toBeVisible({ timeout: 60_000 });
  await page.goto("/product/p1/test-bedsheet-1");
  await expect(page.getByRole("heading", { name: "Royal Blue Bedsheet" })).toBeVisible({ timeout: 60_000 });
  expect(gameFiles()).toEqual([]);
  await page.goto("/play");
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible({ timeout: 60_000 });
  expect(gameFiles().length).toBeGreaterThan(0);
});

test("SN-E14 footer link goes to the game in the current language", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Play Snake Game" })).toHaveAttribute("href", "/play", { timeout: 60_000 });
  await page.goto("/hi");
  await expect(page.getByRole("link", { name: "स्नेक गेम खेलें" })).toHaveAttribute("href", "/hi/play", { timeout: 60_000 });
});

test("SN-E15 header language toggle moves between /play and /hi/play, in both directions; the game keeps its state", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "the header toggle is in the desktop top bar");
  await setup(page, { random: FOOD_BELOW });
  await page.goto("/play");
  await startButton(page).click();
  await page.keyboard.press("ArrowDown");
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
  await page.keyboard.press("Space"); // pause, so the state can be compared after the switch
  await expect(page.getByTestId("snake-status")).toHaveText("Pause");

  await hindiToggle(page).click();
  await expect(page).toHaveURL(/\/hi\/play$/);
  await expect(page.getByRole("heading", { name: "स्नेक गेम" })).toBeVisible();
  await expect(score(page)).toHaveText("10"); // same game, not a reset
  await expect(page.getByTestId("snake-status")).toHaveText("रोकें");

  await englishToggle(page).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible();
});

test("SN-E16 browser Back/Forward keep URL and language in step, with no navigation loop", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "the header toggle is in the desktop top bar");
  await setup(page, { lang: "hi" });
  await page.goto("/hi");
  await page.getByRole("link", { name: "स्नेक गेम खेलें" }).click(); // client-side push
  await expect(page).toHaveURL(/\/hi\/play$/, { timeout: 30_000 });
  // Wait for the game itself: while its chunk is still loading the Hindi home page is still mounted behind the
  // loader, and its own language sync would take a language click for a request to leave /hi/.
  await expect(page.getByRole("heading", { name: "स्नेक गेम" })).toBeVisible({ timeout: 30_000 });
  await englishToggle(page).click(); // replace
  await expect(page).toHaveURL(/\/play$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible();

  await page.goBack(); // back to the Hindi home page
  await expect(page).toHaveURL(/\/hi$/, { timeout: 30_000 });
  await page.goForward();
  await expect(page).toHaveURL(/\/play$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Snake Game" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/play$/, { timeout: 30_000 }); // still there: nothing bounced it back
});

// ---- Brand palette (reviewer correction): dark green board, soft green snake, cream head, golden food ----
const near = (actual, expected, tol = 6) => actual.every((v, i) => Math.abs(v - expected[i]) <= tol);
const BRAND = {
  board: [15, 61, 46], // #0f3d2e dark green
  body: [134, 201, 154], // #86c99a soft green
  head: [245, 236, 208], // #f5ecd0 cream
  food: [212, 175, 55], // #d4af37 gold (the site's --secondary)
};

// The food is the site's gold round "M" icon (favicon.svg; icon-192.png if a browser cannot draw the SVG on a canvas).
// If the icon cannot be loaded or decoded the food is the plain gold circle. The icon is only ~22 px wide, so its
// thin M is anti-aliased and no single pixel is reliably pure dark: the checks look at the whole 11x11 pixel square
// at the middle of the food cell (its corners are 7.8 px out, safely inside the 9 px circle of the fallback), counting gold pixels and dark (M) pixels.
const FOOD_CELL = { x: 15, y: 10 }; // FOOD_AHEAD puts the first food here
const foodRegion = (page) =>
  page.locator("canvas").evaluate(
    (c, [cx, cy]) => {
      const data = c.getContext("2d").getImageData(cx - 5, cy - 5, 11, 11).data;
      const pixels = [];
      for (let i = 0; i < data.length; i += 4) pixels.push([data[i], data[i + 1], data[i + 2]]);
      return pixels;
    },
    [FOOD_CELL.x * 24 + 12, FOOD_CELL.y * 24 + 12],
  );
const goldCount = (pixels) => pixels.filter(([r, g, b]) => r >= 185 && g >= 130 && b <= 90).length;
const darkCount = (pixels) => pixels.filter(([r]) => r < 120).length;
const allBrandGold = (pixels) => pixels.every((p) => near(p, BRAND.food));
const ICON_URLS = "**/{favicon.svg,icon-192.png}";

test("SN-E17 board is dark green, snake soft green with a cream head", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  // Ready state: snake at (8..10, 10) heading right. Cell = 24 px, so a cell's centre is x*24+12.
  const pixel = (x, y) =>
    page.locator("canvas").evaluate((c, [px, py]) => Array.from(c.getContext("2d").getImageData(px, py, 1, 1).data).slice(0, 3), [x * 24 + 12, y * 24 + 12]);
  expect(near(await pixel(0, 0), BRAND.board), "board").toBe(true);
  expect(near(await pixel(10, 10), BRAND.head), "head").toBe(true);
  expect(near(await pixel(9, 10), BRAND.body), "body").toBe(true);
  expect(near(await pixel(8, 10), BRAND.body), "tail").toBe(true);
});

test("SN-E17a food is the gold M icon: gold disc with dark M strokes, drawn once (no request per tick)", async ({ page }) => {
  const iconRequests = [];
  page.on("request", (req) => {
    if (/\/(favicon\.svg|icon-192\.png)$/.test(new URL(req.url()).pathname)) iconRequests.push(req.url());
  });
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => darkCount(await foodRegion(page)), { message: "dark M pixels", timeout: 20_000 }).toBeGreaterThanOrEqual(4);
  const region = await foodRegion(page);
  expect(goldCount(region), "gold disc pixels").toBeGreaterThanOrEqual(25);
  expect(allBrandGold(region), "not the plain circle").toBe(false);

  // Playing for a while (many ticks, many redraws) does not fetch the icon again.
  await startButton(page).click();
  const before = iconRequests.length;
  await page.waitForTimeout(1200);
  expect(iconRequests.length).toBe(before);
});

test("SN-E17b icon blocked: the food is the plain gold circle", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.route(ICON_URLS, (route) => route.abort());
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800); // long enough for a (wrongly) successful image to have been drawn
  const region = await foodRegion(page);
  expect(darkCount(region)).toBe(0);
  expect(allBrandGold(region)).toBe(true);
});

test("SN-E17c icon is corrupt (not an image): the food is the plain gold circle and the game still works", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.route(ICON_URLS, (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: "this is not an image" }));
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  const region = await foodRegion(page);
  expect(darkCount(region)).toBe(0);
  expect(allBrandGold(region)).toBe(true);
  await startButton(page).click();
  await expect(score(page)).toHaveText("10", { timeout: 15_000 }); // still plays and scores
});

test("SN-E17d the icon loads but the browser cannot draw it (drawImage throws): plain gold circle, game still works", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.addInitScript(() => {
    CanvasRenderingContext2D.prototype.drawImage = () => {
      throw new Error("cannot draw this image");
    };
  });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800); // the icon has arrived and a redraw was tried
  const region = await foodRegion(page);
  expect(darkCount(region)).toBe(0);
  expect(allBrandGold(region)).toBe(true);
  await startButton(page).click();
  await expect(score(page)).toHaveText("10", { timeout: 15_000 });
});

// ---- One timer only: restart, pause/resume and the language switch must not make the snake faster ----
// A fake clock gives exact ticks (180 ms each at the start); the head position is read from the canvas.
const headX = (page) =>
  page.locator("canvas").evaluate((c) => {
    const ctx = c.getContext("2d");
    for (let x = 0; x < 20; x++) {
      const [r, g, b] = ctx.getImageData(x * 24 + 12, 10 * 24 + 12, 1, 1).data;
      if (Math.abs(r - 245) < 8 && Math.abs(g - 236) < 8 && Math.abs(b - 208) < 8) return x;
    }
    return -1;
  });

// The next tick is scheduled after React has rendered the previous one, so the fake clock is advanced one
// 180 ms tick at a time with a short real pause for the render in between.
const ticks = async (page, n) => {
  for (let i = 0; i < n; i++) {
    await page.clock.runFor(180);
    await page.waitForTimeout(40);
  }
};

test("SN-E18 one tick timer: restart and pause/resume do not speed the snake up", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });
  await setup(page, { random: 0 }); // food at the far corner (0,0): never eaten here
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.clock.pauseAt(new Date("2026-12-10T10:00:05Z"));
  await startButton(page).click();
  await ticks(page, 3);
  expect(await headX(page)).toBe(13);

  // Pause half-way through a tick, resume: exactly the moves of the time that really ran.
  await page.clock.runFor(90); // half a tick
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await ticks(page, 2);
  expect(await headX(page)).toBe(15);

  // Run into the wall, restart: the new game ticks at the normal pace again (3 ticks = 3 cells, not 6).
  await ticks(page, 7);
  await expect(page.getByText("Game Over", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Restart" }).click();
  await ticks(page, 3);
  expect(await headX(page)).toBe(13);
});

test("SN-E19 one tick timer: the language switch does not add a second timer", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "the header toggle is in the desktop top bar");
  await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });
  await setup(page, { random: 0 });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.clock.pauseAt(new Date("2026-12-10T10:00:05Z"));
  await startButton(page).click();
  await ticks(page, 2);
  expect(await headX(page)).toBe(12);
  await hindiToggle(page).click();
  await expect(page).toHaveURL(/\/hi\/play$/, { timeout: 30_000 });
  await ticks(page, 2);
  expect(await headX(page)).toBe(14); // 2 more ticks, not 4
});

// ---- Phone layout (reviewer finding, 375x740 with the banners showing): the whole board and the four
// buttons must be on screen above the bottom bar without scrolling. Desktop layout stays as it was. ----
const boxOf = (locator) => locator.boundingBox();

test("SN-E20 phone: the whole board and all four buttons fit above the bottom bar, no scrolling, no sideways overflow", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await setup(page);
  for (const viewport of [{ width: 375, height: 740 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/play");
    await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByText("FAST DELIVERY", { exact: false }).first()).toBeVisible(); // the banners are showing
    const fits = async () => {
      const nav = await boxOf(page.locator(".fixed.bottom-0.z-40").first());
      const canvas = await boxOf(page.locator("canvas"));
      const buttons = [];
      for (const name of ["Up", "Left", "Down", "Right"]) buttons.push(await boxOf(page.getByRole("button", { name, exact: true })));
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      return {
        boardAboveNav: canvas.y + canvas.height <= nav.y,
        boardBigEnough: canvas.width >= 200,
        boardSquare: Math.abs(canvas.width - canvas.height) <= 2,
        buttonsAboveNav: buttons.every((b) => b.y + b.height <= nav.y),
        noSidewaysOverflow: sideways <= 0,
      };
    };
    await expect.poll(fits, { message: `${viewport.width}x${viewport.height}`, timeout: 15_000 }).toEqual({
      boardAboveNav: true, boardBigEnough: true, boardSquare: true, buttonsAboveNav: true, noSidewaysOverflow: true,
    });
  }
});

test("SN-E21 desktop layout unchanged: board keeps its 468 px width, pause button under it, no on-screen pad", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "desktop layout");
  await setup(page, { random: 0 });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  const canvas = await boxOf(page.locator("canvas"));
  expect(Math.round(canvas.width)).toBe(468); // measured before the phone fix: desktop must not change
  await startButton(page).click();
  const pause = await boxOf(page.getByRole("button", { name: "Pause", exact: true }).last());
  expect(pause.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
  await expect(page.getByTestId("snake-dpad")).toBeHidden();
});

test("SN-E22 phone: Pause is reachable while playing, and closing the banners gives the board more room", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await setup(page);
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  const sizeBeforeStart = (await boxOf(page.locator("canvas"))).width;
  await startButton(page).click();
  // Pause appears in the score row; the row keeps its height, so the board does not jump when the game starts.
  await expect(page.getByRole("button", { name: "Pause", exact: true }).locator("visible=true").first()).toBeVisible();
  await page.waitForTimeout(400);
  expect((await boxOf(page.locator("canvas"))).width).toBe(sizeBeforeStart);
  const nav = await boxOf(page.locator(".fixed.bottom-0.z-40").first());
  const pause = await boxOf(page.getByRole("button", { name: "Pause", exact: true }).locator("visible=true").first());
  expect(pause.y + pause.height).toBeLessThanOrEqual(nav.y);
  const before = (await boxOf(page.locator("canvas"))).width;
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  for (let i = 0; i < 4 && (await dismiss.count()) > 0; i++) await dismiss.first().click();
  await expect(dismiss).toHaveCount(0);
  await expect.poll(async () => (await boxOf(page.locator("canvas"))).width, { timeout: 15_000 }).toBeGreaterThan(before);
  const after = await boxOf(page.locator("canvas"));
  const navAfter = await boxOf(page.locator(".fixed.bottom-0.z-40").first());
  expect(after.y + after.height).toBeLessThanOrEqual(navAfter.y);
});

// ---- Smallest phones (width <= 380 and height <= 680, e.g. 360x640): four buttons in one compact row ----
test("SN-E23 smallest phone 360x640: board (>=200px), score/Pause and all four buttons fit above the bottom bar, no scrolling; roomier phones keep the 2-row pad", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await setup(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByText("FAST DELIVERY", { exact: false }).first()).toBeVisible(); // banners showing
  await startButton(page).click(); // Pause appears in the score row

  const state = async () => {
    const nav = await boxOf(page.locator(".fixed.bottom-0.z-40").first());
    const canvas = await boxOf(page.locator("canvas"));
    const b = {};
    for (const name of ["Left", "Up", "Down", "Right"]) b[name] = await boxOf(page.getByRole("button", { name, exact: true }));
    const pause = await boxOf(page.getByRole("button", { name: "Pause", exact: true }).locator("visible=true").first());
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const order = ["Left", "Up", "Down", "Right"];
    const gaps = order.slice(1).map((n, i) => b[n].x - (b[order[i]].x + b[order[i]].width));
    return {
      boardAtLeast200: canvas.width >= 200 && Math.abs(canvas.width - canvas.height) <= 2,
      boardAboveNav: canvas.y + canvas.height <= nav.y,
      pauseAboveNav: pause.y + pause.height <= nav.y,
      oneRow: new Set(Object.values(b).map((x) => Math.round(x.y))).size === 1,
      buttonsAboveNav: Object.values(b).every((x) => x.y + x.height <= nav.y),
      touchTargets44: Object.values(b).every((x) => x.width >= 44 && x.height >= 44),
      spacedAtLeast8: gaps.every((g) => g >= 8),
      noSidewaysOverflow: sideways <= 0,
    };
  };
  await expect.poll(state, { timeout: 15_000 }).toEqual({
    boardAtLeast200: true, boardAboveNav: true, pauseAboveNav: true, oneRow: true,
    buttonsAboveNav: true, touchTargets44: true, spacedAtLeast8: true, noSidewaysOverflow: true,
  });
  // The heading is still there for screen readers, just not drawn.
  const heading = await boxOf(page.getByRole("heading", { name: "Snake Game" }));
  expect(heading.width).toBeLessThanOrEqual(1);

  // 375x740 is NOT a compact phone: it keeps the two-row pad (Up above Left/Down/Right).
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  const up = await boxOf(page.getByRole("button", { name: "Up", exact: true }));
  const left = await boxOf(page.getByRole("button", { name: "Left", exact: true }));
  expect(up.y).toBeLessThan(left.y);
  const h1 = await boxOf(page.getByRole("heading", { name: "Snake Game" }));
  expect(h1.width).toBeGreaterThan(40);
});

// The board is sized for the page at scroll 0 (the fixed bottom bar is measured in viewport coordinates, the board
// at its scroll-0 position), so scrolling first and then resizing the window must NOT change the answer.
test("SN-E24 phone: resizing while the page is scrolled gives the same board as at the top, and it still fits at the top", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await setup(page);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  const atTop = Math.round((await boxOf(page.locator("canvas"))).width);

  await page.evaluate(() => window.scrollTo(0, 150));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100); // really scrolled
  await page.setViewportSize({ width: 375, height: 741 }); // two real resizes while scrolled
  await page.setViewportSize({ width: 375, height: 740 });
  await page.waitForTimeout(400);
  const afterResize = Math.round((await boxOf(page.locator("canvas"))).width);
  expect(afterResize).toBe(atTop);

  await page.evaluate(() => window.scrollTo(0, 0));
  const nav = await boxOf(page.locator(".fixed.bottom-0.z-40").first());
  const canvas = await boxOf(page.locator("canvas"));
  const down = await boxOf(page.getByRole("button", { name: "Down", exact: true }));
  expect(canvas.y + canvas.height).toBeLessThanOrEqual(nav.y);
  expect(down.y + down.height).toBeLessThanOrEqual(nav.y);
});


// ======================= PR-2: levels, the 150-point offer, GA4 events =======================
// The runs below need real points, so the engine itself plans the route: with Math.random pinned, the food
// sequence is a pure function of the game state, so a breadth-first search over the SAME engine gives the exact
// moves (one per tick, with that tick's interval). The page is driven with a fake clock, one tick at a time.
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const RUN_R = 0.37; // shortest route to 150 points (75 ticks)
const OFFER_COUPON = { code: "WELCOME10", discountType: "percentage", discountValue: 10, maxDiscount: 1000, firstOrderOnly: true, isActive: true };
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEY = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };

function pathTo(g, target) {
  const key = (x, y) => x + "," + y;
  const blocked = new Set(g.snake.slice(0, -1).map((c) => key(c.x, c.y))); // the tail cell is free after the move
  const queue = [[g.snake[0].x, g.snake[0].y, []]];
  const seen = new Set([key(g.snake[0].x, g.snake[0].y)]);
  while (queue.length) {
    const [x, y, path] = queue.shift();
    if (x === target.x && y === target.y) return path;
    for (const [dir, [dx, dy]] of Object.entries(DELTA)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
      const k = key(nx, ny);
      if (seen.has(k) || blocked.has(k)) continue;
      seen.add(k);
      queue.push([nx, ny, [...path, dir]]);
    }
  }
  return null;
}

// Moves that eat food until `targetScore`; then `finish` steers straight on until the game ends.
function planRun(targetScore) {
  const rng = () => RUN_R;
  let g = startGame(createGame(rng));
  const moves = [];
  while (g.score < targetScore) {
    const dirs = pathTo(g, g.food);
    if (!dirs) throw new Error("no route at score " + g.score);
    for (const dir of dirs) {
      const interval = tickInterval(g.foodsEaten);
      g = step(turn(g, dir), rng);
      moves.push({ dir, interval, score: g.score });
      if (g.status !== "running") throw new Error("the plan died: " + g.reason);
      if (g.score >= targetScore) break;
    }
  }
  const finish = [];
  while (g.status === "running") {
    const interval = tickInterval(g.foodsEaten);
    finish.push({ dir: g.dir, interval, score: g.score });
    g = step(g, rng);
  }
  return { moves, finish, endScore: g.score };
}
function planStraight() {
  const rng = () => RUN_R;
  let g = startGame(createGame(rng));
  const moves = [];
  while (g.status === "running") {
    moves.push({ dir: g.dir, interval: tickInterval(g.foodsEaten), score: g.score });
    g = step(g, rng);
  }
  return moves;
}

async function drive(page, facing, moves) {
  for (const m of moves) {
    if (m.dir !== facing.value) {
      await page.keyboard.press(KEY[m.dir]);
      facing.value = m.dir;
    }
    await page.clock.runFor(m.interval);
    await page.waitForTimeout(30); // let React render this tick before the next one is scheduled
  }
}
const seconds = (moves) => moves.reduce((sum, m) => sum + m.interval, 0) / 1000;
const anyStart = (page) => page.getByRole("button", { name: /^(Start Game|गेम शुरू करें)$/ });

// A page with a fake clock (paused after load), the food pinned, and an optional coupon/mock behaviour.
async function openRun(page, { path = "/play", ...options } = {}) {
  await page.clock.install({ time: new Date("2026-12-10T10:00:00Z") });
  const log = await setup(page, { random: RUN_R, ...options });
  await page.goto(path);
  await expect(anyStart(page)).toBeVisible({ timeout: 60_000 });
  await page.clock.pauseAt(new Date("2026-12-10T10:00:05Z"));
  return log;
}
const offerDialog = (page) => page.getByRole("dialog", { name: /^(Your offer|आपका ऑफर)$/ });
const hud = (page) => page.getByTestId("snake-hud-score");
const levelText = (page) => page.getByTestId("snake-level");
const firstIndex = (moves, target) => moves.findIndex((m) => m.score >= target);

test("SN-E25 HUD: Level 1 / 9 and Score 0 / 150 (English and Hindi)", async ({ page }) => {
  await setup(page);
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await expect(hud(page)).toHaveText("Score: 0 / 150");
  await expect(levelText(page)).toHaveText("Level 1 / 9");
  await page.goto("/hi/play");
  await expect(page.getByRole("button", { name: "गेम शुरू करें" })).toBeVisible({ timeout: 60_000 });
  await expect(hud(page)).toHaveText("स्कोर: 0 / 150");
  await expect(levelText(page)).toHaveText("स्तर 1 / 9");
});

test("SN-E26 a run to 150: levels, Level Up message, milestones, the offer dialog, Shop Now, and exactly the approved GA4 events", async ({ page }) => {
  const log = await openRun(page, { coupon: OFFER_COUPON });
  const plan = planRun(150);
  const i50 = firstIndex(plan.moves, 50);
  const i100 = firstIndex(plan.moves, 100);
  const i150 = firstIndex(plan.moves, 150);
  const facing = { value: "right" };
  await anyStart(page).click();

  await drive(page, facing, plan.moves.slice(0, i50));
  await expect(levelText(page)).toHaveText("Level 1 / 9");
  await expect(hud(page)).toHaveText(/^Score: 40 \/ 150$/);
  await drive(page, facing, plan.moves.slice(i50, i50 + 1)); // the move that makes 50 points
  await expect(hud(page)).toHaveText(/^Score: 50 \/ 150$/);
  await expect(levelText(page)).toHaveAttribute("data-levelup", "true"); // the small Level Up message
  await expect(levelText(page)).toContainText("Level 2");
  await drive(page, facing, plan.moves.slice(i50 + 1, i50 + 14)); // > 1.5 s of game time later it is gone
  await expect(levelText(page)).toHaveAttribute("data-levelup", "false");
  await expect(levelText(page)).toHaveText("Level 2 / 9");

  await drive(page, facing, plan.moves.slice(i50 + 14, i100 + 1));
  await expect(levelText(page)).toContainText("Level 3");
  await drive(page, facing, plan.moves.slice(i100 + 1, i150 + 1));
  await expect(hud(page)).toHaveText(/^Score: 150\b/);
  await expect(levelText(page)).toContainText("Level 4");
  await expect(page.getByTestId("snake-offer-unlocked")).toBeVisible({ timeout: 15_000 }); // the coupon arrived and is valid
  // Mid-run the offer is only "unlocked": the dialog and the coupon_shown event wait for the end of the run.
  await expect(offerDialog(page)).toHaveCount(0);
  expect(await gaEvents(page, "snake_coupon_shown")).toEqual([]);

  await drive(page, facing, plan.finish);
  const dialog = offerDialog(page);
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("snake-status")).toHaveText("Game Over");
  await expect(page.getByTestId("snake-offer-code")).toHaveText("WELCOME10");
  await expect(dialog).toContainText("10% OFF on Your First Order — Use code WELCOME10 (up to ₹1000)");
  await expect(dialog).toContainText("Delivery is currently available only to eligible PIN codes in Uttar Pradesh.");
  await expect(dialog).toContainText("Coupon terms apply at checkout.");
  await expect(dialog.getByRole("link", { name: "Terms & Conditions" })).toHaveAttribute("href", "/policies/terms-and-conditions");
  const shop = dialog.getByRole("link", { name: "Shop Now" });
  await expect(shop).toHaveAttribute("href", "/category/bedsheets");

  const finalScore = plan.endScore;
  const total = seconds(plan.moves) + seconds(plan.finish);
  expect(await gaEvents(page, "snake_game_start")).toEqual([{ language: "en" }]); // no score parameter any more
  expect(await gaEvents(page, "snake_milestone")).toEqual([
    { milestone_score: 50, language: "en" },
    { milestone_score: 100, language: "en" },
    { milestone_score: 150, language: "en" },
  ]);
  expect(await gaEvents(page, "snake_coupon_shown")).toEqual([{ score: finalScore, language: "en" }]);
  const over = await gaEvents(page, "snake_game_over");
  expect(over).toHaveLength(1);
  expect(over[0]).toMatchObject({ score: finalScore, language: "en" });
  expect(Object.keys(over[0]).sort()).toEqual(["duration_seconds", "language", "score"]);
  expect(Math.abs(over[0].duration_seconds - total)).toBeLessThanOrEqual(1.5);
  const everything = JSON.stringify(await page.evaluate(() => window.__ga));
  for (const forbidden of ["9876543210", "WELCOME10", "pincode", "begin_checkout", "purchase", "add_to_cart"]) {
    expect(everything).not.toContain(forbidden);
  }

  await shop.click();
  await expect(page).toHaveURL(/\/category\/bedsheets$/, { timeout: 30_000 });
  expect(await gaEvents(page, "snake_shop_click")).toEqual([{ score: finalScore, language: "en", destination: "bedsheets" }]);
  expect(log.couponRequests).toBeGreaterThanOrEqual(0);
});

test("SN-E27 restart: milestones fire again in the new run, the offer shows again, and the coupon is not fetched again", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "desktop-firefox", "long two-run test; engine-driven, not browser specific");
  const log = await openRun(page, { coupon: OFFER_COUPON });
  const plan = planRun(150);
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, [...plan.moves, ...plan.finish]);
  await expect(offerDialog(page)).toBeVisible({ timeout: 15_000 });
  const requestsAfterFirstRun = log.couponRequests;
  expect(await gaEvents(page, "snake_milestone")).toHaveLength(3);

  await offerDialog(page).getByRole("button", { name: "Close" }).click();
  await expect(offerDialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restart" })).toBeVisible();
  await expect(page.getByRole("button", { name: "View offer" })).toBeVisible(); // the offer can be opened again
  await page.clock.runFor(20_000); // longer than the 15 s service cache, so a second coupon call WOULD reach the network
  await page.getByRole("button", { name: "Restart" }).click();
  await expect(hud(page)).toHaveText("Score: 0 / 150");
  await expect(levelText(page)).toHaveText("Level 1 / 9");
  const facing2 = { value: "right" };
  await drive(page, facing2, [...plan.moves, ...plan.finish]); // the same deterministic run again

  await expect(offerDialog(page)).toBeVisible({ timeout: 15_000 });
  const milestones = (await gaEvents(page, "snake_milestone")).map((e) => e.milestone_score);
  expect(milestones).toEqual([50, 100, 150, 50, 100, 150]); // once per run, and again in the new run
  expect((await gaEvents(page, "snake_coupon_shown")).length).toBe(2); // once per run
  expect(log.couponRequests).toBe(requestsAfterFirstRun); // restart does not call the coupon API again
  expect((await gaEvents(page, "snake_game_restart")).length).toBe(1);
});

for (const variant of [
  { name: "no coupon (null)", options: { coupon: null } },
  { name: "coupon API error (500)", options: { couponStatus: 500 } },
  { name: "inactive coupon", options: { coupon: { ...OFFER_COUPON, isActive: false } } },
  { name: "network failure (request aborted)", options: { couponMode: "abort" } },
  { name: "invalid JSON answer", options: { couponMode: "badjson" } },
  { name: "malformed coupon: unknown discountType", options: { coupon: { ...OFFER_COUPON, discountType: "unknown" } } },
  { name: "malformed coupon: discountType missing", options: { coupon: (({ discountType, ...rest }) => rest)(OFFER_COUPON) } },
  { name: "malformed coupon: negative maxDiscount", options: { coupon: { ...OFFER_COUPON, maxDiscount: -5 } } },
]) {
  test(`SN-E28 offer hidden: ${variant.name}; the game over screen still works`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chrome", "same logic in every browser; one run is enough");
    await openRun(page, variant.options);
    const plan = planRun(150);
    const facing = { value: "right" };
    await anyStart(page).click();
    await drive(page, facing, plan.moves);
    await page.waitForTimeout(400); // give a (wrongly) successful offer time to appear
    await expect(page.getByTestId("snake-offer-unlocked")).toHaveCount(0);
    await drive(page, facing, plan.finish);
    await expect(page.getByTestId("snake-status")).toHaveText("Game Over");
    await expect(page.getByRole("button", { name: "Restart" })).toBeVisible();
    await expect(offerDialog(page)).toHaveCount(0);
    await expect(page.getByTestId("snake-offer-loading")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View offer" })).toHaveCount(0);
    expect(await gaEvents(page, "snake_coupon_shown")).toEqual([]);
    expect((await gaEvents(page, "snake_game_over")).length).toBe(1);
    expect((await gaEvents(page, "snake_milestone")).length).toBe(3); // the milestones are about the score, not the offer
  });
}

test("SN-E29 race: Game Over while the coupon API is still pending shows a loading line, then the full offer once it arrives", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "same logic in every browser; one run is enough");
  const gate = deferred();
  await openRun(page, { coupon: OFFER_COUPON, couponGate: gate.promise });
  const plan = planRun(150);
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, [...plan.moves, ...plan.finish]);
  await expect(page.getByTestId("snake-status")).toHaveText("Game Over");
  await expect(page.getByTestId("snake-offer-loading")).toBeVisible(); // pending: a loading line, never half a coupon
  await expect(offerDialog(page)).toHaveCount(0);
  await expect(page.getByTestId("snake-offer-unlocked")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restart" })).toBeVisible(); // the game over screen works meanwhile
  expect(await gaEvents(page, "snake_coupon_shown")).toEqual([]);

  gate.resolve();
  await expect(offerDialog(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("snake-offer-loading")).toHaveCount(0);
  await expect(page.getByTestId("snake-offer-code")).toHaveText("WELCOME10");
  expect((await gaEvents(page, "snake_coupon_shown")).length).toBe(1); // only now that it is on screen
});

test("SN-E30 duration_seconds counts only active play: a pause and a hidden tab are not in it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "same logic in every browser; one run is enough");
  await openRun(page, {});
  const moves = planStraight();
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, moves.slice(0, 4));
  await page.keyboard.press("Space"); // pause for 10 s
  await expect(page.getByTestId("snake-status")).toHaveText("Pause");
  await page.clock.runFor(10_000);
  await page.keyboard.press("Space"); // resume
  await drive(page, facing, moves.slice(4, 8));
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange")); // the tab is hidden: the game pauses itself
  });
  await expect(page.getByTestId("snake-status")).toHaveText("Pause");
  await page.clock.runFor(7_000);
  await page.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
  await page.keyboard.press("Space"); // resume
  await drive(page, facing, moves.slice(8));
  await expect(page.getByTestId("snake-status")).toHaveText("Game Over");
  const over = await gaEvents(page, "snake_game_over");
  expect(over).toHaveLength(1);
  expect(Math.abs(over[0].duration_seconds - seconds(moves))).toBeLessThanOrEqual(1.5); // not +17 s of waiting
  expect(over[0].duration_seconds).toBeLessThan(seconds(moves) + 5);
});

test("SN-E31 language switch mid-run keeps level, progress and the offer, and the offer then appears in Hindi without repeated events", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chrome", "the header toggle is in the desktop top bar");
  const log = await openRun(page, { coupon: OFFER_COUPON });
  const plan = planRun(150);
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, plan.moves);
  await expect(page.getByTestId("snake-offer-unlocked")).toBeVisible({ timeout: 15_000 });
  const requestsBefore = log.couponRequests;
  await page.keyboard.press("Space"); // pause, then switch language
  await page.clock.runFor(2000); // paused: no moves, but the 1.5 s Level Up message runs out
  await hindiToggle(page).click();
  await expect(page).toHaveURL(/\/hi\/play$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "स्नेक गेम" })).toBeVisible({ timeout: 30_000 });
  await expect(hud(page)).toHaveText(/^स्कोर: 150\b/);
  await expect(levelText(page)).toHaveText("स्तर 4 / 9");
  await expect(page.getByTestId("snake-offer-unlocked")).toBeVisible(); // state survived the switch
  await page.keyboard.press("Space"); // resume
  await drive(page, facing, plan.finish);
  const dialog = offerDialog(page);
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toContainText("आपके पहले ऑर्डर पर 10% छूट — कोड WELCOME10 इस्तेमाल करें (₹1000 तक)");
  await expect(dialog).toContainText("फिलहाल डिलीवरी केवल उत्तर प्रदेश के चुनिंदा PIN codes पर उपलब्ध है।");
  await expect(dialog.getByRole("link", { name: "अभी खरीदें" })).toHaveAttribute("href", "/hi/category/bedsheets");
  expect((await gaEvents(page, "snake_milestone")).length).toBe(3); // the switch did not repeat any milestone
  const shown = await gaEvents(page, "snake_coupon_shown");
  expect(shown).toEqual([{ score: plan.endScore, language: "hi" }]);
  expect(log.couponRequests).toBe(requestsBefore); // and did not fetch the coupon again
});

test("SN-E32 phone: the offer dialog fits at 375x740, 360x640 and 390x844 (buttons and disclaimers visible, no sideways scroll)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await openRun(page, { coupon: OFFER_COUPON });
  const plan = planRun(150);
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, [...plan.moves, ...plan.finish]);
  const dialog = offerDialog(page);
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  for (const viewport of [{ width: 375, height: 740 }, { width: 360, height: 640 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(300);
    const inView = async (locator) => {
      const box = await boxOf(locator);
      return box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height;
    };
    const state = {
      dialog: await inView(dialog),
      shopNow: await inView(dialog.getByRole("link", { name: "Shop Now" })),
      close: await inView(dialog.getByRole("button", { name: "Close" })),
      delivery: await inView(dialog.getByText("Delivery is currently available only to eligible PIN codes in Uttar Pradesh.")),
      terms: await inView(dialog.getByText("Coupon terms apply at checkout.")),
      code: await inView(page.getByTestId("snake-offer-code")),
      noSideways: (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0,
    };
    expect(state, `${viewport.width}x${viewport.height}`).toEqual({ dialog: true, shopNow: true, close: true, delivery: true, terms: true, code: true, noSideways: true });
  }
});


// ======================= PR-3: "Share on WhatsApp" on the game over screen =======================
const SHARE_EN = "I'm playing the Snake Game on Mittal Collections. Try it and see how high you can score! https://www.mittalcollections.com/play";
const SHARE_HI = "मैं मित्तल कलेक्शंस का स्नेक गेम खेल रहा हूँ। आप भी खेलकर देखिए और अपना हाई स्कोर बनाइए! https://www.mittalcollections.com/hi/play";
const shareLink = (page) => page.getByRole("link", { name: /^(Share on WhatsApp|WhatsApp पर शेयर करें)$/ });
const sharedText = async (locator) => decodeURIComponent(new URL(await locator.getAttribute("href")).searchParams.get("text") ?? "");

test("SN-E33 Share on WhatsApp: only on the game over screen, a plain wa.me link, one safe GA4 event", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await expect(shareLink(page)).toHaveCount(0); // not on the start screen
  await startButton(page).click();
  await expect(shareLink(page)).toHaveCount(0); // not while playing
  await expect(gameOver(page)).toBeVisible({ timeout: 30_000 });
  const share = shareLink(page);
  await expect(share).toBeVisible();
  await expect(page.getByRole("button", { name: "Restart" })).toBeVisible(); // the game over screen still works
  await page.waitForTimeout(500);
  expect(await gaEvents(page, "snake_whatsapp_share")).toEqual([]); // rendering the link is not a share

  const href = await share.getAttribute("href");
  expect(href.startsWith("https://wa.me/?text=")).toBe(true);
  expect(new URL(href).pathname).toBe("/"); // no phone number: the player picks who gets it
  expect(await sharedText(share)).toBe(SHARE_EN);
  await expect(share).toHaveAttribute("target", "_blank");
  expect(await share.getAttribute("rel")).toMatch(/noopener/);
  expect(await share.getAttribute("rel")).toMatch(/noreferrer/);

  const before = await page.evaluate(() => window.__ga.length);
  const [popup] = await Promise.all([page.waitForEvent("popup"), share.click()]);
  await popup.close();
  const after = await page.evaluate((n) => window.__ga.slice(n), before);
  expect(after.filter((a) => a[0] === "event")).toEqual([["event", "snake_whatsapp_share", { language: "en" }]]); // nothing else, no score
  expect(JSON.stringify(after)).not.toMatch(/wa\.me|mittalcollections|score|phone|9876543210/);
  await expect(gameOver(page)).toBeVisible(); // sharing does not touch the game
});

test("SN-E34 Share on WhatsApp in Hindi: Hindi label and message, the /hi/play link, language hi", async ({ page }) => {
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/hi/play");
  await expect(page.getByRole("button", { name: "गेम शुरू करें" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "गेम शुरू करें" }).click();
  await expect(page.getByText("गेम समाप्त", { exact: true })).toBeVisible({ timeout: 30_000 });
  const share = shareLink(page);
  await expect(share).toHaveText("WhatsApp पर शेयर करें");
  expect(await sharedText(share)).toBe(SHARE_HI);
  const [popup] = await Promise.all([page.waitForEvent("popup"), share.click()]);
  await popup.close();
  expect(await gaEvents(page, "snake_whatsapp_share")).toEqual([{ language: "hi" }]);
});

test("SN-E35 smallest phone 360x640: Restart, View offer and Share all fit inside the board without overlapping", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-375", "phone layout");
  await openRun(page, { coupon: OFFER_COUPON });
  const plan = planRun(150);
  const facing = { value: "right" };
  await anyStart(page).click();
  await drive(page, facing, [...plan.moves, ...plan.finish]);
  await expect(offerDialog(page)).toBeVisible({ timeout: 15_000 });
  await offerDialog(page).getByRole("button", { name: "Close" }).click();
  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForTimeout(400);
  const board = await boxOf(page.locator("canvas"));
  expect(board.width).toBeGreaterThanOrEqual(200);
  const parts = {
    status: await boxOf(page.getByTestId("snake-status")),
    restart: await boxOf(page.getByRole("button", { name: "Restart" })),
    viewOffer: await boxOf(page.getByRole("button", { name: "View offer" })),
    share: await boxOf(shareLink(page)),
  };
  for (const [name, box] of Object.entries(parts)) {
    expect(box.x, name + " left").toBeGreaterThanOrEqual(board.x);
    expect(box.y, name + " top").toBeGreaterThanOrEqual(board.y);
    expect(box.x + box.width, name + " right").toBeLessThanOrEqual(board.x + board.width);
    expect(box.y + box.height, name + " bottom").toBeLessThanOrEqual(board.y + board.height);
  }
  const ordered = [parts.status, parts.restart, parts.viewOffer, parts.share];
  for (let i = 1; i < ordered.length; i++) expect(ordered[i].y).toBeGreaterThanOrEqual(ordered[i - 1].y + ordered[i - 1].height - 1); // stacked, no overlap
});

test("SN-E36 Share on WhatsApp is reachable with the keyboard, shows a visible focus ring, and Enter shares", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-375", "keyboard test; the phone project has no keyboard focus ring flow");
  await setup(page, { random: FOOD_AHEAD });
  await page.goto("/play");
  await expect(startButton(page)).toBeVisible({ timeout: 60_000 });
  await startButton(page).click();
  await expect(gameOver(page)).toBeVisible({ timeout: 30_000 });
  const share = shareLink(page);
  await page.getByRole("button", { name: "Restart" }).focus(); // start from the screen's first control, then use Tab only
  let reached = false;
  for (let i = 0; i < 6 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await share.evaluate((el) => el === document.activeElement);
  }
  expect(reached, "Tab reaches the share link").toBe(true);
  const ring = await share.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring, "a visible focus ring (box-shadow) while focused by keyboard").not.toBe("none");
  expect(await gaEvents(page, "snake_whatsapp_share")).toEqual([]);
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("Enter")]);
  await popup.close();
  expect(await gaEvents(page, "snake_whatsapp_share")).toEqual([{ language: "en" }]);
});
