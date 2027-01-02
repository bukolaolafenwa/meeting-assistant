import {Router} from "express"
import {requireAuth} from "../middleware/requireAuth"
import {Meeting} from "../models/Meeting"
import {reserve,ScheduleConflict} from "../services/schedule"

export const trashRouter=Router()
const missing={message:"Meeting unavailable or already changed. Refresh and try again."}
trashRouter.use(requireAuth,(_,res,next)=>{res.set("Cache-Control","private, no-store");next()})
trashRouter.param("id",(_,res,next,id)=>/^[a-f0-9]{24}$/.test(id)?next():res.status(404).json(missing))

trashRouter.get("/",async(_,res)=>{
  const rows=await Meeting.find({owner:res.locals.user.id,trashedAt:{$ne:null}})
    .select("title date trashedAt").sort({trashedAt:-1,_id:-1}).lean()
  res.json({meetings:rows.map(m=>({id:String(m._id),title:m.title,date:m.date,trashedAt:m.trashedAt}))})
})

trashRouter.put("/:id",async(req,res)=>{
  const result=await Meeting.updateOne({_id:req.params.id,owner:res.locals.user.id,trashedAt:null},
    {$set:{trashedAt:new Date()},$inc:{scheduleVersion:1}})
  if(!result.matchedCount)return res.status(404).json(missing)
  res.json({trashed:true})
})

trashRouter.put("/:id/restore",async(req,res)=>{
  const owner=String(res.locals.user.id)
  const _id=req.params.id
  const row=await Meeting.findOne({_id,owner,trashedAt:{$ne:null}})
    .select("date startTime endTime trashedAt").lean()
  const trashedAt=row?.trashedAt
  if(!trashedAt)return res.status(404).json(missing)
  // Reuse the scheduling lock. Compare the timestamp to guard against a newer deletion.
  try{
    const plan={dates:[row.date],startTime:row.startTime||"",endTime:row.endTime||"",remindMinutes:0}
    const result=await reserve(owner,plan,_id,session=>Meeting.updateOne(
      {_id,owner,trashedAt},{$set:{trashedAt:null},$inc:{scheduleVersion:1}},{session:session??undefined}).exec())
    if(!result.matchedCount)return res.status(404).json(missing)
    res.json({restored:true})
  }catch(error){
    if(error instanceof ScheduleConflict)return res.status(409).json({
      message:error.message.replace("Choose another time.","Move the conflicting meeting first. This meeting is still in Trash.")})
    throw error
  }
})
