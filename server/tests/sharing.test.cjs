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
  for(const [model,rows] of [[Meeting,[doc]],[User,users]]){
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
  app.use(express.json(),require("cookie-parser")(),require("../dist/routes/sharingRoutes").sharingRouter)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await once(server,"listening")
  async function request(account,url,body){
    const response=await fetch("http://127.0.0.1:"+server.address().port+url,{
      method:body?"PUT":"GET",headers:{cookie:SESSION_COOKIE+"="+account.padEnd(64,"0"),"content-type":"application/json"},body:JSON.stringify(body)})
    const raw=await response.text()
    const data=raw.startsWith("{")?JSON.parse(raw):{}
    return {code:response.status,raw,data}
  }
  return {doc,request}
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
