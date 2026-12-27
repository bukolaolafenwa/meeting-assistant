import {Router} from "express"
import {randomUUID} from "node:crypto"
import {requireAuth} from "../middleware/requireAuth"
import {Meeting} from "../models/Meeting"
import {choices,assignedTasks,saveAssignment} from "../services/assignments"

export const assignmentRouter=Router()
const valid=(id:unknown):id is string=>typeof id==="string"&&/^[a-f0-9]{24}$/.test(id)
const conflict={message:"The task or access changed. Refresh before trying again."}
assignmentRouter.use(requireAuth,(_,res,next)=>{res.set("Cache-Control","private, no-store");next()})
assignmentRouter.get("/",async(_,res)=>{
  res.json({items:await assignedTasks(String(res.locals.user.id))})
})
assignmentRouter.get("/:id",async(req,res)=>{
  const people=valid(req.params.id)?await choices(req.params.id,String(res.locals.user.id)):null
  if(!people)return res.status(404).json({message:"Meeting unavailable."})
  res.json({people})
})

assignmentRouter.patch("/:id/:task",async(req,res)=>{
  const {id,task}=req.params
  const {operation,version,assignee,assignmentId,status}=req.body??{}
  const account=String(res.locals.user.id)
  if(!valid(id)||!/^[-\w]{1,64}$/.test(task)||!Number.isSafeInteger(version)||version<0||
    !["assign","status"].includes(operation))return res.status(400).json({message:"Invalid task change."})
  const assigning=operation==="assign"
  if(assigning?assignee!==""&&!valid(assignee):
    !["Open","In progress","Done"].includes(status)||typeof assignmentId!=="string"||assignmentId.length!==36)
    return res.status(400).json({message:"Choose an account or a valid task status."})
  const expected=assigning?{owner:account}:{actions:{$elemMatch:{id:task,assignee:account,assignmentId}}}
  const meeting=(await Meeting.findOne({_id:id,...expected}).select("actions actionVersion owner"))?.toObject()
  if(!meeting)return res.status(404).json({message:"Assignment unavailable. Refresh your tasks."})
  const item=meeting.actions.find(a=>a.id===task)
  if(!item||(meeting.actionVersion??0)!==version)return res.status(409).json(conflict)
  if(assigning){
    if(assignee){
      const person=(await choices(id,account))?.find(p=>p.id===assignee)
      if(!person)return res.status(403).json({message:"Share this meeting with the account first, then refresh the people list."})
      if(item.assignee===assignee)return res.status(409).json(conflict)
      item.assignee=person.id
      item.assignmentId=randomUUID()
      item.owner=person.name
    }else{
      if(!item.assignee)return res.status(409).json(conflict)
      delete item.assignee
      delete item.assignmentId
      item.owner=""
    }
  }else item.status=status
  const result=await saveAssignment(id,String(meeting.owner),assigning?assignee:account,version,meeting.actions,expected)
  if(!result.matchedCount)return res.status(409).json(conflict)
  res.json({version:version+1,...(assigning?{item}:{status})})
})
