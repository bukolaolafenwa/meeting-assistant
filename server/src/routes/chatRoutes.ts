import {Router} from "express";
import {requireAuth} from "../middleware/requireAuth";
import {Meeting} from "../models/Meeting";
import {Conversation,available,validChat} from "../services/chats";

export const chatRouter=Router();
chatRouter.use(requireAuth,(_req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
chatRouter.get("/",async(req,res)=>{
  const {meeting,page="1"}=req.query;
  if(typeof page!=="string" || !/^[1-9]\d{0,4}$/.test(page) ||
    (meeting!==undefined && (typeof meeting!=="string" || !/^[a-f0-9]{24}$/.test(meeting)))){
    res.status(400).json({message:"Invalid history filter."});return;
  }
  const owner=String(res.locals.user.id);
  const hidden=await Meeting.find({owner,trashedAt:{$ne:null}}).select("_id").lean();
  const rows=await Conversation.find({owner,ids:{$nin:hidden.map(m=>String(m._id))},...(meeting?{$and:[{ids:[meeting]}]}:{})})
    .select("title updated version ids").sort({updated:-1,_id:-1}).skip((Number(page)-1)*15).limit(16).lean();
  res.json({chats:rows.slice(0,15),more:rows.length>15});
});
chatRouter.get("/:id",async(req,res)=>{
  const owner=String(res.locals.user.id);
  const row=validChat(req.params.id)?await Conversation.findOne({_id:req.params.id,owner})
    .select("title updated version ids turns").lean():null;
  if(!row || await Meeting.countDocuments({owner,_id:{$in:row.ids}})!==row.ids.length){
    res.status(404).json({message:"This chat or a linked meeting is unavailable."});return;
  }
  res.json(row);
});
chatRouter.delete("/:id",async(req,res)=>{
  const {version}=req.body??{};
  if(!validChat(req.params.id)||!Number.isSafeInteger(version)||version<1){
    res.status(400).json({message:"Invalid chat."});return;
  }
  const result=await Conversation.deleteOne({_id:req.params.id,owner:String(res.locals.user.id),version,...available()});
  if(!result.deletedCount){
    res.status(409).json({message:"Chat changed or unavailable. Refresh history."});return;
  }
  res.json({deleted:true});
});
