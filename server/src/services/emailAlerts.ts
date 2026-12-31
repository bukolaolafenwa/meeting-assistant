import {reminderMessage} from "./reminderLinks"
import {Schema,model} from "mongoose"
import {assignedTasks} from "./assignments"
import {Meeting} from "../models/Meeting"
import {User} from "../models/User"
import {meetingAlert} from "./schedule"

export const Alerts=model("EmailAlerts",new Schema({
  _id:{type:String,required:true}, email:{type:String,required:true},
  verified:{type:Boolean,default:false}, codeHash:String, expires:Date, requested:Date, guesses:Number,
  invitations:{type:Boolean,default:false},
  assignments:{type:Boolean,default:false}, deadlines:{type:Boolean,default:false}, meetings:{type:Boolean,default:false},
  revision:{type:Number,default:0}, seen:[String], lastAttempt:Date, outcome:String
},{versionKey:false}))

export function configured(){
  return process.env.EMAIL_NOTIFICATIONS_ENABLED==="true" && !!process.env.BREVO_API_KEY?.trim()
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.EMAIL_FROM??"")
}

// Keep addresses, provider responses, codes and meeting content out of logs.
export async function deliver(email:string,subject:string,textContent:string,report?:(hint:string)=>void,htmlContent?:string){
  if(!configured())return false
  try{
    const response=await fetch("https://api.brevo.com/v3/smtp/email",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{"api-key":process.env.BREVO_API_KEY!.trim(),"Content-Type":"application/json"},
      body:JSON.stringify({sender:{name:process.env.BREVO_SENDER_NAME||"Meeting Assistant",email:process.env.EMAIL_FROM},
        to:[{email}],subject,textContent,htmlContent})
    })
    if(response.status===201){
      await response.body?.cancel().catch(()=>{})
      return true
    }
    const payload=await response.json().catch(()=>null) as {code?:unknown;message?:unknown}|null
    const message=typeof payload?.message==="string"?payload.message:""
    const hint=/unauthori[sz]ed ip|ip address|whitelist|allowlist/i.test(message)?"Check Brevo IP authorisation.":
      /sender|from address/i.test(message)?"Check EMAIL_FROM and the verified sender in Brevo.":
      /credit|quota/i.test(message)?"Check your transactional email quota.":
      /not activated|not active|suspended/i.test(message)?"Check transactional email activation in Brevo.":
      response.status===401?"Check the Brevo API key and IP authorisation.":
      response.status===403?"Check Brevo account permissions and IP authorisation.":
      response.status===429?"Rate limited. Wait before retrying.":
      response.status>=500?"Brevo service error. Check delivery logs before retrying.":
      "Check the sender, recipient and transactional email settings."
    const code=typeof payload?.code==="string"&&["unauthorized","permission_denied","invalid_parameter",
      "missing_parameter","not_enough_credits","too_many_requests","invalid_request","account_under_validation"].includes(payload.code)
      ?" ("+payload.code+")":""
    const note="Brevo HTTP "+response.status+code+". "+hint
    console.warn("[email]",note)
    report?.(note)
    return false
  }catch(error){
    const note=error instanceof Error&&error.name==="TimeoutError"
      ?"Brevo timed out. Check your inbox before retrying."
      :"Could not reach Brevo. Check the server network and TLS connection."
    console.warn("[email]",note)
    report?.(note)
    return false
  }
}

type Flags={assignments:boolean;deadlines:boolean;meetings:boolean}
type Task={assignmentId:string;due:string;status:string}
type Slot={_id:unknown;date:string;startTime:string;endTime:string;remindMinutes:number}
const day=(time:number)=>new Date(time+3600000).toISOString().slice(0,10)

// Only server-generated labels and identifiers go into the email.
export function plan(flags:Flags,seen:string[],tasks:Task[],slots:Slot[],now:number){
  const prior=new Set(seen)
  const keys=new Set<string>()
  const counts=new Map<string,number>()
  const updates=new Map<string,string[]>()
  function add(key:string,label:string,target:string){
    if(keys.has(key))return
    keys.add(key)
    if(prior.has(key))return
    updates.set(target,[...(updates.get(target)??[]),label])
    counts.set(label,(counts.get(label)??0)+1)
  }
  for(const task of tasks){
    if(task.status==="Done")continue
    if(flags.assignments)add("task/"+task.assignmentId,"Assignments","task-"+task.assignmentId)
    if(!flags.deadlines||!task.due)continue
    const label=task.due<day(now)?"Overdue":task.due===day(now)?"Due today":task.due===day(now+86400000)?"Due tomorrow":""
    if(label)add([task.assignmentId,task.due,label].join("/"),label,"task-"+task.assignmentId)
  }
  if(flags.meetings)for(const slot of slots){
    if(meetingAlert({...slot,title:""},now))add([slot._id,slot.date,slot.startTime].join("/"),"Upcoming meetings","meeting-"+slot._id)
  }
  return {updates,keys:[...keys],lines:[...counts].map(([label,n])=>label+": "+n)}
}

export async function sweep(){
  if(!configured())return
  const cursor=Alerts.find({verified:true,$or:[{assignments:true},{meetings:true},{deadlines:true}]}).lean().cursor()
  for await(const prefs of cursor){
    try{
      const account=prefs._id
      const now=Date.now()
      if(prefs.lastAttempt && now-prefs.lastAttempt.getTime()<60000)continue
      const tasks=prefs.assignments||prefs.deadlines?await assignedTasks(account):[]
      const slots=prefs.meetings?await Meeting.find({owner:account,remindMinutes:{$gt:0},
        date:{$in:[day(now),day(now+86400000)]}}).select("date startTime endTime remindMinutes").lean():[]
      const {keys,lines,updates}=plan(prefs,prefs.seen,tasks,slots,Date.now())
      if(!lines.length&&keys.length===prefs.seen.length)continue
      if(!await User.exists({_id:account,email:prefs.email}))continue
      // Claim before contacting Brevo. Never repeat an ambiguous network submission.
      const filter={_id:account,revision:prefs.revision,verified:true,email:prefs.email}
      const claim=await Alerts.updateOne(filter,{$inc:{revision:1},$set:{seen:keys,
        ...(lines.length?{lastAttempt:new Date(now),outcome:"Unconfirmed"}:{})}})
      if(!claim.matchedCount||!lines.length)continue
      const message=reminderMessage(lines,updates)
      const ok=await deliver(prefs.email,"Meeting Assistant reminders",message.textContent,undefined,message.htmlContent)
      await Alerts.updateOne({_id:account,lastAttempt:new Date(now)},{$set:{outcome:ok?"Accepted by Brevo":"Failed or unconfirmed"}})
    }catch{console.warn("Could not check one email subscription.")}
  }
}

export function startAlerts(){
  if(!configured())return
  async function tick(){
    try{await sweep()}catch{console.warn("Email reminder scan failed.")}
    finally{setTimeout(tick,60000).unref()}
  }
  void tick()
}
