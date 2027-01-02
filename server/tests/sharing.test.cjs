const test=require("node:test")
const assert=require("node:assert/strict")
const {once}=require("node:events")
const express=require("express")
const {Types}=require("mongoose")
// Use Mongoose's own query matcher on fixtures after real schema casting and validation.
const sift=require("node:module").createRequire(require.resolve("mongoose"))("sift")
const {User}=require("../dist/models/User")
const {Meeting}=require("../dist/models/Meeting")
const uid=()=>new Types.ObjectId()
const users=["Owner","Viewer","Editor","Other"].map(name=>({_id:uid(),name,email:name.toLowerCase()+"@example.org"}))
const [owner,viewer,editor,other]=users.map(u=>String(u._id))
const id=String(uid())
const path="/"+id
const access=path+"/access"
const add=(role,version,audio=false)=>({operation:"add",email:" "+role.toUpperCase()+"@example.org ",version,role,revision:0,audio})
const text={field:"transcript",version:0,revision:0,text:"Updated transcript"}

async function fixture(t){
  const doc={_id:new Types.ObjectId(id),owner:users[0]._id,title:"Weekly review",date:"2026-12-19",
    transcript:"Draft",minutes:"Notes",minutesSourceTranscript:"Draft",minutesReviewedVersion:"reviewed",
    actions:[],segments:[{text:"Draft",start:0,end:3,bookmarked:true}],audio:{size:3,filename:"secret.webm",originalName:"original",mimeType:"audio/webm"},
    audioHistory:[{revision:4}],recapText:"private"}
  const mock=(obj,key,fn)=>t.mock.method(obj,key,fn)
  const {Workspace}=require("../dist/models/Workspace")
  const teams=[]
  mock(Workspace.collection,"insertOne",async data=>{
    teams.push(data);return {insertedId:data._id}
  })
  mock(Workspace.collection,"updateOne",async(q,u)=>{
    const row=teams.find(sift(q))
    if(!row)return {matchedCount:0}
    Object.assign(row,u.$set)
    for(const [k,v] of Object.entries(u.$inc??{}))row[k]=(row[k]??0)+v
    return {matchedCount:1}
  })
  mock(Workspace.collection,"deleteOne",async q=>{
    const i=teams.findIndex(sift(q))
    if(i<0)return {deletedCount:0}
    teams.splice(i,1);return {deletedCount:1}
  })
  mock(Meeting.db,"transaction",async work=>work(null))
  for(const [model,rows] of [[Meeting,[doc]],[User,users],[Workspace,teams]]){
    mock(model.collection,"findOne",async q=>rows.find(sift(q))??null)
    mock(model.collection,"find",q=>({toArray:async()=>rows.filter(sift(q))}))
  }
  mock(Meeting.collection,"updateOne",async(q,u)=>{
    if(!sift(q)(doc)) return {matchedCount:0}
    Object.assign(doc,u.$set)
    for(const [key,n] of Object.entries(u.$inc??{}))doc[key]=(doc[key]??0)+n
    return {matchedCount:1}
  })
  mock(require("../dist/routes/audioRoutes"),"sendAudio",async(_,res)=>res.send("sample"))
  const {Session}=require("../dist/models/Session")
  const {SESSION_COOKIE,hashSessionToken}=require("../dist/config/session")
  const sessions=users.map(u=>({_id:uid(),userId:u._id,tokenHash:hashSessionToken(String(u._id).padEnd(64,"0")),expiresAt:new Date(Date.now()+600000)}))
  mock(Session.collection,"findOne",async q=>sessions.find(sift(q))??null)
  const app=express()
  app.use(express.json(),require("cookie-parser")())
  app.use("/trash",require("../dist/routes/trashRoutes").trashRouter)
  app.use("/invites",require("../dist/routes/invitationRoutes").invitationRouter)
  app.use("/assignments",require("../dist/routes/assignmentRoutes").assignmentRouter)
  app.use("/teams",require("../dist/routes/workspaceRoutes").workspaceRouter)
  app.use(require("../dist/routes/sharingRoutes").sharingRouter)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await once(server,"listening")
  async function request(account,url,body){
    const response=await fetch("http://127.0.0.1:"+server.address().port+url,{
      method:body?url.startsWith("/assignments/")?"PATCH":(url==="/teams"?"POST":"PUT"):"GET",headers:{cookie:SESSION_COOKIE+"="+account.padEnd(64,"0"),"content-type":"application/json"},body:JSON.stringify(body)})
    const raw=await response.text()
    const data=raw.startsWith("{")?JSON.parse(raw):{}
    return {code:response.status,raw,data}
  }
  return {doc,request,teams}
}

test("unauthenticated sharing requests are rejected by the real middleware",async t=>{
  const app=express()
  app.use(require("../dist/routes/sharingRoutes").sharingRouter)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await once(server,"listening")
  for(const [method,url] of [["GET","/"],["PUT",access],["GET",path+"/audio/0"]]){
    const res=await fetch("http://127.0.0.1:"+server.address().port+url,{method})
    assert.equal(res.status,401)
  }
})

test("legacy meetings start private and only the owner can grant a registered account access",async t=>{
  const {request}=await fixture(t)
  assert.deepEqual((await request(viewer,"/")).data.meetings,[])
  assert.equal((await request(other,path)).code,404)
  assert.equal((await request(other,access,add("Viewer",0))).code,404)
  assert.equal((await request(owner,access,{...add("Viewer",0),role:"Owner"})).code,400)
  assert.equal((await request(owner,access,{...add("Viewer",0),email:"owner@example.org"})).code,400)
  assert.equal((await request(owner,access,{...add("Viewer",0),email:"unknown@example.org"})).code,400)
  assert.equal((await request(owner,access,add("Viewer",0))).code,200)
  assert.equal((await request(owner,access,add("Viewer",1))).code,409)
  assert.equal((await request(owner,access,add("Editor",0))).code,409)
  assert.equal((await request(owner,access)).data.members.length,1)
  assert.equal((await request(viewer,"/")).data.meetings[0].role,"Viewer")
  assert.equal((await request(viewer,access)).code,404)
  const detail=await request(viewer,path)
  assert.equal(detail.data.minutes,"Notes")
  assert.equal(detail.data.audio,false)
  assert.doesNotMatch(detail.raw,/secret|private|members|audioHistory|@example|minutesSource/)
})

test("role and audio permissions cannot be borrowed from another member or reused for replacement audio",async t=>{
  const {doc,request}=await fixture(t)
  await request(owner,access,add("Viewer",0))
  await request(owner,access,add("Editor",1,true))
  assert.equal((await request(viewer,path+"/text",text)).code,409)
  assert.equal((await request(viewer,path+"/actions",{version:0,items:[]})).code,409)
  assert.equal((await request(viewer,path+"/audio/0")).code,404)
  assert.equal((await request(editor,path+"/audio/0")).raw,"sample")
  assert.equal((await request(editor,access,add("Viewer",2))).code,404)
  doc.recordingRevision=1
  assert.equal((await request(editor,path+"/audio/1")).code,404)
  assert.equal((await request(editor,path+"/audio/0")).code,404)
  const detail=(await request(editor,path)).data
  assert.equal(detail.audio,false)
  assert.equal(detail.transcript,"")
  assert.equal(detail.minutes,"")
  assert.equal((await request(editor,path+"/text",text)).code,409)
})

test("edits preserve timestamps and reject stale saves, demotion and revoked access",async t=>{
  const {doc,request}=await fixture(t)
  await request(owner,access,add("Editor",0,true))
  assert.equal((await request(editor,path+"/text",text)).code,200)
  assert.equal(doc.transcript,text.text)
  assert.equal(doc.minutesReviewedVersion,"")
  assert.equal(doc.segments[0].bookmarked,true)
  assert.equal((await request(editor,path+"/text",text)).code,409)
  const draft={...text,field:"minutes",text:"New minutes",transcriptVersion:0}
  assert.equal((await request(editor,path+"/text",draft)).code,409)
  assert.equal((await request(editor,path+"/text",{...draft,transcriptVersion:1})).code,200)
  assert.equal(doc.minutesSourceTranscript,text.text)
  const save={version:0,items:[{id:"a",task:"Call",owner:"Ada",due:"",deadline:"",status:"Open"}]}
  assert.equal((await request(editor,path+"/actions",save)).code,200)
  assert.equal((await request(editor,path+"/actions",save)).code,409)
  assert.equal((await request(editor,path+"/actions")).data.items.length,1)
  assert.equal((await request(owner,access,{operation:"update",account:editor,version:1,role:"Viewer",audio:false,revision:0})).code,200)
  assert.equal((await request(editor,path+"/text",{...text,version:1})).code,409)
  assert.equal((await request(editor,path+"/actions",{...save,version:1})).code,409)
  assert.equal((await request(editor,path+"/audio/0")).code,404)
  assert.equal((await request(owner,access,{operation:"remove",account:editor,version:2})).code,200)
  assert.equal((await request(editor,path)).code,404)
  assert.equal((await request(editor,"/")).data.meetings.length,0)
})

async function workspace(t){
  const f=await fixture(t)
  const created=await f.request(owner,"/teams",{name:" Review   team "})
  assert.equal(created.code,201)
  const team="/teams/"+created.data.id
  const url=(suffix="")=>path+suffix+"?workspace="+created.data.id
  const change=(version,operation,fields={})=>f.request(owner,team,{version,operation,...fields})
  return {...f,team,url,change}
}

test("only owners manage teams and link owned meetings, and only owners see emails",async t=>{
  const {request,team,change}=await workspace(t)
  assert.equal((await request(other,team)).code,404)
  assert.equal((await request(owner,team)).data.name,"Review team")
  assert.equal((await change(0,"link",{meeting:other})).code,404)
  assert.equal((await change(0,"add",{role:"Owner",email:"viewer@example.org"})).code,400)
  assert.equal((await change(0,"add",{role:"Viewer",email:"owner@example.org"})).code,400)
  assert.equal((await change(0,"add",{role:"Viewer",email:"VIEWER@example.org"})).code,200)
  assert.equal((await change(1,"add",{role:"Viewer",email:"viewer@example.org"})).code,409)
  assert.equal((await change(0,"rename",{name:"Old tab"})).code,409)
  assert.equal((await request(viewer,team,{version:1,operation:"role",account:viewer,role:"Editor"})).code,404)
  assert.equal((await request(viewer,team,{version:1,operation:"delete"})).code,404)
  assert.equal((await change(1,"link",{meeting:id})).code,200)
  assert.equal((await change(2,"link",{meeting:id})).code,409)
  const r=await request(viewer,team)
  assert.equal(r.data.meetings.length,1)
  assert.doesNotMatch(r.raw,/@example|secret|private/)
  assert.equal((await request(viewer,"/teams")).data.teams[0].role,"Viewer")
  assert.equal((await change(2,"rename",{name:"Updated"})).code,200)
  assert.deepEqual((await request(owner,access)).data.teams,["Updated"])
})

test("team roles apply to linked meetings only and never include audio",async t=>{
  const {doc,request,url,change}=await workspace(t)
  await change(0,"add",{role:"Viewer",email:"viewer@example.org"})
  assert.equal((await request(viewer,url())).code,404)
  await change(1,"link",{meeting:id})
  assert.equal((await request(viewer,url())).data.role,"Viewer")
  assert.equal((await request(viewer,path)).code,404)
  assert.equal((await request(viewer,url("/text"),text)).code,404)
  assert.equal((await request(other,url())).code,404)
  await change(2,"role",{role:"Editor",account:viewer})
  assert.equal((await request(viewer,url("/audio/0"))).code,404)
  assert.equal((await request(viewer,url())).data.audio,false)
  assert.equal((await request(viewer,url("/text"),text)).code,200)
  assert.equal(doc.transcript,text.text)
  assert.equal((await request(viewer,url("/text"),text)).code,409)
  assert.equal((await request(viewer,url("/text"),{...text,field:"minutes",transcriptVersion:1})).code,200)
  assert.equal((await request(viewer,url("/actions"),{version:0,items:[]})).code,200)
  await change(3,"role",{role:"Viewer",account:viewer})
  assert.equal((await request(viewer,url("/actions"),{version:1,items:[]})).code,404)
  await change(4,"remove",{account:viewer})
  assert.equal((await request(viewer,url())).code,404)
})

test("revocation between scope check and write prevents the stale editor update",async t=>{
  const {doc,request,url,change,teams}=await workspace(t)
  await change(0,"link",{meeting:id})
  await change(1,"add",{role:"Editor",email:"editor@example.org"})
  Meeting.db.transaction.mock.mockImplementation(async work=>{
    teams[0].members=[]
    return work(null)
  })
  assert.equal((await request(editor,url("/text"),text)).code,409)
  assert.equal(doc.transcript,"Draft")
})

test("unlink, leave and delete preserve the original and independent direct access",async t=>{
  const {request,url,team,change,doc}=await workspace(t)
  await request(owner,access,add("Viewer",0,true))
  await change(0,"link",{meeting:id})
  await change(1,"add",{role:"Editor",email:"viewer@example.org"})
  assert.equal((await request(viewer,url())).data.role,"Editor")
  assert.equal((await request(viewer,path)).data.role,"Viewer")
  assert.equal((await change(2,"unlink",{meeting:id})).code,200)
  assert.equal((await request(viewer,url())).code,404)
  await change(3,"link",{meeting:id})
  assert.equal((await request(viewer,team,{operation:"leave",version:4})).code,200)
  assert.equal((await request(viewer,team)).code,404)
  assert.equal((await change(5,"delete")).code,200)
  assert.equal((await request(owner,team)).code,404)
  assert.equal((await request(viewer,path)).data.audio,true)
  assert.equal(doc.title,"Weekly review")
})

const assigned="/assignments"
const assignUrl=assigned+path+"/one"
const assign=(assignee,version)=>({operation:"assign",version,assignee})
const checkStatus=(assignmentId,version)=>({operation:"status",version,status:"Done",assignmentId})
function seedTasks(doc){
  doc.actions=["one","two"].map(id=>({id,task:"Check "+id,owner:"Viewer",due:"",deadline:"Tomorrow",status:"Open"}))
}

test("a typed name grants nothing, only the owner can link, a viewer updates only their task",async t=>{
  const {doc,request}=await fixture(t)
  seedTasks(doc)
  await request(owner,access,add("Viewer",0))
  assert.equal((await request(viewer,assigned)).data.items.length,0)
  assert.equal((await request(viewer,assigned+path)).code,404)
  assert.equal((await request(viewer,assignUrl,assign(viewer,0))).code,404)
  assert.equal((await request(owner,assignUrl,assign(other,0))).code,403)
  const roster=(await request(owner,assigned+path)).data.people
  assert.deepEqual(roster.map(p=>p.id).sort(),[owner,viewer].sort())
  const response=await request(owner,assignUrl,assign(viewer,0))
  assert.equal(response.code,200)
  const result=await request(viewer,assigned)
  assert.equal(result.data.items.length,1)
  assert.doesNotMatch(result.raw,/secret|Check two|@example|transcript|minutes/)
  const {assignmentId}=result.data.items[0]
  const update=checkStatus(assignmentId,1)
  assert.equal((await request(other,assignUrl,update)).code,404)
  assert.equal((await request(viewer,assigned+path+"/two",update)).code,404)
  assert.equal((await request(viewer,assignUrl,{...update,status:"bad"})).code,400)
  assert.equal((await request(viewer,assignUrl,{...update,task:"changed",owner:"Other"})).code,200)
  assert.equal(doc.actions[0].status,"Done")
  assert.equal(doc.actions[0].task,"Check one")
  assert.equal(doc.actions[0].owner,"Viewer")
  assert.equal((await request(viewer,assignUrl,update)).code,409)
  assert.equal((await request(owner,assignUrl,assign(owner,2))).code,200)
  assert.equal((await request(viewer,assigned)).data.items.length,0)
  assert.equal((await request(owner,assigned)).data.items[0].own,true)
  assert.equal((await request(owner,assignUrl,assign("",3))).code,200)
  assert.equal((await request(owner,assigned)).data.items.length,0)
})

test("workspace assignments require continued membership and direct access remains independent",async t=>{
  const {doc,request,change}=await workspace(t)
  seedTasks(doc)
  await change(0,"add",{role:"Viewer",email:"viewer@example.org"})
  await change(1,"link",{meeting:id})
  assert.equal((await request(owner,assignUrl,assign(viewer,0))).code,200)
  const {assignmentId}=(await request(viewer,assigned)).data.items[0]
  assert.equal((await request(viewer,assignUrl,checkStatus(assignmentId,1))).code,200)
  await change(2,"remove",{account:viewer})
  assert.equal((await request(viewer,assigned)).data.items.length,0)
  assert.equal((await request(viewer,assignUrl,checkStatus(assignmentId,2))).code,409)
  await request(owner,access,add("Viewer",0))
  assert.equal((await request(viewer,assigned)).data.items.length,1)
  await request(owner,access,{operation:"remove",account:viewer,version:1})
  assert.equal((await request(viewer,assigned)).data.items.length,0)
})

test("editors cannot forge, transfer or erase an account link on a retained task",async t=>{
  const {doc,request}=await fixture(t)
  seedTasks(doc)
  await request(owner,access,add("Viewer",0))
  await request(owner,access,add("Editor",1))
  await request(owner,assignUrl,assign(viewer,0))
  const current=await request(editor,path+"/actions")
  assert.equal(current.data.items[0].linked,true)
  assert.ok(!current.raw.includes(viewer))
  const items=current.data.items.map(a=>({...a,owner:"Fake",assignee:other,assignmentId:"fake"}))
  assert.equal((await request(editor,path+"/actions",{items,version:1})).code,200)
  assert.equal(doc.actions[0].assignee,viewer)
  assert.equal(doc.actions[0].owner,"Viewer")
  assert.equal(doc.actions[1].assignee,undefined)
})

test("privacy settings block new additions independently and keep existing access",async t=>{
  const {request}=await fixture(t)
  const created=await request(other,"/teams",{name:"Privacy check"})
  const change=(version,operation,fields)=>request(other,"/teams/"+created.data.id,{version,operation,...fields})
  const person=users[1]
  t.after(()=>{delete person.blockDirectShares;delete person.blockWorkspaceAdds})
  person.blockDirectShares=true
  assert.equal((await request(owner,access,add("Viewer",0))).code,400)
  assert.equal((await change(0,"add",{email:person.email,role:"Viewer"})).code,200)
  person.blockDirectShares=false
  person.blockWorkspaceAdds=true
  assert.equal((await request(owner,access,add("Viewer",0))).code,200)
  person.blockDirectShares=true
  assert.equal((await request(viewer,path)).code,200)
  assert.equal((await change(1,"remove",{account:viewer})).code,200)
  assert.equal((await change(2,"add",{email:person.email,role:"Viewer"})).code,400)
})

async function inviteFixture(t){
  const fx=await fixture(t)
  Object.assign(fx.doc,{date:"2099-01-01",inviteVersion:0,scheduleVersion:0})
  const mail=require("../dist/services/emailAlerts")
  const pref={verified:true,invitations:true}
  const sent=[]
  t.mock.method(mail.Alerts,"exists",async q=>q.email===users[1].email&&q.verified===pref.verified&&q.invitations===pref.invitations)
  t.mock.method(mail,"deliver",async(...args)=>{sent.push(args);return true})
  const update=Meeting.collection.updateOne
  update.mock.mockImplementation(async(q,u)=>{
    if(!sift(q)(fx.doc))return {matchedCount:0}
    const value=u.$set["invitations.$.delivery"]
    if(value)fx.doc.invitations.find(i=>sift(q.invitations.$elemMatch)(i)).delivery=value
    else Object.assign(fx.doc,u.$set)
    for(const [key,n] of Object.entries(u.$inc??{}))fx.doc[key]=(fx.doc[key]??0)+n
    return {matchedCount:1}
  })
  const route="/invites"+path
  const send=(actor,operation,extra={})=>fx.request(actor,route,{version:fx.doc.inviteVersion,
    schedule:fx.doc.scheduleVersion,operation,...extra})
  return {...fx,send,route,sent,pref}
}

test("owner invitation, private link, recipient-only editable RSVP and withdrawal without access",async t=>{
  const {request,send,route,sent,doc}=await inviteFixture(t)
  const email=users[1].email
  assert.equal((await send(other,"invite",{email})).code,404)
  assert.equal((await send(owner,"invite",{email})).code,200)
  assert.equal(sent.length,1)
  const inbox=await request(viewer,"/invites")
  const key=inbox.data.rows[0].key
  assert.ok(sent[0][2].includes("?invite="+key))
  assert.ok(sent[0][4].includes("?invite="+key))
  assert.doesNotMatch(inbox.raw,/transcript|secret.webm|@example|Notes|Draft/)
  assert.equal((await request(other,route)).code,404)
  assert.equal((await request(viewer,path)).code,404)
  assert.equal((await send(owner,"invite",{email})).code,400)
  assert.equal((await send(owner,"resend",{key})).code,429)
  assert.equal((await send(other,"reply",{key,answer:"Accepted"})).code,404)
  for(const answer of ["Accepted","Tentative","Declined"]){
    assert.equal((await send(viewer,"reply",{key,answer})).code,200)
    const guest=(await request(owner,route)).data.rows[0]
    assert.equal(guest.answer,answer)
    assert.equal(guest.delivery,"Submitted to Brevo")
  }
  assert.equal((await send(viewer,"reply",{key,answer:"Accepted",version:1})).code,409)
  assert.equal((await send(owner,"resend",{key})).code,409)
  assert.equal((await request(viewer,path)).code,404)
  assert.equal(sent.length,1)
  assert.equal((await send(owner,"withdraw",{key})).code,200)
  assert.deepEqual((await request(viewer,"/invites")).data.rows,[])
  assert.equal(doc.members,undefined)
})

test("blocked, opted out, unverified, closed and rescheduled invitations",async t=>{
  const {request,send,sent,pref,doc}=await inviteFixture(t)
  const email=users[1].email
  users[1].blockDirectShares=true
  try{assert.equal((await send(owner,"invite",{email})).code,400)}
  finally{delete users[1].blockDirectShares}
  pref.invitations=false
  assert.equal((await send(owner,"invite",{email})).code,200)
  const key=doc.invitations[0].key
  pref.invitations=true
  pref.verified=false
  doc.invitations[0].attempt=1
  assert.equal((await send(owner,"resend",{key})).code,200)
  assert.equal(sent.length,0)
  assert.equal((await send(viewer,"reply",{key,answer:"Accepted"})).code,200)
  doc.date="2099-01-02"
  doc.scheduleVersion++
  assert.equal((await request(viewer,"/invites")).data.rows[0].answer,"Pending")
  assert.equal((await send(viewer,"reply",{key,answer:"Accepted",schedule:0})).code,409)
  doc.date="2000-01-01"
  assert.equal((await send(viewer,"reply",{key,answer:"Accepted"})).code,409)
})

test("Trash is owner-only, blocks stale edits and restores the original meeting and sharing",async t=>{
  const {doc,request}=await fixture(t)
  const trash="/trash"+path
  assert.equal((await request(owner,access,add("Viewer",0))).code,200)
  assert.equal((await request(viewer,path)).code,200)
  assert.equal((await request(viewer,trash,{})).code,404)
  assert.equal((await request(owner,"/trash/invalid",{})).code,404)
  assert.equal((await request(owner,trash,{})).code,200)
  assert.equal((await request(owner,trash,{})).code,404)
  assert.equal((await request(viewer,path)).code,404)
  assert.equal((await request(viewer,"/trash")).data.meetings.length,0)
  const rows=(await request(owner,"/trash")).data.meetings
  assert.equal(rows[0].id,id)
  assert.deepEqual(Object.keys(rows[0]).sort(),["date","id","title","trashedAt"])
  assert.equal((await Meeting.updateOne({_id:id},{$set:{title:"stale"}})).matchedCount,0)
  assert.equal((await request(other,trash+"/restore",{})).code,404)
  assert.equal((await request(owner,trash+"/restore",{})).code,200)
  assert.equal((await request(owner,trash+"/restore",{})).code,404)
  assert.equal((await request(viewer,path)).code,200)
  assert.equal(doc.title,"Weekly review")
  assert.equal(doc.audio.filename,"secret.webm")
  assert.equal(doc.transcript,"Draft")
  assert.equal(doc.minutes,"Notes")
  assert.equal(doc.recapText,"private")
  assert.equal((await request(owner,"/trash")).data.meetings.length,0)
})

test("restoration respects scheduling conflicts and keeps the item recoverable",async t=>{
  const {doc,request}=await fixture(t)
  Object.assign(doc,{startTime:"09:00",endTime:"10:00"})
  t.mock.method(User.collection,"updateOne",async()=>({matchedCount:1}))
  const url="/trash"+path
  assert.equal((await request(owner,url,{})).code,200)
  const otherSlot={...doc,_id:uid(),title:"Replacement",trashedAt:null}
  const find=t.mock.method(Meeting.collection,"findOne",async q=>[doc,otherSlot].find(sift(q))??null)
  assert.equal((await request(owner,url+"/restore",{})).code,409)
  assert.ok(doc.trashedAt)
  find.mock.restore()
  assert.equal((await request(owner,url+"/restore",{})).code,200)
})
