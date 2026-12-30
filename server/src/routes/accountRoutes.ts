import {privacyRouter} from "./privacyRoutes"
import {securityRouter} from "./securityRoutes"
import {record} from "../services/securityActivity"
import {validEmail} from "../services/emailAddress"
import {activity,deviceName,securityEmail,validity} from "../services/securityEmail"
import {Router,type Response} from "express"
import {randomBytes,createHash} from "node:crypto"
import {rateLimit} from "express-rate-limit"
import * as argon2 from "argon2"
import {User} from "../models/User"
import {Session} from "../models/Session"
import {requireAuth} from "../middleware/requireAuth"
import {SESSION_COOKIE,sessionCookieOptions} from "../config/session"
import {Alerts,configured,deliver} from "../services/emailAlerts"

export const accountRouter=Router()
accountRouter.use((_,res,next)=>{res.set("Cache-Control","private, no-store");next()})
function limit(count:number){
  return rateLimit({windowMs:900000,limit:count,standardHeaders:true,legacyHeaders:false,
    message:{message:"Too many requests. Try again in 15 minutes."}})
}
export {deviceName}
const passwordOK=(p:unknown):p is string=>typeof p==="string"&&p.length>=15&&p.length<=128
const digest=(code:string)=>createHash("sha256").update(code).digest("hex")
const clearRecovery={recoveryHash:1,recoveryUntil:1,recoverySent:1} as const

// An absent counter denotes a legacy record at version zero.
export function revision(n:number){
  return n===0?{$in:[0,null]}:n
}
async function sendRecovery(email:string,details:ReturnType<typeof activity>){
  const user=await User.findOne({email}).select("_id +sessionVersion").lean()
  if(!user||!await Alerts.exists({_id:String(user._id),email,verified:true}))return
  const code=randomBytes(16).toString("hex")
  const now=Date.now(),recoveryHash=digest(code)
  const written=await User.updateOne({_id:user._id,email,sessionVersion:revision(user.sessionVersion??0),
    $or:[{recoverySent:{$exists:false}},{recoverySent:{$lte:new Date(now-120000)}}]},
    {$set:{recoverySent:new Date(now),recoveryHash,recoveryUntil:new Date(now+validity.reset*60000)}})
  if(!written.modifiedCount)return
  const mail=securityEmail({kind:"reset",email,code,at:now,...details})
  const ok=await deliver(email,mail.subject,mail.textContent,undefined,mail.htmlContent)
  if(!ok)console.warn("Recovery delivery unconfirmed. Check Brevo settings.")
}
accountRouter.post("/forgot",limit(6),(req,res)=>{
  if(!configured())return res.status(503).json({message:"Password recovery email is unavailable. Contact the organiser."})
  const email=req.body?.email
  if(!validEmail(email))return res.status(400).json({message:"Enter a valid email address."})
  res.status(202).json({validForSeconds:validity.reset*60,resendSeconds:120,message:"If this email belongs to a verified account, a reset code will arrive shortly. Check spam and wait two minutes before resending."})
  void sendRecovery(email.trim().toLowerCase(),activity(req)).catch(()=>console.warn("Could not request password recovery."))
})
accountRouter.post("/reset",limit(10),async(req,res)=>{
  const {email,code,password}=req.body??{}
  const invalid=()=>res.status(400).json({message:"Invalid or expired code. Use the most recent email."})
  if(!passwordOK(password))return res.status(400).json({message:"Use 15–128 characters."})
  if(!validEmail(email)||typeof code!=="string"||!/^[a-f0-9]{32}$/i.test(code))return invalid()
  const filter={email:email.trim().toLowerCase(),recoveryHash:digest(code.toLowerCase())}
  const user=await User.findOne({...filter,recoveryUntil:{$gt:new Date()}}).select("_id").lean()
  if(!user||!await Alerts.exists({_id:String(user._id),email:filter.email,verified:true}))return invalid()
  const passwordHash=await argon2.hash(password,{type:argon2.argon2id})
  const saved=await User.updateOne({...filter,_id:user._id,recoveryUntil:{$gt:new Date()}},
    {$set:{passwordHash},$inc:{sessionVersion:1},$unset:{...clearRecovery,knownBrowsers:1}})
  if(!saved.modifiedCount)return invalid()
  await record(req,String(user._id),"Password reset")
  notify(filter.email,activity(req))
  return res.json({message:"Password reset. All sessions for this account have ended. Sign in again."})
})
function notify(email:string,details:ReturnType<typeof activity>){
  if(!configured())return
  const mail=securityEmail({kind:"changed",email,at:Date.now(),...details})
  void deliver(email,mail.subject,mail.textContent,undefined,mail.htmlContent).catch(()=>{})
}
accountRouter.use(requireAuth)
accountRouter.use("/privacy",privacyRouter)
accountRouter.use("/security",securityRouter)

export function profile(input:any){
  if(!input||typeof input.shareAvatar!=="boolean"||!Number.isSafeInteger(input.revision)||input.revision<0)return
  const {name,organisation,jobTitle,bio,avatar,shareAvatar}=input
  if(typeof name!=="string"||!name.trim()||name.length>100||typeof jobTitle!=="string"||jobTitle.length>100||
    typeof organisation!=="string"||organisation.length>120||typeof bio!=="string"||bio.length>400)return
  // Exactly 96 x 96 RGB pixels. No external URL, file metadata or executable image format.
  if(typeof avatar!=="string"||(avatar!==""&&(avatar.length!==36864||!/^[A-Za-z0-9+/]+$/.test(avatar))))return
  return {name:name.trim(),organisation:organisation.trim(),jobTitle:jobTitle.trim(),bio:bio.trim(),avatar,shareAvatar:!!avatar&&shareAvatar}
}
const account=(res:Response)=>({_id:res.locals.user.id,sessionVersion:revision(res.locals.sessionVersion)})
accountRouter.get("/",async(_,res)=>{
  const user=await User.findOne(account(res)).select("name email jobTitle organisation bio shareAvatar profileRevision +avatar").lean()
  if(!user)return res.sendStatus(401)
  const sessions=await Session.find({userId:user._id,sessionVersion:revision(res.locals.sessionVersion),expiresAt:{$gt:new Date()}})
    .select("_id createdAt expiresAt device").sort({createdAt:-1}).lean()
  res.json({name:user.name,email:user.email,jobTitle:user.jobTitle??"",organisation:user.organisation??"",bio:user.bio??"",
    avatar:user.avatar??"",shareAvatar:!!user.shareAvatar,revision:user.profileRevision??0,
    sessions:sessions.map(s=>({id:String(s._id),current:String(s._id)===res.locals.sessionId,
      device:s.device||"Earlier sign-in",createdAt:s.createdAt,expiresAt:s.expiresAt}))})
})
accountRouter.patch("/",limit(40),async(req,res)=>{
  if(req.body?.accountEmail!==res.locals.user.email)return res.status(409).json({message:"Account changed. Reload this page."})
  const data=profile(req.body)
  if(!data)return res.status(400).json({message:"Check your profile fields and picture."})
  const saved=await User.updateOne({...account(res),profileRevision:revision(req.body.revision)},
    {$set:data,$inc:{profileRevision:1}},{runValidators:true})
  if(!saved.modifiedCount)return res.status(409).json({message:"Profile changed elsewhere. Close settings and reopen to reload."})
  return res.json({...data,revision:req.body.revision+1})
})
accountRouter.delete("/sessions/:id",limit(40),async(req,res)=>{
  const id=String(req.params.id)
  if(!/^[a-f0-9]{24}$/.test(id)||id===res.locals.sessionId)return res.status(400).json({message:"Use Sign out for this browser."})
  const ended=await Session.deleteOne({_id:id,userId:res.locals.user.id,sessionVersion:revision(res.locals.sessionVersion)})
  if(ended.deletedCount)await record(req,res.locals.user.id,"Remote session ended")
  return res.json({message:"Session ended."})
})
function signedOut(res:Response){
  res.clearCookie(SESSION_COOKIE,sessionCookieOptions)
  return res.json({message:"All sessions ended. Sign in again."})
}
accountRouter.post("/logout-all",limit(10),async(req,res)=>{
  await User.updateOne(account(res),{$inc:{sessionVersion:1},$unset:{...clearRecovery,knownBrowsers:1}})
  await record(req,res.locals.user.id,"Signed out everywhere")
  return signedOut(res)
})
accountRouter.post("/password",limit(8),async(req,res)=>{
  const {current,password}=req.body??{}
  if(typeof current!=="string"||!current||current.length>128||!passwordOK(password)||password===current)
    return res.status(400).json({message:"Use a different password of 15–128 characters."})
  const user=await User.findOne(account(res)).select("email +passwordHash")
  if(!user||!await argon2.verify(user.passwordHash,current))return res.status(400).json({message:"Check your current password."})
  const passwordHash=await argon2.hash(password,{type:argon2.argon2id})
  const saved=await User.updateOne({...account(res),passwordHash:user.passwordHash},
    {$set:{passwordHash},$inc:{sessionVersion:1},$unset:{...clearRecovery,knownBrowsers:1}})
  if(!saved.modifiedCount)return res.status(409).json({message:"Account changed. Sign in again."})
  await record(req,String(user._id),"Password changed")
  if(await Alerts.exists({_id:String(user._id),email:user.email,verified:true}).catch(()=>null))notify(user.email,activity(req))
  return signedOut(res)
})
