import type { ClientSession } from "mongoose";
import { User } from "../models/User";
import { Meeting } from "../models/Meeting";

type Slot = {startTime:string; endTime:string; remindMinutes:number};
type Plan = Slot & {dates:string[]};
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

// Dates and wall-clock values are in WAT (UTC+1), including all repeats.
export function schedule(date:string, input:Record<string,unknown>, editing=false):Plan|null {
  const {startTime="",endTime="",remindMinutes=0,repeat="none",count=1}=input;
  const first=new Date(date+"T00:00:00Z");
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(date) || !Number.isFinite(+first) ||
      first.toISOString().slice(0,10)!==date || typeof startTime!=="string" || typeof endTime!=="string" ||
      typeof remindMinutes!=="number" || ![0,5,10,15,30,60,1440].includes(remindMinutes)) return null;
  if (startTime || endTime) {
    if (!clock.test(startTime) || !clock.test(endTime) || startTime>=endTime) return null;
  } else if (remindMinutes) return null;
  if (typeof count!=="number" || !Number.isInteger(count) || count<1 || count>26 ||
      typeof repeat!=="string" || !["none","daily","weekly","fortnightly","monthly"].includes(repeat) ||
      (repeat==="none" ? count!==1 : count<2 || editing)) return null;
  const dates:string[]=[];
  for(let i=0;i<count;i++){
    const d=new Date(first);
    if(repeat==="monthly"){
      // Anchor to the original day, so Jan 31 -> Feb 28 -> Mar 31.
      d.setUTCMonth(first.getUTCMonth()+i+1,0);
      d.setUTCDate(Math.min(first.getUTCDate(),d.getUTCDate()));
    } else d.setUTCDate(first.getUTCDate()+i*(repeat==="daily"?1:repeat==="weekly"?7:14));
    if(d.getUTCFullYear()>9999) return null;
    dates.push(d.toISOString().slice(0,10));
  }
  return {dates,startTime,endTime,remindMinutes};
}

export class ScheduleConflict extends Error {}

// On Atlas the first write serialises overlapping scheduling requests for this account.
// MongoDB can retry the transaction, so keep HTTP responses outside the callback.
export async function reserve<T>(owner:string, plan:Plan, exclude:string|undefined,
  save:(session:ClientSession|null)=>Promise<T>):Promise<T> {
  if (!plan.startTime && plan.dates.length===1) return save(null);
  return Meeting.db.transaction(async session=>{
    if(plan.startTime){
      const lock=await User.updateOne({_id:owner},{$inc:{calendarRevision:1}},{session,timestamps:false});
      if(!lock.matchedCount) throw new Error("Account unavailable");
      const warning=await conflict(owner,plan,session,exclude);
      if(warning) throw new ScheduleConflict(warning);
    }
    return save(session);
  });
}

async function conflict(owner:string, plan:Plan, session:ClientSession, exclude?:string) {
  if (!plan.startTime) return "";
  const match=await Meeting.findOne({
    owner, date:{$in:plan.dates}, ...(exclude ? {_id:{$ne:exclude}} : {}),
    startTime:{$lt:plan.endTime}, endTime:{$gt:plan.startTime},
  }).session(session).select("title date startTime endTime").sort({date:1,startTime:1}).lean();
  return match ? `Time conflict with “${match.title}” on ${match.date} (${match.startTime}–${match.endTime} WAT). Choose another time.` : "";
}

export function meetingAlert(m:Slot & {date:string;title:string;_id:unknown},now=Date.now()){
  if(!m.remindMinutes || !m.startTime) return;
  const start=Date.parse(m.date+"T"+m.startTime+":00+01:00");
  if(!Number.isFinite(start) || now>=start || start-now>m.remindMinutes*60000) return;
  return {meetingId:String(m._id),title:m.title,id:"start-"+m.startTime,task:m.title,owner:"",
    due:m.date,status:"Open",meetingTime:m.startTime+"–"+m.endTime+" WAT"};
}
