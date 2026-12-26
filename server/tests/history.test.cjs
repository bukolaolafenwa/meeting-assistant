const test = require("node:test");
const assert = require("node:assert/strict");
const {publicInfo, localPath, mode} = require("../dist/services/audioStore");
const {Meeting}=require("../dist/models/Meeting");
const mongoose=require("mongoose");

test("legacy files stay local, public metadata excludes internal paths and database keys",()=>{
  const audio={filename:"secret",originalName:"sample.webm",mimeType:"audio/webm",size:23};
  assert.equal(publicInfo(audio).storage,"local");
  const info=publicInfo({...audio,gridId:"secret"});
  assert.equal(info.storage,"gridfs");
  assert.ok(!JSON.stringify(info).includes("secret"));
  assert.throws(()=>localPath("../private"));
});
test("unknown storage settings do not silently switch to disk",()=>{
  const previous=process.env.AUDIO_STORAGE;
  try {
    process.env.AUDIO_STORAGE="wrong";
    assert.throws(()=>mode());
    delete process.env.AUDIO_STORAGE;
    assert.equal(mode(),"local");
  } finally {
    if(previous!==undefined) process.env.AUDIO_STORAGE=previous;
  }
});

// Opt in with a disposable local mongod. Never connect to the application's database.
test("owner access, two storage modes, stale uploads, verification and history migration",
  {skip: !process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port>0 && port<65536);
  const dbName="history_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName,serverSelectionTimeoutMS:3000});
  const owner=new mongoose.Types.ObjectId();
  const doc=await Meeting.create({title:"Test",date:"2026-12-22",owner});
  const auth=require("../dist/middleware/requireAuth");
  t.mock.method(auth,"requireAuth",(req,res,next)=>{
    res.locals.user={id:req.get("other")?new mongoose.Types.ObjectId():owner}; next();
  });
  const app=require("express")();
  app.use(require("../dist/routes/audioRoutes").audioRouter);
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port+"/"+doc.id;
  let local;
  t.after(async()=>{
    server.close();
    if(local) require("node:fs").rmSync(local,{force:true});
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  async function put(rev,data) {
    const body=new FormData();
    body.append("audio",new Blob([data],{type:"audio/webm"}),"test.webm");
    return fetch(base,{body,method:"PUT",headers:{"X-Recording-Revision":String(rev)}});
  }
  process.env.AUDIO_STORAGE="local";
  const first=Buffer.alloc(560000,42);
  assert.equal((await put(0,first)).status,200);
  local=localPath((await Meeting.findById(doc.id)).audio.filename);
  process.env.AUDIO_STORAGE="gridfs";
  const second=Buffer.alloc(700001,57);
  assert.equal((await put(1,second)).status,200);
  assert.equal((await put(1,second)).status,409);
  const list=async()=> (await (await fetch(base+"/history")).json()).entries;
  assert.deepEqual((await list()).map(e=>e.storage),["gridfs","local"]);
  const read=async path=>Buffer.from(await (await fetch(base+path)).arrayBuffer());
  assert.deepEqual(await read("/history/1"),first);
  assert.deepEqual(await read("/file?revision=2"),second);
  assert.equal((await fetch(base+"/history/1",{headers:{other:"true"}})).status,404);
  assert.equal((await fetch(base+"/history/1/copy",{method:"POST"})).status,204);
  assert.ok(require("node:fs").existsSync(local));
  assert.deepEqual((await list()).map(e=>e.storage),["gridfs","gridfs"]);
  assert.deepEqual(await read("/history/1"),first);
  assert.equal((await put(2,first)).status,200);
  assert.deepEqual(await read("/history/2"),second);
  const range=await fetch(base+"/history/2",{headers:{Range:"bytes=260000-280000"}});
  assert.equal(range.status,206);
  assert.equal(range.headers.get("content-range"),"bytes 260000-280000/700001");
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),second.subarray(260000,280001));
});
