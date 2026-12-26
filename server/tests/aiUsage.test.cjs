const test=require("node:test");
const assert=require("node:assert/strict");
const {metrics,periodStart,groqFetch,Usage,speechFetch,summary}=require("../dist/services/aiUsage");

test("Lagos usage periods include today and cross year boundaries",()=>{
  const now=new Date("2026-12-31T23:00:01Z");
  assert.equal(periodStart(1,now).toISOString(),"2026-12-31T23:00:00.000Z");
  assert.equal(periodStart(7,now).toISOString(),"2026-12-25T23:00:00.000Z");
});

test("only valid reported measurements count, unknown is distinct from zero",()=>{
  assert.deepEqual(metrics("Minutes",{usage:{total_tokens:0}}),{tokens:0});
  assert.deepEqual(metrics("Meeting Q&A",{usage:{total_tokens:-1}}),{});
  assert.deepEqual(metrics("Recap",{}),{});
  assert.deepEqual(metrics("Transcription",{duration:3.2,text:"private"}),{seconds:3.2});
});

test("usage is private, counts retries and preserves provider bodies",{skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  const dbName="usage_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName});
  t.after(async()=>{
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const client=groqFetch("a","Minutes");
  let calls=0;
  t.mock.method(global,"fetch",async()=>{
    calls++;
    if(calls===1) return new Response("private",{status:429});
    if(calls===3) throw Error("network");
    return Response.json({usage:{total_tokens:31},text:"private"});
  });
  assert.equal((await client("https://api.groq.com/openai/v1/chat/completions")).status,429);
  assert.equal((await (await client("https://api.groq.com/openai/v1/chat/completions")).json()).text,"private");
  await assert.rejects(client("https://api.groq.com/openai/v1/chat/completions"),/network/);
  await speechFetch("a","minutes",42,"mock",{});
  await client("https://api.groq.com/openai/v1/chat/completions");
  await Usage.create({at:new Date(),owner:"b",feature:"Other user"});
  await Usage.create({at:new Date(0),owner:"a",feature:"Expired"});
  const data=await summary("a",7);
  assert.equal(data.recent.length,5);
  assert.equal(data.groups.find(x=>x._id.provider==="Groq").tokens,62);
  assert.equal(data.groups.find(x=>x._id.provider==="Groq").failed,2);
  assert.equal(data.groups.find(x=>x._id.provider==="ElevenLabs").characters,42);
  assert.doesNotMatch(JSON.stringify(data),/private|Other user|Expired|owner/);
});

test("one SDK transcription counts one Groq attempt and skips the local upload check",async t=>{
  const {OpenAI,toFile}=require("openai");
  const mongoose=require("mongoose");
  t.mock.method(require("../dist/services/budget"),"checkBudget",async()=>undefined);
  const entries=[];
  Object.defineProperty(mongoose.connection,"readyState",{value:1,configurable:true});
  t.after(()=>delete mongoose.connection.readyState);
  t.mock.method(Usage,"create",async row=>entries.push(row));
  const original=global.fetch;
  let uploads=0;
  t.mock.method(global,"fetch",async(url,init)=>{
    if(String(url).startsWith("data:")) return original(url,init);
    assert.equal(String(url),"https://api.groq.com/openai/v1/audio/transcriptions");
    uploads++;
    return Response.json({text:"Test",duration:7.86});
  });
  const client=new OpenAI({apiKey:"mock",baseURL:"https://api.groq.com/openai/v1",
    timeout:3000,maxRetries:0,fetch:groqFetch("test","Transcription")});
  const file=await toFile(Buffer.from("sample"),"test.webm",{type:"audio/webm"});
  await client.audio.transcriptions.create({file,model:"whisper-large-v3",response_format:"verbose_json"});
  assert.equal(uploads,1);
  assert.deepEqual(entries.map(row=>[row.status,row.seconds]),[[200,7.86]]);
});
