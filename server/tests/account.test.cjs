const test=require("node:test")
const assert=require("node:assert/strict")
const express=require("express")
const {once}=require("node:events")
const argon=require("argon2")
const {Types}=require("mongoose")
const sift=require("node:module").createRequire(require.resolve("mongoose"))("sift")
const {authRouter}=require("../dist/routes/authRoutes")
const {profile,deviceName}=require("../dist/routes/accountRoutes")
const {User}=require("../dist/models/User")
const {Session}=require("../dist/models/Session")
const mail=require("../dist/services/emailAlerts")
const {SESSION_COOKIE,hashSessionToken}=require("../dist/config/session")
const details={accountEmail:"ada@example.org",name:"Ada",organisation:"Studio",jobTitle:"Teacher",bio:"Notes",avatar:"",shareAvatar:false,revision:0}
const email="ada@example.org",password="my new passphrase for a test"
const token="1".repeat(64)
test("profile allowlist, dimensions, display name and device labels",()=>{
  assert.equal(profile({...details,passwordHash:"bad"}).passwordHash,undefined)
  assert.equal(profile({...details,name:" "}),undefined)
  assert.equal(profile({...details,avatar:"https://example.org"}),undefined)
  assert.equal(profile({...details,avatar:"A".repeat(36864)}).avatar.length,36864)
  assert.equal(deviceName("Macintosh Chrome/1"),"Chrome on Mac")
})
async function fixture(t){
  const owner={_id:new Types.ObjectId(),email,name:"Initial",passwordHash:"secret"}
  const other=new Types.ObjectId()
  const sessions=[token,"2".repeat(64),"3".repeat(64)].map((s,i)=>({_id:new Types.ObjectId(),userId:i===2?other:owner._id,
    tokenHash:hashSessionToken(s),createdAt:new Date(),expiresAt:new Date(Date.now()+60000)}))
  const alerts=[{_id:String(owner._id),email,verified:true}]
  const messages=[]
  t.mock.method(mail,"configured",()=>true)
  t.mock.method(mail,"deliver",async(...args)=>{messages.push(args);return true})
  for(const [model,rows] of [[User,[owner]],[Session,sessions],[mail.Alerts,alerts]]){
    t.mock.method(model.collection,"findOne",async filter=>rows.find(sift(filter))??null)
    t.mock.method(model.collection,"find",filter=>({toArray:async()=>rows.filter(sift(filter))}))
    t.mock.method(model.collection,"deleteOne",async filter=>{
      const i=rows.findIndex(sift(filter))
      if(i>=0)rows.splice(i,1)
      return {deletedCount:i>=0?1:0}
    })
  }
  t.mock.method(User.collection,"updateOne",async(filter,u)=>{
    if(!sift(filter)(owner))return {modifiedCount:0}
    Object.assign(owner,u.$set)
    for(const k in u.$inc)owner[k]=(owner[k]||0)+u.$inc[k]
    for(const k in u.$unset)delete owner[k]
    return {modifiedCount:1}
  })
  const app=express()
  app.use(express.json(),require("cookie-parser")(),authRouter)
  const server=app.listen(0,"127.0.0.1")
  await once(server,"listening")
  t.after(()=>server.close())
  async function call(path="",body,method=body?"POST":"GET",cookie=token){
    const r=await fetch("http://127.0.0.1:"+server.address().port+"/account"+path,{
      method,headers:{"Content-Type":"application/json",Cookie:SESSION_COOKIE+"="+cookie},body:JSON.stringify(body)})
    return {status:r.status,...await r.json().catch(()=>({}))}
  }
  return {call,owner,sessions,alerts,messages}
}
test("legacy sessions, private response, profile revision and session isolation",async t=>{
  const {call,owner,sessions}=await fixture(t)
  assert.equal((await call("",undefined,"GET","")).status,401)
  const me=await call()
  assert.equal(me.sessions.length,2)
  assert.equal(me.sessions[0].current,true)
  assert.equal(me.sessions[0].tokenHash,undefined)
  assert.equal(me.passwordHash,undefined)
  assert.equal((await call("",{...details,email:"new@example.org"},"PATCH")).status,200)
  assert.equal(owner.email,email)
  assert.equal((await call("",details,"PATCH")).status,409)
  await call("/sessions/"+sessions[2]._id,undefined,"DELETE")
  assert.equal(sessions.length,3)
  await call("/sessions/"+sessions[1]._id,undefined,"DELETE")
  assert.equal(sessions.length,2)
  assert.equal((await call("/logout-all",{})).status,200)
  assert.equal((await call()).status,401)
})
test("no delivery for unknown or unverified accounts",async t=>{
  const {call,messages,alerts}=await fixture(t)
  alerts[0].verified=false
  const response=await call("/forgot",{email})
  assert.deepEqual(response,await call("/forgot",{email:"absent@example.org"}))
  assert.equal(response.validForSeconds,900)
  assert.equal(response.resendSeconds,120)
  await new Promise(r=>setImmediate(r))
  assert.equal(messages.length,0)
})
test("recovery cooldown, expiry, single use, password replacement and session revocation",async t=>{
  const {call,owner,messages}=await fixture(t)
  await call("/forgot",{email})
  await call("/forgot",{email})
  await new Promise(r=>setImmediate(r))
  assert.equal(messages.length,1)
  const code=messages[0][2].match(/[a-f0-9]{32}/)[0]
  assert.notEqual(code,owner.recoveryHash)
  const until=owner.recoveryUntil
  owner.recoveryUntil=new Date(0)
  assert.equal((await call("/reset",{email,password,code})).status,400)
  owner.recoveryUntil=until
  assert.equal((await call("/reset",{email,password,code})).status,200)
  assert.equal(await argon.verify(owner.passwordHash,password),true)
  assert.equal((await call("/reset",{email,password,code})).status,400)
  assert.equal((await call()).status,401)
})
test("password change requires current password and ends both sessions",async t=>{
  const {call,owner}=await fixture(t)
  const current="different passphrase"
  owner.passwordHash=await argon.hash(current)
  assert.equal((await call("/password",{password,current:"wrong"})).status,400)
  assert.equal((await call("/password",{password,current})).status,200)
  assert.equal((await call()).status,401)
  assert.equal((await call("",undefined,"GET","2".repeat(64))).status,401)
})
