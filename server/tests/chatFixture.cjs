// HTTP test fixture. No network calls to providers or account database.
module.exports=async function fixture(t){
  const express=require("express");
  const app=express();
  const {Meeting}=require("../dist/models/Meeting");
  const auth=require("../dist/middleware/requireAuth");
  const {Conversation}=require("../dist/services/chats");
  const id="a".repeat(24), rows=new Map(), provider=[];
  const hidden=[];
  const mock=(o,k,f)=>t.mock.method(o,k,f);
  mock(auth,"requireAuth",(req,res,next)=>{
    const user=req.get("authorization");
    if(!user) return res.sendStatus(401);
    res.locals.user={id:user};next();
  });
  mock(Meeting,"find",q=>{
    const chain={select:()=>chain,sort:()=>chain,lean:async()=>q.trashedAt?hidden:q._id.$in.map(_id=>({
      _id,title:"Test",date:"2026-12-01",transcript:"Generator backup assigned to Bukola."
    }))};
    return chain;
  });
  mock(Meeting,"countDocuments",async()=>1);
  function matches(q,r){
    return !!r && ["_id","owner","version","lock","ids"].every(k=>q[k]===undefined ||
      JSON.stringify(q[k])===JSON.stringify(r[k])) && (!q.$or || !r.lock);
  }
  mock(Conversation,"create",async row=>rows.set(row._id,row));
  mock(Conversation,"find",q=>{
    const chain={select:()=>chain,sort:()=>chain,skip:()=>chain,limit:()=>chain,
      lean:async()=>[...rows.values()].filter(require("node:module").createRequire(require.resolve("mongoose"))("sift")(q)).map(({turns,...rest})=>rest)};
    return chain;
  });
  mock(Conversation,"findOne",q=>({select:()=>({lean:async()=>matches(q,rows.get(q._id))?rows.get(q._id):null})}));
  mock(Conversation,"findOneAndUpdate",(q,update)=>({lean:async()=>{
    const row=rows.get(q._id);
    if(!matches(q,row)) return null;
    Object.assign(row,update.$set);
    return row;
  }}));
  mock(Conversation,"updateOne",async(q,u)=>{
    const r=rows.get(q._id);
    if(!matches(q,r)) return {matchedCount:0};
    if(u.$push){r.turns.push(u.$push.turns);r.version++;}
    delete r.lock;
    return {matchedCount:1};
  });
  mock(Conversation,"deleteOne",async q=>({deletedCount:matches(q,rows.get(q._id)) && rows.delete(q._id)?1:0}));
  mock(require("../dist/services/budget"),"checkBudget",async()=>undefined);
  const previous=process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY="mock";
  t.after(()=>{if(previous===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=previous;});
  const raw=global.fetch;
  mock(global,"fetch",async(url,init)=>{
    provider.push(JSON.parse(JSON.parse(init.body).messages[1].content));
    const content=JSON.stringify({claims:[{answer:"Bukola",source:1,quote:"assigned to Bukola"}]});
    return Response.json({choices:[{finish_reason:"stop",message:{content}}]});
  });
  app.use(express.json(),require("../dist/routes/questionRoutes").questionRouter);
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await require("node:events").once(server,"listening");
  const request=async(path,body,user="owner",method=body?"POST":"GET")=>{
    const res=await raw("http://127.0.0.1:"+server.address().port+path,{method,
      headers:{"Content-Type":"application/json",authorization:user},body:JSON.stringify(body)});
    return {code:res.status,...await res.json().catch(()=>({}))};
  };
  return {id,provider,request,hidden};
};
