import {validEmail} from "../services/emailAddress"
import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {Workspace} from "../models/Workspace";
import {Meeting} from "../models/Meeting";
import {User} from "../models/User";
import {requireAuth} from "../middleware/requireAuth";

export const workspaceRouter=Router();
const validId=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{24}$/.test(s);
const conflict={message:"Workspace changed. Refresh before trying again."};
const missing={message:"Workspace unavailable or membership removed."};
const allowed=(account:string)=>({$or:[{owner:account},{"members.account":account}]});
const limit=rateLimit({windowMs:60000,limit:30,keyGenerator:(_,res)=>String(res.locals.user.id),
  message:{message:"Please wait a minute before making more changes."}});
workspaceRouter.use(requireAuth,(_,res,next)=>{res.set("Cache-Control","private, no-store");next()});
workspaceRouter.param("id",(_,res,next,id)=>validId(id)?next():res.status(404).json(missing));

function named(value:unknown){
  if(typeof value!=="string") return;
  const name=value.trim().replace(/\s+/g," ");
  if(!name||name.length>80) return;
  return {name,nameKey:name.normalize("NFKC").toLowerCase()};
}
const duplicate={message:"You already have a workspace with that name."};
workspaceRouter.post("/",limit,async(req,res)=>{
  const name=named(req.body?.name);
  if(!name) return res.status(400).json({message:"Enter a workspace name of 1–80 characters."});
  try{
    const team=await Workspace.create({owner:res.locals.user.id,...name});
    res.status(201).json({id:String(team._id)});
  }catch(e){
    if((e as {code?:number}).code===11000) return res.status(409).json(duplicate);
    throw e;
  }
});

workspaceRouter.get("/",async(_,res)=>{
  const account=String(res.locals.user.id);
  const teams=await Workspace.find(allowed(account)).select("name owner members meetings").sort({name:1,_id:1}).lean();
  const owners=await User.find({_id:{$in:teams.map(t=>t.owner)}}).select("name").lean();
  const active=new Set((await Meeting.find({_id:{$in:teams.flatMap(t=>t.meetings)}})
    .select("_id").lean()).map(m=>String(m._id)));
  const names=new Map(owners.map(u=>[String(u._id),u.name]));
  res.json({teams:teams.map(t=>({id:String(t._id),name:t.name,owner:names.get(String(t.owner))??"Owner",
    role:String(t.owner)===account?"Owner":t.members.find(m=>String(m.account)===account)?.role,
    people:t.members.length+1,count:t.meetings.filter(id=>active.has(String(id))).length}))});
});

workspaceRouter.get("/:id",async(req,res)=>{
  const account=String(res.locals.user.id);
  const t=await Workspace.findOne({_id:req.params.id,...allowed(account)}).lean();
  if(!t) return res.status(404).json(missing);
  const admin=String(t.owner)===account;
  const users=await User.find({_id:{$in:[t.owner,...t.members.map(m=>m.account)]}}).select(admin?"name email":"name").lean();
  const person=(id:unknown,role:string)=>{
    const user=users.find(u=>String(u._id)===String(id));
    return {role,name:user?.name??"Unavailable account",...(admin?{id:String(id),email:user?.email??""}:{})};
  };
  const meetings=await Meeting.find({owner:t.owner,_id:{$in:t.meetings}}).select("title date").sort({date:-1,_id:1}).lean();
  res.json({id:String(t._id),name:t.name,version:t.version,
    role:admin?"Owner":t.members.find(m=>String(m.account)===account)?.role,
    people:[person(t.owner,"Owner"),...t.members.map(m=>person(m.account,m.role))],
    meetings:meetings.map(m=>({id:String(m._id),title:m.title,date:m.date}))});
});

// All membership and meeting changes compare the version the user reviewed.
workspaceRouter.put("/:id",limit,async(req,res)=>{
  const actor=String(res.locals.user.id);
  const {operation,version,account,email,role,meeting,name}=req.body??{};
  if(!Number.isSafeInteger(version)||version<0) return res.status(400).json({message:"Workspace version required."});
  const leave=operation==="leave";
  const key={_id:req.params.id,...(leave?{"members.account":actor}:{owner:actor})};
  const t=await Workspace.findOne(key).lean();
  if(!t) return res.status(404).json(missing);
  if(t.version!==version) return res.status(409).json(conflict);
  if(operation==="delete"){
    const result=await Workspace.deleteOne({...key,version});
    return result.deletedCount?res.json({removed:true}):res.status(409).json(conflict);
  }
  const members=t.members.map(m=>({account:m.account,role:m.role}));
  const meetings=[...t.meetings];
  const target=leave?actor:account;
  const index=members.findIndex(m=>String(m.account)===target);
  const fields:Record<string,unknown>={};
  if(["add","role"].includes(operation)&&!["Viewer","Editor"].includes(role))
    return res.status(400).json({message:"Choose Viewer or Editor."});
  switch(operation){
    case "rename":{
      const next=named(name);
      if(!next) return res.status(400).json({message:"Enter a name of 1–80 characters."});
      Object.assign(fields,next);
      break;
    }
    case "add":{
      if(members.length>=50) return res.status(400).json({message:"This workspace has reached 50 collaborators."});
      if(!validEmail(email))
        return res.status(400).json({message:"Enter a registered email address."});
      const user=await User.findOne({email:email.trim().toLowerCase(),blockWorkspaceAdds:{$ne:true}}).select("_id").lean();
      if(!user||String(user._id)===actor) return res.status(400).json({message:"This account is unavailable for sharing. Check the email or ask about privacy settings."});
      if(members.some(m=>String(m.account)===String(user._id))) return res.status(409).json({message:"Already a member."});
      members.push({account:user._id,role});
      fields.members=members;
      break;
    }
    case "role": case "remove": case "leave":
      if(index<0) return res.status(409).json(conflict);
      if(operation==="role") members[index].role=role;
      else members.splice(index,1);
      fields.members=members;
      break;
    case "link": case "unlink":{
      if(!validId(meeting)) return res.status(400).json({message:"Choose a meeting."});
      const i=meetings.findIndex(m=>String(m)===meeting);
      if(operation==="link"){
        if(i>=0) return res.status(409).json({message:"Meeting already linked."});
        if(meetings.length>=250) return res.status(400).json({message:"This workspace has reached 250 meetings."});
        const owned=await Meeting.findOne({_id:meeting,owner:actor}).select("_id").lean();
        if(!owned) return res.status(404).json({message:"Choose a meeting you own."});
        meetings.push(owned._id);
      }else{
        if(i<0) return res.status(409).json(conflict);
        meetings.splice(i,1);
      }
      fields.meetings=meetings;
      break;
    }
    default:return res.status(400).json({message:"Unknown workspace operation."});
  }
  try{
    const result=await Workspace.updateOne({...key,version},{$set:fields,$inc:{version:1}},{runValidators:true});
    if(!result.matchedCount) return res.status(409).json(conflict);
    res.json({version:version+1});
  }catch(e){
    if((e as {code?:number}).code===11000) return res.status(409).json(duplicate);
    throw e;
  }
});
