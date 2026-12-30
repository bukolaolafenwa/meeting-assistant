import {TextField,useValidation} from "./Validation"
import {useContext,useEffect,useState} from "react"
import {API_URL} from "../api"
import {UnsavedChangesContext,useUnsavedChanges} from "../hooks/useUnsavedChanges"
import ActionTracker from "./ActionTracker"
import "./sharing.css"

type Role="Viewer"|"Editor"
type Member={id:string;name:string;email:string;role:Role;audio:boolean}
type Access={teams:string[];version:number;revision:number;recorded:boolean;members:Member[]}
type Summary={id:string;title:string;owner:string;date:string;role:Role}
type Shared=Omit<Summary,"owner">&{
  attendees:string;agenda:string;startTime?:string;endTime?:string;audio:boolean;revision:number
  transcript:string;minutes:string;transcriptVersion:number;minutesVersion:number;stale:boolean
  tasks:{task:string;due:string;owner:string;status:string;deadline:string}[]
}
const root=API_URL+"/api/sharing"
async function api<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
  const response=await fetch(root+path,{credentials:"include",cache:"no-store",signal,
    ...(body?{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})})
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data) throw Error(data?.message||"Unable to load sharing information. Please try again.")
  return data
}
const message=(e:unknown)=>e instanceof Error?e.message:"Please try again."

function Permissions({person,recorded,save}:{person?:Member;recorded:boolean;save:(change:object,onAddError?:(problem:string)=>void)=>Promise<boolean>}){
  const addressCheck=useValidation()
  const [addError,setAddError]=useState("")
  const [email,setEmail]=useState("")
  const [role,setRole]=useState<Role>(person?.role??"Viewer")
  const [audio,setAudio]=useState(person?.audio??false)
  const label=person?.email||"new collaborator"
  return <form {...addressCheck.events} className="grant" onSubmit={async event=>{
    event.preventDefault()
    if(!person&&!addressCheck.check(event.currentTarget))return
    const address=person?.email||email.trim()
    if(!confirm("Give "+address+" "+role+" access"+(audio?" including the current recording":" without audio")+"?")) return
    setAddError("")
    const ok=await save(person?{operation:"update",account:person.id,role,audio}:{operation:"add",email:address,role,audio},person?undefined:setAddError)
    if(ok){addressCheck.reset();setEmail("");setRole("Viewer");setAudio(false)}
  }}>
    {person?<div className="grow"><b>{person.name}</b><p>{person.email}</p></div>:
      <div className="grow"><TextField name="email" label="Registered email" type="email" autoComplete="off"
              required maxLength={254} value={email} className="mt-1 w-full" placeholder="name@example.com"
              error={addressCheck.feedback.email||addError}
              onChange={e=>{setAddError("");setEmail(e.target.value)}}/></div>}
    <label>Role<select aria-label={"Role for "+label} value={role} onChange={e=>setRole(e.target.value as Role)}>
      <option>Viewer</option><option>Editor</option>
    </select></label>
    {recorded&&<label className="audio-choice"><input type="checkbox" checked={audio}
      onChange={e=>setAudio(e.target.checked)}/> Include current audio</label>}
    <button className="primary" disabled={person?person.role===role&&person.audio===audio:!email.trim()}>{person?"Save access":"Share"}</button>
    {person&&<button type="button" className="remove" onClick={()=>{
      if(confirm("Remove access for "+(person.email||person.name)+"?"))void save({operation:"remove",account:person.id})
    }}>Remove access</button>}
  </form>
}

export function ShareMeeting({id}:{id:string}){
  const [data,setData]=useState<Access>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const [notice,setNotice]=useState("")
  async function refresh(change?:object,onAddError?:(problem:string)=>void){
    if(busy) return false
    setBusy(true);setError("");setNotice("")
    try{
      if(change&&data){
        await api("/"+id+"/access",{...change,version:data.version,revision:data.revision})
        onAddError=undefined // A following refresh failure belongs to the panel.
        setNotice("Access updated.")
      }
      setData(await api<Access>("/"+id+"/access"))
      return true
    }catch(e){(onAddError??setError)(message(e));return false}
    finally{setBusy(false)}
  }
  return <details className="sharing" onToggle={e=>{if(e.currentTarget.open)void refresh()}}>
    <summary>Share meeting</summary>
    <p className="mt-3">You own this meeting. Share one meeting with a registered account. The app does not verify email ownership. Confirm the account with the recipient first. Access starts immediately. No email is sent.</p>
    <p className="my-2"><b>Viewers</b> can read meeting details, attendees, agenda, saved transcript, minutes and tasks, including future updates. <b>Editors</b> can also change the original transcript, minutes and tasks. Only you can change access, manage recordings or mark minutes as reviewed.</p>
    <p>Audio is optional. A replacement recording needs fresh permission. Recipients can copy anything they can access. Removing access cannot recall copies.</p>
    <button type="button" className="mt-3" disabled={busy} onClick={()=>refresh()}>Refresh access</button>
    <p role="status" className="text-emerald-800">{busy?"Updating…":notice}</p>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    {data&&<fieldset disabled={busy} key={id+"-"+data.version+"-"+data.revision} className="min-w-0">
      {!!data.teams?.length&&<p className="mt-3 rounded-lg bg-indigo-50 p-3">Shared through {data.teams.join(", ")}. Manage workspace access separately under Team workspaces.</p>}
      <h3>{data.members.length?"Direct access ("+data.members.length+")":data.teams?.length?"No direct shares":"Private · Only you"}</h3>
      {data.recorded&&<p>Current audio · Version {data.revision}</p>}
      {data.members.map(m=><Permissions key={m.id} person={m} recorded={data.recorded} save={refresh}/>)}
      <h3>Add a person</h3>
      <Permissions recorded={data.recorded} save={refresh}/>
    </fieldset>}
  </details>
}

export function SharedList({onOpen}:{onOpen:(id:string)=>void}){
  const [rows,setRows]=useState<Summary[]>([])
  const [attempt,setAttempt]=useState(0)
  const [state,setState]=useState("Loading…")
  useEffect(()=>{
    const ctrl=new AbortController()
    setState("Loading…")
    api<{meetings:Summary[]}>("/",undefined,ctrl.signal).then(result=>{
      if(!ctrl.signal.aborted){setRows(result.meetings);setState("")}
    }).catch(e=>{if(!ctrl.signal.aborted){setRows([]);setState(message(e))}})
    return ()=>ctrl.abort()
  },[attempt])
  return <details className="sharing">
    <summary>Shared with me {!state&&"("+rows.length+")"}</summary>
    <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
      <span role="status">{state||(rows.length?"Shared separately from your own meetings.":"Nobody has shared a meeting with you yet.")}</span>
      <button onClick={()=>setAttempt(n=>n+1)}>Refresh shared meetings</button>
    </div>
    {rows.map(row=><div className="grant" key={row.id}>
      <div className="grow"><b>{row.title}</b><p>{row.date} · Shared by {row.owner}</p></div>
      <span className="badge">{row.role}</span>
      <button onClick={()=>onOpen(row.id)}>Open meeting</button>
    </div>)}
  </details>
}

function Content({initial,workspace}:{initial:Shared;workspace?:string}){
  const [doc,setDoc]=useState(initial)
  const [minutes,setMinutes]=useState(initial.minutes)
  const [transcript,setTranscript]=useState(initial.transcript)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState("")
  const [notice,setNotice]=useState("")
  const editable=doc.role==="Editor"
  const changed=transcript!==doc.transcript
  useUnsavedChanges(saving||changed||minutes!==doc.minutes)
  async function save(field:"transcript"|"minutes"){
    const text=field==="minutes"?minutes:transcript
    const counter=field==="minutes"?"minutesVersion":"transcriptVersion"
    if(!confirm(field==="minutes"?"Save this draft against the current transcript? The owner must review it again.":"Update the shared transcript? Existing timestamps stay unchanged. Check the minutes afterwards."))return
    setSaving(true);setError("");setNotice("")
    try{
      const result=await api<{version:number}>("/"+doc.id+"/text"+(workspace?"?workspace="+encodeURIComponent(workspace):""),{field,text,version:doc[counter],
        transcriptVersion:doc.transcriptVersion,revision:doc.revision})
      setDoc({...doc,[counter]:result.version,[field]:text,stale:field==="transcript"&&!!doc.minutes})
      setNotice(field==="minutes"?"Draft minutes saved.":"Transcript saved.")
    }catch(e){setError(message(e))}
    finally{setSaving(false)}
  }
  return <>
    <section className="sharing">
      <span className="badge">{doc.role}</span>
      <h1 className="mt-3 text-2xl font-bold">{doc.title}</h1>
      <p>{doc.date} {doc.startTime&&"· "+doc.startTime+"–"+doc.endTime+" WAT"}</p>
      <h3>Attendees</h3><p>{doc.attendees||"None listed"}</p>
      <h3>Agenda</h3><p className="whitespace-pre-wrap">{doc.agenda||"No agenda"}</p>
      {doc.audio&&<><h3>Shared recording</h3>
        <audio controls className="mt-2 w-full" crossOrigin="use-credentials" preload="none"
          src={root+"/"+doc.id+"/audio/"+doc.revision}/></>}
      <p className="mt-5 rounded-lg bg-indigo-50 p-3">{editable?
        "Your edits change the original meeting. Save text explicitly. Action items save automatically.":"You have read-only access."}</p>
      <h3>Transcript</h3>
      {editable?<><textarea aria-label="Transcript" rows={7} maxLength={100000} value={transcript} disabled={saving}
        onChange={e=>{setTranscript(e.target.value);setNotice("")}}/>
        <button disabled={saving||!changed||!transcript.trim()} onClick={()=>save("transcript")}>Save transcript</button></>:
        <p className="whitespace-pre-wrap">{doc.transcript||"No current transcript."}</p>}
      <h3>Minutes</h3>
      {doc.stale&&<p className="text-amber-800">The transcript has changed. Check these minutes against it before saving.</p>}
      {editable?<><textarea aria-label="Minutes" rows={8} maxLength={100000} value={minutes} disabled={saving}
        onChange={e=>{setMinutes(e.target.value);setNotice("")}}/>
        <button disabled={saving||changed||!minutes.trim()||(!doc.stale&&minutes===doc.minutes)} onClick={()=>save("minutes")}>Save draft minutes</button>
        {changed&&<p>Save or undo transcript changes first.</p>}</>:
        <p className="whitespace-pre-wrap">{doc.minutes||"No current minutes."}</p>}
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      <p role="status" className="text-emerald-800">{saving?"Saving…":notice}</p>
    </section>
    <div className="mt-5 rounded-2xl bg-white p-5 shadow-sm">
      {editable?<ActionTracker shared workspace={workspace} meetingId={doc.id} meetingDate={doc.date} attendees={doc.attendees}
        minutes={doc.stale?"":doc.minutes} passages={[]}/>:<>
        <h2 className="text-xl font-semibold">Action items</h2>
        {!doc.tasks.length&&<p>No tasks yet.</p>}
        {doc.tasks.map((task,i)=><article key={i} className="mt-3 border-t border-slate-200 py-3 break-words">
          <b>{task.task}</b><p>{task.owner||"Unassigned"} · {task.status} · {task.due||task.deadline||"No date"}</p>
        </article>)}
      </>}
    </div>
  </>
}

export function SharedMeeting({id,onBack,workspace}:{id:string;onBack:()=>void;workspace?:string}){
  const registry=useContext(UnsavedChangesContext)
  const [attempt,setAttempt]=useState(0)
  const [doc,setDoc]=useState<Shared>()
  const [state,setState]=useState("Loading…")
  const safe=()=>!Array.from(registry?.values()??[]).some(Boolean)||confirm("Discard unsaved changes?")
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(Array.from(registry?.values()??[]).some(Boolean)){e.preventDefault();e.returnValue=""}}
    window.addEventListener("beforeunload",warn)
    const ctrl=new AbortController()
    api<Shared>("/"+id+(workspace?"?workspace="+encodeURIComponent(workspace):""),undefined,ctrl.signal).then(result=>{
      if(!ctrl.signal.aborted){setDoc(result);setState("")}
    }).catch(e=>{if(!ctrl.signal.aborted)setState(message(e))})
    return ()=>{ctrl.abort();window.removeEventListener("beforeunload",warn)}
  },[id,attempt,registry,workspace])
  return <>
    <div className="flex gap-3 flex-wrap justify-between font-semibold text-indigo-700">
      <button onClick={()=>{if(safe())onBack()}}>← Back to {workspace?"workspace":"meetings"}</button>
      <button onClick={()=>{if(safe()){setDoc(undefined);setState("Loading…");setAttempt(n=>n+1)}}}>Refresh meeting</button>
    </div>
    {state&&<p role="status" className="mt-5">{state}</p>}
    {doc&&<Content initial={doc} workspace={workspace}/>}
  </>
}
