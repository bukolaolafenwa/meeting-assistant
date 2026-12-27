import {Meeting} from "../models/Meeting"
import {Workspace} from "../models/Workspace"
import {User} from "../models/User"

const membership=(account:string)=>({members:{$elemMatch:{account,role:{$in:["Editor","Viewer"]}}}})

// Only the meeting owner can request this directory. No global user lookup.
export async function choices(id:string,owner:string){
  const meeting=await Meeting.findOne({_id:id,owner}).select("members").lean()
  if(!meeting)return null
  const teams=await Workspace.find({owner,meetings:id}).select("members").lean()
  const direct=new Set((meeting.members??[]).map(m=>String(m.account)))
  const ids=new Set([owner,...direct,...teams.flatMap(t=>t.members.map(m=>String(m.account)))])
  const users=await User.find({_id:{$in:[...ids]}}).select("name email").sort({name:1,_id:1}).lean()
  return users.map(u=>{
    const id=String(u._id)
    return {id,name:u.name,email:u.email,via:id===owner?"Me":direct.has(id)?"Direct":"Workspace"}
  })
}

export async function assignedTasks(account:string){
  const docs=await Meeting.find({"actions.assignee":account})
    .select("title date owner members actions actionVersion").lean()
  if(!docs.length)return []
  const teams=await Workspace.find({...membership(account),meetings:{$in:docs.map(m=>m._id)}}).select("owner meetings").lean()
  const linked=new Set(teams.flatMap(t=>t.meetings.map(id=>String(t.owner)+"/"+String(id))))
  const people=await User.find({_id:{$in:docs.map(m=>m.owner)}}).select("name").lean()
  const names=new Map(people.map(u=>[String(u._id),u.name]))
  return docs.flatMap(m=>{
    const meetingId=String(m._id),owner=String(m.owner)
    const own=owner===account
    if(!own&&!m.members?.some(p=>String(p.account)===account)&&!linked.has(owner+"/"+meetingId))return []
    return m.actions.filter(a=>a.assignee===account&&a.assignmentId).map(a=>({
      meetingId,title:m.title,date:m.date,version:m.actionVersion??0,own,from:names.get(owner)??"Meeting owner",
      assignmentId:a.assignmentId!,id:a.id!,task:a.task!,owner:a.owner??"",status:a.status!,due:a.due??"",deadline:a.deadline??""
    }))
  })
}

// Check the recipient's access in the same write as the change. A workspace
// membership is locked against leave, deletion, removal and unlink on Atlas.
export async function saveAssignment(id:string,owner:string,recipient:string,version:number,
  actions:unknown[],expected:Record<string,unknown>){
  const where={_id:id,owner,actionVersion:version===0?{$in:[0,null]}:version,...expected}
  const update={$set:{actions},$inc:{actionVersion:1}}
  if(!recipient||recipient===owner)
    return Meeting.updateOne(where,update,{runValidators:true})
  const direct=await Meeting.updateOne({...where,...membership(recipient)},update,{runValidators:true})
  if(direct.matchedCount)return direct
  return Meeting.db.transaction(async session=>{
    const guard=await Workspace.updateOne({owner,meetings:id,...membership(recipient)},
      {$inc:{editLock:1}},{session,timestamps:false})
    if(!guard.matchedCount)return {matchedCount:0}
    return Meeting.updateOne(where,update,{session,runValidators:true})
  })
}
