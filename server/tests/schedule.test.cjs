const test=require("node:test");
const assert=require("node:assert/strict");
const {schedule,meetingAlert}=require("../dist/services/schedule");
const {emptyState,reconcile,inbox}=require("../dist/services/reminders");
const slot={startTime:"09:00",endTime:"10:00",remindMinutes:15};

test("legacy dates, same-day time validation and recurrence limits",()=>{
  const d="2027-01-01";
  assert.equal(schedule(d,{}).startTime,"");
  for(const bad of [{startTime:"09:00"},{...slot,endTime:"09:00"},{...slot,startTime:"25:00"},
    {remindMinutes:15},{...slot,remindMinutes:-1},{repeat:"weekly",count:27},{repeat:"weekly",count:2.5}])
    assert.equal(schedule(d,bad),null);
  assert.equal(schedule(d,{repeat:"weekly",count:2},true),null);
});
test("repeat dates preserve the original anchor across February and year boundaries",()=>{
  const dates=(date,repeat,count=3)=>schedule(date,{repeat,count}).dates;
  assert.deepEqual(dates("2028-01-31","monthly"),["2028-01-31","2028-02-29","2028-03-31"]);
  assert.deepEqual(dates("2026-12-31","daily",2),["2026-12-31","2027-01-01"]);
  assert.equal(dates("2026-12-25","weekly")[1],"2027-01-01");
  assert.equal(dates("2026-12-25","fortnightly")[1],"2027-01-08");
});
test("meeting reminders activate at the chosen lead, respect preferences and retire at start",()=>{
  const m={...slot,date:"2027-01-02",title:"Review",_id:"m1"};
  const start=Date.parse("2027-01-02T08:00Z");
  assert.equal(meetingAlert(m,start-900001),undefined);
  const alert=meetingAlert(m,start-900000);
  assert.equal(meetingAlert(m,start),undefined);
  assert.equal(meetingAlert({...m,remindMinutes:0},start-60000),undefined);
  const old=emptyState();
  delete old.enabled.meeting;
  const state=reconcile(old,[alert],m.date,{action:"sync"});
  assert.equal(inbox(state).active[0].kind,"meeting");
  assert.equal(inbox(reconcile(state,[alert],m.date,{action:"preference",kind:"meeting",enabled:false})).unread,0);
  assert.equal(reconcile(state,[],m.date,{action:"sync"}).history.length,1);
});
test("authenticated series, collisions, account boundaries, concurrency and stale edits",
  {skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  const dbName="schedule_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName,serverSelectionTimeoutMS:5000});
  t.after(async()=>{
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const hello=await mongoose.connection.db.admin().command({hello:1});
  if(!hello.setName) return t.skip("Requires a disposable local replica set");
  const {Meeting}=require("../dist/models/Meeting");
  const {User}=require("../dist/models/User");
  const {Session}=require("../dist/models/Session");
  const {SESSION_COOKIE,hashSessionToken}=require("../dist/config/session");
  const owner=new mongoose.Types.ObjectId();
  const token="c".repeat(64);
  await User.collection.insertOne({_id:owner,name:"Test",email:"calendar@example.org"});
  await Session.create({userId:owner,tokenHash:hashSessionToken(token),expiresAt:new Date(Date.now()+60000)});
  const express=require("express"),app=express();
  app.use(require("cookie-parser")(),express.json(),require("../dist/routes/meetingRoutes").meetingRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port+"/";
  const headers={cookie:SESSION_COOKIE+"="+token,"Content-Type":"application/json"};
  const send=(body,id="")=>fetch(url+id,{method:id?"PATCH":"POST",headers,body:JSON.stringify(body)});
  const data={title:"Staff",date:"2027-01-01",...slot};
  await Meeting.create({...data,owner:new mongoose.Types.ObjectId()});
  const response=await send({...data,repeat:"weekly",count:3});
  assert.equal(response.status,201);
  const {meetings}=await response.json();
  assert.equal(meetings.length,3);
  assert.equal(new Set(meetings.map(m=>m.id)).size,3);
  assert.equal((await send({...data,date:"2026-12-31",repeat:"daily",count:2})).status,409);
  assert.equal(await Meeting.countDocuments({owner}),3);
  const races=await Promise.all([1,2].map(()=>send({...data,startTime:"10:00",endTime:"11:00"})));
  assert.deepEqual(races.map(r=>r.status).sort(),[201,409]);
  const one=meetings[0];
  assert.equal((await send({...one,startTime:"10:15",endTime:"11:15"},one.id)).status,409);
  assert.equal((await send({...one,startTime:"08:30"},one.id)).status,200);
  assert.equal((await send(one,one.id)).status,409);
  const list=await (await fetch(url,{headers})).json();
  assert.equal(list.meetings.length,4);
  assert.equal(list.meetings.find(m=>m.id===one.id).startTime,"08:30");
});
