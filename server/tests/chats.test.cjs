const test=require("node:test");
const assert=require("node:assert/strict");
const {context,retrievalQuery,Conversation,acquire}=require("../dist/services/chats");
const {retrieve}=require("../dist/services/meetingQA");

test("history is bounded and helps pronoun follow-ups find current evidence",()=>{
  const turns=Array.from({length:4},(_,i)=>({question:i===0?"private":"Generator backup",
    answer:{claims:[{answer:"x".repeat(900)}],sources:[]}}));
  const recent=context(turns);
  assert.equal(recent.length,3);
  assert.equal(recent[0].summary.length,400);
  assert.ok(!JSON.stringify(recent).includes("private"));
  const question=retrievalQuery("Who will handle it?",recent);
  const evidence=retrieve([{_id:"a",title:"Test",date:"2026-12-01",transcript:"Generator backup assigned to Ada"}],question);
  assert.equal(evidence.sources[0].text,"Generator backup assigned to Ada");
  assert.equal(retrievalQuery("Explainable computing",recent),"Explainable computing");
});

test("a saved turn requires matching owner, meeting set, version and lock",async t=>{
  let filter;
  t.mock.method(Conversation,"findOneAndUpdate",(q,update)=>{
    filter=q;
    return {lean:async()=>({turns:[],bytes:0,lock:update.$set.lock})};
  });
  const lease=await acquire("owner",["a"],"id",2);
  assert.equal(filter.owner,"owner");
  assert.deepEqual(filter.ids,["a"]);
  assert.equal(filter.version,2);
  assert.ok(filter.$or);
  t.mock.method(Conversation,"updateOne",async(q)=>{
    assert.equal(q.owner,"owner");
    assert.equal(q.version,2);
    assert.ok(q.lock);
    return {matchedCount:0};
  });
  assert.equal(await lease.append({},1),false);
});

test("saved Q&A uses server history, protects accounts, rejects stale tabs and supports deletion",async t=>{
  const fixture=require("./chatFixture.cjs");
  const service=await fixture(t);
  const {request,id,provider}=service;
  const post=(body)=>request("",{ids:[id],mode:"ai",saveChat:true,...body});
  assert.equal((await request("/chats",undefined,"")).code,401);
  const first=await post({question:"generator backup",mode:"local"});
  assert.equal(first.version,1);
  const path="/chats/"+first.chatId;
  assert.equal((await request(path,undefined,"other")).code,404);
  assert.equal((await request("/chats",undefined,"other")).chats.length,0);
  const next={chatId:first.chatId,version:1,question:"Who handles it?",history:["forged"]};
  assert.equal((await post({...next,ids:["b".repeat(24)]})).code,409);
  const both=await Promise.all([post(next),post(next)]);
  assert.deepEqual(both.map(r=>r.code).sort(),[200,409]);
  assert.equal((await post(next)).code,409);
  assert.equal(provider.length,1);
  assert.equal(provider[0].history[0].question,"generator backup");
  assert.ok(!JSON.stringify(provider[0]).includes("forged"));
  const saved=await request(path);
  assert.equal(saved.turns.length,2);
  assert.equal(saved.turns[1].answer.claims[0].answer,"Bukola");
  assert.equal((await request("/chats")).chats[0].turns,undefined);
  assert.equal((await request(path,{version:2},"other","DELETE")).code,409);
  assert.equal((await request(path,{version:1},"owner","DELETE")).code,409);
  assert.equal((await request(path,{version:2},"owner","DELETE")).deleted,true);
  assert.equal((await request(path)).code,404);
  await post({question:"generator",saveChat:false,mode:"local"});
  assert.equal((await request("/chats")).chats.length,0);
  assert.equal(provider.length,1);
});

test("MongoDB preserves citations and returns only three turns for follow-ups",{skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  const dbName="chats_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName});
  t.after(async()=>{
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const {firstChat}=require("../dist/services/chats");
  const turn={question:"Test",at:new Date(),answer:{mode:"local",message:"Test",partial:false,excluded:false,
    claims:[],sources:[{meetingId:"m",title:"Demo",date:"2026-12-01",text:"Example",label:"Transcript",seconds:24}]}};
  const id=await firstChat("owner",["m"],turn,400);
  for(let version=1;version<=4;version++){
    const lease=await acquire("owner",["m"],id,version);
    assert.equal(lease.history.length,Math.min(3,version));
    assert.equal(lease.history[0].answer.sources[0].seconds,24);
    assert.equal(await acquire("owner",["m"],id,version),null);
    assert.ok(await lease.append(turn,400));
  }
  assert.equal((await Conversation.findById(id)).turns.length,5);
  assert.equal(await acquire("another",["m"],id,5),null);
});

test("chat list excludes conversations linked to Trash until recovery",async t=>{
  const {request,id,hidden}=await require("./chatFixture.cjs")(t)
  await request("",{ids:[id],mode:"local",saveChat:true,question:"generator backup"})
  const list=async()=> (await request("/chats?meeting="+id)).chats.length
  assert.equal(await list(),1)
  hidden.push({_id:id})
  assert.equal(await list(),0)
  hidden.pop()
  assert.equal(await list(),1)
})
