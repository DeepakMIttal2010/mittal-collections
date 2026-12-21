// Proves what the server's Sentry configuration lets LEAVE THE PROCESS on an error event: request bodies
// (contact details, PAN, GSTIN, bank numbers), the client IP, the query string, forwarded-IP headers,
// Authorization / Cookie values and request cookies.
//
// Uses the installed @sentry/node v11 for real. Every assertion is on the SERIALIZED ENVELOPE handed to the
// transport (exactly what would be sent), not on the in-process event object. The transport is a fake, so
// nothing is ever sent anywhere.
//
// The values below are declared once, here at the top, and only referenced by name further down, so they
// never appear in the stack-frame source context that Sentry attaches to the event.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { sentryDataCollection, scrubSentryEvent } from "../config/sentryOptions.js";

const execFileAsync = promisify(execFile);

const PII = {
  name: "Ravi Sharma",
  mobile: "9876543210",
  email: "ravi.private@example.com",
  message: "PAN ABCDE1234F  GSTIN 09DUMMY1234A1Z5  bank a/c 123456789012 IFSC DEMO0001234",
};
const BODY_VALUES = ["Ravi Sharma", "9876543210", "ravi.private@example.com", "ABCDE1234F", "09DUMMY1234A1Z5", "123456789012", "DEMO0001234"];

// Client IPs as they arrive in the various forwarding headers.
const IP_XFF = "203.0.113.9";
const IP_REAL = "198.51.100.7";
const IP_CF = "192.0.2.44";
const IP_TRUE = "198.18.0.5";
const IP_FWD = "203.0.113.250";
const CLIENT_IPS = [IP_XFF, IP_REAL, IP_CF, IP_TRUE, IP_FWD];

const SECRET_TOKEN = "SECRET-TOKEN-123";
const SECRET_COOKIE = "SECRET-COOKIE-456";
const SECRET_KEY = "SECRET-KEY-789";

const QUERY_EMAIL = "qleak@example.com";
const QUERY_PHONE = "9123456780";
const QUERY = new URLSearchParams({ qemail: QUERY_EMAIL, qphone: QUERY_PHONE }).toString();

const REQUEST_HEADERS = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${SECRET_TOKEN}`,
  Cookie: `sid=${SECRET_COOKIE}; theme=dark`,
  "X-Api-Key": SECRET_KEY,
  "X-Forwarded-For": `${IP_XFF}, 10.0.0.1`,
  "X-Real-IP": IP_REAL,
  "CF-Connecting-IP": IP_CF,
  "True-Client-IP": IP_TRUE,
  Forwarded: `for=${IP_FWD}`,
};
const FORWARDED_HEADER_NAMES = ["x-forwarded-for", "x-real-ip", "cf-connecting-ip", "true-client-ip", "forwarded"];

// Each capture runs in its OWN node process (tests/helpers/sentry-wire-child.mjs): one Sentry.init per
// process, exactly like production. mode "default" = Sentry's default configuration, "server" = the
// configuration from config/sentryOptions.js.
async function captureWire(mode) {
  const arg = JSON.stringify({ mode, url: `/api/contact?${QUERY}`, headers: REQUEST_HEADERS, body: PII });
  const { stdout } = await execFileAsync(
    process.execPath,
    [fileURLToPath(new URL("./helpers/sentry-wire-child.mjs", import.meta.url)), arg],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), maxBuffer: 20 * 1024 * 1024, timeout: 80000 },
  );
  const { status, sent } = JSON.parse(stdout.slice(stdout.indexOf("@@RESULT@@") + "@@RESULT@@".length));
  expect(status).toBe(500);
  const wire = sent.join("\n");
  const event = wire.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((o) => o && o.exception) || null;
  return { wire, event, envelopes: sent.length };
}

// Where in the event does a value occur? Used so a failing assertion says WHERE the leak is.
const whereIs = (event, needle) => {
  const hits = [];
  (function walk(o, path) {
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
    else if (typeof o === "string" && o.includes(needle)) hits.push(`${path} = ${o.slice(0, 120)}`);
  })(event, "event");
  return hits;
};

describe("installed @sentry/node v11 (the version the server runs)", () => {
  it("is the v11 line with the dataCollection options used here", async () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("../node_modules/@sentry/node/package.json", import.meta.url), "utf8"));
    expect(pkg.version.split(".")[0]).toBe("11");
    const types = fs.readFileSync(new URL("../node_modules/@sentry/core/build/types/types/datacollection.d.ts", import.meta.url), "utf8");
    expect(types).toContain("httpBodies?: HttpBodyCollectionTarget[]");
    expect(types).toMatch(/empty array \(`\[\]`\) disables body collection/);
    expect(types).toContain("userInfo?: boolean");
    expect(types).toContain("urlQueryParams?: CollectBehavior");
    expect(types).toContain("httpHeaders?: CollectBehavior | HttpHeadersCollection");
  });
});

describe("control: with Sentry's DEFAULT configuration the following DO leave the process", () => {
  it("body, client IP and query string are on the wire (Authorization / Cookie values are already filtered by the SDK)", async () => {
    const { wire, event, envelopes } = await captureWire("default");
    expect(envelopes).toBe(1);
    expect(BODY_VALUES.every((v) => wire.includes(v))).toBe(true);
    expect(event.user?.ip_address).toBe(IP_XFF);
    expect(event.request.headers["x-forwarded-for"]).toContain(IP_XFF);
    expect(event.request.query_string).toContain("qphone");
    expect(wire).toContain(QUERY_PHONE);
    // what the SDK already protects by itself
    for (const s of [SECRET_TOKEN, SECRET_COOKIE, SECRET_KEY]) expect(wire).not.toContain(s);
  }, 90000);
});

describe("the server's configuration: what is on the SERIALIZED envelope", () => {
  it("options are as intended", () => {
    expect(sentryDataCollection.httpBodies).toEqual([]);
    expect(sentryDataCollection.databaseQueryData).toBe(false);
    expect(sentryDataCollection.userInfo).toBe(false);
    expect(sentryDataCollection.urlQueryParams).toBe(false);
    expect(sentryDataCollection.httpHeaders.request.deny).toEqual(FORWARDED_HEADER_NAMES);
  });

  it("1. request BODY capture is off (name, mobile, email, PAN, GSTIN, bank a/c, IFSC)", async () => {
    const { wire, event } = await captureWire("server");
    expect(event).not.toBeNull();
    expect(event.request.data).toBeUndefined();
    for (const v of BODY_VALUES) expect(wire, `body value on the wire: ${v}`).not.toContain(v);
  }, 90000);

  it("2. client IP and QUERY STRING capture are off (user.ip_address, query_string, ?query in the url)", async () => {
    const { wire, event } = await captureWire("server");
    expect(event.user).toBeUndefined();
    expect(event.request.query_string).toBeUndefined();
    expect(event.request.url).not.toContain("?");
    for (const v of [QUERY_EMAIL, encodeURIComponent(QUERY_EMAIL), QUERY_PHONE, "qemail", "qphone"]) {
      expect(whereIs(event, v), `query value "${v}" found in the event`).toEqual([]);
      expect(wire, `query value on the wire: ${v}`).not.toContain(v);
    }
    for (const ip of CLIENT_IPS) {
      expect(whereIs(event, ip), `client IP ${ip} found in the event`).toEqual([]);
      expect(wire, `client IP on the wire: ${ip}`).not.toContain(ip);
    }
  }, 90000);

  it("3. Authorization / Cookie values, request.cookies and the forwarded-IP headers are off", async () => {
    const { wire, event } = await captureWire("server");
    const names = Object.keys(event.request.headers || {}).map((h) => h.toLowerCase());
    for (const h of FORWARDED_HEADER_NAMES) expect(names, `header still sent: ${h}`).not.toContain(h);
    expect(event.request.cookies).toBeUndefined();
    for (const s of [SECRET_TOKEN, SECRET_COOKIE, SECRET_KEY]) expect(wire, `secret on the wire: ${s}`).not.toContain(s);
  }, 90000);

  it("normal error reporting still works: exception, stack trace, method, path and harmless headers are kept", async () => {
    const { event } = await captureWire("server");
    const ex = event.exception.values[0];
    expect(ex.type).toBe("Error");
    expect(ex.value).toBe("boom: unrelated failure");
    expect(ex.stacktrace.frames.length).toBeGreaterThan(3);
    expect(ex.stacktrace.frames.some((f) => /sentry-wire-child\.mjs/.test(f.filename || ""))).toBe(true);
    expect(event.request.method).toBe("POST");
    expect(new URL(event.request.url).pathname).toBe("/api/contact");
    expect(event.request.headers["content-type"]).toBe("application/json");
    expect(event.event_id).toBeTruthy();
  }, 90000);

  it("scrubSentryEvent is a second line of defence: it removes a body and cookies even if they were attached", () => {
    const ev = { request: { url: "/api/contact", data: JSON.stringify(PII), cookies: { sid: "x" }, headers: { a: "b" } }, message: "m" };
    const out = scrubSentryEvent(ev);
    expect(out.request.data).toBeUndefined();
    expect(out.request.cookies).toBeUndefined();
    expect(out.request.url).toBe("/api/contact");
    expect(scrubSentryEvent({ message: "no request" })).toEqual({ message: "no request" });
    expect(scrubSentryEvent(null)).toBeNull();
  });

  it("instrument.js really passes these options to Sentry.init", () => {
    const src = fs.readFileSync(new URL("../instrument.js", import.meta.url), "utf8");
    expect(src).toContain('from "./config/sentryOptions.js"');
    expect(src).toContain("dataCollection: sentryDataCollection");
    expect(src).toContain("beforeSend: scrubSentryEvent");
  });
});
