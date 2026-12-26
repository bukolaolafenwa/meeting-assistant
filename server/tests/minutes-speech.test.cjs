const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");

test("minutes require saved, current text and enforce the limit before spending credits", async t => {
  t.mock.method(require("../dist/services/budget"),"checkBudget",async()=>undefined);
  const auth = require("../dist/middleware/requireAuth");
  const { Meeting } = require("../dist/models/Meeting");
  t.mock.method(auth, "requireAuth", (_req, res, next) => {
    res.locals.user = { id: "test-user" };
    next();
  });
  const minutes = "a".repeat(2000);
  const saved = { minutes, minutesLanguage: "English", transcript: "new", minutesSourceTranscript: "old" };
  const lookup = t.mock.method(Meeting, "findOne", () => ({
    select: () => ({ lean: async () => saved }),
  }));
  const app = express();
  app.use(express.json());
  app.use("/api/speech", require("../dist/routes/speechRoutes").speechRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const request = global.fetch;
  const post = (text, kind = "minutes") => request(
    "http://127.0.0.1:" + server.address().port + "/api/speech/" + "a".repeat(24) + "/" + kind,
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: "English" }) });
  process.env.ELEVENLABS_API_KEY = "fake";
  process.env.ELEVENLABS_VOICE_ID = "fake";
  const upstream = t.mock.method(global, "fetch", async () =>
    new Response("mock MP3", { headers: { "Content-Type": "audio/mpeg" } }));
  assert.equal((await post(minutes + "!")).status, 400);
  assert.equal((await post("a".repeat(1001), "recap")).status, 400);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal((await post(minutes)).status, 409);
  saved.minutesSourceTranscript = "new";
  assert.equal((await post("unsaved")).status, 409);
  assert.equal(upstream.mock.callCount(), 0);
  const ok = await post(minutes);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "mock MP3");
  assert.equal(lookup.mock.calls.at(-1).arguments[0].owner, "test-user");
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(JSON.parse(upstream.mock.calls[0].arguments[1].body).text, minutes);
});
