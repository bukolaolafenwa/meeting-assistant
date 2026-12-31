import {useEffect,useState} from "react"
import {Shield,Download,Trash2,Monitor} from "lucide-react"
import {API_URL} from "../api"
import PasswordInput from "./PasswordInput"

type Snapshot={email:string;revision:number;allowDirect:boolean;allowTeams:boolean;requiresCode:boolean;
  meetings:number;workspaces:number;chats:number}
const options={
  export:{label:"Download my data",icon:Download,detail:"The JSON file contains profile and privacy settings, recent security and AI usage events, your workspace names, owned meeting text, tasks and linked saved chats. It excludes audio, credentials and meetings owned by others. Keep the file private."},
  forget:{label:"Forget recognised browsers",icon:Monitor,detail:"Future sign-ins from these browsers can trigger new-browser alerts again. To end active sessions, use Active sessions below."},
  clear:{label:"Clear saved chats",icon:Trash2,detail:"Permanently delete your saved Q&A conversations across all meetings. Busy chats are skipped. Meetings, tasks, transcripts and other people's data are unaffected."}
}
type Choice=keyof typeof options
const base=API_URL+"/api/auth/account/privacy"
const field="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
const label="block text-sm font-semibold text-slate-800"
const button="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
async function request(path="",method="GET",body?:object,signal?:AbortSignal){
  const response=await fetch(base+path,{method,credentials:"include",cache:"no-store",signal,
    ...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})})
  if(!response.ok){
    const data=await response.json().catch(()=>null)
    throw Error((data?.message||"Could not complete the request. Refresh and try again.")+
      (data?.retryAfter?" Retry in "+data.retryAfter+" seconds.":""))
  }
  return response
}
export default function AccountPrivacy({email}:{email:string}){
  const [data,set]=useState<Snapshot>()
  const [choice,choose]=useState<Choice>()
  const [refresh,reload]=useState(0)
  const [busy,wait]=useState(false)
  const [error,fail]=useState("")
  const [notice,say]=useState("")
  useEffect(()=>{
    const controller=new AbortController()
    request("","GET",undefined,controller.signal).then(r=>r.json()).then(row=>{
      if(row.email!==email)throw Error("Account changed. Reload this page.")
      if(!controller.signal.aborted)set(row)
    }).catch(()=>{if(!controller.signal.aborted)fail("Unable to load privacy settings. Try refreshing.")})
    return ()=>controller.abort()
  },[email,refresh])
  async function run(work:()=>Promise<void>){
    if(busy)return
    wait(true);fail("");say("")
    try{await work()}catch(e){fail(e instanceof Error?e.message:"Please try again.")}
    finally{wait(false)}
  }
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-lg font-bold"><Shield size={20}/>Privacy and data</h3>
      <button type="button" disabled={busy} className="text-sm font-semibold text-indigo-700"
        onClick={()=>{set(undefined);choose(undefined);fail("");say("");reload(refresh+1)}}>Refresh privacy</button>
    </div>
    {data&&<>
      <div className="grid grid-cols-3 gap-2 text-sm">{[["Meetings",data.meetings],["Workspaces",data.workspaces],["Saved chats",data.chats]].map(([title,count])=>
        <div key={title} className="min-w-0 break-words rounded-lg bg-indigo-50 p-2"><strong className="block text-xl text-indigo-900">{count}</strong>{title}</div>)}</div>
      <form onSubmit={event=>{
        event.preventDefault()
        const values=new FormData(event.currentTarget)
        void run(async()=>{
          const settings={allowDirect:values.has("direct"),allowTeams:values.has("teams")}
          const saved=await (await request("","PUT",{accountEmail:email,revision:data.revision,...settings})).json()
          set({...data,...settings,revision:saved.revision});say("Privacy settings saved.")
        })
      }}>
        <fieldset className="space-y-3 text-sm" disabled={busy||!!choice}>
          <label className="block"><input type="checkbox" name="direct" defaultChecked={data.allowDirect}/> Allow people to share meetings directly with me and send me meeting invitations</label>
          <label className="block"><input type="checkbox" name="teams" defaultChecked={data.allowTeams}/> Allow people to add me to workspaces</label>
          <p className="text-slate-600">Changes apply to new invitations. Existing access and assignments stay in place.</p>
          <button className={button}>Save privacy settings</button>
        </fieldset>
      </form>
      {!choice?<div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {(Object.keys(options) as Choice[]).map(k=>{
          const {icon:Icon,label}=options[k]
          return <button key={k} type="button" disabled={busy||(k==="clear"&&!data.chats)}
            onClick={()=>{choose(k);fail("");say("")}} className={"flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold disabled:opacity-50 "+(k==="clear"?"text-red-700":"text-indigo-700")}>
            <Icon size={16}/>{label}</button>
        })}
      </div>:<form key={choice} onSubmit={event=>{
        event.preventDefault()
        const form=event.currentTarget
        const values=new FormData(form)
        void run(async()=>{
          const result=await request("/"+choice,"POST",{accountEmail:email,password:values.get("password"),
            code:values.get("code"),confirm:values.get("confirm")})
          if(choice==="export"){
            const blob=await result.blob()
            const url=URL.createObjectURL(blob)
            const a=document.createElement("a")
            a.href=url;a.download="meeting-assistant-data.json";a.click()
            setTimeout(()=>URL.revokeObjectURL(url),60000)
            say("Download started. Keep the file private.")
          }else{
            const body=await result.json()
            if(choice==="clear"){
              set({...data,chats:body.chats})
              window.dispatchEvent(new Event("meeting:chats-cleared"))
            }
            say(body.message)
          }
          choose(undefined)
        })
      }}>
        <fieldset className="space-y-3 rounded-lg bg-slate-50 p-4" disabled={busy}>
          <h4 className="font-bold">{options[choice].label}</h4>
          <p className="text-sm">{options[choice].detail}</p>
          {choice==="clear"&&<label className={label}>Type CLEAR to confirm<input name="confirm" autoComplete="off" required pattern="CLEAR" className={field}/></label>}
          <PasswordInput label="Current account password" labelClassName={label} className={field} required name="password" autoComplete="current-password" maxLength={128}/>
          {data.requiresCode&&<label className={label}>Fresh authenticator or unused recovery code<input className={field} required name="code" autoComplete="one-time-code" maxLength={64}/></label>}
          <div className="flex flex-wrap gap-3">
            <button className={button+(choice==="clear"?" bg-red-700":"")}>{busy?"Working…":options[choice].label}</button>
            <button type="button" className="font-semibold text-indigo-700" onClick={()=>{choose(undefined);fail("")}}>Cancel</button>
          </div>
        </fieldset>
      </form>}
    </>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice&&<p role="status" className="text-sm text-emerald-700">{notice}</p>}
  </section>
}
