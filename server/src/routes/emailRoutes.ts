import {activity,securityEmail,validity} from "../services/securityEmail"
import {Router} from "express"
import {createHash,randomInt} from "node:crypto"
import {rateLimit} from "express-rate-limit"
import {requireAuth} from "../middleware/requireAuth"
import {Alerts,configured,deliver} from "../services/emailAlerts"

const digest=(id:string,code:string)=>createHash("sha256").update(id+"/"+code).digest("hex")
export const emailRouter=Router()
emailRouter.use(requireAuth,(_,res,next)=>{res.set("Cache-Control","private, no-store");next()})
emailRouter.get("/",async(_,res)=>{
  const {id,email}=res.locals.user
  const row=await Alerts.findOne({_id:id,email}).lean()
  const now=Date.now()
  const active=!!row&&!row.verified&&row.email===email
  const expiresIn=active&&row.expires?Math.max(0,row.expires.getTime()-now):0
  const resendIn=active&&row.requested?Math.max(0,row.requested.getTime()+120000-now):0
  res.json({expiresIn,resendIn,available:configured(),email,verified:!!row?.verified,
    pending:expiresIn>0 && (row?.guesses??0)<5,
    assignments:!!row?.assignments,deadlines:!!row?.deadlines,meetings:!!row?.meetings,invitations:!!row?.invitations,
    outcome:row?.outcome,lastAttempt:row?.lastAttempt})
})
const limit=rateLimit({windowMs:3600000,limit:15,message:{message:"Too many verification requests. Try again later."}})
emailRouter.post("/code",limit,async(req,res)=>{
  if(!configured())return res.status(503).json({message:"Email is disabled on this server."})
  const {id,email}=res.locals.user
  const code=String(randomInt(10000000,100000000))
  const now=Date.now()
  try{
    await Alerts.updateOne({_id:id,$or:[{requested:{$lt:new Date(now-120000)}},{requested:{$exists:false}}],
      $and:[{$or:[{verified:{$ne:true}},{email:{$ne:email}}]}]},
      {$set:{email,verified:false,requested:new Date(now),expires:new Date(now+validity.verify*60000),
        guesses:0,codeHash:digest(id,code),assignments:false,deadlines:false,meetings:false,invitations:false,seen:[]},
        $inc:{revision:1},$unset:{lastAttempt:1,outcome:1}},{upsert:true})
  }catch(error){
    if((error as {code?:number}).code===11000)return res.status(429).json({message:"Refresh your settings or wait two minutes before requesting another code."})
    throw error
  }
  let diagnostic=""
  const mail=securityEmail({kind:"verify",email,code,at:now,...activity(req)})
  const accepted=await deliver(email,mail.subject,mail.textContent,note=>{diagnostic=note},mail.htmlContent)
  if(!accepted)return res.status(502).json({message:diagnostic||"Email submission could not be confirmed. Check your inbox and server configuration."})
  res.json({ok:true})
})
emailRouter.post("/verify",async(req,res)=>{
  const {id,email}=res.locals.user
  const code=req.body?.code
  if(typeof code!=="string"||!/^\d{8}$/.test(code))return res.status(400).json({message:"Enter the eight-digit code."})
  const filter={_id:id,email,verified:false,expires:{$gt:new Date()},guesses:{$lt:5}}
  const hash=digest(id,code)
  const changed=await Alerts.updateOne({...filter,codeHash:hash},
    {$set:{verified:true},$inc:{revision:1},$unset:{codeHash:1,expires:1,guesses:1}})
  if(!changed.matchedCount){
    await Alerts.updateOne({...filter,codeHash:{$ne:hash}},{$inc:{guesses:1}})
    return res.status(400).json({message:"Invalid or expired code. Request another after five failed attempts."})
  }
  res.json({ok:true})
})
emailRouter.patch("/",async(req,res)=>{
  const {id,email}=res.locals.user
  const {category,enabled}=req.body??{}
  if(!["assignments","deadlines","meetings","invitations","all"].includes(category)||typeof enabled!=="boolean"||
    (enabled&&(category==="all"||!configured())))return res.status(400).json({message:"Invalid or unavailable email option."})
  const values=category==="all"?{assignments:false,deadlines:false,meetings:false,invitations:false}:{[category]:enabled}
  const result=await Alerts.updateOne({_id:id,email,verified:true},{$set:values,$inc:{revision:1}})
  if(!result.matchedCount)return res.status(403).json({message:"Verify your email first."})
  res.json({ok:true})
})
