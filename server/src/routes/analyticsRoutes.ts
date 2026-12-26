import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { Schema, model } from "mongoose";
import { randomUUID } from "node:crypto";
import { Meeting } from "../models/Meeting";
import { requireAuth } from "../middleware/requireAuth";
import { revisionFilter } from "../services/recording";
import { budgetMessage } from "../services/budget";
import { localDate } from "../services/reminders";
import { validDay, summarise, evidenceFor, digest, analyse, ReportError } from "../services/analytics";

export const Register=model("ReportEntry",new Schema({
  _id:String,owner:String,meeting:String,kind:String,text:String,resolved:Boolean,manual:Boolean,version:Number
}).index({owner:1,meeting:1}));
export const Report=model("MeetingInsight",new Schema({
  _id:String,owner:String,items:{type:[Schema.Types.Mixed],default:undefined},omitted:Number,savedAt:Date,lease:String,until:Date
}));
export const analyticsRouter=Router();
analyticsRouter.use(requireAuth,(_req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
const validId=(id:unknown):id is string=>typeof id==="string" && /^[a-f0-9]{24}$/.test(id);
analyticsRouter.post("/duration",async(req,res)=>{
  const {id,revision,seconds}=req.body??{};
  const check=revisionFilter(revision);
  if(!validId(id)||!check||!Number.isFinite(seconds)||seconds<=0||seconds>86400) return res.sendStatus(400);
  const result=await Meeting.updateOne({_id:id,owner:res.locals.user.id,...check,"audio.size":{$gt:0},
    "audio.durationSeconds":null},{$set:{"audio.durationSeconds":seconds}});
  res.sendStatus(result.matchedCount?204:409);
});

analyticsRouter.post("/entry",async(req,res)=>{
  const owner=String(res.locals.user.id);
  const {id,key,kind,text,version,resolved,remove}=req.body??{};
  if(!validId(id)) return res.sendStatus(400);
  const m=await Meeting.findOne({_id:id,owner}).select("minutes minutesRevision transcript transcriptRevision recordingRevision minutesSourceTranscript").lean();
  if(!m) return res.sendStatus(404);
  if(key===undefined){
    if(!["Decision","Issue"].includes(kind)||typeof text!=="string"||!text.trim()||text.length>700) return res.sendStatus(400);
    await Register.create({_id:randomUUID(),owner,meeting:id,kind,text:text.trim(),resolved:false,manual:true,version:1});
    return res.sendStatus(201);
  }
  if(typeof key!=="string"||key.length>64||!Number.isSafeInteger(version)||version<0) return res.sendStatus(400);
  const where={_id:key,owner,meeting:id,version};
  if(remove===true){
    const deleted=await Register.deleteOne({...where,manual:true});
    return res.sendStatus(deleted.deletedCount?204:409);
  }
  if(typeof resolved!=="boolean") return res.sendStatus(400);
  if(!version){
    if(!summarise(m).row.entries.some(e=>e.key===key&&e.kind==="Issue")) return res.sendStatus(409);
    try {await Register.create({...where,version:1,kind:"Issue",manual:false,resolved});}
    catch(e){if((e as {code:number}).code===11000) return res.sendStatus(409);throw e;}
    return res.sendStatus(204);
  }
  const result=await Register.updateOne({...where,kind:"Issue"},{$set:{resolved},$inc:{version:1}});
  res.sendStatus(result.matchedCount?204:409);
});

analyticsRouter.post("/",rateLimit({limit:30,windowMs:60000,keyGenerator:(_,res)=>String(res.locals.user.id)}),async(req,res)=>{
  const owner=String(res.locals.user.id);
  const {from,to,generate=false,signature}=req.body??{};
  if(!validDay(from)||!validDay(to)||from>to||typeof generate!=="boolean") return res.sendStatus(400);
  const docs=await Meeting.find({owner,date:{$gte:from,$lte:to}})
    .select("title date audio.size audio.durationSeconds actions transcript minutes minutesSourceTranscript recordingRevision transcriptRevision minutesRevision")
    .sort({date:-1,_id:1}).limit(501).lean();
  if(docs.length>500) return res.status(400).json({message:"More than 500 meetings. Choose a shorter period."});
  const items=docs.map(summarise);
  const saved=await Register.find({owner,meeting:{$in:items.map(i=>i.row.id)}}).sort({_id:1}).lean();
  const byKey=new Map(saved.map(e=>[e._id,e]));
  const rows=items.map(({row})=>{
    const entries=row.entries.map(e=>{
      const state=byKey.get(e.key);
      e.resolved=!!state?.resolved;
      return {...e,manual:false,version:state?.version??0};
    });
    for(const e of saved) if(e.manual && e.meeting===row.id)
      entries.push({key:String(e._id),text:e.text!,kind:e.kind==="Decision"?"Decision":"Issue",resolved:!!e.resolved,manual:true,version:e.version!});
    row.entries=entries;
    return {...row,entries};
  });
  const {sources,eligible,shortened}=evidenceFor(items);
  const id=digest([owner,from,to,sources]);
  const base={rows,today:localDate("Africa/Lagos"),stale:items.filter(i=>i.stale).length,
    included:sources.length,eligible,shortened,signature:id};
  if(generate && signature!==id) return res.status(409).json({message:"Content changed. Refresh before analysing."});
  const existing=await Report.findOne({_id:id,owner}).lean();
  if(existing?.savedAt) return res.json({...base,report:{items:existing.items,omitted:existing.omitted??0,savedAt:existing.savedAt}});
  if(!generate) return res.json(base);
  const key=process.env.GROQ_API_KEY?.trim();
  if(!key||!sources.length) return res.status(400).json({message:key?"No saved evidence.":"Groq is not configured."});
  // An atomic lease prevents two tabs paying for the same report.
  const lease=randomUUID();
  try {
    await Report.findOneAndUpdate({_id:id,owner,savedAt:null,$or:[{until:null},{until:{$lt:new Date()}}]},
      {$set:{lease,until:new Date(Date.now()+90000)}},{upsert:true});
  } catch(e){
    if((e as {code:number}).code===11000) return res.status(409).json({message:"Analysis already requested. Refresh shortly."});
    throw e;
  }
  const release=()=>Report.deleteOne({_id:id,owner,lease,savedAt:null}).catch(()=>undefined);
  let analysis:Awaited<ReturnType<typeof analyse>>;
  try {
    analysis=await analyse(owner,key,sources);
  }catch(e){
    await release();
    const reason=budgetMessage(e);
    if(reason) return res.status(403).json({message:reason+" No provider request sent."});
    const status=(e as {status?:number})?.status;
    const message=e instanceof ReportError?e.message:
      e instanceof SyntaxError?"Groq returned unreadable report data.":
      status===429?"Groq rate or quota limit reached. Wait before retrying.":
      status===401?"Groq rejected the API key. Check your server configuration.":
      status===413?"Groq rejected the report size. Select fewer meetings.":
      status?"Groq returned HTTP "+status+".":"The Groq request did not complete.";
    return res.status(502).json({message:message+" Check AI usage before retrying."});
  }
  try {
    const report={...analysis,savedAt:new Date()};
    const result=await Report.updateOne({_id:id,owner,lease},{$set:report,$unset:{lease:1,until:1}});
    if(!result.matchedCount) throw Error("Expired");
    return res.json({...base,report});
  }catch{
    await release();
    return res.json({...base,report:{...analysis,unsaved:true}});
  }
});
