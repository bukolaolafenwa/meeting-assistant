const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");

test("saved recap only, device fallback, MP3 and quota cooldown", async t => {
  t.mock.method(require("../dist/services/budget"),"checkBudget",async()=>undefined);
  const auth = require("../dist/middleware/requireAuth");
  const { Meeting } = require("../dist/models/Meeting");
  t.mock.method(auth, "requireAuth", (_req, res, next) => {
    res.locals.user = { id: "test-user" };
    next();
  });
  const lookup = t.mock.method(Meeting, "findOne", query => ({
    select: () => ({ lean: async () => query._id.startsWith("a")
      ? { recapText: "Hello", recapLanguage: "English" } : null }),
  }));
  const app = express();
  app.use(express.json());
  app.use("/api/speech", require("../dist/routes/speechRoutes").speechRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const request = global.fetch;
  const post = (text = "Hello", char = "a") => request(
    "http://127.0.0.1:" + server.address().port + "/api/speech/" + char.repeat(24) + "/recap",
    {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({text, language:"English"})});
  let count = 0;
  t.mock.method(global, "fetch", async () => ++count === 1
    ? new Response("mock audio", {headers:{"Content-Type":"audio/mpeg"}})
    : new Response('{"detail":{"status":"quota_exceeded"}}',{status:401}));
  process.env.ELEVENLABS_API_KEY = "fake";
  process.env.ELEVENLABS_VOICE_ID = "fake";
  assert.equal((await post("Hello","b")).status,404);
  assert.equal(lookup.mock.calls[0].arguments[0].owner,"test-user");
  assert.equal((await post("Unsaved")).status,409);
  assert.equal(count,0);
  const ok = await post();
  assert.equal(ok.status,200);
  assert.equal(await ok.text(),"mock audio");
  assert.equal((await post()).status,503);
  assert.equal((await post()).status,503);
  assert.equal(count,2);
});
