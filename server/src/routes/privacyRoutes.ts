import {Router,type Response} from "express"
import {Readable} from "node:stream"
import {pipeline} from "node:stream/promises"
import {rateLimit} from "express-rate-limit"
import * as argon from "argon2"
import {User} from "../models/User"
import {Meeting} from "../models/Meeting"
import {Workspace} from "../models/Workspace"
import {Conversation,available} from "../services/chats"
import {version,reserveWindow,consume,factorLock} from "../services/twoFactor"
import {retryLater} from "../services/signInLimit"
import {record} from "../services/securityActivity"
import {privacyExport} from "../services/privacyExport"
import {sessionCookieOptions} from "../config/session"

// Always mounted after accountRouter's requireAuth and no-store middleware.
export const privacyRouter=Router()
const current=(res:Response)=>({_id:res.locals.user.id,sessionVersion:version(res.locals.sessionVersion)})
const limit=rateLimit({windowMs:900000,limit:12,keyGenerator:(_,res)=>String(res.locals.user.id),
  message:{message:"Too many privacy requests. Try again later."}})
privacyRouter.get("/",async(_,res)=>{
  const id=String(res.locals.user.id)
  const user=await User.findOne(current(res)).select("email blockDirectShares blockWorkspaceAdds privacyRevision +factorSecret").lean()
  if(!user)return res.sendStatus(401)
  const [meetings,workspaces,chats]=await Promise.all([
    Meeting.countDocuments({owner:id}),Workspace.countDocuments({owner:id}),Conversation.countDocuments({owner:id})
  ])
  return res.json({email:user.email,revision:user.privacyRevision??0,allowDirect:!user.blockDirectShares,
    allowTeams:!user.blockWorkspaceAdds,requiresCode:!!user.factorSecret,meetings,workspaces,chats})
})
privacyRouter.put("/",limit,async(req,res)=>{
  const {revision,accountEmail,allowDirect,allowTeams}=req.body??{}
  if(accountEmail!==res.locals.user.email||typeof allowDirect!=="boolean"||typeof allowTeams!=="boolean"||
    !Number.isSafeInteger(revision)||revision<0)return res.status(400).json({message:"Check the account and privacy settings."})
  const result=await User.updateOne({...current(res),privacyRevision:version(revision)},{
    $set:{blockDirectShares:!allowDirect,blockWorkspaceAdds:!allowTeams},$inc:{privacyRevision:1}})
  if(!result.modifiedCount)return res.status(409).json({message:"Settings changed. Reload privacy settings and try again."})
  await record(req,res.locals.user.id,"Privacy settings updated")
  return res.json({revision:revision+1})
})
privacyRouter.post("/:action",limit,async(req,res)=>{
  const action=req.params.action
  if(typeof action!=="string"||!["export","forget","clear"].includes(action))return res.sendStatus(404)
  const {accountEmail,password,code,confirm}=req.body??{}
  if(accountEmail!==res.locals.user.email)return res.status(409).json({message:"Account changed. Reload this page."})
  if(action==="clear"&&confirm!=="CLEAR")return res.status(400).json({message:"Type CLEAR to confirm."})
  const id=String(res.locals.user.id)
  const user=await User.findOne(current(res)).select("email name jobTitle organisation bio shareAvatar blockDirectShares blockWorkspaceAdds +avatar +passwordHash +factorSecret +securityEvents").lean()
  if(!user)return res.sendStatus(401)
  if(typeof password!=="string"||!password||password.length>128||!await argon.verify(user.passwordHash,password)){
    await record(req,id,"Privacy request password rejected")
    return res.status(400).json({message:"Check your current password."})
  }
  if(user.factorSecret){
    if(typeof code!=="string"||!code.trim()||code.length>64)return res.status(400).json({message:"Enter an authenticator or recovery code."})
    const window=await reserveWindow(id)
    const method=window&&await consume(id,res.locals.sessionVersion,user.factorSecret,code.trim())
    if(!method){
      await record(req,id,"Privacy request code rejected")
      const until=await factorLock(id)
      if(until)return retryLater(res,"factor",until)
      return res.status(400).json({message:"Use a fresh authenticator code or an unused recovery code."})
    }
    if(method==="recovery")await record(req,id,"Recovery code used for privacy request",user.email)
  }
  if(!await User.exists(current(res)))return res.sendStatus(401)
  if(action==="forget"){
    const result=await User.updateOne(current(res),{$unset:{knownBrowsers:1}})
    if(!result.matchedCount)return res.sendStatus(401)
    res.clearCookie("meeting_browser",sessionCookieOptions)
    await record(req,id,"Browser recognition cleared")
    return res.json({message:"Browsers forgotten. Active sessions remain signed in."})
  }
  if(action==="clear"){
    const cutoff=new Date()
    const result=await Conversation.deleteMany({owner:id,updated:{$lte:cutoff},...available()})
    const chats=await Conversation.countDocuments({owner:id})
    await record(req,id,"Cleared saved chat history")
    return res.json({chats,message:`Deleted ${result.deletedCount} saved chats. ${chats} remaining. Busy or newer chats are kept.`})
  }
  await record(req,id,"Personal data export requested",user.email)
  res.attachment("meeting-assistant-data.json").type("application/json")
  await pipeline(Readable.from(privacyExport(id,user)),res)
})
