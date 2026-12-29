// Child process of sentry-privacy.test.js. It starts Sentry once, as production does, makes a small Express app
// fail in different ways and prints what Sentry sent over HTTP. "Sentry" here is a server on this machine.
//   server:  the real instrument.js
//   default: Sentry with no privacy options (shows that the test would notice a leak)
import http from "node:http";
import { gunzipSync } from "node:zlib";

const { mode, path, headers, body } = JSON.parse(process.argv[2]);
const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () => resolve([server, server.address().port]));
  });

const sent = [];
const [, sinkPort] = await listen((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    sent.push((req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString("utf8"));
    res.end("{}");
  });
});
const [, partnerPort] = await listen((req, res) => res.end("ok"));

process.env.SENTRY_DSN = `http://public@127.0.0.1:${sinkPort}/1`;
const Sentry = await import("@sentry/node");
if (mode === "server") await import("../../instrument.js");
else Sentry.init({ dsn: process.env.SENTRY_DSN });

const { default: express } = await import("express");
const { default: mongoose } = await import("mongoose");
const { MongoServerError } = mongoose.mongo;
const Person = mongoose.model("P", new mongoose.Schema({ name: { type: String, maxlength: 3 }, age: Number }));

const failures = {
  plain: () => { throw new Error("boom: unrelated failure"); },
  text: (b) => { throw new Error(`Could not send to ${b.email} (${b.mobile}), ${b.message}`); },
  validation: (b) => { throw new Person({ name: b.name, age: b.name }).validateSync(); },
  cast: (b) => { new mongoose.Query().cast(Person, { age: b.name }); },
  duplicate: (b) => {
    throw new MongoServerError({
      message: `E11000 duplicate key error collection: test.users index: name_1 dup key: { name: "${b.name}" }`,
      code: 11000, keyPattern: { name: 1 }, keyValue: { name: b.name },
    });
  },
  cause: (b) => {
    throw new Error("Could not save", { cause: new Person({ name: b.name }).validateSync() });
  },
  json: (b) => { JSON.parse(b.name); },
  object: (b) => { throw { who: b.name, contact: b.email }; },
};

const app = express();
app.use(express.json());
app.post("/api/fail/:kind", async (req, res) => {
  console.error(`Reminder failed for ${req.body.email}:`, { name: req.body.name });
  await fetch(`http://127.0.0.1:${partnerPort}/lookup/${encodeURIComponent(req.body.name)}?m=${req.body.mobile}`);
  failures[req.params.kind](req.body);
});
Sentry.setupExpressErrorHandler(app);
app.use((err, req, res, next) => res.status(500).json({ success: false }));
const [, port] = await listen(app);

const statuses = {};
for (const kind of Object.keys(failures)) {
  const res = await fetch(`http://127.0.0.1:${port}/api/fail/${kind}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  statuses[kind] = res.status;
}
await Sentry.flush(5000);
process.stdout.write(`\n@@RESULT@@${JSON.stringify({ statuses, sent })}`, () => process.exit(0));
