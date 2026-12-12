import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FaArrowDown, FaArrowLeft, FaArrowRight, FaArrowUp } from "react-icons/fa";

import Seo from "../components/Seo";
import { useLanguage } from "../context/LanguageContext";
import { isHindiPath } from "../utils/hindiPath";
import { useModalA11y } from "../hooks/useModalA11y";
import { getBannerCoupon } from "../services/couponService";
import {
  trackSnakeCouponShown,
  trackSnakeGameOver,
  trackSnakeGameRestart,
  trackSnakeGameStart,
  trackSnakeMilestone,
  trackSnakeShopClick,
  trackSnakeWhatsAppShare,
} from "../utils/analytics";
import {
  COUPON_THRESHOLD,
  TERMS_PATH,
  couponOffer,
  crossedMilestones,
  loadCouponState,
  offerDisclaimers,
  shopDestination,
} from "../game/snakeCoupon";
import { buildShareUrl } from "../game/snakeShare";
import { SITE_URL } from "../utils/siteUrl";
import {
  GRID_SIZE,
  LEVEL_COUNT,
  createGame,
  gameEndEffects,
  levelForScore,
  pauseGame,
  readBestScore,
  saveBestScore,
  startGame,
  step,
  tickInterval,
  togglePause,
  turn,
} from "../game/snakeEngine";

// Snake game page (/play, /hi/play). Not a shop page: noindex, no PageVisit record, no floating
// widgets (see App.jsx, VisitTracker.jsx). All rules live in game/snakeEngine.js; this file only
// draws, reads input and reports GA4 events (score, language, active play time, a milestone number and a
// predefined Shop destination, nothing personal).

// Brand palette: dark green board, soft green snake with a cream head, golden food (the site gold).
const COLORS = {
  board: "#0f3d2e",
  grid: "#165240",
  body: "#86c99a",
  head: "#f5ecd0",
  food: "#d4af37",
  cream: "#f5ecd0",
};

// The food is the site's gold round "M" icon (same website, never an outside server). If it cannot be loaded or
// drawn, the plain gold circle below is used, so the game never depends on it.
const FOOD_ICON_URL = "/favicon.svg";
const FOOD_ICON_SIZE_RATIO = 0.9; // of one cell

const LEVEL_UP_MS = 1500; // how long the small "Level Up" message stays

const CELL = 24;
const SIZE = GRID_SIZE * CELL;
const SWIPE_MIN_PX = 24;
// Phone layout: the board is sized to the room that is really left (below the header and banners, above the
// bottom bar and the on-screen pad), never smaller than this, never wider than its column.
const MIN_BOARD_PX = 200;
const PHONE_QUERY = "(max-width: 767px)";
// The smallest phones (e.g. 360x640) have no room for the 2-row pad: the four buttons go in ONE row and the
// heading is kept for screen readers only. Larger phones and desktop are not affected.
const COMPACT_QUERY = "(max-width: 380px) and (max-height: 680px)";
const matches = (query) => typeof window !== "undefined" && window.matchMedia(query).matches;
const BOARD_PAD_GAP_PX = 12; // between the board and the pad
const BOTTOM_SLACK_PX = 8; // breathing room above the bottom bar
const FALLBACK_BOTTOM_BAR_PX = 72;

const KEY_TO_DIRECTION = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  W: "up",
  s: "down",
  S: "down",
  a: "left",
  A: "left",
  d: "right",
  D: "right",
};

const getStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

function draw(canvas, game, foodIcon) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = COLORS.board;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let i = 1; i < GRID_SIZE; i++) {
    ctx.beginPath();
    ctx.moveTo(i * CELL + 0.5, 0);
    ctx.lineTo(i * CELL + 0.5, SIZE);
    ctx.moveTo(0, i * CELL + 0.5);
    ctx.lineTo(SIZE, i * CELL + 0.5);
    ctx.stroke();
  }
  if (game.food) {
    const cx = game.food.x * CELL + CELL / 2;
    const cy = game.food.y * CELL + CELL / 2;
    let drawn = false;
    if (foodIcon) {
      try {
        const size = CELL * FOOD_ICON_SIZE_RATIO;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(foodIcon, cx - size / 2, cy - size / 2, size, size);
        drawn = true;
      } catch {
        // an image the browser cannot draw: use the plain circle
      }
    }
    if (!drawn) {
      ctx.fillStyle = COLORS.food;
      ctx.beginPath();
      ctx.arc(cx, cy, CELL * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  game.snake.forEach((cell, i) => {
    ctx.fillStyle = i === 0 ? COLORS.head : COLORS.body;
    ctx.fillRect(cell.x * CELL + 1, cell.y * CELL + 1, CELL - 2, CELL - 2);
  });
}

// The 150-point welcome offer. Shown over the game over / You Win screen; the text comes only from the coupon API.
function OfferDialog({ open, onClose, offer, score, isHindi, onShop }) {
  const panelRef = useModalA11y(open, onClose);
  if (!open || !offer) return null;
  const tx = (en, hi) => (isHindi ? hi : en);
  const disclaimers = offerDisclaimers(isHindi);
  const shop = shopDestination(isHindi);
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={tx("Your offer", "आपका ऑफर")}
        tabIndex={-1}
        className="relative w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0f3d2e] text-[#f5ecd0] shadow-xl p-5 text-center"
      >
        <p className="text-lg font-bold">{tx(`Great game! You scored ${score}`, `शानदार! आपका स्कोर ${score}`)}</p>
        <p className="mt-2 text-sm">{offer.headline}</p>
        <p
          className="mt-3 inline-block rounded-lg border border-dashed border-amber-400 px-4 py-2 text-xl font-bold tracking-wider text-amber-300"
          data-testid="snake-offer-code"
        >
          {offer.code}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Link to={shop.path} onClick={onShop} className="px-5 py-3 rounded-xl bg-amber-500 text-white font-semibold">
            {tx("Shop Now", "अभी खरीदें")}
          </Link>
          <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-[#f5ecd0]/60 font-medium">
            {tx("Close", "बंद करें")}
          </button>
        </div>
        <p className="mt-4 text-xs opacity-90">{disclaimers.delivery}</p>
        <p className="mt-1 text-xs opacity-90">
          {disclaimers.terms}{" "}
          <Link to={TERMS_PATH} className="underline">
            {disclaimers.termsLink}
          </Link>
        </p>
      </div>
    </div>
  );
}

function PlaySnake() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const isHindi = isHindiPath(pathname);
  const lang = isHindi ? "hi" : "en";
  // The URL is the page's language; text below follows it, so the page can never show one language
  // under the other language's URL.
  const tx = (en, hi) => (isHindi ? hi : en);

  const [game, setGame] = useState(() => createGame(Math.random));
  const [best, setBest] = useState(() => readBestScore(getStorage()));
  const canvasRef = useRef(null);
  const columnRef = useRef(null);
  const boardRef = useRef(null);
  const padRef = useRef(null);
  const [boardPx, setBoardPx] = useState(null); // null = desktop: the board simply fills its column
  const [compact, setCompact] = useState(() => matches(COMPACT_QUERY));
  const touchStart = useRef(null);
  const level = levelForScore(game.score);
  const reachedOffer = game.score >= COUPON_THRESHOLD;
  // Level Up message, run-level bookkeeping (milestones, active play time) and the 150-point offer.
  const [levelUp, setLevelUp] = useState(false);
  const levelUpTimer = useRef(null);
  const prevLevelRef = useRef(1);
  const prevScoreRef = useRef(0);
  const activeMsRef = useRef(0); // accumulated ACTIVE play time of this run (pause and hidden tab are not in it)
  const runningSinceRef = useRef(null);
  // The coupon is asked for ONCE per page visit, the first time a run reaches 150 points (a restart does not ask
  // again, and a language switch keeps the answer). status: idle | loading | ready | none.
  const [couponInfo, setCouponInfo] = useState({ status: "idle", coupon: null });
  const couponStartedRef = useRef(false);
  const aliveRef = useRef(true);
  const [offerOpen, setOfferOpen] = useState(false);
  const offerShownForRunRef = useRef(false); // snake_coupon_shown fires once per run, when the offer is really on screen
  const offer = couponInfo.status === "ready" ? couponOffer(couponInfo.coupon, isHindi) : null;
  // The food icon is fetched once when the page opens (not per tick); `foodIconVersion` only asks for a redraw
  // when it arrives. Until then, or if it never loads or decodes, the food is the plain gold circle.
  const foodIconRef = useRef(null);
  const [foodIconVersion, setFoodIconVersion] = useState(0);
  const statusRef = useRef(game.status);
  useEffect(() => {
    statusRef.current = game.status;
  }, [game.status]);

  // The URL decides the language on first load (both directions); after that the header's language
  // toggle moves to the other URL -- same pattern as NewArrivalsPage.jsx / Articles.jsx.
  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (!hasSyncedRef.current) {
      hasSyncedRef.current = true;
      if ((language === "hi") !== isHindi) setLanguage(isHindi ? "hi" : "en");
      return;
    }
    const wantHindi = language === "hi";
    if (wantHindi === isHindi) return;
    navigate(wantHindi ? "/hi/play" : "/play", { replace: true });
  }, [language, isHindi, setLanguage, navigate]);

  // Phone only: fit the whole board and the pad on screen without scrolling. Re-measured when the page
  // layout changes (a banner is closed, the screen turns, the language changes the heading).
  useEffect(() => {
    const measure = () => {
      const board = boardRef.current;
      const column = columnRef.current;
      const pad = padRef.current;
      if (!board || !column) return;
      setCompact(window.matchMedia(COMPACT_QUERY).matches);
      if (!window.matchMedia(PHONE_QUERY).matches || !pad) {
        setBoardPx(null);
        return;
      }
      const boardTop = board.getBoundingClientRect().top + window.scrollY; // top of the page = scroll 0
      const bar = document.querySelector(".fixed.bottom-0.z-40");
      const barTop = bar ? bar.getBoundingClientRect().top : window.innerHeight - FALLBACK_BOTTOM_BAR_PX;
      const room = barTop - boardTop - BOARD_PAD_GAP_PX - pad.offsetHeight - BOTTOM_SLACK_PX;
      const size = Math.floor(Math.max(MIN_BOARD_PX, Math.min(column.clientWidth, room)));
      setBoardPx(size);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearTimeout(levelUpTimer.current);
    };
  }, []);

  // Small "Level Up" message when the level goes up; a new run (level goes back to 1) just clears it.
  useEffect(() => {
    if (level > prevLevelRef.current) {
      setLevelUp(true);
      clearTimeout(levelUpTimer.current);
      levelUpTimer.current = setTimeout(() => setLevelUp(false), LEVEL_UP_MS);
    } else if (level < prevLevelRef.current) {
      clearTimeout(levelUpTimer.current);
      setLevelUp(false);
    }
    prevLevelRef.current = level;
  }, [level]);

  // 50 / 100 / 150 points: each reported once per run (the score only goes up inside a run; a new run starts
  // from 0, so the same milestones count again there). Pause, resume and a language switch do not touch the score.
  useEffect(() => {
    for (const milestone of crossedMilestones(prevScoreRef.current, game.score)) trackSnakeMilestone(milestone, lang);
    prevScoreRef.current = game.score;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.score]);

  // Active play time: running -> paused/over/won stops the clock; a hidden tab pauses the game, so it stops too.
  useEffect(() => {
    const now = performance.now();
    if (game.status === "running") {
      if (runningSinceRef.current === null) runningSinceRef.current = now;
    } else if (runningSinceRef.current !== null) {
      activeMsRef.current += now - runningSinceRef.current;
      runningSinceRef.current = null;
    }
  }, [game.status]);

  // First time ANY run reaches 150: ask the existing welcome-coupon API once. No usable coupon -> no offer at all.
  useEffect(() => {
    if (!reachedOffer || couponStartedRef.current) return;
    couponStartedRef.current = true;
    setCouponInfo({ status: "loading", coupon: null });
    loadCouponState(getBannerCoupon).then((state) => {
      if (aliveRef.current) setCouponInfo(state); // never stays "loading": failures and bad coupons end as "none"
    });
  }, [reachedOffer]);

  // The tick: one move after rescheduled whenever the head has moved (a turn
  // alone does not restart the timer, so quick key presses never stall the snake).
  const head = game.snake[0];
  useEffect(() => {
    if (game.status !== "running") return;
    const id = setTimeout(() => setGame((g) => step(g, Math.random)), tickInterval(game.foodsEaten));
    return () => clearTimeout(id);
  }, [game.status, game.foodsEaten, head.x, head.y]);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        foodIconRef.current = img;
        setFoodIconVersion((v) => v + 1);
      }
    };
    img.onerror = () => {
      foodIconRef.current = null;
    };
    img.src = FOOD_ICON_URL;
    return () => {
      img.onload = null;
      img.onerror = null;
      foodIconRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, game, foodIconRef.current);
  }, [game, foodIconVersion]);

  // Game ended (over or won): remember the best score, report once per ending.
  const effects = gameEndEffects(game.status);
  const finished = effects.saveBest;
  useEffect(() => {
    if (!finished) return;
    if (effects.saveBest) setBest(saveBestScore(getStorage(), game.score));
    // A win saves the best score too but is NOT a Game Over (see gameEndEffects).
    if (effects.reportGameOver) trackSnakeGameOver(game.score, lang, Math.round(activeMsRef.current / 1000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  // The offer opens over the game over / You Win screen, once per run, only when it is valid and ready (while the
  // coupon API is still pending the end screen shows a loading line instead, never half a coupon).
  useEffect(() => {
    if (!finished || !reachedOffer || !offer || offerShownForRunRef.current) return;
    offerShownForRunRef.current = true;
    setOfferOpen(true);
    trackSnakeCouponShown(game.score, lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, reachedOffer, offer]);

  // A hidden tab pauses the game.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) setGame(pauseGame);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  const newRun = () => {
    activeMsRef.current = 0;
    runningSinceRef.current = null;
    offerShownForRunRef.current = false;
    setOfferOpen(false);
  };

  const start = useCallback(() => {
    if (statusRef.current === "ready") {
      newRun();
      trackSnakeGameStart(lang);
    }
    setGame((g) => (g.status === "ready" ? startGame(g) : g));
  }, [lang]);

  const restart = useCallback(() => {
    trackSnakeGameRestart(game.score, lang);
    newRun();
    setGame(startGame(createGame(Math.random)));
  }, [game.score, lang]);

  // Keyboard: arrows / WASD turn, Space starts or pauses. The page is only kept from scrolling while a
  // game is actually in progress, and typing in a field (the header search) is never touched.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const status = statusRef.current;
      if (e.key === " " || e.code === "Space") {
        if (status === "ready") {
          e.preventDefault();
          start();
        } else if (status === "running" || status === "paused") {
          e.preventDefault();
          setGame(togglePause);
        }
        return;
      }
      const direction = KEY_TO_DIRECTION[e.key];
      if (direction && (status === "running" || status === "paused")) {
        e.preventDefault();
        setGame((g) => turn(g, direction));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [start]);

  const onTouchStart = (e) => {
    const t = e.changedTouches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const from = touchStart.current;
    touchStart.current = null;
    if (!from) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - from.x;
    const dy = t.clientY - from.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN_PX) return;
    const direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    setGame((g) => (g.status === "running" ? turn(g, direction) : g));
  };

  const pad = (direction, Icon, label, cls) => (
    <button
      type="button"
      aria-label={label}
      onClick={() => setGame((g) => (g.status === "running" ? turn(g, direction) : g))}
      className={`${compact ? "w-11 h-11" : "w-12 h-12"} rounded-xl bg-emerald-900 text-[#f5ecd0] active:bg-amber-500 flex items-center justify-center ${cls}`}
    >
      <Icon />
    </button>
  );

  const title = tx("Snake Game", "स्नेक गेम");
  const statusText =
    game.status === "over"
      ? tx("Game Over", "गेम समाप्त")
      : game.status === "won"
        ? tx("You Win", "आप जीत गए!")
        : game.status === "paused"
          ? tx("Pause", "रोकें")
          : "";

  return (
    <div className="max-w-md mx-auto px-4 py-2 md:py-6">
      <Seo
        title={title}
        description={tx("A small Snake game from Mittal Collections.", "मित्तल कलेक्शंस का एक छोटा स्नेक गेम।")}
        noindex
      />

      <h1 className={compact ? "sr-only" : "text-lg md:text-2xl font-bold text-slate-900 mb-1 md:mb-3 text-center"}>{title}</h1>

      <div className="flex justify-between items-center gap-2 min-h-8 text-xs md:text-sm font-semibold text-slate-700 mb-2 whitespace-nowrap">
        <span>
          <span data-testid="snake-hud-score">
            {tx("Score", "स्कोर")}: <span data-testid="snake-score">{game.score}</span>
            {!reachedOffer ? ` / ${COUPON_THRESHOLD}` : ""}
          </span>
          {reachedOffer && offer && (
            <span data-testid="snake-offer-unlocked" title={tx("Offer unlocked", "ऑफर अनलॉक")}>
              {" "}
              🎁<span className="sr-only">{tx("Offer unlocked", "ऑफर अनलॉक")}</span>
            </span>
          )}
        </span>
        <span data-testid="snake-level" data-levelup={levelUp ? "true" : "false"} className={levelUp ? "rounded bg-amber-400 px-1.5 text-slate-900" : ""}>
          {levelUp ? tx(`▲ Level ${level}!`, `▲ स्तर ${level}!`) : tx(`Level ${level} / ${LEVEL_COUNT}`, `स्तर ${level} / ${LEVEL_COUNT}`)}
        </span>
        {/* Phone: Pause lives in this row (no extra row between the board and the pad). */}
        <span className="md:hidden min-w-[4.5rem] text-center">
          {game.status === "running" && (
            <button
              type="button"
              onClick={() => setGame(togglePause)}
              className="px-3 py-1 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium"
            >
              {tx("Pause", "रोकें")}
            </button>
          )}
        </span>
        <span>
          {tx("Best Score", "सर्वश्रेष्ठ स्कोर")}: <span data-testid="snake-best">{best}</span>
        </span>
      </div>

      <div ref={columnRef}>
      <div
        ref={boardRef}
        className="relative touch-none select-none mx-auto"
        style={boardPx ? { width: boardPx, height: boardPx } : { width: "100%", aspectRatio: "1 / 1" }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          role="img"
          aria-label={title}
          className="block w-full h-full rounded-xl border-2 border-emerald-900 bg-[#0f3d2e]"
        />

        {game.status !== "running" && (
          <div className="absolute inset-0 rounded-xl bg-[#0f3d2e]/85 flex flex-col items-center justify-center gap-3 text-center">
            {statusText && (
              <p className="text-2xl font-bold text-[#f5ecd0]" data-testid="snake-status">
                {statusText}
              </p>
            )}
            {game.status === "ready" && (
              <button type="button" onClick={start} className="px-6 py-3 rounded-xl bg-amber-500 text-white font-semibold">
                {tx("Start Game", "गेम शुरू करें")}
              </button>
            )}
            {game.status === "paused" && (
              <button
                type="button"
                onClick={() => setGame(togglePause)}
                className="px-6 py-3 rounded-xl bg-amber-500 text-white font-semibold"
              >
                {tx("Resume", "फिर से शुरू करें")}
              </button>
            )}
            {(game.status === "over" || game.status === "won") && (
              <button type="button" onClick={restart} className="px-6 py-3 rounded-xl bg-amber-500 text-white font-semibold">
                {tx("Restart", "दोबारा खेलें")}
              </button>
            )}
            {finished && reachedOffer && couponInfo.status === "loading" && (
              <p className="text-xs text-[#f5ecd0]" data-testid="snake-offer-loading">
                {tx("Checking your offer…", "आपका ऑफर देखा जा रहा है…")}
              </p>
            )}
            {finished && reachedOffer && offer && !offerOpen && (
              <button type="button" onClick={() => setOfferOpen(true)} className="px-4 py-2 rounded-lg border border-[#f5ecd0]/60 text-sm font-medium text-[#f5ecd0]">
                {tx("View offer", "ऑफर देखें")}
              </button>
            )}
            {finished && (
              // Optional and small: a plain wa.me share link (no phone number, no score, nothing personal).
              <a
                href={buildShareUrl(isHindi, SITE_URL)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackSnakeWhatsAppShare(lang)}
                className="rounded text-xs font-medium text-[#f5ecd0] underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f3d2e]"
              >
                {tx("Share on WhatsApp", "WhatsApp पर शेयर करें")}
              </a>
            )}
          </div>
        )}
      </div>
      </div>

      <div className="hidden md:flex justify-center mt-3">
        {game.status === "running" && (
          <button
            type="button"
            onClick={() => setGame(togglePause)}
            className="px-5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium"
          >
            {tx("Pause", "रोकें")}
          </button>
        )}
      </div>

      {compact ? (
        <div ref={padRef} className="md:hidden mt-2 flex justify-center gap-3" data-testid="snake-dpad">
          {pad("left", FaArrowLeft, tx("Left", "बाएँ"), "")}
          {pad("up", FaArrowUp, tx("Up", "ऊपर"), "")}
          {pad("down", FaArrowDown, tx("Down", "नीचे"), "")}
          {pad("right", FaArrowRight, tx("Right", "दाएँ"), "")}
        </div>
      ) : (
        <div ref={padRef} className="md:hidden mt-3 grid grid-cols-3 gap-2 w-40 mx-auto" data-testid="snake-dpad">
          {pad("up", FaArrowUp, tx("Up", "ऊपर"), "col-start-2")}
          {pad("left", FaArrowLeft, tx("Left", "बाएँ"), "col-start-1 row-start-2")}
          {pad("down", FaArrowDown, tx("Down", "नीचे"), "col-start-2 row-start-2")}
          {pad("right", FaArrowRight, tx("Right", "दाएँ"), "col-start-3 row-start-2")}
        </div>
      )}

      <p className="text-xs text-slate-500 text-center mt-3 md:mt-4">
        {tx(
          "Arrow keys or WASD to steer, Space to pause. On a phone, swipe on the board or use the buttons.",
          "तीर कुंजियों या WASD से चलाएँ, Space से रोकें। फ़ोन पर बोर्ड पर स्वाइप करें या बटन दबाएँ।",
        )}
      </p>

      <p className="sr-only" aria-live="polite">
        {`${tx("Score", "स्कोर")} ${game.score}. ${tx("Level", "स्तर")} ${level}. ${statusText}`}
      </p>

      <OfferDialog
        open={offerOpen && finished}
        onClose={() => setOfferOpen(false)}
        offer={offer}
        score={game.score}
        isHindi={isHindi}
        onShop={() => trackSnakeShopClick(game.score, lang, shopDestination(isHindi).name)}
      />
    </div>
  );
}

export default PlaySnake;
