const test = require("node:test");
const assert = require("node:assert/strict");
const { readLines } = require("../dist/services/cleanup");
const { parseSegments } = require("../dist/services/recording");

test("cleanup preserves one response per original passage", () => {
  assert.deepEqual(readLines('{"p1":"Second.","p0":"First."}', 2), ["First.","Second."]);
  for (const response of ['{}','{"p0":"a"}','{"p0":"a","p1":""}','bad JSON']) {
    assert.throws(() => readLines(response, 2));
  }
});

test("bookmarks and cleaned text survive validation without changing timing", () => {
  const row = { start: 1.25, end: 3.8, text: "um hi", cleaned: "Hi.", bookmarked: true };
  assert.deepEqual(parseSegments([row]), [row]);
  assert.equal(parseSegments([{...row, cleaned: 123}]), null);
  assert.equal(parseSegments([{...row, cleaned: "x".repeat(100001)}]), null);
});

const { cleanPassages, cleanupFailure } = require("../dist/services/cleanup");
test("strict cleanup maps each ID back to its timestamp position", async t => {
  let body;
  t.mock.method(global, "fetch", async (_url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ choices: [{ finish_reason: "stop",
      message: { content: JSON.stringify({ p1: "Two.", p0: "One." }) } }] });
  });
  const lines = await cleanPassages(["one", "two"], "mock", new AbortController().signal);
  assert.deepEqual(lines, ["One.", "Two."]);
  assert.equal(body.response_format.json_schema.strict, true);
  assert.deepEqual(body.response_format.json_schema.schema.required, ["p0", "p1"]);
});

test("quota and key errors are classified without leaking provider details", async t => {
  let status = 429;
  t.mock.method(global, "fetch", async () =>
    Response.json({ error: { message: "secret-provider-data" } }, { status }));
  for (const [value, code] of [[429, "GROQ_LIMIT"], [401, "GROQ_KEY"], [400, "GROQ_REQUEST"]]) {
    status = value;
    await assert.rejects(cleanPassages(["one"], "mock", new AbortController().signal), err => {
      const result = cleanupFailure(err);
      assert.equal(result.code, code);
      assert.ok(!JSON.stringify(result).includes("secret-provider-data"));
      return true;
    });
  }
});
