import {Meeting} from "../models/Meeting"
import {Workspace} from "../models/Workspace"
import {Conversation} from "./chats"
import {Usage} from "./aiUsage"
import {Alerts} from "./emailAlerts"

type Profile = {
  name:string; email:string; jobTitle?:string; organisation?:string; bio?:string
  avatar?:string|null; shareAvatar?:boolean; blockDirectShares?:boolean; blockWorkspaceAdds?:boolean
  securityEvents?: {event?:string|null;at?:Date|null;device?:string|null;network?:string|null}[]|null
}

// Stream rows without building a second copy of the account in server memory.
// Explicitly select export fields. Never serialise authentication or storage documents.
async function* section<T>(name:string,rows:AsyncIterable<T>,format:(row:T)=>unknown){
  yield ',"'+name+'":['
  let first=true
  for await (const row of rows){
    const item=format(row)
    if(item===undefined)continue
    yield (first?"":",")+JSON.stringify(item)
    first=false
  }
  yield "]"
}
export async function* privacyExport(owner:string,u:Profile){
  const mail=await Alerts.findOne({_id:owner,email:u.email}).select("verified assignments deadlines meetings invitations").lean()
  const initial={
    format:"Meeting Assistant personal export v1",exportedAt:new Date(),
    profile:{name:u.name,email:u.email,jobTitle:u.jobTitle,organisation:u.organisation,bio:u.bio,
      pictureRgb96Base64:u.avatar,shareAvatar:!!u.shareAvatar},
    preferences:{allowDirectShares:!u.blockDirectShares,allowWorkspaceAdds:!u.blockWorkspaceAdds,
      verifiedEmail:!!mail?.verified,assignmentEmails:!!mail?.assignments,deadlineEmails:!!mail?.deadlines,
      meetingEmails:!!mail?.meetings,invitationEmails:!!mail?.invitations},
    securityActivity:(u.securityEvents??[]).map(({event,at,device,network})=>({event,at,device,network}))
  }
  yield JSON.stringify(initial).slice(0,-1)
  const owned=new Set<string>()
  const meetings=Meeting.find({owner}).select("title date startTime endTime attendees agenda transcript minutes recapText actions segments audio.durationSeconds").lean().cursor({batchSize:4})
  yield* section("meetings",meetings,m=>{
    const id=String(m._id)
    owned.add(id)
    return {id,title:m.title,date:m.date,startTime:m.startTime,endTime:m.endTime,attendees:m.attendees,agenda:m.agenda,
      transcript:m.transcript,minutes:m.minutes,recap:m.recapText,recordingSeconds:m.audio?.durationSeconds,
      passages:(m.segments??[]).map(({start,end,text,cleaned,speaker,bookmarked})=>({start,end,text,cleaned,speaker,bookmarked})),
      tasks:(m.actions??[]).map(({task,owner,deadline,due,status})=>({task,owner,deadline,due,status}))}
  })
  yield* section("workspaces",Workspace.find({owner}).select("name meetings").lean().cursor(),w=>({
    name:w.name,meetingIds:w.meetings.map(String).filter(id=>owned.has(id))
  }))
  yield* section("chats",Conversation.find({owner}).select("title ids updated turns").lean().cursor({batchSize:2}),chat=>{
    if(!chat.ids.length||!chat.ids.every(id=>owned.has(id)))return
    return {title:chat.title,meetingIds:chat.ids,updated:chat.updated,
      turns:chat.turns.map(({question,at,answer})=>({question,at,mode:answer.mode,message:answer.message,
        claims:answer.claims.map(({answer,quote,source})=>({answer,quote,source})),
        sources:answer.sources.filter(s=>owned.has(s.meetingId)).map(({meetingId,title,date,label,text,seconds})=>({meetingId,title,date,label,text,seconds}))
      }))}
  })
  yield* section("usage",Usage.find({owner}).select("at feature provider status tokens seconds characters").lean().cursor(),
    ({at,feature,provider,status,tokens,seconds,characters})=>({at,feature,provider,status,tokens,seconds,characters}))
  yield "}"
}
