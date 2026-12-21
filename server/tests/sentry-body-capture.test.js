// Proves the server's Sentry configuration does not attach request bodies (contact details, PAN, GSTIN,
// bank numbers) to error events. Uses the installed @sentry/node v11 for real, with a fake transport so
// nothing is ever sent anywhere.
import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import fs from "node:fs";
import express from "express";
import * as Sentry from "@sentry/node";
import { sentryDataCollection, scrubSentryEvent } from "../config/sentryOptions.js";

const PII = {
  name: "Ravi Sharma",
  mobile: "9876543210",
  email: "ravi.private@example.com",
  message: "PAN ABCDE1234F  GSTIN 09DUMMY1234A1Z5  bank a/c 123456789012 IFSC DEMO0001234",
};
const SECRETS = ["Ravi Sharma", "9876543210", "ravi.private@example.com", "ABCDE1234F", "09DUMMY1234A1Z5", "123456789012", "DEMO0001234"];

const clone = (x) => JSON.parse(JSON.stringify(x));

async function captureOneError(extraInitOptions) {
  const raw = [];
  const final = [];
  Sentry.init({
    dsn: "https://public@example.invalid/1",
    transport: () => ({ send: async () => ({}), flush: async () => true }),
    ...extraInitOptions,
    // Recorded BEFORE any scrubbing, so this shows exactly what the SDK itself collected.
    beforeSend(event) {
      raw.push(clone(event));
      const out = extraInitOptions.__scrub ? scrubSentryEvent(event) : event;
      final.push(clone(out));
      return null; // drop: never leaves the process
    },
  });
  const app = express();
  app.use(express.json());
  app.post("/api/contact", () => { throw new Error("boom: unrelated failure"); });
  Sentry.setupExpressErrorHandler(app);
  app.use((err, req, res, next) => res.status(500).json({ success: false }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/contact`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(PII),
    });
    expect(res.status).toBe(500);
    for (let i = 0; i < 40 && raw.length === 0; i++) await new Promise((r) => setTimeout(r, 50));
  } finally {
    await new Promise((r) => server.close(r));
    await Sentry.close(2000);
  }
  return { raw, final };
}

afterEach(async () => { await Sentry.close(2000); });

describe("installed @sentry/node v11 (the version the server runs)", () => {
  it("is the v11 line with the dataCollection.httpBodies option", async () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("../node_modules/@sentry/node/package.json", import.meta.url), "utf8"));
    expect(pkg.version.split(".")[0]).toBe("11");
    const types = fs.readFileSync(new URL("../node_modules/@sentry/core/build/types/types/datacollection.d.ts", import.meta.url), "utf8");
    expect(types).toContain("httpBodies?: HttpBodyCollectionTarget[]");
    expect(types).toMatch(/empty array \(`\[\]`\) disables body collection/);
  });
});

describe("control: with Sentry's DEFAULT data collection the request body IS attached to error events", () => {
  it("shows why the fix is needed", async () => {
    const { raw } = await captureOneError({});
    expect(raw.length).toBe(1);
    const text = JSON.stringify(raw[0]);
    expect(SECRETS.some((s) => text.includes(s))).toBe(true);
  }, 30000);
});

describe("the server's configuration", () => {
  it("disables body collection and database query data", () => {
    expect(sentryDataCollection.httpBodies).toEqual([]);
    expect(sentryDataCollection.databaseQueryData).toBe(false);
  });

  it("with the real options no event carries the body, even before scrubbing", async () => {
    const { raw, final } = await captureOneError({ dataCollection: sentryDataCollection, __scrub: true });
    expect(raw.length).toBe(1);
    expect(raw[0].request?.data).toBeUndefined();
    for (const s of SECRETS) {
      expect(JSON.stringify(raw[0]), `raw event leaked ${s}`).not.toContain(s);
      expect(JSON.stringify(final[0]), `final event leaked ${s}`).not.toContain(s);
    }
    // the event is still useful: it has the exception and the route
    expect(JSON.stringify(raw[0])).toContain("boom: unrelated failure");
    expect(raw[0].request?.url ?? "").toContain("/api/contact");
  }, 30000);

  it("scrubSentryEvent is a second line of defence: it removes a body even if one were attached", () => {
    const ev = { request: { url: "/api/contact", data: JSON.stringify(PII), cookies: { sid: "x" }, headers: { a: "b" } }, message: "m" };
    const out = scrubSentryEvent(ev);
    expect(out.request.data).toBeUndefined();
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
