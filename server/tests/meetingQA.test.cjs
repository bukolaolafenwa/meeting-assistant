const test=require("node:test");
const assert=require("node:assert/strict");
const {retrieve,validateClaims}=require("../dist/services/meetingQA");
const {reserveQuestion}=require("../dist/routes/questionRoutes");
const m={_id:"a",title:"Facilities",date:"2026-12-22",transcript:"The generator needs repairs.",
  segments:[{start:24,text:"The generator needs repairs."}],
  actions:[{task:"Arrange generator repairs",owner:"Bukola",status:"Open"},{task:"Old generator",owner:"Ben",status:"Done"}]};
test("matching timestamps and tracked owners are preserved without unrelated sources",()=>{
  const {sources}=retrieve([m],"Who was assigned the generator repairs?");
  assert.equal(sources[0].label,"Tracked task");
  assert.match(sources[0].text,/Bukola/);
  assert.ok(sources.some(s=>s.seconds===24));
  assert.equal(retrieve([m],"What did we discuss about elephants?").sources.length,0);
  assert.equal(retrieve([m],"Which action items are outstanding?").sources.length,1);
});
test("ignore old recording revisions, mismatched minutes and obsolete recaps",()=>{
  const doc={...m,actions:[],minutes:"Generator minutes",minutesSourceTranscript:m.transcript,
    recapText:"Generator recap",recapSourceMinutes:"Generator minutes"};
  assert.ok(retrieve([doc],"generator").sources.some(s=>s.label==="Recap"));
  assert.equal(retrieve([{...doc,recordingRevision:1}],"generator").sources.length,0);
  const edited=retrieve([{...doc,minutesSourceTranscript:"other"}],"generator");
  assert.equal(edited.excluded,true);
  assert.ok(edited.sources.every(s=>s.label.includes("transcript")));
  assert.ok(!retrieve([{...doc,recapSourceMinutes:"old"}],"generator").sources.some(s=>s.label==="Recap"));
});
test("long meetings share bounded context across selected meetings",()=>{
  const many=Array.from({length:5},(_,i)=>({...m,_id:String(i),transcript:"generator ".repeat(10000)}));
  const r=retrieve(many,"generator");
  assert.equal(new Set(r.sources.map(x=>x.meetingId)).size,5);
  assert.ok(r.sources.length<=12 && JSON.stringify(r.sources).length<8600);
  assert.ok(r.partial);
});
test("reject fake, missing and out-of-range citations",()=>{
  const sources=[{text:"Bukola will call."}];
  const claim={source:1,answer:"Bukola",quote:"Bukola will call."};
  const read=c=>validateClaims(JSON.stringify({claims:[c]}),sources);
  assert.deepEqual(read(claim),[claim]);
  for(const patch of [{source:0},{source:2},{quote:"David"},{quote:" "},{answer:""}])
    assert.throws(()=>read({...claim,...patch}));
  assert.deepEqual(validateClaims('{"claims":[]}',sources),[]);
});
test("rolling limit is independent for each account",()=>{
  for(let i=0;i<10;i++) assert.equal(reserveQuestion("a",i),true);
  assert.equal(reserveQuestion("a",11),false);
  assert.equal(reserveQuestion("b",11),true);
  assert.equal(reserveQuestion("a",3600000),true);
});

test("owner scope, local search, mock Groq answers and quota fallback",
  {skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  const dbName="qa_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName,serverSelectionTimeoutMS:5000});
  const previous=process.env.GROQ_API_KEY;
  t.after(async()=>{
    if(previous===undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY=previous;
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const {Meeting}=require("../dist/models/Meeting");
  const {User}=require("../dist/models/User");
  const {Session}=require("../dist/models/Session");
  const {SESSION_COOKIE,hashSessionToken}=require("../dist/config/session");
  const owner=new mongoose.Types.ObjectId(),token="e".repeat(64);
  await User.collection.insertOne({_id:owner,name:"Test",email:"qa@example.org"});
  await Session.create({userId:owner,tokenHash:hashSessionToken(token),expiresAt:new Date(Date.now()+60000)});
  const doc=await Meeting.create({owner,title:"Test",date:m.date,transcript:m.transcript,segments:m.segments});
  const other=await Meeting.create({owner:new mongoose.Types.ObjectId(),title:"Other",date:m.date,transcript:"Secret"});
  const express=require("express"),app=express();
  app.use(require("cookie-parser")(),express.json(),require("../dist/routes/questionRoutes").questionRouter);
  app.use("/usage",require("../dist/routes/usageRoutes").usageRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const localFetch=global.fetch;
  const post=async(body={},signedIn=true)=>{
    const response=await localFetch("http://127.0.0.1:"+server.address().port,{
      method:"POST",headers:{"Content-Type":"application/json",cookie:signedIn?SESSION_COOKIE+"="+token:""},
      body:JSON.stringify({ids:[doc.id],question:"generator",mode:"ai",...body})});
    return {code:response.status,...await response.json()};
  };
  let calls=0;
  process.env.GROQ_API_KEY="mock-test-key";
  t.mock.method(global,"fetch",async(url,options)=>{
    calls++;
    assert.ok(String(url).startsWith("https://api.groq.com/"));
    const payload=JSON.parse(options.body);
    const sent=payload.messages[1].content;
    assert.ok(!sent.includes("Secret")&&!sent.includes(doc.id));
    if(calls===3) return Response.json({error:{message:"provider secret"}},{status:429});
    const claims=[{answer:"Repairs needed.",source:1,quote:calls===1?m.transcript:"fake quote"}];
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({claims})}}]});
  });
  assert.equal((await post({},false)).code,401);
  assert.equal((await post({ids:[doc.id,other.id]})).code,404);
  assert.equal((await post({ids:[]})).code,400);
  assert.equal((await post({question:"x".repeat(501)})).code,400);
  assert.equal((await post({question:"elephants"})).sources.length,0);
  assert.equal((await post({mode:"local"})).sources[0].seconds,24);
  await Meeting.updateOne({_id:doc.id},{$set:{actions:["Open","In progress","In progress","Done"].map((status,i)=>({id:String(i),task:"Follow up "+i,status}))}});
  const list=await post({question:"Which action items are outstanding?"});
  assert.equal(list.mode,"tasks");
  assert.equal(list.claims.length,3);
  assert.equal(calls,0);
  const usageUrl="http://127.0.0.1:"+server.address().port+"/usage";
  const opts={headers:{cookie:SESSION_COOKIE+"="+token}};
  assert.equal((await localFetch(usageUrl)).status,401);
  assert.equal((await localFetch(usageUrl+"?days=0",opts)).status,400);
  const before=await (await localFetch(usageUrl,opts)).json();
  assert.equal(before.recent.length,3);
  assert.ok(before.recent.every(row=>row.provider==="Local"));
  assert.ok(before.recent.some(row=>row.feature==="Task lookup"));
  assert.equal((await post()).claims[0].quote,m.transcript);
  assert.equal((await post()).mode,"local");
  const failed=await post();
  assert.equal(failed.mode,"local");
  assert.ok(!JSON.stringify(failed).includes("provider secret"));
  assert.equal((await post()).mode,"local");
  assert.equal(calls,3);
  const after=await (await localFetch(usageUrl,opts)).json();
  assert.equal(after.recent.filter(row=>row.provider==="Groq").length,3);
});

test("agenda and conversational questions find sources, unrelated topics do not",()=>{
  const doc={...m,agenda:"Review the generator budget"};
  assert.ok(retrieve([doc],"What was on the agenda?").sources.some(s=>s.label==="Agenda"));
  assert.ok(retrieve([doc],"What did we decide?").sources.length);
  assert.ok(retrieve([doc],"What did we discuss?").sources.length);
  assert.equal(retrieve([doc],"What decisions were made about elephants?").sources.length,0);
});

test("outstanding lists include all open and in-progress tasks, even beyond the AI excerpt limit",()=>{
  const {outstandingList}=require("../dist/services/meetingQA");
  const tasks=Array.from({length:15},(_,i)=>({task:"Follow up",owner:"Ada",status:i?"In progress":"Open"}));
  const result=outstandingList([m,{...m,_id:"b",actions:tasks}],"Which action items are outstanding?");
  assert.equal(result.claims.length,16);
  assert.match(result.message,/2 open · 14 in progress/);
  assert.equal(result.sources[15].meetingId,"b");
  assert.equal(result.claims[15].source,16);
  assert.equal(outstandingList([m],"Which tasks are outstanding for David?"),null);
  assert.equal(outstandingList([{...m,actions:[]}],"Show pending tasks").claims.length,0);
});
