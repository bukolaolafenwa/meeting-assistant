const test=require("node:test")
const assert=require("node:assert/strict")
const {validDay,extract,summarise,evidenceFor,validateInsights}=require("../dist/services/analytics")
const id="a".repeat(24)
const meeting={_id:id,title:"Review",date:"2026-12-24",minutes:"4. Decisions\n- Replace backup\n5. Action items\nTask: Repair\n7. Items requiring confirmation\n- Confirm price"}
test("strict dates and minute sections exclude placeholders and task lines",()=>{
  assert.ok(validDay("2028-02-29"))
  assert.ok(!validDay("2027-02-29"))
  assert.deepEqual(extract(meeting.minutes),[{kind:"Decision",text:"Replace backup"},{kind:"Issue",text:"Confirm price"}])
  assert.deepEqual(extract("4. Decisions\nNot specified.\n7. Items requiring confirmation\nNone"),[])
})
test("discard stale text and bound the newest excerpts",()=>{
  const stale=summarise({...meeting,recordingRevision:3,transcript:"old"})
  assert.equal(stale.notes,"")
  assert.deepEqual(stale.row.entries,[])
  const result=evidenceFor(Array.from({length:21},()=>summarise({...meeting,minutes:"x".repeat(2000)})))
  assert.equal(result.sources.length,20)
  assert.equal(result.eligible,21)
  assert.equal(result.sources[0].text.length,1100)
})
test("reject invented quotes and single-meeting recurring themes",()=>{
  const sources=[{id:"1",text:"Confirm price"},{id:"2",text:"Confirm price"}]
  const item={kind:"Recurring topic",text:"Price",references:[{source:1,quote:"Confirm price"}]}
  assert.throws(()=>validateInsights([item],sources))
  item.references.push({source:2,quote:"Confirm price"})
  assert.equal(validateInsights([item],sources)[0].references.length,2)
  item.references[0].quote="Fake price"
  assert.throws(()=>validateInsights([item],sources))
})

test("private reports, stale data, zero budget, concurrent generation and cache reuse",async t=>{
  const express=require("express"),app=express(), mock=(o,k,f)=>t.mock.method(o,k,f)
  const {Meeting}=require("../dist/models/Meeting")
  mock(require("../dist/middleware/requireAuth"),"requireAuth",(req,res,next)=>{
    if(!req.get("authorization"))return res.sendStatus(401)
    res.locals.user={id:req.get("authorization")};next()
  })
  const {Report,Register,analyticsRouter}=require("../dist/routes/analyticsRoutes")
  const chain=rows=>({select(){return this},sort(){return this},limit(){return this},lean:async()=>rows})
  mock(Meeting,"find",q=>chain(q.owner==="owner"?[meeting]:[]))
  mock(Register,"find",q=>{assert.ok(q.owner);return chain([])})
  let stored=null, blocked=true, attempts=0, failure=""
  mock(Report,"findOne",q=>chain(stored?.owner===q.owner&&stored._id===q._id?stored:null))
  mock(Report,"findOneAndUpdate",async(q,u)=>{
    assert.ok(q.$or&&q.owner)
    if(stored)throw {code:11000}
    stored={_id:q._id,owner:q.owner,...u.$set}
  })
  mock(Report,"updateOne",async(q,u)=>{
    if(failure==="storage") throw Error("Offline")
    assert.equal(q.lease,stored.lease);Object.assign(stored,u.$set);return {matchedCount:1}
  })
  mock(Report,"deleteOne",async()=>{stored=null})
  mock(require("../dist/services/budget"),"checkBudget",async()=>blocked?Response.json({error:{code:"APP_BUDGET",message:"Limit"}},{status:403}):undefined)
  const key=process.env.GROQ_API_KEY
  process.env.GROQ_API_KEY="mock"
  t.after(()=>{if(key===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=key})
  const raw=global.fetch
  mock(global,"fetch",async()=>{
    attempts++
    if(failure==="quota") return Response.json({error:{message:"Limit"}},{status:429})
    await new Promise(resolve=>setTimeout(resolve,70))
    const items=[{kind:"Possible issue",text:"Check pricing",references:[{source:1,passage:2}]}]
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({items})}}]})
  })
  app.use(express.json(),analyticsRouter)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await require("node:events").once(server,"listening")
  const request=async(body={},user="owner")=>{
    const res=await raw("http://127.0.0.1:"+server.address().port+"/",{method:"POST",
      headers:{"Content-Type":"application/json",authorization:user},body:JSON.stringify({from:"2026-12-01",to:"2026-12-31",...body})})
    return {code:res.status,...await res.json().catch(()=>({}))}
  }
  assert.equal((await request({},"")).code,401)
  assert.equal((await request({},"other")).rows.length,0)
  assert.equal((await request({generate:true,signature:"old"})).code,409)
  const generation={generate:true,signature:(await request()).signature}
  assert.equal((await request(generation)).code,403)
  assert.equal(attempts,0)
  blocked=false
  const results=await Promise.all([request(generation),request(generation)])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
  assert.match((await request()).report.items[0].references[0].quote,/Confirm price/)
  assert.equal((await request(generation)).report.items.length,1)
  assert.equal((await request({},"other")).report,undefined)
  assert.equal(attempts,1)
  stored=null
  failure="quota"
  assert.match((await request(generation)).message,/Groq rate or quota/)
  failure="storage"
  const preview=await request(generation)
  assert.equal(preview.report.unsaved,true)
  assert.equal(preview.report.items.length,1)
  assert.equal(preview.report.savedAt,undefined)
  assert.equal(attempts,3)
})

test("entry edits and recording measurements require matching meeting, account and revision",async t=>{
  const express=require("express"),app=express()
  const {Meeting}=require("../dist/models/Meeting")
  const {Register,analyticsRouter}=require("../dist/routes/analyticsRoutes")
  let saved
  t.mock.method(Meeting,"findOne",q=>({select:()=>({lean:async()=>q.owner==="owner"&&q._id===id?meeting:null})}))
  t.mock.method(Meeting,"updateOne",async q=>({matchedCount:Number(q.owner==="owner"&&q._id===id&&q.recordingRevision===3)}))
  t.mock.method(Register,"create",async e=>{saved=e})
  t.mock.method(Register,"updateOne",async q=>({matchedCount:Number(q.owner===saved.owner&&q.meeting===id&&q._id===saved._id&&q.version===saved.version)}))
  // Use the actual route handlers with a test identity in place of the session middleware.
  app.use(express.json(),(req,res,next)=>{res.locals.user={id:req.get("authorization")};next()})
  for(const layer of analyticsRouter.stack) if(layer.route&&layer.route.path!=="/")app.post(layer.route.path,layer.route.stack[0].handle)
  const server=app.listen(0,"127.0.0.1")
  t.after(()=>server.close())
  await require("node:events").once(server,"listening")
  const send=async(path,body,user="owner")=>(await fetch("http://127.0.0.1:"+server.address().port+path,{method:"POST",
    headers:{"Content-Type":"application/json",authorization:user},body:JSON.stringify({id,...body})})).status
  const issue=summarise(meeting).row.entries.find(e=>e.kind==="Issue")
  const state={key:issue.key,version:0,resolved:true}
  assert.equal(await send("/entry",state,"other"),404)
  assert.equal(await send("/entry",{...state,key:"fake"}),409)
  assert.equal(await send("/entry",state),204)
  assert.equal(saved.resolved,true)
  assert.equal(await send("/entry",{...state,version:9}),409)
  assert.equal(await send("/entry",{...state,version:1,resolved:false}),204)
  assert.equal(await send("/duration",{revision:2,seconds:20}),409)
  assert.equal(await send("/duration",{revision:3,seconds:20}),204)
  assert.equal(await send("/duration",{revision:3,seconds:-1}),400)
})

test("missing decisions alone do not count as unresolved issues",()=>{
  const notes="7. Items requiring confirmation\nNo explicit decisions or action items were captured; any future actions remain unspecified.\nConfirm the launch date."
  assert.deepEqual(extract(notes),[{kind:"Issue",text:"Confirm the launch date."}])
})
test("use saved passage text, keep independently verified findings and reject invented references",()=>{
  const {collectInsights}=require("../dist/services/analytics")
  const sources=[{id:"a",text:"Review\nConfirm   price."},{id:"b",text:"Confirm price next Monday."}]
  const valid={kind:"Recurring topic",text:"Price",references:[{source:1,passage:2},{source:2,passage:1}]}
  const invalid={...valid,references:[{source:2,passage:9}]}
  const result=collectInsights([valid,invalid],sources)
  assert.equal(result.omitted,1)
  assert.equal(result.items.length,1)
  assert.equal(result.items[0].references[0].quote,"Confirm   price.")
  assert.throws(()=>collectInsights([invalid],sources),/valid citations/)
  assert.deepEqual(collectInsights([],sources),{items:[],omitted:0})
})
