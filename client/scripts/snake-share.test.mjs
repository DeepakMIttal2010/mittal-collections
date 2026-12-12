// Snake "share on WhatsApp" link (src/game/snakeShare.js): a plain wa.me share link, nothing personal in it.
//   node --test scripts/snake-share.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { sharePath, shareMessage, buildShareUrl } from "../src/game/snakeShare.js";

const SITE = "https://www.mittalcollections.com";
const decoded = (url) => decodeURIComponent(new URL(url).searchParams.get("text") ?? "");

test("sharePath: the game page of the player's language", () => {
  assert.equal(sharePath(false), "/play");
  assert.equal(sharePath(true), "/hi/play");
});

test("English message: an invitation plus the English game link", () => {
  assert.equal(
    shareMessage(false, SITE),
    "I'm playing the Snake Game on Mittal Collections. Try it and see how high you can score! https://www.mittalcollections.com/play",
  );
});

test("Hindi message: an invitation plus the Hindi game link", () => {
  const message = shareMessage(true, SITE);
  assert.match(message, /^मैं मित्तल कलेक्शंस का स्नेक गेम खेल रहा हूँ/);
  assert.ok(message.endsWith(" https://www.mittalcollections.com/hi/play"), message);
});

test("buildShareUrl: a wa.me link with no phone number (the player picks who gets it), text URL-encoded", () => {
  for (const isHindi of [false, true]) {
    const url = buildShareUrl(isHindi, SITE);
    const parsed = new URL(url);
    assert.equal(parsed.protocol, "https:");
    assert.equal(parsed.host, "wa.me");
    assert.equal(parsed.pathname, "/", "no phone number in the path");
    assert.deepEqual([...parsed.searchParams.keys()], ["text"], "only the text parameter");
    assert.equal(decoded(url), shareMessage(isHindi, SITE));
    assert.ok(url.startsWith("https://wa.me/?text="));
    assert.doesNotMatch(url, /\s/, "the whole URL is encoded");
  }
});

test("nothing personal and no promises in the message: no digits (no score, phone, PIN), no coupon or price words", () => {
  for (const isHindi of [false, true]) {
    const text = decoded(buildShareUrl(isHindi, SITE));
    assert.doesNotMatch(text, /\d/, "no digits at all: " + text);
    assert.doesNotMatch(text, /coupon|welcome|discount|\boff\b|free|₹|offer|कूपन|छूट|ऑफर|मुफ़्त/i, text);
    assert.ok(text.length < 220, "short enough for a chat message");
  }
});

test("the shared game link carries no tracking parameters (no referral tracking, no customer data)", () => {
  for (const isHindi of [false, true]) {
    const text = decoded(buildShareUrl(isHindi, SITE));
    const link = text.slice(text.lastIndexOf("https://"));
    assert.equal(new URL(link).search, "");
    assert.equal(new URL(link).hash, "");
    assert.doesNotMatch(text, /utm_|ref=|referral|user|customer/i);
  }
});

test("a trailing slash on the site URL does not double up", () => {
  assert.ok(shareMessage(false, "https://www.mittalcollections.com/").endsWith("mittalcollections.com/play"));
  assert.doesNotMatch(shareMessage(false, "https://www.mittalcollections.com/"), /\.com\/\/play/);
});
