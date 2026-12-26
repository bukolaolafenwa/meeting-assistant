import { connection } from "mongoose";
import { localDate } from "./reminders";

const keys=["groqDay","groqMonth","speechDay","speechMonth"] as const;
type Limits=Record<typeof keys[number],number|null>;
type State={
  _id:string; revision:number; version:number; day:string;
  limits:Limits; used:Record<keyof Limits,number>;
};
type Provider="groq"|"speech";
export function validLimits(value:unknown):value is Limits {
  if(!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).length!==4) return false;
  return keys.every(k=>{
    const n=(value as Limits)[k];
    return n===null || (Number.isSafeInteger(n) && n>=0 && n<=100000000);
  });
}

export function calendar(state:State, day:string):State {
  if(state.day===day) return state;
  if(state.day>day) throw Error("Budget clock out of sync");
  const sameMonth=day.slice(0,7)===state.day.slice(0,7);
  return {...state,day,used:{groqDay:0,speechDay:0,
    groqMonth:sameMonth?state.used.groqMonth:0,speechMonth:sameMonth?state.used.speechMonth:0}};
}

function store(){
  if(!connection.db || connection.readyState!==1) throw Error("No budget storage");
  return connection.db.collection<State>("ai_budgets");
}

export async function readBudget(owner:string, db=store()){
  let state=await db.findOne({_id:owner});
  if(!state){
    const initial:State={_id:owner,revision:0,version:0,day:localDate("Africa/Lagos")!,
      limits:{groqDay:null,groqMonth:null,speechDay:null,speechMonth:null},
      used:{groqDay:0,groqMonth:0,speechDay:0,speechMonth:0}};
    try { await db.insertOne(initial); state=initial; }
    catch(e){
      if((e as {code?:number}).code!==11000) throw e;
      state=await db.findOne({_id:owner});
      if(!state) throw e;
    }
  }
  if(!validLimits(state.limits) || keys.some(k=>!Number.isSafeInteger(state.used[k]) || state.used[k]<0))
    throw Error("Invalid budget");
  return calendar(state,localDate("Africa/Lagos")!);
}

export async function saveBudget(owner:string,version:number,limits:Limits,db=store()){
  // A settings edit invalidates any pending reads, without resetting usage.
  const result=await db.updateOne({_id:owner,version},
    {$set:{limits},$inc:{version:1,revision:1}});
  return result.matchedCount===1;
}

export async function reserve(owner:string,provider:Provider,amount:number,db=store()){
  if(!Number.isSafeInteger(amount) || amount<=0) throw Error("Invalid amount");
  for(let i=0;i<12;i++){
    const state=await readBudget(owner,db);
    for(const period of ["Day","Month"] as const){
      const key=`${provider}${period}` as const;
      const cap=state.limits[key];
      state.used[key]+=amount;
      if(cap!==null && state.used[key]>cap) return false;
    }
    // One conditional write reserves both periods across tabs and server instances.
    const result=await db.updateOne({_id:owner,revision:state.revision},
      {$set:{day:state.day,used:state.used},$inc:{revision:1}});
    if(result.matchedCount===1) return true;
  }
  throw Error("Budget busy");
}

export async function checkBudget(owner:string,provider:Provider,amount:number){
  try {
    if(await reserve(owner,provider,amount)) return;
    return Response.json({error:{code:"APP_BUDGET",message:"Account limit reached."}},{status:403});
  } catch {
    return Response.json({error:{code:"APP_BUDGET_UNAVAILABLE",message:"Cannot verify budget."}},{status:403});
  }
}

export function budgetMessage(err:unknown){
  const code=(err as {code?:string}|null)?.code;
  if(code==="APP_BUDGET") return "Groq request limit reached. Check AI usage → Budget limits.";
  if(code==="APP_BUDGET_UNAVAILABLE") return "Could not check your budget. Try again later.";
}
