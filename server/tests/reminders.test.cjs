const test=require("node:test");
const assert=require("node:assert/strict");
const {localDate,stage,emptyState,reconcile,inbox,parseCommand}=require("../dist/services/reminders");
const today="2026-12-26";
const task={meetingId:"m1",title:"Review",id:"a",task:"Send report",status:"Open",owner:"Bukola",due:"2026-12-27"};
const sync={action:"sync"};
const next=(state,rows=[task],command=sync,day=today)=>reconcile(state,rows,day,command);

test("calendar stages use local dates and a seven-day window",()=>{
  const now=new Date("2026-12-25T23:30:00Z");
  assert.equal(localDate("Africa/Lagos",now),today);
  assert.equal(localDate("America/Los_Angeles",now),"2026-12-25");
  assert.equal(localDate("invalid zone"),null);
  for (const [due,kind] of [["2026-12-25","overdue"],[today,"today"],[task.due,"tomorrow"],
    ["2026-12-28","upcoming"],["2027-01-02","upcoming"],["2027-01-03",undefined],["",undefined],["2026-02-30",undefined]])
    assert.equal(stage(due,today),kind);
});
test("no duplicate alerts, dismiss once per stage and archive completed tasks",()=>{
  const first=next(emptyState());
  assert.deepEqual(next(first),first);
  const dismissed=next(first,[task],{action:"dismiss",key:first.current[0].key});
  assert.equal(inbox(next(dismissed)).active.length,0);
  const due=next(dismissed,[task],sync,task.due);
  assert.equal(inbox(due).unread,1);
  assert.equal(due.history.length,1);
  const late=next(due,[task],sync,"2026-12-28");
  assert.equal(late.current[0].kind,"overdue");
  assert.deepEqual(next(late,[task],sync,"2027-01-01"),late);
  const done=next(late,[{...task,status:"Done"}]);
  assert.equal(inbox(done).unread,0);
  assert.equal(done.history.length,3);
  assert.equal(inbox(next(done)).unread,1);
});
test("read state, category preferences and changed deadlines are independent",()=>{
  const rows=[task,{...task,meetingId:"m2",due:today}];
  let state=next(emptyState(),rows);
  state=next(state,rows,{action:"read",key:state.current[0].key});
  assert.equal(inbox(state).unread,1);
  state=next(state,rows,{action:"preference",kind:"tomorrow",enabled:false});
  assert.equal(inbox(state).unread,0);
  state=next(state,rows,{action:"preference",kind:"tomorrow",enabled:true});
  assert.equal(inbox(state).unread,1);
  state=next(state,rows,{action:"readAll"});
  assert.equal(inbox(state).unread,0);
  state=next(state,[{...task,due:"2026-12-29"}]);
  assert.equal(inbox(state).unread,1);
  assert.equal(state.history.length,2);
  assert.equal(next(state,[]).current.length,0);
});
test("bounded history and valid commands only",()=>{
  const rows=Array.from({length:105},(_,i)=>({...task,id:String(i)}));
  assert.equal(next(next(emptyState(),rows),[]).history.length,100);
  assert.equal(parseCommand({action:"preference",kind:"today",enabled:"no"}),null);
  assert.equal(parseCommand({action:"read",key:123}),null);
});
test("notification endpoint requires authentication",async t=>{
  const app=require("express")();
  app.use(require("../dist/routes/notificationRoutes").notificationRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  assert.equal((await fetch("http://127.0.0.1:"+server.address().port,{method:"POST"})).status,401);
});
test("account isolation, concurrent sync, stale changes, preferences and completion persist",
  {skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port>0 && port<65536);
  const dbName="reminder_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName,serverSelectionTimeoutMS:3000});
  t.after(async()=>{
    if (mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const {Meeting}=require("../dist/models/Meeting");
  const owner=new mongoose.Types.ObjectId();
  const other=new mongoose.Types.ObjectId();
  const zone="Africa/Lagos";
  const due=localDate(zone);
  const meeting=await Meeting.create({owner,title:"Test",date:due,actions:[{...task,due}]});
  const {Session}=require("../dist/models/Session");
  const {User}=require("../dist/models/User");
  const {hashSessionToken,SESSION_COOKIE}=require("../dist/config/session");
  for(const [id,token] of [[owner,"a".repeat(64)],[other,"b".repeat(64)]]) {
    await User.collection.insertOne({_id:id,name:"Test",email:id+"@example.org"});
    await Session.create({userId:id,tokenHash:hashSessionToken(token),expiresAt:new Date(Date.now()+60000)});
  }
  const express=require("express");
  const app=express();
  app.use(require("cookie-parser")(),express.json(),require("../dist/routes/notificationRoutes").notificationRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const post=async(body=sync,headers={})=>{
    const response=await fetch("http://127.0.0.1:"+server.address().port,{
      method:"POST",headers:{"Content-Type":"application/json",cookie:SESSION_COOKIE+"="+(headers.other?"b":"a").repeat(64)},body:JSON.stringify({zone,...body})});
    return {code:response.status,...await response.json()};
  };
  const [first,again]=await Promise.all([post(),post()]);
  assert.equal(first.code,200);
  assert.deepEqual(again,first);
  assert.equal(first.unread,1);
  assert.equal((await post(sync,{other:"1"})).active.length,0);
  const read=await post({action:"readAll",revision:first.revision});
  assert.equal(read.unread,0);
  assert.deepEqual(await post(),read);
  assert.equal((await post({action:"readAll",revision:first.revision})).code,409);
  const muted=await post({action:"preference",kind:"today",enabled:false,revision:read.revision});
  assert.equal(muted.active.length,0);
  assert.equal((await post()).enabled.today,false);
  await Meeting.updateOne({_id:meeting.id},{$set:{"actions.0.status":"Done"}});
  const archived=await post();
  assert.equal(archived.history.length,1);
  assert.equal((await post(sync,{other:"1"})).history.length,0);
});

test("account assignment without dates, stage changes and removal clear private history",()=>{
  const assigned={...task,due:"",assignmentId:"link"}
  const first=next(emptyState(),[assigned])
  assert.equal(first.current[0].kind,"assigned")
  assert.deepEqual(next(first,[assigned]),first)
  const later=next(first,[{...assigned,due:today}])
  assert.equal(later.current[0].kind,"today")
  assert.equal(later.history.length,1)
  const finished=next(later,[{...assigned,status:"Done"}])
  assert.equal(finished.current.length,0)
  assert.equal(finished.history.length,2)
  assert.deepEqual(next(finished,[]).history,[])
  assert.deepEqual(next(first,[]).current,[])
})
