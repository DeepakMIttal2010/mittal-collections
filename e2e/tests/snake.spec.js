import { test, expect } from "@playwright/test";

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

async function setup(page, { lang = "en", random = null, showPopup = false } = {}) {
  const log = { visitPosts: 0, scriptUrls: [] };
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

  expect(await gaEvents(page, "snake_game_start")).toEqual([{ score: 0, language: "en" }]);
  expect(await gaEvents(page, "snake_game_over")).toEqual([{ score: 10, language: "en" }]);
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
