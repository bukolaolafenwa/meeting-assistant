import {randomUUID} from "node:crypto"
import {Router} from "express"
import {rateLimit} from "express-rate-limit"
import {requireAuth} from "../middleware/requireAuth"
import {Meeting} from "../models/Meeting"
import {User} from "../models/User"
import {Alerts,deliver} from "../services/emailAlerts"
import {appOrigin} from "../services/reminderLinks"
import {emailError} from "../services/emailAddress"
import {editFilter} from "../services/recording"

export const invitationRouter=Router()
const fields="owner title date startTime endTime scheduleVersion invitations inviteVersion"
const missing={message:"Invitation unavailable. Check the signed-in account or refresh."}
const stale={message:"The meeting or guest list changed. Refresh before trying again."}
const blocked={message:"This account is unavailable for invitations. Check the address or ask about privacy settings."}
const slot=(m:{date:string;startTime?:string;endTime?:string})=>[m.date,m.startTime,m.endTime].join("/")
const closed=(m:{date:string;startTime?:string})=>{
  const end=Date.parse(m.date+"T"+(m.startTime||"23:59")+":00+01:00")
  return !Number.isFinite(end)||Date.now()>=end+(m.startTime?0:60000)
}
const limit=rateLimit({windowMs:60000,limit:12,keyGenerator:(_,res)=>res.locals.user.id,
  message:{message:"Please wait a minute before making more invitation changes."}})
invitationRouter.use(requireAuth,(_,res,next)=>{res.set("Cache-Control","private, no-store");next()})
invitationRouter.param("id",(_,res,next,id)=>{
  if(!/^[a-f0-9]{24}$/.test(id))return res.status(404).json(missing)
  next()
})

invitationRouter.get("/",async(_,res)=>{
  const account=String(res.locals.user.id)
  const meetings=await Meeting.find({"invitations.account":account}).select(fields).sort({date:-1,startTime:-1}).lean()
  const hosts=await User.find({_id:{$in:meetings.map(m=>m.owner)}}).select("name").lean()
  const names=new Map(hosts.map(h=>[String(h._id),h.name]))
  res.json({rows:meetings.flatMap(m=>{
    const i=m.invitations?.find(row=>row.account===account)
    if(!i)return []
    return [{id:String(m._id),key:i.key,title:m.title,host:names.get(String(m.owner))||"Organiser",
      date:m.date,start:m.startTime,end:m.endTime,closed:closed(m),version:m.inviteVersion??0,
      schedule:m.scheduleVersion??0,answer:i.slot===slot(m)?i.answer:"Pending"}]
  })})
})

invitationRouter.get("/:id",async(req,res)=>{
  const m=await Meeting.findOne({_id:req.params.id,owner:res.locals.user.id}).select(fields).lean()
  if(!m)return res.status(404).json(missing)
  const rows=m.invitations??[]
  const guests=await User.find({_id:{$in:rows.map(i=>i.account)}}).select("name email").lean()
  const byId=new Map(guests.map(u=>[String(u._id),u]))
  res.json({version:m.inviteVersion??0,schedule:m.scheduleVersion??0,closed:closed(m),
    rows:rows.map(i=>({key:i.key,name:byId.get(i.account)?.name,email:byId.get(i.account)?.email,
      answer:i.slot===slot(m)?i.answer:"Pending",delivery:i.delivery}))})
})

invitationRouter.put("/:id",limit,async(req,res)=>{
  const actor=String(res.locals.user.id)
  const {operation,key,email,answer,version,schedule}=req.body??{}
  const reply=operation==="reply"
  if(!["invite","resend","withdraw","reply"].includes(operation)||
    (reply&&!["Accepted","Tentative","Declined"].includes(answer)))
    return res.status(400).json({message:"Invalid invitation change."})
  const filter={_id:req.params.id,...(reply?{"invitations.account":actor}:{owner:actor})}
  const m=await Meeting.findOne(filter).select(fields).lean()
  if(!m)return res.status(404).json(missing)
  if(version!==(m.inviteVersion??0)||schedule!==(m.scheduleVersion??0))return res.status(409).json(stale)
  if(closed(m)&&operation!=="withdraw")return res.status(409).json({message:"RSVPs have closed."})
  const rows=(m.invitations??[]).map(({key,account,slot,answer,delivery,attempt})=>({key,account,slot,answer,delivery,attempt}))
  const index=rows.findIndex(i=>i.key===key)
  const current=rows[index]
  if(operation!=="invite"&&(!current||(reply&&current.account!==actor)))return res.status(404).json(missing)
  let mail:{address:string;key:string;attempt:number}|undefined
  const now=Date.now()
  if(reply){
    current.answer=answer
    current.slot=slot(m)
  }else if(operation==="withdraw"){
    rows.splice(index,1)
  }else{
    const fresh=operation==="invite"
    if(fresh&&(typeof email!=="string"||emailError(email)))
      return res.status(400).json({message:"Enter a valid registered email."})
    const user=await User.findOne({...(fresh?{email:email.trim().toLowerCase()}:{_id:current.account}),
      blockDirectShares:{$ne:true}}).select("email").lean()
    if(!user||String(user._id)===actor)return res.status(400).json(blocked)
    const account=String(user._id)
    if(fresh&&rows.some(i=>i.account===account))return res.status(400).json({message:"Already invited. Check the guest list."})
    if(fresh&&rows.length>=100)return res.status(400).json({message:"This meeting has reached 100 guests."})
    if(!fresh&&current.slot===slot(m)&&current.answer==="Declined")
      return res.status(409).json({message:"This guest declined."})
    if(!fresh&&now-current.attempt<60000)return res.status(429).json({message:"Wait one minute before resending."})
    const row=fresh?{key:randomUUID(),account,answer:"Pending" as const,slot:slot(m),attempt:now,delivery:"In app"}:current
    if(fresh)rows.push(row)
    row.attempt=now
    row.delivery="In app"
    if(await Alerts.exists({_id:account,email:user.email,verified:true,invitations:true})){
      row.delivery="Email unconfirmed"
      mail={address:user.email,key:row.key,attempt:now}
    }
  }
  // Reserve before contacting Brevo. A stale tab cannot send a duplicate.
  const saved=await Meeting.updateOne({...filter,...editFilter("inviteVersion",version),
    ...editFilter("scheduleVersion",schedule)},{$set:{invitations:rows},$inc:{inviteVersion:1}},
    {runValidators:true,timestamps:false})
  if(!saved.matchedCount)return res.status(409).json(stale)
  const origin=appOrigin()
  if(mail&&origin){
    const link=origin+"/?invite="+mail.key
    const text="You have a meeting invitation. Sign in with this account to see the schedule and respond.\n\n"+link+
      "\n\nManage invitation emails in Notifications > Preferences."
    const html='<div style="max-width:540px;margin:auto;font:16px/1.6 Arial;color:#182235">'+
      '<strong style="color:#4338ca">Meeting Assistant</strong><h2>You have a meeting invitation</h2>'+
      '<p>Sign in with this account to see the organiser and schedule, then accept, decline or choose tentative.</p>'+
      '<a style="display:inline-block;background:#4338ca;color:white;padding:12px 20px;border-radius:8px" href="'+link+'">View invitation and RSVP</a>'+
      '<p>Manage invitation emails in Notifications &gt; Preferences.</p></div>'
    if(await deliver(mail.address,"Meeting Assistant · Meeting invitation",text,undefined,html)){
      // Update only this attempt, preserving concurrent replies and withdrawals.
      await Meeting.updateOne({_id:m._id,invitations:{$elemMatch:{key:mail.key,attempt:mail.attempt}}},
        {$set:{"invitations.$.delivery":"Submitted to Brevo"}},{timestamps:false})
    }
  }
  res.json({ok:true})
})
