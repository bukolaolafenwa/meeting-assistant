const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const { splitTranscript, prepareTranscript } = require("../dist/services/longMeeting");
const { parseSegments, revisionFilter } = require("../dist/services/recording");
const { Meeting } = require("../dist/models/Meeting");

test("legacy documents match only initial revision", () => {
  assert.equal(revisionFilter(0).$or[1].recordingRevision.$exists, false);
  assert.deepEqual(revisionFilter(2), { recordingRevision: 2 });
  for (const value of [null, undefined, -1, 0.5, {}, "2"]) assert.equal(revisionFilter(value), null);
});

test("preserve valid timecodes and reject malformed segments", () => {
  const valid = { start: 1, end: 2.5, text: "Hello" };
  assert.deepEqual(parseSegments([{ ...valid, extra: 1 }]), [valid]);
  for (const bad of [{ start: -1 }, { end: 0 }, { text: 1 }, { start: Infinity }]) {
    assert.equal(parseSegments([{ ...valid, ...bad }]), null);
  }
  assert.equal(parseSegments([valid, { ...valid, start: 0 }]), null);
});

test("split 100k characters without loss or broken emoji", () => {
  const text = "a".repeat(11999) + "🙂" + "b".repeat(87999);
  const parts = splitTranscript(text);
  assert.equal(parts.join(""), text);
  assert.ok(parts.every(p => p.length <= 12000 && p.isWellFormed()));
});

test("short meetings incur no intermediate AI requests", async () => {
  const text = "a".repeat(12000);
  assert.equal(await prepareTranscript(text, assert.fail), text);
});

test("long meeting preserves section order and fails closed for missing notes", async () => {
  const text = "a".repeat(12000) + "b";
  const notes = await prepareTranscript(text, async p => p[0]);
  assert.deepEqual(JSON.parse(notes), [{section:1,notes:"a"}, {section:2,notes:"b"}]);
  await assert.rejects(prepareTranscript(text, async () => ""));
});

test("authenticated multipart upload and review reject stale tabs", async t => {
  const auth = require("../dist/middleware/requireAuth");
  t.mock.method(auth, "requireAuth", (req, res, next) => {
    res.locals.user = { id: "owner" };
    next();
  });
  const app = express();
  app.use(express.json());
  app.use("/audio", require("../dist/routes/audioRoutes").audioRouter);
  app.use("/meetings", require("../dist/routes/meetingRoutes").meetingRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const id = "123456789012345678901234";
  const doc = { recordingRevision: 1, transcriptRevision: 1, transcript: "hello", minutesReviewedVersion: "old" };
  t.mock.method(Meeting, "findOne", query=>({ select:()=>query.owner==="owner" && query._id===id ? doc : null }));
  t.mock.method(Meeting, "exists", async () => true);
  t.mock.method(Meeting, "findOneAndUpdate", (query, update, options) => ({
    select() {
      if (query.owner !== "owner" || query._id !== id) return null;
      for (const key of ["recordingRevision","transcriptRevision","transcript"]) {
        if (key in query && query[key] !== doc[key]) return null;
      }
      const previous = { ...doc };
      for (const [key, amount] of Object.entries(update.$inc ?? {})) {
        const value = doc[key] ?? 0;
        if (key in query && !(query[key]?.$in?.includes(value) ?? (query[key] === value))) return null;
        doc[key] = value + amount;
      }
      Object.assign(doc, update.$set);
      return options?.new ? doc : previous;
    },
  }));
  const body = new FormData();
  body.append("audio", new Blob(["test"], {type:"audio/webm"}), "audio.webm");
  const upload = await fetch(url + "/audio/" + id, {
    method:"PUT", headers:{"X-Recording-Revision":"1"}, body,
  });
  t.after(() => {
    if (doc.audio) require("node:fs").rmSync("uploads/" + doc.audio.filename, {force:true});
  });
  assert.equal(upload.status, 200, await upload.text());
  assert.equal(doc.minutesReviewedVersion, "");
  assert.equal(doc.recordingRevision, 2);
  async function save(path, data) {
    const response = await fetch(url + "/meetings/" + id + "/" + path, {
      method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data),
    });
    return response.status;
  }
  const minutes = { minutes:"Final", sourceTranscript:"hello", minutesLanguage:"English", markReviewed:true, recordingRevision:2 };
  assert.equal(await save("transcript",{recordingRevision:1, transcript:"old"}),409);
  assert.equal(await save("minutes", minutes),409);
  assert.equal(await save("transcript",{recordingRevision:2, transcript:"hello"}),200);
  assert.equal(await save("minutes", {...minutes,sourceTranscript:"old"}),409);
  assert.equal(await save("minutes",minutes),200);
  assert.equal(doc.recordingRevision, 2);
  assert.equal(doc.transcriptVersion, 1);
  const edit = {recordingRevision:2, version:1, transcript:"Edited"};
  assert.equal(await save("transcript",edit),200);
  assert.equal(await save("transcript",{...edit,transcript:"Stale"}),409);
  assert.equal(doc.transcript,"Edited");
  assert.equal(await save("minutes",{...minutes, automatic:true, markReviewed:false}),409);
  assert.equal(await save("transcript",{...edit,version:-1}),400);
});
