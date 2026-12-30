import {validEmail} from "../services/emailAddress"
import {Workspace} from "../models/Workspace";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { Meeting } from "../models/Meeting";
import { User } from "../models/User";
import { requireAuth } from "../middleware/requireAuth";
import { keepAssignments, parseActions } from "../services/actions";
import { revisionFilter, editFilter } from "../services/recording";
import { sendAudio } from "./audioRoutes";

export const sharingRouter=Router();
const roles=["Viewer","Editor"];
const validId=(value:unknown):value is string=>typeof value==="string" && /^[a-f0-9]{24}$/.test(value);
const conflict={message:"Access or content changed. Copy any unsaved work and refresh."};
const missing={message:"Meeting unavailable or access removed."};
const accessFields="members sharingVersion recordingRevision audio.size";
sharingRouter.use(requireAuth,(_req,res,next)=>{res.set("Cache-Control","private, no-store");next()});
sharingRouter.param("id",(_req,res,next,id)=>{
  if(!validId(id)) return res.status(404).json(missing);
  next();
});

// Only the owner may enumerate members. A name in the attendee list grants nothing.
sharingRouter.get("/:id/access",async(req,res)=>{
  const meeting=await Meeting.findOne({_id:req.params.id,owner:res.locals.user.id}).select(accessFields).lean();
  if(!meeting) return res.status(404).json(missing);
  const members=meeting.members??[];
  const users=await User.find({_id:{$in:members.map(m=>m.account)}}).select("email name").lean();
  const revision=meeting.recordingRevision??0;
  const teams=await Workspace.find({owner:res.locals.user.id,meetings:meeting._id}).select("name").lean();
  res.json({teams:teams.map(t=>t.name),version:meeting.sharingVersion??0,revision,recorded:!!meeting.audio,
    members:members.map(m=>{
      const user=users.find(u=>String(u._id)===String(m.account));
      return {id:String(m.account),name:user?.name??"Unavailable account",email:user?.email??"",
        role:m.role,audio:!!meeting.audio&&revision===m.audioRevision};
    })});
});

sharingRouter.put("/:id/access",rateLimit({windowMs:60000,limit:20,
  keyGenerator:(_,res)=>String(res.locals.user.id),message:{message:"Please wait a minute before changing access again."}
}),async(req,res)=>{
  const owner=String(res.locals.user.id);
  const {operation,version,revision,role,audio,email,account}=req.body??{};
  const check=editFilter("sharingVersion",version);
  if(!check||version===undefined||!["add","update","remove"].includes(operation))
    return res.status(400).json({message:"Invalid access change."});
  if(operation!=="remove"&&(!roles.includes(role)||typeof audio!=="boolean"||!revisionFilter(revision)))
    return res.status(400).json({message:"Choose Viewer or Editor and a recording permission."});
  const key={_id:req.params.id,owner};
  const meeting=await Meeting.findOne(key).select(accessFields).lean();
  if(!meeting) return res.status(404).json(missing);
  if((meeting.sharingVersion??0)!==version) return res.status(409).json(conflict);
  const members=(meeting.members??[]).map(({account,role,audioRevision})=>({account,role,audioRevision}));
  const index=members.findIndex(m=>String(m.account)===account);
  if(operation!=="add"&&(!validId(account)||index<0)) return res.status(409).json(conflict);
  if(operation==="remove") members.splice(index,1);
  else {
    if((meeting.recordingRevision??0)!==revision||(audio&&!meeting.audio)) return res.status(409).json(conflict);
    const grant={role,audioRevision:audio?revision:-1};
    if(operation==="add"){
      if(members.length>=50) return res.status(400).json({message:"This meeting already has 50 collaborators."});
      if(!validEmail(email))
        return res.status(400).json({message:"Enter a registered email address."});
      const user=await User.findOne({email:email.trim().toLowerCase(),blockDirectShares:{$ne:true}}).select("_id").lean();
      if(!user||String(user._id)===owner) return res.status(400).json({message:"This account is unavailable for sharing. Check the email or ask about privacy settings."});
      if(members.some(m=>String(m.account)===String(user._id)))
        return res.status(409).json({message:"Already shared. Change the existing permission below."});
      members.push({account:user._id,...grant});
    } else members[index]={account:members[index].account,...grant};
  }
  const result=await Meeting.updateOne({...key,...check,...(operation==="remove"?{}:revisionFilter(revision))},
    {$set:{members},$inc:{sharingVersion:1}},{runValidators:true});
  if(!result.matchedCount) return res.status(409).json(conflict);
  res.json({version:version+1});
});

// $elemMatch binds every required privilege to the same signed-in account.
export function memberFilter(account:string,edit=false,audioRevision?:number){
  return {members:{$elemMatch:{account,role:edit?"Editor":{$in:roles},
    ...(audioRevision===undefined?{}:{audioRevision})}}};
}
sharingRouter.get("/",async(_req,res)=>{
  const account=res.locals.user.id;
  const rows=await Meeting.find(memberFilter(account)).select("title date owner members").sort({date:-1,_id:1}).lean();
  const users=await User.find({_id:{$in:rows.map(r=>r.owner)}}).select("name").lean();
  const names=new Map(users.map(u=>[String(u._id),u.name]));
  res.json({meetings:rows.map(m=>({id:String(m._id),title:m.title,date:m.date,
    owner:names.get(String(m.owner))??"Meeting owner",role:m.members.find(r=>String(r.account)===account)?.role}))});
});

// A workspace request must use that membership, never a different sharing route.
async function scope(workspace:unknown,id:string,account:string,edit=false){
  if(workspace===undefined) return {filter:memberFilter(account,edit),team:null,role:null};
  if(!validId(workspace)) return null;
  const team=await Workspace.findOne({_id:workspace,meetings:id,...memberFilter(account,edit)})
    .select("members owner").lean();
  const member=team?.members.find(m=>String(m.account)===account);
  if(!team||!member||(edit&&member.role!=="Editor")) return null;
  return {filter:{owner:team.owner},team:workspace,role:member.role};
}

async function saveShared(team:string|null,account:string,id:string,where:Record<string,unknown>,
  update:{$set:Record<string,unknown>;$inc:Record<string,number>}){
  if(!team) return Meeting.updateOne(where,update,{runValidators:true});
  // Serialise against removals, demotions and unlinks without changing the roster version.
  return Meeting.db.transaction(async session=>{
    const guard=await Workspace.updateOne({_id:team,owner:String(where.owner),meetings:id,...memberFilter(account,true)},
      {$inc:{editLock:1}},{session,timestamps:false});
    if(!guard.matchedCount) return {matchedCount:0};
    return Meeting.updateOne(where,update,{session,runValidators:true});
  });
}

sharingRouter.get("/:id",async(req,res)=>{
  const account=res.locals.user.id;
  const access=await scope(req.query.workspace,req.params.id,account);
  if(!access) return res.status(404).json(missing);
  const m=await Meeting.findOne({_id:req.params.id,...access.filter})
    .select("members title date attendees agenda startTime endTime actions minutes minutesVersion minutesRevision minutesSourceTranscript transcript transcriptVersion transcriptRevision audio.size recordingRevision").lean();
  const grant=access.role?{role:access.role,audioRevision:-1}:m?.members?.find(row=>String(row.account)===account);
  if(!m||!grant) return res.status(404).json(missing);
  const revision=m.recordingRevision??0;
  const transcript=(m.transcriptRevision??0)===revision?m.transcript??"":"";
  const minutes=(m.minutesRevision??0)===revision?m.minutes??"":"";
  res.json({id:String(m._id),title:m.title,date:m.date,attendees:m.attendees,agenda:m.agenda,
    startTime:m.startTime,endTime:m.endTime,role:grant.role,audio:!access.team&&!!m.audio&&grant.audioRevision===revision,
    revision,transcript,minutes,stale:!!minutes&&(m.minutesSourceTranscript??"")!==transcript,
    transcriptVersion:m.transcriptVersion??0,minutesVersion:m.minutesVersion??0,
    tasks:(m.actions??[]).map(({task,owner,due,deadline,status})=>({task,owner,due,deadline,status}))});
});

sharingRouter.get("/:id/audio/:revision",async(req,res)=>{
  if(req.query.workspace!==undefined) return res.sendStatus(404);
  const revision=Number(req.params.revision);
  const match=revisionFilter(revision);
  if(!match) return res.sendStatus(404);
  const m=await Meeting.findOne({_id:req.params.id,...memberFilter(res.locals.user.id,false,revision),...match}).select("audio");
  if(!m?.audio) return res.sendStatus(404);
  await sendAudio(m.audio,res);
});

sharingRouter.get("/:id/actions",async(req,res)=>{
  const access=await scope(req.query.workspace,req.params.id,res.locals.user.id,true);
  if(!access) return res.status(404).json(missing);
  const m=await Meeting.findOne({_id:req.params.id,...access.filter}).select("actions actionVersion");
  if(!m) return res.status(404).json(missing);
  res.json({items:(m.actions??[]).map(a=>{
    const {assignee,assignmentId,...task}=a.toObject();
    return assignee?{...task,linked:true}:task;
  }),version:m.actionVersion??0});
});

// Check role and version in the actual write, even if the editor had access when the page opened.
sharingRouter.put("/:id/actions",async(req,res)=>{
  const {items,version}=req.body??{};
  const parsed=parseActions(items);
  const check=editFilter("actionVersion",version);
  if(!parsed||version===undefined||!check) return res.status(400).json({message:"Check the task fields and version."});
  const access=await scope(req.query.workspace,req.params.id,res.locals.user.id,true);
  if(!access) return res.status(404).json(missing);
  const where={_id:req.params.id,...access.filter,...check};
  const before=await Meeting.findOne(where).select("actions").lean();
  if(!before) return res.status(409).json(conflict);
  const result=await saveShared(access.team,res.locals.user.id,req.params.id,where,
    {$set:{actions:keepAssignments(parsed,before.actions??[])},$inc:{actionVersion:1}});
  if(!result.matchedCount) return res.status(409).json(conflict);
  res.json({version:version+1});
});

sharingRouter.put("/:id/text",async(req,res)=>{
  const {field,text,version,revision,transcriptVersion}=req.body??{};
  const match=revisionFilter(revision);
  const counter=field==="minutes"?"minutesVersion":"transcriptVersion";
  const check=editFilter(counter,version);
  if(!match||!check||version===undefined||!["transcript","minutes"].includes(field)||
    typeof text!=="string"||text.length>100000||!text.trim())
    return res.status(400).json({message:"Supply non-empty text up to 100,000 characters and current versions."});
  const access=await scope(req.query.workspace,req.params.id,res.locals.user.id,true);
  if(!access) return res.status(404).json(missing);
  const where={_id:req.params.id,...access.filter,...match,...check};
  // Keep owner bookmarks, timestamps, speaker labels and original audio intact.
  let changes:Record<string,unknown>={transcript:text,transcriptRevision:revision,cleanupPending:false,minutesReviewedVersion:""};
  if(field==="minutes"){
    const source=editFilter("transcriptVersion",transcriptVersion);
    if(!source||transcriptVersion===undefined) return res.status(400).json({message:"Transcript version required."});
    Object.assign(where,source);
    const doc=await Meeting.findOne(where).select("transcript transcriptRevision").lean();
    if(!doc||(doc.transcriptRevision??0)!==revision) return res.status(409).json(conflict);
    changes={minutes:text,minutesRevision:revision,minutesSourceTranscript:doc.transcript??"",minutesReviewedVersion:""};
  }
  const result=await saveShared(access.team,res.locals.user.id,req.params.id,where,{$set:changes,$inc:{[counter]:1}});
  if(!result.matchedCount) return res.status(409).json(conflict);
  res.json({version:version+1});
});
