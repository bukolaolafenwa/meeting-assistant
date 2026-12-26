const test=require("node:test");
const assert=require("node:assert/strict");
const {collector,parseSearch}=require("../dist/services/globalSearch");
const meeting={_id:"m",date:"2026-12-19",title:"Safety review",attendees:"David",agenda:"Check batteries",
  actions:[{task:"Inform management",owner:"Bukola",status:"Open"}],
  transcript:"generator backup",segments:[{text:"generator backup",cleaned:"Generator backup.",speaker:"Peter",start:24}],
  minutesSourceTranscript:"generator backup",minutes:"Purchase fuel",recapSourceMinutes:"Purchase fuel",recapText:"Approved"};
function find(query,field="all",doc=meeting){
  const result=collector(parseSearch({query,field}));
  result.visit(doc);
  return result.finish();
}

test("reject malformed ranges, injection objects and excessive input",()=>{
  for(const extra of [{from:"2026-02-29"},{to:"2026-02-01",from:"2026-03-01"},{field:"owner"},
    {query:{$ne:""}},{page:-1},{query:"a".repeat(201)},{query:'""'}])
    assert.equal(parseSearch({query:"fuel",...extra}),null);
  assert.ok(parseSearch({query:"fuel",from:"2024-02-29",to:"2024-02-29"}));
  assert.equal(find(".*").count,0);
});

test("saved fields, speaker and owner filters, literal punctuation and timestamps",()=>{
  for(const [field,query] of Object.entries({title:"safety",agenda:"batteries",attendees:"David",
    minutes:"purchase",recap:"approved",tasks:"inform",owners:"BUKOLA",speakers:"Peter"}))
    assert.equal(find(query,field).count,1);
  assert.equal(find("inform","owners").count,0);
  assert.equal(find("backup generator","transcript").hits[0].jump.seconds,24);
  assert.equal(find('"backup generator"').count,0);
  assert.equal(find("generator backup.").hits[0].jump.cleaned,true);
  assert.equal(find("a+b","title",{...meeting,title:"A+B"}).count,1);
  assert.equal(find("generator","all",{...meeting,segments:[{text:"generator",start:0}]}).hits[0].jump.seconds,0);
});

test("older recordings carry a warning and never link to new audio",()=>{
  const old={...meeting,recordingRevision:2};
  assert.ok(find("generator","all",old).hits.every(h=>h.review && !h.jump));
  assert.ok(find("approved","recap",old).hits[0].review);
});

test("exact phrases rank above scattered words and pages are stable",()=>{
  for(const page of [1,2]){
    const c=collector(parseSearch({query:"staff meeting",page}));
    for(let i=0;i<12;i++) c.visit({...meeting,_id:i,title:i===11?"staff meeting":"staff annual meeting"});
    const r=c.finish();
    assert.equal(r.count,12);
    assert.equal(r.hits[0].id,page===1?"11":"9");
  }
});

test("HTTP search requires login, scopes owner and inclusive dates and returns only excerpts",async t=>{
  const express=require("express");
  const {Meeting}=require("../dist/models/Meeting");
  const auth=require("../dist/middleware/requireAuth");
  t.mock.method(auth,"requireAuth",(req,res,next)=>{
    if(!req.headers.authorization) return res.sendStatus(401);
    res.locals.user={id:"my-account"};next();
  });
  let filter;
  t.mock.method(Meeting,"find",q=>{
    filter=q;
    const chain={select:()=>chain,sort:()=>chain,lean:()=>chain,cursor:()=>({
      async *[Symbol.asyncIterator](){yield {...meeting,transcript:"private",audio:{filename:"secret"}};},async close(){}
    })};
    return chain;
  });
  const app=express();
  app.use(express.json(),require("../dist/routes/searchRoutes").searchRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const post=logged=>fetch("http://127.0.0.1:"+server.address().port,{method:"POST",
    headers:{"Content-Type":"application/json",...(logged?{authorization:"mock"}:{})},
    body:JSON.stringify({query:"Bukola",owner:"other",from:meeting.date,to:meeting.date})});
  assert.equal((await post(false)).status,401);
  const response=await post(true);
  assert.equal(response.status,200);
  assert.deepEqual(filter,{owner:"my-account",date:{$gte:meeting.date,$lte:meeting.date}});
  assert.match(response.headers.get("cache-control"),/no-store/);
  const data=await response.json();
  assert.equal(data.count,1);
  assert.doesNotMatch(JSON.stringify(data),/private|secret/);
});
