import { test } from "node:test";
import assert from "node:assert/strict";
import { processMeeting } from "../src/processMeeting.ts";

function fixture(t) {
  const saved = {
    transcript: {version:0, recordingRevision:0, transcriptRevision:0, transcript:"", segments:[]},
    minutes: {version:0, minutesRevision:0, minutes:"", minutesLanguage:"English",sourceTranscript:""},
    recap: {version:0, recapRevision:0, recap:{text:"",language:"English",sourceMinutes:""}}
  };
  const calls = [];
  const fail = new Set();
  const options = {
    api:"",meeting:{id:"id",title:"Demo"},file:new File(["audio"],"file.webm"),
    upload:true,revision:0,language:"English",pending:{},signal:new AbortController().signal,
    progress(){},restored(){},refreshDrafts(){},
    uploaded(revision){options.revision=revision; options.upload=false;}
  };
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const key = opts.method+" "+url.split("/").at(-1);
    calls.push(key);
    if(fail.delete(key)) return Response.json({message:"Interrupted"},{status:503});
    if(key==="PUT id") return Response.json({recordingRevision:++saved.transcript.recordingRevision});
    if(key==="POST transcribe") return Response.json({transcript:"Hi  there",segments:[{start:0,end:2,text:"Hi  there"}]});
    if(key==="POST clean") return Response.json({lines:["Hi there."]});
    if(key==="POST generate") return Response.json({minutes:"Demo minutes"});
    if(key==="POST recap") return Response.json({recap:"Demo recap"});
    const part=url.split("/").at(-1), doc=saved[part];
    if(opts.method==="PUT"){
      const data=JSON.parse(opts.body);
      assert.equal(data.version,doc.version);
      assert.equal(data.recordingRevision,1);
      if(part==="recap") doc.recap=data;
      else Object.assign(doc,data);
      doc[part+"Revision"]=1;
      doc.version++;
    }
    return Response.json(doc);
  });
  return {options,fail,saved,calls};
}

test("resume after write failure and reuse saved results after reopening",async t=>{
  const {options,fail,saved,calls}=fixture(t);
  fail.add("PUT minutes");
  await assert.rejects(processMeeting(options),/Interrupted/);
  assert.equal(saved.transcript.segments[0].text,"Hi  there");
  assert.equal(saved.transcript.transcript,"Hi there.");
  await processMeeting(options);
  assert.equal(saved.minutes.markReviewed,false);
  assert.equal(saved.recap.recap.text,"Demo recap");
  await processMeeting({...options,pending:{}});
  assert.deepEqual(calls.filter(k=>k.startsWith("POST")),["POST transcribe","POST clean","POST generate","POST recap"]);
  assert.equal(calls.filter(k=>k==="PUT id").length,1);
});

test("local cleanup fallback and safe retry after recap error",async t=>{
  const {options,fail,saved,calls}=fixture(t);
  fail.add("POST clean");
  fail.add("POST recap");
  await assert.rejects(processMeeting(options),/Interrupted/);
  assert.equal(saved.transcript.transcript,"Hi there");
  assert.equal(saved.transcript.cleanupPending,false);
  calls.length=0;
  await processMeeting({...options,pending:{}});
  assert.deepEqual(calls.filter(k=>!k.startsWith("GET")),["POST recap","PUT recap"]);
});

test("declining replacement preserves edits and skips uploads and AI requests",async t=>{
  const {options,saved,calls}=fixture(t);
  saved.transcript.transcript="My draft";
  globalThis.window={confirm:()=>false};
  t.after(()=>delete globalThis.window);
  assert.equal(await processMeeting(options),false);
  assert.ok(calls.every(k=>k.startsWith("GET")));
});
