import {Router} from "express"
import {rateLimit} from "express-rate-limit"
import {createHash,randomBytes} from "node:crypto"
import {requireAuth} from "../middleware/requireAuth"
import {appOrigin} from "../services/reminderLinks"
import {Calendar,Consent,acquire,config,digest,google,provision,scope,seal,sync,tokens,unseal} from "../services/googleCalendar"

export const googleRouter=Router()
googleRouter.use((_,res,next)=>{res.set({"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"});next()},requireAuth)
const busy={message:"Calendar busy. Refresh and try again."}
const unavailable={message:"Google Calendar is not configured on this server."}
googleRouter.get("/",async(_,res)=>{
  const row=await Calendar.findById(res.locals.user.id).lean()
  res.json({available:!!config(),connected:!!row?.credential,email:row?.credential?row.email:"",
    owned:!!row?.owned,accepted:!!row?.accepted,reconnect:!!row?.reconnect,
    count:row?.links.filter(l=>l.hash).length??0,checked:row?.checked,problem:row?.problem})
})
googleRouter.use(rateLimit({windowMs:60000,limit:15,keyGenerator:(_,res)=>res.locals.user.id,
  message:{message:"Please wait a minute before trying again."}}))
googleRouter.post("/connect",async(_,res)=>{
  const cfg=config()
  if(!cfg)return res.status(503).json(unavailable)
  const owner=res.locals.user.id
  const state=randomBytes(32).toString("hex")
  const verifier=randomBytes(48).toString("base64url")
  await Calendar.updateOne({_id:owner},{$setOnInsert:{owned:false,accepted:false,links:[]}},{upsert:true})
  await Consent.updateOne({_id:owner},{$set:{session:res.locals.sessionId,state:digest(state),
    verifier,expires:new Date(Date.now()+600000)}},{upsert:true})
  const args=new URLSearchParams({client_id:cfg.id,redirect_uri:cfg.redirect,response_type:"code",
    scope:"openid email "+scope,access_type:"offline",prompt:"consent select_account",state,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"})
  res.json({url:"https://accounts.google.com/o/oauth2/v2/auth?"+args})
})

googleRouter.get("/callback",async(req,res)=>{
  const cfg=config()
  if(!cfg)return res.status(503).json(unavailable)
  const back=(status:string)=>res.redirect(303,appOrigin()+"/?calendar="+status)
  const {state,code}=req.query
  if(typeof state!=="string"||!/^[a-f0-9]{64}$/.test(state))return back("expired")
  const owner=res.locals.user.id
  const consent=await Consent.findOneAndDelete({_id:owner,session:res.locals.sessionId,
    state:digest(state),expires:{$gt:new Date()}}).lean()
  if(!consent?.verifier)return back("expired")
  if(typeof code!=="string"||!code)return back("cancelled")
  const lease=await acquire(owner)
  if(!lease)return back("busy")
  try{
    const grant=await tokens({grant_type:"authorization_code",redirect_uri:cfg.redirect,
      code,code_verifier:consent.verifier})
    if(!grant.refresh_token||!String(grant.scope).split(" ").includes(scope))return back("permission")
    const info=await google("https://openidconnect.googleapis.com/v1/userinfo",
      {headers:{Authorization:"Bearer "+grant.access_token}})
    if(!info.sub||!info.email||info.email_verified!==true)return back("permission")
    const {doc}=lease
    const same=doc.subject===info.sub
    if(doc.credential&&!same)return back("different")
    const calendar=await provision(grant.access_token,same?doc.calendar??undefined:undefined)
    const retain=same&&calendar===doc.calendar
    await lease.save({calendar,subject:info.sub,email:info.email,credential:seal(owner,grant.refresh_token),
      reconnect:false,problem:"",checked:null,...(retain?{}:{links:[],owned:false,accepted:false})})
    return back("connected")
  }catch{return back("failed")}
  finally{await lease.release()}
})

googleRouter.post("/disconnect",async(_,res)=>{
  const owner=res.locals.user.id
  const lease=await acquire(owner)
  if(!lease)return res.status(409).json(busy)
  let revoked=false
  try{
    await Consent.deleteOne({_id:owner})
    const stored=lease.doc.credential
    await lease.save({credential:"",problem:"",reconnect:false,checked:null})
    if(stored)try{
      const r=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",redirect:"error",
        signal:AbortSignal.timeout(10000),body:new URLSearchParams({token:unseal(owner,stored)})})
      revoked=r.ok
    }catch{ /* Local credential already removed. */ }
  }finally{await lease.release()}
  res.json({revoked})
})

googleRouter.post("/sync",async(req,res)=>{
  if(!config())return res.status(503).json(unavailable)
  const owner=res.locals.user.id
  const {meeting,owned,accepted}=req.body??{}
  if(meeting!==undefined&&(typeof meeting!=="string"||!/^[a-f0-9]{24}$/.test(meeting)))
    return res.status(400).json({message:"Invalid meeting."})
  if(owned!==undefined||accepted!==undefined){
    if(typeof owned!=="boolean"||typeof accepted!=="boolean"||meeting!==undefined)
      return res.status(400).json({message:"Choose both sync settings."})
    const lease=await acquire(owner)
    if(!lease)return res.status(409).json(busy)
    try{
      if(!lease.doc.credential||lease.doc.reconnect)return res.status(409).json({message:"Reconnect first."})
      await lease.save({owned,accepted})
    }finally{await lease.release()}
  }
  const problem=await sync(owner,meeting,meeting===undefined&&owned===undefined)
  if(problem)return res.status(409).json({message:problem})
  res.json({ok:true})
})
