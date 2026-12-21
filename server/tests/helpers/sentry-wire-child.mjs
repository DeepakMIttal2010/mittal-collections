// Child process used by sentry-body-capture.test.js. It runs ONE Sentry.init with either the default
// configuration or the server's real configuration, sends one failing request through a small Express app,
// and prints the SERIALIZED envelope(s) handed to a fake transport as JSON. Running each capture in its own
// process matches production (one init per process); a second Sentry.init in the same process keeps the
// first init's fetch-breadcrumb behaviour and would make results depend on test order.
import http from "node:http";
import express from "express";
import * as Sentry from "@sentry/node";
import { serializeEnvelope } from "@sentry/core";
import { sentryDataCollection, scrubSentryEvent } from "../../config/sentryOptions.js";

const { mode, url, headers, body } = JSON.parse(process.argv[2]);
const sent = [];
Sentry.init({
  dsn: "https://public@example.invalid/1",
  ...(mode === "server" ? { dataCollection: sentryDataCollection, beforeSend: scrubSentryEvent } : {}),
  transport: () => ({
    send: async (envelope) => { sent.push(serializeEnvelope(envelope)); return {}; },
    flush: async () => true,
  }),
});
const app = express();
app.use(express.json());
app.post("/api/contact", () => { throw new Error("boom: unrelated failure"); });
Sentry.setupExpressErrorHandler(app);
app.use((err, req, res, next) => res.status(500).json({ success: false }));
const server = http.createServer(app);
await new Promise((r) => server.listen(0, r));
const { port } = server.address();
let status = 0;
try {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, { method: "POST", headers, body: JSON.stringify(body) });
  status = res.status;
  for (let i = 0; i < 60 && sent.length === 0; i++) await new Promise((r) => setTimeout(r, 50));
} finally {
  await new Promise((r) => server.close(r));
  await Sentry.close(2000);
}
process.stdout.write(`\n@@RESULT@@${JSON.stringify({ status, sent })}`);
process.exit(0);
