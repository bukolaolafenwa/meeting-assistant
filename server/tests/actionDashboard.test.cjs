const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {Meeting} = require("../dist/models/Meeting");
const express = require("express");

test("dashboard requires sign-in for reads and writes", async t => {
  const app=express();
  app.use(require("../dist/routes/meetingRoutes").meetingRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  assert.equal((await fetch(base+"/action-dashboard")).status,401);
  assert.equal((await fetch(base+"/123/actions/a/status",{method:"PATCH"})).status,401);
});

test("dashboard only lists owned tasks and saves one status with revision checks",
  {skip: !process.env.TEST_LOCAL_MONGO_PORT}, async t=>{
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port>0 && port<65536);
  const dbName="task_dashboard_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName,serverSelectionTimeoutMS:3000});
  t.after(async()=>{
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const owner=new mongoose.Types.ObjectId();
  const a={id:"a",task:"Send notes",owner:"Ada",deadline:"Tomorrow",manualCreatedOn:"2026-12-26",due:"2026-12-27",status:"Open"};
  const b={...a,id:"b",task:"Follow up"};
  const data={owner,title:"Review",date:"2026-12-22",agenda:"private",actions:[a,b]};
  const meeting=await Meeting.create(data);
  const other=await Meeting.create({...data,owner:new mongoose.Types.ObjectId()});
  // Use the actual authentication middleware and a disposable session.
  const {Session}=require("../dist/models/Session");
  const {User}=require("../dist/models/User");
  const {hashSessionToken,SESSION_COOKIE}=require("../dist/config/session");
  const token="a".repeat(64);
  await User.collection.insertOne({_id:owner,name:"Test",email:"test@example.org"});
  await Session.collection.insertOne({userId:owner,tokenHash:hashSessionToken(token),expiresAt:new Date(Date.now()+60000)});
  const app=express();
  app.use(require("cookie-parser")(),express.json(),require("../dist/routes/meetingRoutes").meetingRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  const headers={cookie:SESSION_COOKIE+"="+token,"Content-Type":"application/json"};
  const list=async()=> {
    const response=await fetch(base+"/action-dashboard",{headers});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"no-store");
    return (await response.json()).tasks;
  };
  const rows=await list();
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.meetingId===meeting.id && !("agenda" in row)));
  const save=(id,version,status="Done")=>fetch(base+"/"+id+"/actions/b/status",{
    method:"PATCH",headers,body:JSON.stringify({version,status})});
  assert.equal((await save(other.id,0)).status,409);
  assert.equal((await save(meeting.id,undefined)).status,400);
  assert.equal((await save(meeting.id,0,"invalid")).status,400);
  assert.deepEqual(await (await save(meeting.id,0)).json(),{version:1});
  assert.equal((await save(meeting.id,0,"Open")).status,409);
  assert.deepEqual((await list()).map(r=>[r.status,r.version]),[["Open",1],["Done",1]]);
  assert.deepEqual((await Meeting.findById(meeting.id).lean()).actions,[a,{...b,status:"Done"}]);
  assert.deepEqual((await Meeting.findById(other.id).lean()).actions,[a,b]);
});
