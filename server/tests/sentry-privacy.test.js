// What leaves the server when an error is reported to Sentry. Each check reads the actual HTTP messages Sentry
// sends (to a server on this machine, never to Sentry), using the real instrument.js.
import { beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { redactText, scrubSentryBreadcrumb, scrubSentryEvent, sentryIntegrations } from "../config/sentryOptions.js";

const BODY = {
  name: "Ravindra Testwala",
  mobile: "9876543210",
  email: "ravi.private@example.com",
  message: "PAN ABCDE1234F GSTIN 09ABCDE1234F1Z5 account 123456789012",
};
const IPS = ["203.0.113.9", "198.51.100.7", "192.0.2.44"];
const SECRETS = ["TOKEN-SECRET-1", "COOKIE-SECRET-2"];
const HEADERS = {
  "Content-Type": "application/json",
  "User-Agent": "test-browser",
  Authorization: `Bearer ${SECRETS[0]}`,
  Cookie: `sid=${SECRETS[1]}`,
  Referer: "https://www.example.com/page?email=referer.person@example.com",
  "X-Forwarded-For": IPS[0],
  "X-Real-IP": IPS[1],
  "CF-Connecting-IP": IPS[2],
};
const QUERY = "?qname=Queryname&qphone=9123456780";
const PERSONAL = [
  "Ravindra", "Testwala", "9876543210", "ravi.private", "ABCDE1234F", "123456789012",
  "Queryname", "9123456780", "referer.person", ...IPS, ...SECRETS,
];

const capture = async (mode) => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL("./helpers/sentry-wire-child.mjs", import.meta.url)), JSON.stringify({ mode, path: QUERY, headers: HEADERS, body: BODY })],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), maxBuffer: 50 * 1024 * 1024, timeout: 50000 },
  );
  const { statuses, sent } = JSON.parse(stdout.split("@@RESULT@@")[1]);
  const events = {};
  for (const line of sent.join("\n").split("\n")) {
    let item;
    try { item = JSON.parse(line); } catch { continue; }
    if (item?.exception) events[item.request.url.match(/fail\/(\w+)/)[1]] = item;
  }
  return { statuses, events, wire: sent.join("\n") };
};

const KINDS = ["plain", "text", "validation", "cast", "duplicate", "cause", "json", "object"];
let server;
let unprotected;
beforeAll(async () => {
  [server, unprotected] = await Promise.all([capture("server"), capture("default")]);
}, 60000);

const values = (kind) => server.events[kind].exception.values.map((v) => v.value).join(" | ");

describe("without the privacy options", () => {
  it("personal data does leave the server, so these tests can see a leak", () => {
    for (const v of ["Ravindra", "9876543210", "ravi.private", "ABCDE1234F", "Queryname", IPS[0]]) expect(unprotected.wire).toContain(v);
    expect(JSON.stringify(unprotected.events.plain.breadcrumbs)).toContain("Reminder failed for ravi.private");
  });
});

describe("with the server's own Sentry setup", () => {
  it("every failure is still reported", () => {
    expect(Object.keys(server.events).sort()).toEqual([...KINDS].sort());
    expect(Object.values(server.statuses).every((s) => s === 500)).toBe(true);
  });

  it.each(PERSONAL)("nothing sent contains %s", (value) => {
    expect(server.wire).not.toContain(value);
    expect(server.wire).not.toContain(encodeURIComponent(value));
  });

  it("the report still says what failed and where", () => {
    const { exception, request, breadcrumbs } = server.events.plain;
    const [error] = exception.values;
    expect(error.type).toBe("Error");
    expect(error.value).toBe("boom: unrelated failure");
    expect(error.stacktrace.frames.some((f) => f.filename?.includes("sentry-wire-child"))).toBe(true);
    expect(request.method).toBe("POST");
    expect(new URL(request.url).pathname).toBe("/api/fail/plain");
    expect(request.headers["user-agent"]).toBe("test-browser");
    expect(Object.keys(request).sort()).toEqual(["headers", "method", "url"]);
    expect(JSON.stringify(breadcrumbs)).toContain("http://127.0.0.1");
    expect(JSON.stringify(breadcrumbs)).not.toContain("lookup");
  });

  it("database errors keep the field and the reason, not the value", () => {
    expect(values("validation")).toMatch(/^Invalid fields: (?=.*name \(maxlength\))(?=.*age \(Number\))/);
    expect(values("cast")).toContain("field age");
    expect(values("duplicate")).toBe("code 11000; index name [details removed]");
    expect(values("cause")).toContain("Could not save");
    expect(values("cause")).toContain("name (maxlength)");
  });
});

describe("redactText", () => {
  it.each([
    ["mail to a.b+c@shop.co.in failed", "mail to [email] failed"],
    ["/x/ravi%40example.com", "/x/[email]"],
    ["call +91 98765-43210 now", "call [number] now"],
    ["pan ABCDE1234F, gst 09ABCDE1234F1Z5", "pan [tax id], gst [tax id]"],
    [`Unexpected token 'R', "Ravi "X" S"... is not valid JSON`, "Unexpected token 'R', [removed] is not valid JSON"],
  ])("%s", (input, expected) => expect(redactText(input)).toBe(expected));

  it.each([
    "Cannot read properties of undefined (reading 'price')",
    "connect ECONNREFUSED 10.0.0.1:27017",
    "Order 507f1f77bcf86cd799439011 not found",
    "Request failed with status code 502",
  ])("leaves a normal error alone: %s", (text) => expect(redactText(text)).toBe(text));

  it("stays fast on very long input", () => {
    const started = performance.now();
    for (const part of ["a", "1-", '"', "a.", "@a"]) redactText(part.repeat(200000));
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("passes through anything that is not text", () => expect(redactText(undefined)).toBeUndefined());
});

describe("events that are not a failed request", () => {
  it("a plain message is kept, without personal data", () => {
    expect(scrubSentryEvent({ message: "MongoDB disconnected" }, {}).message).toBe("MongoDB disconnected");
    expect(scrubSentryEvent({ message: "x a@b.com" }).message).toBe("x [email]");
  });

  it("a database error whose original is not available loses its text", () => {
    const event = { exception: { values: [{ type: "MongoServerError", value: 'dup key: { name: "Ravi" }' }] } };
    expect(scrubSentryEvent(event, {}).exception.values[0].value).toBe("[details removed]");
  });

  it("a connection error keeps its message", () => {
    const event = { exception: { values: [{ type: "MongoNetworkError", value: "connection timed out" }] } };
    expect(scrubSentryEvent(event, {}).exception.values[0].value).toBe("connection timed out");
  });

  it("console lines are dropped", () => expect(scrubSentryBreadcrumb({ category: "console", message: "x" })).toBeNull());

  it("only the console and local-variable integrations are off", () => {
    const names = ["Console", "LocalVariablesAsync", "OnUncaughtException", "OnUnhandledRejection", "Http"];
    expect(sentryIntegrations(names.map((name) => ({ name }))).map((i) => i.name)).toEqual(names.slice(2));
  });
});
