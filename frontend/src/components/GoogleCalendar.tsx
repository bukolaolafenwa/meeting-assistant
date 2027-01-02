import {useEffect,useRef,useState} from "react"
import {CalendarDays} from "lucide-react"
import {API_URL} from "../api"

type Status={available:boolean;connected:boolean;email:string;count:number;checked?:string;
  accepted:boolean;owned:boolean;problem?:string;reconnect:boolean}
const btn="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50"
const primary="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
const messages:Record<string,string>={
  connected:"Google Calendar connected. Review your sync preferences below.",
  cancelled:"Connection cancelled.",expired:"The connection request expired. Start again.",
  different:"Choose the previously linked Google account or disconnect first.",
  permission:"Please allow calendar and email access and retry.",
  failed:"Google couldn’t connect. Check the server configuration and try again.",
  busy:"A sync is already running. Please try again shortly."
}
async function calendar<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
  const res=await fetch(API_URL+"/api/google-calendar"+path,{credentials:"include",cache:"no-store",signal,
    ...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})})
  const data=await res.json().catch(()=>null)
  if(!res.ok||!data)throw Error(data?.message||"Could not reach Google Calendar settings.")
  return data
}
const problem=(e:unknown)=>e instanceof Error?e.message:"Please refresh and try again."

export function GoogleCalendar(){
  const [result]=useState(()=>new URLSearchParams(location.search).get("calendar")||"")
  const panel=useRef<HTMLDetailsElement>(null)
  const [status,setStatus]=useState<Status>()
  const [busy,setBusy]=useState(true)
  const [message,say]=useState(()=>Object.hasOwn(messages,result)?messages[result]:"")
  const [error,report]=useState("")
  useEffect(()=>{
    if(result&&panel.current){
      panel.current.open=true
      panel.current.scrollIntoView({block:"center"})
      const url=new URL(location.href)
      url.searchParams.delete("calendar")
      history.replaceState(history.state,"",url)
    }
    const controller=new AbortController()
    calendar<Status>("",undefined,controller.signal).then(s=>{if(!controller.signal.aborted)setStatus(s)})
      .catch(e=>{if(!controller.signal.aborted)report(problem(e))})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false)})
    return ()=>controller.abort()
  },[result])
  async function run(path:string,body:object={}){
    setBusy(true);report("");say("")
    try{
      if(path){
        const response=await calendar<{url?:string;revoked?:boolean}>(path,body)
        if(response.url){location.assign(response.url);return}
        if(path==="/disconnect")say(response.revoked?"Disconnected. Existing Google events remain.":
          "Disconnected locally. Check access under your Google Account connections.")
        else say("Sync checked.")
      }
    }catch(e){report(problem(e))}
    try{setStatus(await calendar<Status>(""))}
    catch(e){report(problem(e))}
    finally{setBusy(false)}
  }
  return <details ref={panel} className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 text-slate-700 shadow-sm">
    <summary className="cursor-pointer font-bold text-indigo-800">Google Calendar
      {status?.connected&&(status.reconnect?" · Reconnect":" · Connected")}</summary>
    <p className="my-3 text-sm">Use a separate Meeting Assistant calendar in Google. Only titles and dates or times are copied.
      Changes flow from this app to Google. No guest emails are sent.</p>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {status&&!status.available&&<p>Google Calendar setup is required on the server. Calendar file exports remain available.</p>}
      {status?.connected&&<p className="break-words"><b>{status.email}</b> · {status.count} synced
        {status.checked&&" · Last checked "+new Date(status.checked).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})+" WAT"}</p>}
      {status?.available&&(!status.connected||status.reconnect)&&<>
        <p className="text-sm">Choose your own Google account. Reconnecting the same account resumes its saved settings.</p>
        <button className={primary} onClick={()=>void run("/connect")}>{status.connected?"Reconnect":"Connect Google Calendar"}</button>
      </>}
      {status?.connected&&status.available&&!status.reconnect&&
        <form key={String(status.owned)+String(status.accepted)} className="space-y-3 rounded-xl bg-indigo-50 p-4" onSubmit={e=>{
          e.preventDefault()
          const values=new FormData(e.currentTarget)
          const owned=values.has("owned"),accepted=values.has("accepted")
          if(((status.owned&&!owned)||(status.accepted&&!accepted))&&
            !confirm("Remove automatically synced events for the categories you turned off? Individually added meetings stay synced."))return
          void run("/sync",{owned,accepted})
        }}>
          <div className="flex items-center gap-2 font-semibold"><CalendarDays size={18}/> Automatic sync</div>
          <label className="block"><input type="checkbox" name="owned" defaultChecked={status.owned}/> Meetings I own</label>
          <label className="block"><input type="checkbox" name="accepted" defaultChecked={status.accepted}/> Invitations I accepted</label>
          <p className="text-sm">Starts with today and future dates. The server checks every two minutes. Deleted meetings and withdrawn or declined invitations are removed from this calendar.</p>
          <button className={primary}>Save and sync</button>
          <button type="button" className={btn+" ml-2"} onClick={()=>void run("/sync")}>Sync now</button>
        </form>}
      <div className="flex flex-wrap gap-2">
        <button className={btn} onClick={()=>void run("")}>Refresh status</button>
        {status?.connected&&<button className={btn} onClick={()=>{
          if(confirm("Stop syncing and revoke access? Existing calendar entries stay in Google. Reconnecting resumes saved settings."))void run("/disconnect")
        }}>Disconnect</button>}
      </div>
    </fieldset>
    <p role="status" className="mt-2 text-sm">{busy?"Please wait…":message}</p>
    {(error||status?.problem)&&<p role="alert" className="text-red-700">{error||status?.problem}</p>}
  </details>
}

export function AddToGoogle({id}:{id:string}){
  const [busy,setBusy]=useState(false)
  const [message,say]=useState("")
  async function add(){
    setBusy(true);say("")
    try{
      const status=await calendar<Status>("")
      if(!status.connected||status.reconnect||!status.available){
        say("Open Google Calendar on the dashboard to connect your account first.");return
      }
      if(!confirm("Keep this meeting’s title and schedule synced with "+status.email+"?"))return
      await calendar("/sync",{meeting:id})
      say("Sync requested. Check Google Calendar on the dashboard for status.")
    }catch(e){say(problem(e))}
    finally{setBusy(false)}
  }
  return <div className="mt-2">
    <button disabled={busy} className={btn} onClick={()=>void add()}>Add to Google Calendar</button>
    <p role="status" className="mt-1 text-sm">{busy?"Checking…":message}</p>
  </div>
}
