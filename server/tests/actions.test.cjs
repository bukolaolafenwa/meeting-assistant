const test=require("node:test");
const assert=require("node:assert/strict");
const {parseActions}=require("../dist/services/actions");
const {parseSegments}=require("../dist/services/recording");
const {Meeting}=require("../dist/models/Meeting");
const item={id:"one",task:"Send notes",owner:"Ada",deadline:"Friday",due:"2028-02-29",status:"Open"};

test("preserve named speakers, original timing, bookmarks and cleaned wording",()=>{
  const row={start:0,end:3,text:"Hi",cleaned:"Hi.",bookmarked:true,speaker:"Ada"};
  assert.deepEqual(parseSegments([row]),[row]);
  assert.equal(parseSegments([{...row,speaker:"a".repeat(61)}]),null);
  const doc=new Meeting({segments:[row],actions:[item]});
  assert.equal(doc.segments[0].speaker,"Ada");
  assert.equal(doc.actions[0].id,"one");
});
test("validate action dates, status, length and unique identifiers",()=>{
  assert.deepEqual(parseActions([item]),[item]);
  assert.equal(parseActions([item,item]),null);
  for(const bad of [{task:" "},{due:"2027-02-29"},{status:"x"},{owner:"x".repeat(101)}])
    assert.equal(parseActions([{...item,...bad}]),null);
});
test("only owner can read tasks and stale saves cannot replace tracked items",async t=>{
  const auth=require("../dist/middleware/requireAuth");
  t.mock.method(auth,"requireAuth",(req,res,next)=>{res.locals.user={id:"owner"};next();});
  const express=require("express");
  const app=express();
  app.use(express.json());
  app.use(require("../dist/routes/meetingRoutes").meetingRouter);
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(()=>server.close());
  const id="123456789012345678901234";
  const url="http://127.0.0.1:"+server.address().port+"/"+id+"/actions";
  let version=0;
  const owned=q=>q.owner==="owner" && q._id===id;
  t.mock.method(Meeting,"findOne",q=>({select:()=>owned(q)?{actions:[],actionVersion:version}:null}));
  t.mock.method(Meeting,"findOneAndUpdate",(q,u)=>({select(){
    if(!owned(q) || !(q.actionVersion.$in?.includes(version) ?? q.actionVersion===version)) return null;
    assert.deepEqual(u.$set.actions,[item]);
    version+=u.$inc.actionVersion;
    return {actionVersion:version};
  }}));
  assert.deepEqual(await (await fetch(url)).json(),{version:0,items:[]});
  const save=v=>fetch(url,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({items:[item],version:v})});
  assert.equal((await save()).status,400);
  assert.equal((await save(0)).status,200);
  assert.equal((await save(0)).status,409);
  assert.equal((await save(1)).status,200);
});

test("manual creation day survives validation and Mongoose hydration alongside older tasks",()=>{
  const manual={...item,id:"two",manualCreatedOn:"2026-12-26"};
  const rows=[item,manual];
  const actions=parseActions(rows);
  assert.deepEqual(actions,rows);
  const saved=new Meeting({actions}).toObject();
  assert.deepEqual(Meeting.hydrate(saved).toObject().actions,rows);
  for (const value of ["",null,42,{},"2026-02-29","2026-12-26T00:00Z","0000-01-01"])
    assert.equal(parseActions([{...item,manualCreatedOn:value}]),null);
});
