const test=require("node:test")
const assert=require("node:assert/strict")
const {once}=require("node:events")
const express=require("express")
const {Types}=require("mongoose")
const sift=require("node:module").createRequire(require.resolve("mongoose"))("sift")
const g=require("../dist/services/googleCalendar")
const {Meeting}=require("../dist/models/Meeting")
const {Session}=require("../dist/models/Session")
const {User}=require("../dist/models/User")
const {SESSION_COOKIE,hashSessionToken}=require("../dist/config/session")
const {googleRouter}=require("../dist/routes/googleCalendarRoutes")
const id=()=>new Types.ObjectId()
const slot={title:"Review",date:"2099-12-31",startTime:"09:15",endTime:"10:00"}

test("private Lagos events and exclusive all-day dates omit meeting content",()=>{
  const data=g.eventBody({...slot,transcript:"secret",attendees:"John",agenda:"private agenda"})
  assert.equal(data.start.dateTime,"2099-12-31T09:15:00+01:00")
  assert.equal(data.end.timeZone,"Africa/Lagos")
  assert.doesNotMatch(JSON.stringify(data),/secret|John|agenda|attendees/)
  assert.equal(g.eventBody({...slot,startTime:"",endTime:""}).end.date,"2100-01-01")
})

test("only current accepted invitations and owned records are eligible",()=>{
  const invite={account:"a",slot:"2099-12-31/09:15/10:00",answer:"Accepted"}
  const m={...slot,owner:"b",invitations:[invite]}
  assert.equal(g.eligible(m,"a",false,true,false),true)
  assert.equal(g.eligible(m,"a",true,false,true),false)
  assert.equal(g.eligible({...m,startTime:"10:10"},"a",false,true,false),false)
  for(const answer of ["Tentative","Pending","Declined"]){
    invite.answer=answer
    assert.equal(g.eligible(m,"a",true,true,true),false)
  }
})

async function fixture(t){
  Object.assign(process.env,{GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"secret",
    GOOGLE_TOKEN_KEY:"ab".repeat(32),CLIENT_ORIGIN:"http://localhost:5173",
    GOOGLE_REDIRECT_URI:"http://localhost:5001/api/google-calendar/callback"})
  const owner=id(),user={_id:owner,name:"A",email:"a@example.org"}
  const cookie="1".repeat(64)
  const session={_id:id(),userId:owner,tokenHash:hashSessionToken(cookie),expiresAt:new Date(Date.now()+600000)}
  const meetings=[{...slot,_id:id(),owner},{...slot,_id:id(),owner:id(),invitations:[
    {account:String(owner),answer:"Accepted",slot:"2099-12-31/09:15/10:00"}]}]
  const accounts=[],consents=[]
  for(const [model,rows] of [[Session,[session]],[User,[user]],[Meeting,meetings],[g.Calendar,accounts],[g.Consent,consents]]){
    const mock=(method,fn)=>t.mock.method(model.collection,method,fn)
    mock("findOne",async q=>rows.find(sift(q))??null)
    mock("find",q=>({toArray:async()=>rows.filter(sift(q))}))
    function update(q,u,options){
      let row=rows.find(sift(q))
      if(!row&&options?.upsert){row={_id:q._id,...u.$setOnInsert};rows.push(row)}
      if(!row)return null
      Object.assign(row,u.$set)
      for(const field of Object.keys(u.$unset||{}))delete row[field]
      return row
    }
    mock("updateOne",async(...args)=>({matchedCount:update(...args)?1:0}))
    mock("findOneAndUpdate",async(...args)=>update(...args))
    mock("findOneAndDelete",async q=>{
      const i=rows.findIndex(sift(q))
      return i<0?null:rows.splice(i,1)[0]
    })
    mock("deleteOne",async q=>({deletedCount:0}))
  }
  const api=express()
  api.use(express.json(),require("cookie-parser")(),googleRouter)
  const server=api.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await once(server,"listening")
  const native=global.fetch
  const calls=[]
  const flags={expired:false}
  t.mock.method(global,"fetch",async(url,init)=>{
    calls.push({url,method:init.method,body:init.body})
    if(url.endsWith("/token"))return flags.expired?Response.json({error:"invalid_grant"},{status:400}):
      Response.json({access_token:"access",refresh_token:"stored-secret",scope:g.scope})
    if(url.endsWith("/userinfo"))return Response.json({sub:"123",email:user.email,email_verified:true})
    if(url.endsWith("/calendars"))return Response.json({id:"example@group.calendar.google.com"})
    return Response.json({})
  })
  const req=(path,body,auth=true)=>native("http://127.0.0.1:"+server.address().port+path,{
    redirect:"manual",headers:{"content-type":"application/json",cookie:auth?SESSION_COOKIE+"="+cookie:""},
    method:body?"POST":"GET",body:body?JSON.stringify(body):undefined})
  async function connect(){
    const {url}=await (await req("/connect",{})).json()
    const params=new URL(url).searchParams
    assert.equal(params.get("code_challenge_method"),"S256")
    assert.ok(!url.includes("secret"))
    const callback="/callback?code=sample&state="+params.get("state")
    assert.match((await req(callback)).headers.get("location"),/calendar=connected/)
    return callback
  }
  return {req,connect,accounts,meetings,flags,calls,owner}
}

test("authenticated single-use consent, encrypted storage, sync lifecycle and disconnect",async t=>{
  const {req,connect,accounts,meetings,calls,owner}=await fixture(t)
  assert.equal((await req("/",undefined,false)).status,401)
  assert.match((await req("/callback?state=invalid")).headers.get("location"),/expired/)
  const callback=await connect()
  assert.match((await req(callback)).headers.get("location"),/expired/)
  assert.equal(g.unseal(String(owner),accounts[0].credential),"stored-secret")
  assert.throws(()=>g.unseal("other",accounts[0].credential))
  assert.doesNotMatch(await (await req("/")).text(),/stored-secret|credential|refresh_token/)
  assert.equal((await req("/sync",{meeting:String(meetings[1]._id)})).status,409)
  const run=async(body={})=>{
    const r=await req("/sync",body)
    assert.equal(r.status,200,await r.text())
  }
  await run({owned:true,accepted:true})
  const events=()=>calls.filter(c=>c.url.includes("/events"))
  assert.deepEqual(events().map(c=>c.method),["POST","POST"])
  await run()
  assert.equal(events().length,2)
  meetings[0].title="Updated"
  meetings[1].invitations[0].answer="Declined"
  await run()
  assert.deepEqual(events().map(c=>c.method),["POST","POST","DELETE","PATCH"])
  await run({meeting:String(meetings[0]._id)})
  await run({owned:false,accepted:false})
  assert.equal(accounts[0].links.length,1)
  assert.equal((await req("/disconnect",{})).status,200)
  assert.equal(accounts[0].credential,"")
})

test("expired grant requires reconnection and an interrupted insert keeps its ID",async t=>{
  const {req,connect,flags,accounts,calls}=await fixture(t)
  await connect()
  flags.expired=true
  assert.equal((await req("/sync",{owned:true,accepted:false})).status,409)
  const event=accounts[0].links[0].event
  assert.equal(accounts[0].reconnect,true)
  flags.expired=false
  await connect()
  assert.equal((await req("/sync",{})).status,200)
  assert.equal(JSON.parse(calls.find(c=>c.url.endsWith("/events")).body).id,event)
  assert.equal(calls.filter(c=>c.url.endsWith("/calendars")).length,1)
})

test("retry after a lost response reconciles only an app event",async t=>{
  const methods=[]
  let source="other"
  t.mock.method(global,"fetch",async(url,opts)=>{
    methods.push(opts.method)
    if(opts.method==="POST")return Response.json({error:"duplicate"},{status:409})
    return Response.json({extendedProperties:{private:{source}}})
  })
  await assert.rejects(g.publish("access","/example/events","abcde",{},false))
  assert.deepEqual(methods,["POST","GET"])
  source="meeting-assistant"
  await g.publish("access","/example/events","abcde",{},false)
  assert.deepEqual(methods.slice(2),["POST","GET","PATCH"])
})

test("Sync now detects revoked consent with an empty calendar",async t=>{
  const {connect,flags,req,accounts}=await fixture(t)
  await connect()
  flags.expired=true
  assert.equal((await req("/sync",{})).status,409)
  assert.equal(accounts[0].reconnect,true)
})

test("Trash removes manual and accepted events once and restores both with fresh IDs",async t=>{
  const {req,connect,meetings,calls,accounts}=await fixture(t)
  await connect()
  const run=async(body={})=>assert.equal((await req("/sync",body)).status,200)
  await run({meeting:String(meetings[0]._id)})
  await run({owned:false,accepted:true})
  const original=accounts[0].links.map(l=>l.event)
  assert.equal(original.length,2)
  for(const m of meetings)m.trashedAt=new Date()
  await run()
  await run()
  assert.equal((await (await req("/")).json()).count,0)
  for(const m of meetings)m.trashedAt=null
  await run()
  await run()
  assert.deepEqual(calls.filter(c=>c.url.includes("/events")).map(c=>c.method),
    ["POST","POST","DELETE","DELETE","POST","POST"])
  assert.equal((await (await req("/")).json()).count,2)
  assert.ok(accounts[0].links.every(l=>!original.includes(l.event)))
})
