const test=require("node:test");
const assert=require("node:assert/strict");
const {validLimits,readBudget,saveBudget,reserve,calendar,budgetMessage}=require("../dist/services/budget");
const {groqFetch,speechFetch}=require("../dist/services/aiUsage");
const empty={groqDay:null,groqMonth:null,speechDay:null,speechMonth:null};

function memory(){
  const docs=new Map();
  return {
    async findOne({_id}){return structuredClone(docs.get(_id)??null)},
    async insertOne(row){
      if(docs.has(row._id)) throw Object.assign(Error(),{code:11000});
      docs.set(row._id,structuredClone(row));
    },
    async updateOne(query,change){
      const row=docs.get(query._id);
      if(!row||Object.entries(query).some(([k,v])=>row[k]!==v)) return {matchedCount:0};
      Object.assign(row,structuredClone(change.$set));
      for(const [k,v] of Object.entries(change.$inc)) row[k]+=v;
      return {matchedCount:1};
    }
  };
}

test("limits accept zero and unlimited, rejecting partial or unsafe values",()=>{
  assert.ok(validLimits({...empty,groqDay:0}));
  for(const x of [1.5,-1,undefined,"1",true,100000001]) assert.ok(!validLimits({...empty,groqDay:x}));
  assert.ok(!validLimits({...empty,other:1}));
});

test("calendar resets daily and monthly counters separately",()=>{
  const state={day:"2026-12-30",used:{groqDay:1,groqMonth:5,speechDay:8,speechMonth:20}};
  assert.deepEqual(calendar(state,"2026-12-31").used,{...state.used,groqDay:0,speechDay:0});
  assert.deepEqual(Object.values(calendar(state,"2027-01-01").used),[0,0,0,0]);
});

async function checks(db){
  const owner="a";
  await readBudget(owner,db);
  assert.ok(await saveBudget(owner,0,{...empty,groqDay:1,speechMonth:100},db));
  assert.equal(await saveBudget(owner,0,empty,db),false);
  const requests=await Promise.all(Array.from({length:8},()=>reserve(owner,"groq",1,db)));
  assert.equal(requests.filter(Boolean).length,1);
  assert.equal(await reserve(owner,"speech",101,db),false);
  assert.ok(await reserve(owner,"speech",100,db));
  assert.ok(await reserve("other","groq",1,db));
  assert.ok(await saveBudget(owner,1,{...empty,groqMonth:1,speechDay:0},db));
  assert.equal(await reserve(owner,"groq",1,db),false);
  assert.equal(await reserve(owner,"speech",1,db),false);
  assert.equal((await readBudget(owner,db)).used.speechDay,100);
}
test("concurrent last slot, account isolation, stale settings and independent units",()=>checks(memory()));

test("MongoDB budget reservations",{skip:!process.env.TEST_LOCAL_MONGO_PORT},async t=>{
  const mongoose=require("mongoose");
  const port=Number(process.env.TEST_LOCAL_MONGO_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  const dbName="budget_test_"+new mongoose.Types.ObjectId();
  await mongoose.connect("mongodb://127.0.0.1:"+port,{dbName});
  t.after(async()=>{
    if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await checks(mongoose.connection.db.collection("ai_budgets"));
});

test("paused providers and unavailable storage send no upstream requests",async t=>{
  const conn=require("mongoose").connection;
  const db=memory();
  const prior=conn.db;
  conn.db={collection:()=>db};
  Object.defineProperty(conn,"readyState",{value:1,configurable:true});
  t.after(()=>{delete conn.readyState; conn.db=prior;});
  const mock=t.mock.method(global,"fetch",async()=>{throw Error("unexpected")});
  await readBudget("user");
  await saveBudget("user",0,{...empty,groqDay:0,speechMonth:0});
  const {OpenAI}=require("openai");
  const sdk=new OpenAI({apiKey:"test",baseURL:"https://api.groq.com/openai/v1",fetch:groqFetch("user","Minutes")});
  await assert.rejects(sdk.chat.completions.create({model:"test",messages:[]}),err=>!!budgetMessage(err));
  assert.equal((await speechFetch("user","minutes",3,"mock",{})).headers.get("x-app-budget"),"blocked");
  conn.db=undefined;
  const blocked=await groqFetch("user","Meeting Q&A")("https://api.groq.com/test");
  assert.equal((await blocked.json()).error.code,"APP_BUDGET_UNAVAILABLE");
  assert.equal(mock.mock.callCount(),0);
});
