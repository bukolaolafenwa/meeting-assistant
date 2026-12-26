import {chatRouter} from "./chatRoutes";
import {acquire,context,firstChat,maxTurns,retrievalQuery,validChat,type Answer} from "../services/chats";
import type {RecordData} from "../services/meetingQA";
import {budgetMessage} from "../services/budget";
import { localUsage } from "../services/aiUsage";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/requireAuth";
import { Meeting } from "../models/Meeting";
import { retrieve, askGroq, outstandingList } from "../services/meetingQA";

export const questionRouter=Router();
questionRouter.use("/chats",chatRouter);
let cooldown=0;
const calls=new Map<string,number[]>();
export function reserveQuestion(owner:string,now=Date.now()) {
  for(const [id,dates] of calls) if(dates[dates.length-1]<=now-3600000) calls.delete(id);
  const recent=(calls.get(owner)??[]).filter(d=>d>now-3600000);
  if(recent.length>=10) return false;
  calls.set(owner,[...recent,now]);
  return true;
}

questionRouter.post("/",requireAuth,rateLimit({
  limit:15,windowMs:60000,keyGenerator:(_req,res)=>String(res.locals.user.id),
  message:{message:"Please wait a minute before searching again."},
}),async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  const {ids,question,mode}=req.body??{};
  if(!Array.isArray(ids) || !ids.length || ids.length>5 ||
    ids.some(id=>typeof id!=="string" || !/^[a-f\d]{24}$/i.test(id)) ||
    typeof question!=="string" || !question.trim() || question.length>500 ||
    !["local","ai"].includes(mode)) {
    return res.status(400).json({message:"Choose 1–5 meetings and enter a question of up to 500 characters."});
  }
  const {saveChat=false,chatId,version}=req.body;
  if(typeof saveChat!=="boolean" || new Set(ids).size!==ids.length ||
    (chatId!==undefined && (!saveChat || !validChat(chatId) || !Number.isSafeInteger(version) || version<1))){
    return res.status(400).json({message:"Invalid chat or meeting selection."});
  }
  if(chatId && version>=maxTurns) return res.status(409).json({message:"Start a new chat after 20 questions."});
  const owner=String(res.locals.user.id);
  const meetings=await Meeting.find({owner,_id:{$in:ids}})
    .select("title date startTime endTime agenda attendees actions transcript segments.text segments.start "+
      "minutes minutesSourceTranscript minutesReviewedVersion recapText recapSourceMinutes "+
      "recordingRevision transcriptRevision minutesRevision recapRevision")
    .sort({date:-1,startTime:-1}).lean();
  if(meetings.length!==ids.length) return res.status(404).json({message:"A selected meeting is unavailable. Refresh the page."});
  const lease=chatId?await acquire(owner,ids,chatId,version):null;
  if(chatId && !lease) return res.status(409).json({message:"Chat busy, changed or unavailable. Reopen it from History."});
  const controller=new AbortController();
  res.once("close",()=>controller.abort());
  let committed=false;
  try {
    if(res.destroyed) return;
    if(lease && lease.bytes>6000000) return res.status(409).json({message:"Chat storage limit reached. Start a new chat."});
    const answer=await respond(meetings,owner,question.trim(),mode,context(lease?.history??[]),controller.signal);
    if(res.destroyed) return;
    if(!saveChat) return res.json(answer);
    const turn={question:question.trim(),at:new Date(),answer};
    const bytes=Buffer.byteLength(JSON.stringify(turn));
    try {
      if(bytes>8000000) throw Error("Answer too large");
      const id=lease?chatId:await firstChat(owner,ids,turn,bytes);
      if(lease && !await lease.append(turn,bytes)) throw Error("Stale chat");
      committed=true;
      return res.json({...answer,chatId:id,version:lease?version+1:1,at:turn.at});
    } catch {
      return res.json({...answer,saveError:true});
    }
  } finally {
    if(lease && !committed) await lease.release().catch(()=>undefined);
  }
});

async function respond(meetings:RecordData[],owner:string,question:string,mode:string,
  history:ReturnType<typeof context>,signal:AbortSignal):Promise<Answer>{
  const list=outstandingList(meetings,question);
  if(list) {
    await localUsage(owner,"Task lookup");
    return list;
  }
  const evidence=retrieve(meetings,mode==="ai"?retrievalQuery(question,history):question);
  const local=(message:string)=>({...evidence,claims:[],mode:"local",message});
  if(!evidence.sources.length || mode==="local" || !process.env.GROQ_API_KEY?.trim())
    await localUsage(owner,"Saved search");
  if(!evidence.sources.length) return local("No matching saved evidence found. Try different terms or save the transcript first.");
  if(mode==="local") return local("Matching saved excerpts. No AI credits used.");
  const key=process.env.GROQ_API_KEY?.trim();
  if(!key) return local("Groq is not configured. Showing saved excerpts.");
  const reservedAt=Date.now();
  if(reservedAt<cooldown || !reserveQuestion(owner,reservedAt)) {
    await localUsage(owner,"Saved search");
    return local("AI request limit reached. Showing saved excerpts.");
  }
  try {
    const claims=await askGroq(question.trim(),evidence.sources,key,signal,owner,history);
    return ({...evidence,claims,mode:"ai",message:claims.length?
      "Check each answer against its source.":"The selected excerpts did not support an answer."});
  } catch(err) {
    const reason=budgetMessage(err);
    if(reason){
      const recent=calls.get(owner);
      const index=recent?.indexOf(reservedAt)??-1;
      if(recent && index>=0) recent.splice(index,1);
      await localUsage(owner,"Saved search");
      return local(reason+" Showing saved excerpts. No Groq request sent.");
    }
    if((err as {status?:number})?.status===429) cooldown=Date.now()+60000;
    return local("AI unavailable or its references could not be verified. Showing saved excerpts.");
  }
}
