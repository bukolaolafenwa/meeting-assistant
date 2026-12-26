import {test} from "node:test";
import assert from "node:assert/strict";
import {scan,migrate} from "../src/recordingMigration.ts";

function fixture(t){
  const make=(revision,storage="local")=>({revision,storage,size:52,originalName:"audio.webm"});
  const files={a:[make(0)],b:[make(2,"gridfs"),make(1)]};
  const session={api:"",signal:new AbortController().signal,progress(){}};
  const copies=[];
  t.mock.method(globalThis,"fetch",async(path,opts)=>{
    assert.equal(opts.credentials,"include");
    if(path==="/api/meetings")return Response.json({meetings:[{id:"a"},{id:"b"}]});
    const [, , ,id, ,rev]=path.split("/");
    if(opts.method==="POST"){
      copies.push(path);
      files[id].find(row=>row.revision===Number(rev)).storage="gridfs";
      return new Response(null,{status:204});
    }
    return Response.json({mode:"gridfs",entries:files[id]});
  });
  return {session,copies};
}

test("scan is read-only, includes legacy and archived files and skips cloud copies",async t=>{
  const {session,copies}=fixture(t);
  const {local,cloud}=await scan(session);
  assert.equal(cloud,1);
  assert.equal(copies.length,0);
  await migrate(session,local,()=>false,()=>{});
  assert.deepEqual(copies,["/api/audio/a/history/0/copy","/api/audio/b/history/1/copy"]);
  assert.deepEqual(await scan(session),{local:[],cloud:3});
});
test("pause completes current recording and rescan resumes with remaining files",async t=>{
  const {session,copies}=fixture(t);
  let pause=false;
  await migrate(session,(await scan(session)).local,()=>pause,()=>{pause=true});
  assert.equal(copies.length,1);
  assert.deepEqual((await scan(session)).local.map(x=>x.id),["b"]);
});
test("an unverified copy stops before starting another file",async t=>{
  const {session}=fixture(t);
  const {local}=await scan(session);
  let writes=0;
  t.mock.method(globalThis,"fetch",async(_,opts)=>{
    if(opts.method==="POST"){writes++;return new Response(null,{status:204});}
    return Response.json({entries:[]});
  });
  await assert.rejects(migrate(session,local,()=>false,()=>assert.fail()),/confirmed/);
  assert.equal(writes,1);
});
