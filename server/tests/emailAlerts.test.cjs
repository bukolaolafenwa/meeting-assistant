const test=require("node:test")
const assert=require("node:assert/strict")
const express=require("express")
const {once}=require("node:events")
const {Types}=require("mongoose")
const sift=require("node:module").createRequire(require.resolve("mongoose"))("sift")
const {plan,Alerts,sweep,deliver}=require("../dist/services/emailAlerts")
const {emailRouter}=require("../dist/routes/emailRoutes")
const {User}=require("../dist/models/User")
const {Session}=require("../dist/models/Session")
const {SESSION_COOKIE}=require("../dist/config/session")
const flags={assignments:true,deadlines:true,meetings:true}
const task={assignmentId:"one",due:"2027-01-01",status:"Open",task:"Private notes"}
const now=Date.parse("2026-12-31T22:59Z")
test("WAT deadline stages change once, including New Year and completion",()=>{
  const first=plan(flags,[],[task],[],now)
  assert.deepEqual(first.lines,["Assignments: 1","Due tomorrow: 1"])
  assert.deepEqual(plan(flags,first.keys,[task],[],now).lines,[])
  const today=plan(flags,first.keys,[task],[],now+60000)
  assert.deepEqual(today.lines,["Due today: 1"])
  const late=plan(flags,today.keys,[task],[],now+86460000)
  assert.deepEqual(late.lines,["Overdue: 1"])
  assert.deepEqual(plan(flags,late.keys,[task],[],now+864600000).lines,[])
  assert.deepEqual(plan(flags,[],[{...task,status:"Done"}],[],now).keys,[])
})
test("meeting window, settings and removal",()=>{
  const slot={date:"2027-01-01",_id:"id",startTime:"00:04",endTime:"00:20",remindMinutes:5}
  assert.deepEqual(plan(flags,[],[],[slot],now).lines,["Upcoming meetings: 1"])
  assert.deepEqual(plan(flags,[],[],[slot],now+300000).lines,[])
  assert.deepEqual(plan({assignments:false,deadlines:false,meetings:false},[],[task],[slot],now).lines,[])
  assert.deepEqual(plan(flags,["task/one"],[],[],now).keys,[])
})
function mail(t){
  const sent=[]
  const saved={...process.env}
  t.after(()=>{process.env=saved})
  Object.assign(process.env,{EMAIL_NOTIFICATIONS_ENABLED:"true",EMAIL_FROM:"from@example.org",BREVO_API_KEY:"test-only"})
  const request=global.fetch
  t.mock.method(global,"fetch",async(url,options)=>{
    if(url.startsWith("http://127.0.0.1:"))return request(url,options)
    assert.equal(url,"https://api.brevo.com/v3/smtp/email")
    sent.push(JSON.parse(options.body))
    return new Response("",{status:201})
  })
  return sent
}
test("disabled provider never called and rejected requests are unconfirmed",async t=>{
  t.mock.method(console,"warn",()=>{})
  const sent=mail(t)
  process.env.EMAIL_NOTIFICATIONS_ENABLED="false"
  assert.equal(await deliver("a@example.org","hi","text"),false)
  assert.equal(sent.length,0)
  process.env.EMAIL_NOTIFICATIONS_ENABLED="true"
  t.mock.method(global,"fetch",async()=>new Response("",{status:401}))
  assert.equal(await deliver("a@example.org","hi","text"),false)
})
test("authenticated verification, opt-in, concurrent workers, privacy and opt-out",async t=>{
  const sent=mail(t)
  const id=new Types.ObjectId(), email="recipient@example.org"
  t.mock.method(Session.collection,"findOne",async()=>({userId:id}))
  t.mock.method(User.collection,"findOne",async()=>({_id:id,email,name:"Recipient"}))
  let row
  t.mock.method(Alerts.collection,"findOne",async q=>row&&sift(q)(row)?row:null)
  t.mock.method(Alerts.collection,"updateOne",async(q,u,opts)=>{
    if(!row&&opts.upsert)row={_id:q._id,...u.$setOnInsert}
    if(!row||!sift(q)(row)){
      if(opts.upsert)throw Object.assign(Error(),{code:11000})
      return {matchedCount:0}
    }
    Object.assign(row,u.$set)
    for(const key in u.$unset)delete row[key]
    for(const key in u.$inc)row[key]=(row[key]??0)+u.$inc[key]
    return {matchedCount:1}
  })
  const app=express()
  app.use(express.json(),require("cookie-parser")(),emailRouter)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await once(server,"listening")
  const call=(path,body,auth=true)=>fetch("http://127.0.0.1:"+server.address().port+"/"+path,{
    headers:{"Content-Type":"application/json",Cookie:auth?SESSION_COOKIE+"="+"a".repeat(64):""},
    method:body?path?"POST":"PATCH":"GET",body:JSON.stringify(body)})
  assert.equal((await call("",undefined,false)).status,401)
  const option={category:"assignments",enabled:true}
  assert.equal((await call("",option)).status,403)
  assert.equal((await call("code",{email:"other@example.org"})).status,200)
  assert.deepEqual(sent[0].to,[{email}])
  const timing=await (await call("")).json()
  assert.equal(timing.pending,true)
  assert.ok(timing.expiresIn>0&&timing.expiresIn<=600000)
  assert.ok(timing.resendIn>0&&timing.resendIn<=120000)
  assert.equal(timing.expiresIn-timing.resendIn,480000)
  assert.equal(timing.codeHash,undefined)
  assert.equal((await call("code",{})).status,429)
  const code=sent[0].textContent.match(/\d{8}/)[0]
  assert.equal((await call("verify",{code:"00000000"})).status,400)
  assert.equal((await call("verify",{code})).status,200)
  assert.equal((await call("verify",{code})).status,400)
  assert.equal((await (await call("")).json()).assignments,false)
  assert.equal((await call("",option)).status,200)
  t.mock.method(Alerts,"find",q=>({lean:()=>({cursor:()=>sift(q)(row)?[{...row}]:[]})}))
  t.mock.method(require("../dist/services/assignments"),"assignedTasks",async()=>[task])
  await Promise.all([sweep(),sweep()])
  assert.equal(sent.length,2)
  assert.equal(sent[1].textContent.includes(task.task),false)
  assert.equal(row.outcome,"Accepted by Brevo")
  assert.equal((await call("",{category:"all",enabled:false})).status,200)
  assert.equal(row.assignments,false)
})

test("Brevo diagnostics distinguish IP restrictions, key errors and timeouts without echoing private details",async t=>{
  mail(t)
  const logs=[]
  t.mock.method(console,"warn",(...args)=>logs.push(args.join(" ")))
  const send=async()=>{
    let hint=""
    assert.equal(await deliver("private@example.org","verify","12345678",s=>{hint=s}),false)
    return hint
  }
  for(const [message,match] of [["unauthorised IP address 192.0.2.1",/IP authorisation/],["Key not found",/API key/]]){
    t.mock.method(global,"fetch",async()=>Response.json({message:message+" private@example.org 12345678",code:"unauthorized"},{status:401}))
    const hint=await send()
    assert.match(hint,/Brevo HTTP 401/)
    assert.match(hint,match)
  }
  t.mock.method(global,"fetch",async()=>{throw new DOMException("private@example.org","TimeoutError")})
  assert.match(await send(),/timed out/)
  assert.doesNotMatch(logs.join(" "),/192\.0|private@example|12345678|test-only/)
})

test("reminder links cover only new events, deduplicate task stages and omit meeting content",t=>{
  const {reminderMessage}=require("../dist/services/reminderLinks")
  const sent=mail(t)
  process.env.CLIENT_ORIGIN="https://app.example.org/"
  const assignmentId="12345678-1234-1234-1234-123456789abc"
  const slot={_id:"a".repeat(24),date:"2027-01-01",startTime:"00:04",endTime:"00:20",remindMinutes:5,title:"Secret"}
  const first=plan(flags,[],[{...task,assignmentId}],[slot],now)
  const msg=reminderMessage(first.lines,first.updates)
  for(const body of Object.values(msg)){
    assert.equal(body.split("?update=task-"+assignmentId).length,2)
    assert.ok(body.includes("https://app.example.org/?update=meeting-"+slot._id))
    assert.ok(body.includes("?update=preferences"))
    assert.doesNotMatch(body,/Secret|Private notes/)
  }
  assert.equal(plan(flags,first.keys,[{...task,assignmentId}],[slot],now).updates.size,0)
  process.env.CLIENT_ORIGIN="javascript:alert(1)"
  assert.doesNotMatch(reminderMessage(first.lines,first.updates).htmlContent,/href=/)
  assert.equal(sent.length,0)
})
