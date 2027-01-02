import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from "node:crypto"
import {Schema,model} from "mongoose"
import {Meeting} from "../models/Meeting"
import {appOrigin} from "./reminderLinks"

export const scope="https://www.googleapis.com/auth/calendar.app.created"
const base="https://www.googleapis.com/calendar/v3/calendars"
const zone="Africa/Lagos"
export const digest=(s:string)=>createHash("sha256").update(s).digest("hex")
export function config(){
  const {GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:secret,GOOGLE_REDIRECT_URI:redirect,GOOGLE_TOKEN_KEY:key}=process.env
  if(!id||!secret||!redirect||!key||!/^[0-9a-f]{64}$/i.test(key)||!appOrigin())return
  try{
    const url=new URL(redirect)
    if(redirect!==url.origin+"/api/google-calendar/callback"||
      !(url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1"].includes(url.hostname)))return
    return {id,secret,redirect,key:Buffer.from(key,"hex")}
  }catch{return}
}

export function seal(owner:string,value:string){
  const iv=randomBytes(12)
  const cipher=createCipheriv("aes-256-gcm",config()!.key,iv)
  cipher.setAAD(Buffer.from(owner))
  return Buffer.concat([iv,cipher.update(value,"utf8"),cipher.final(),cipher.getAuthTag()]).toString("base64url")
}
export function unseal(owner:string,value:string){
  const buf=Buffer.from(value,"base64url")
  const decipher=createDecipheriv("aes-256-gcm",config()!.key,buf.subarray(0,12))
  decipher.setAAD(Buffer.from(owner))
  decipher.setAuthTag(buf.subarray(-16))
  return Buffer.concat([decipher.update(buf.subarray(12,-16)),decipher.final()]).toString("utf8")
}

export const Consent=model("CalendarConsent",new Schema({
  _id:String,session:String,state:String,verifier:String,expires:{type:Date,expires:0}
},{versionKey:false}))
const mapping=new Schema({
  meeting:{type:String,required:true},event:{type:String,required:true},hash:String,manual:Boolean,paused:Boolean,removing:Boolean
},{_id:false})
export const Calendar=model("GoogleCalendar",new Schema({
  _id:{type:String,required:true},subject:String,email:String,calendar:String,credential:String,
  owned:Boolean,accepted:Boolean,links:[mapping],checked:Date,problem:String,reconnect:Boolean,
  lock:String,until:Date
},{versionKey:false}))

export class GoogleError extends Error {
  status:number
  constructor(status:number){
    super(status===401?"Reconnect your Google account.":status===403?"Check Calendar API access and quota.":
      status===429?"Google rate limit reached. Try again later.":"Google Calendar could not complete the request. Try again.")
    this.status=status
  }
}
export async function google(url:string,init:RequestInit){
  const r=await fetch(url,{...init,redirect:"error",signal:AbortSignal.timeout(10000)})
  if(r.status===204)return {}
  const data=await r.json().catch(()=>null)
  if(!r.ok||!data)throw new GoogleError(data?.error==="invalid_grant"?401:r.status)
  return data
}
export async function tokens(values:Record<string,string>){
  const cfg=config()!
  const data=await google("https://oauth2.googleapis.com/token",{method:"POST",
    body:new URLSearchParams({client_id:cfg.id,client_secret:cfg.secret,...values})})
  if(!data.access_token)throw new GoogleError(401)
  return data
}
export function request(access:string,path:string,method="GET",body?:object){
  return google(base+path,{method,headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined})
}
export async function provision(access:string,previous?:string){
  if(previous){
    try{await request(access,"/"+encodeURIComponent(previous));return previous}
    catch(e){if(!(e instanceof GoogleError&&e.status===404))throw e}
  }
  const result=await request(access,"","POST",{summary:"Meeting Assistant",timeZone:zone})
  if(typeof result.id!=="string"||!result.id)throw new GoogleError(502)
  return result.id as string
}

type Slot={date:string;startTime?:string;endTime?:string;title:string}
type Source=Slot & {owner:unknown;invitations?:{account:string;answer:string;slot:string}[]|null}
export function eligible(m:Source,owner:string,owned:boolean,accepted:boolean,manual:boolean){
  if(String(m.owner)===owner)return owned||manual
  return accepted&&!!m.invitations?.some(i=>i.account===owner&&i.answer==="Accepted"&&
    i.slot===[m.date,m.startTime,m.endTime].join("/"))
}
export function eventBody(m:Slot){
  const common={summary:m.title,visibility:"private",extendedProperties:{private:{source:"meeting-assistant"}}}
  if(m.startTime&&m.endTime){
    const at=(value:string)=>({dateTime:m.date+"T"+value+":00+01:00",timeZone:zone})
    return {...common,start:at(m.startTime),end:at(m.endTime),transparency:"opaque"}
  }
  const next=new Date(m.date+"T00:00:00Z")
  next.setUTCDate(next.getUTCDate()+1)
  return {...common,start:{date:m.date},end:{date:next.toISOString().slice(0,10)},transparency:"transparent"}
}

export async function publish(access:string,path:string,id:string,body:object,existing:boolean){
  const item=path+"/"+id
  if(!existing){
    try{await request(access,path,"POST",{...body,id});return}
    catch(e){
      if(!(e instanceof GoogleError&&e.status===409))throw e
      // A timeout may have happened after insertion. Never adopt an unrelated event.
      const remote=await request(access,item)
      if(remote.extendedProperties?.private?.source!=="meeting-assistant"||remote.status==="cancelled")throw e
    }
  }
  await request(access,item,"PATCH",body)
}

const available=()=>({$or:[{until:{$lte:new Date()}},{until:null}]})
export async function acquire(owner:string){
  const lock=randomUUID()
  const doc=await Calendar.findOneAndUpdate({_id:owner,...available()},
    {$set:{lock,until:new Date(Date.now()+120000)}},{returnDocument:"after"})
  if(!doc)return
  const filter={_id:owner,lock}
  async function save(values:object){
    const write=await Calendar.updateOne(filter,{$set:values})
    if(!write.matchedCount)throw Error("Sync interrupted")
  }
  return {doc,save,release:()=>Calendar.updateOne(filter,{$unset:{lock:1,until:1}})}
}

export async function sync(owner:string,manual?:string,verify=false){
  if(!config())return "Google Calendar is not configured."
  const lease=await acquire(owner)
  if(!lease)return "Calendar unavailable or busy. Refresh and try again."
  const {doc,save}=lease
  try{
    if(!doc.credential||doc.reconnect||!doc.calendar)return "Connect Google Calendar first."
    const today=new Date(Date.now()+3600000).toISOString().slice(0,10)
    const meetings=await Meeting.find({$and:[
      {$or:[{owner},{"invitations.account":owner}]},
      {$or:[{date:{$gte:today}},{_id:{$in:[...doc.links.map(l=>l.meeting),...(manual?[manual]:[])]}}]}
    ]}).select("owner title date startTime endTime invitations").lean()
    if(manual&&!meetings.some(m=>String(m._id)===manual&&String(m.owner)===owner))return "Meeting unavailable."
    const wanted=new Map(meetings.filter(m=>eligible(m,owner,!!doc.owned,!!doc.accepted,
      String(m._id)===manual||doc.links.some(l=>l.meeting===String(m._id)&&l.manual)))
      .map(m=>[String(m._id),eventBody(m)]))
    // Keep the link while in Trash so manual sync and past events can resume.
    const absent=doc.links.filter(l=>!wanted.has(l.meeting)).map(l=>l.meeting)
    const hidden=new Set(absent.length?(await Meeting.find({_id:{$in:absent},trashedAt:{$ne:null},
      $or:[{owner},{"invitations.account":owner}]}).select("_id").lean()).map(m=>String(m._id)):[])
    const path="/"+encodeURIComponent(doc.calendar)+"/events"
    let access=""
    async function token():Promise<string>{
      if(access)return access
      let refresh:string
      try{refresh=unseal(owner,doc!.credential!)}catch{throw new GoogleError(401)}
      const grant=await tokens({grant_type:"refresh_token",refresh_token:refresh})
      if(grant.refresh_token)await save({credential:seal(owner,grant.refresh_token)})
      access=grant.access_token
      return access
    }
    // Explicit checks detect revoked access even if no event has changed.
    if(verify){
      const bearer=await token()
      try{await request(bearer,"/"+encodeURIComponent(doc.calendar))}
      catch(e){
        if(!(e instanceof GoogleError&&e.status===404))throw e
        const problem="Google calendar missing. Reconnect to create a new calendar."
        await save({problem,reconnect:true})
        return problem
      }
    }
    const start=Date.now()
    const persist=()=>save({links:doc.links.toObject()})
    if(manual){
      const row=doc.links.find(l=>l.meeting===manual)
      if(row)row.manual=true
      else doc.links.push({meeting:manual,event:randomBytes(16).toString("hex"),manual:true})
      await persist()
    }
    // Bound each pass. Interrupted inserts reuse their reserved Google event ID.
    let pending=false
    for(const row of [...doc.links]){
      // Finish an interrupted DELETE before recreating a restored event.
      if(wanted.has(row.meeting)&&!row.removing)continue
      if(row.paused){
        if(!hidden.has(row.meeting)){doc.links.splice(doc.links.indexOf(row),1);await persist()}
        continue
      }
      if(Date.now()-start>45000){pending=true;break}
      const bearer=await token()
      row.removing=true
      await persist()
      try{await request(bearer,path+"/"+row.event,"DELETE")}
      catch(e){if(!(e instanceof GoogleError&&[404,410].includes(e.status)))throw e}
      if(hidden.has(row.meeting)||wanted.has(row.meeting)){
        row.event=randomBytes(16).toString("hex")
        row.hash=undefined
        row.paused=true
        row.removing=false
      }else doc.links.splice(doc.links.indexOf(row),1)
      await persist()
    }
    for(const [meeting,body] of wanted){
      if(Date.now()-start>45000){pending=true;break}
      const hash=digest(JSON.stringify(body))
      let row=doc.links.find(l=>l.meeting===meeting)
      if(row?.removing){pending=true;continue}
      if(row?.paused){row.paused=false;await persist()}
      if(row?.hash===hash)continue
      if(!row){
        doc.links.push({meeting,event:randomBytes(16).toString("hex")})
        await persist()
        row=doc.links[doc.links.length-1]
      }
      const bearer=await token()
      try{await publish(bearer,path,row.event,body,!!row.hash)}
      catch(e){
        if(!(e instanceof GoogleError&&[404,410].includes(e.status)))throw e
        await request(bearer,"/"+encodeURIComponent(doc.calendar))
        row.event=randomBytes(16).toString("hex");row.hash=undefined
        await persist()
        await publish(bearer,path,row.event,body,false)
      }
      row.hash=hash
      await persist()
    }
    await save({checked:new Date(),problem:pending?"More events queued for the next pass.":""})
    return ""
  }catch(e){
    const problem=e instanceof GoogleError?e.message:"Sync interrupted. Check connectivity and retry."
    await save({problem,reconnect:e instanceof GoogleError&&e.status===401})
    return problem
  }finally{await lease.release()}
}

export function startGoogleSync(){
  if(!config())return
  let running=false
  setInterval(async()=>{
    if(running)return
    running=true
    try{
      const cursor=Calendar.find({credential:{$type:"string",$ne:""},reconnect:{$ne:true},
        $or:[{owned:true},{accepted:true},{"links.0":{$exists:true}}]}).select("_id").lean().cursor()
      for await(const c of cursor)await sync(c._id).catch(()=>undefined)
    }catch{console.warn("Google Calendar sync delayed.")}
    finally{running=false}
  },120000).unref()
}
