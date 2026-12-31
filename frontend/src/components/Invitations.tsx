import {useEffect,useRef,useState} from "react"
import {API_URL} from "../api"
import type {Meeting} from "../types/meeting"
import {TextField,useValidation} from "./Validation"
import "./sharing.css"

type Version={version:number;schedule:number;closed:boolean}
type Guest={key:string;name:string;email:string;answer:string;delivery:string}
type List=Version & {rows:Guest[]}
type Invite=Version & {id:string;key:string;title:string;host:string;date:string;start:string;end:string;answer:string}
const answers=[["Accepted","Accept"],["Tentative","Tentative"],["Declined","Decline"]]
const alertClass="mt-3 font-medium text-red-700"
const line="mt-3 flex flex-wrap items-center gap-2"
const card="mt-3 rounded-xl border border-slate-200 p-4"
const errorText=(e:unknown)=>e instanceof Error?e.message:"Please refresh and try again."
class AddressError extends Error {}
async function api<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
  const response=await fetch(API_URL+"/api/invitations"+path,{credentials:"include",cache:"no-store",signal,
    ...(body?{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})})
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result){
    const message=result?.message||"Could not confirm this request. Refresh to check."
    if(response.status===400)throw new AddressError(message)
    throw Error(message)
  }
  return result
}

function useInvites<T>(path:string){
  const [data,setData]=useState<T>()
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState("")
  const [notice,setNotice]=useState("")
  const [attempt,reload]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    const signal=controller.signal
    api<T>(path,undefined,signal).then(d=>{if(!signal.aborted)setData(d)})
      .catch(e=>{if(!signal.aborted)setError(errorText(e))})
      .finally(()=>{if(!signal.aborted)setBusy(false)})
    return ()=>controller.abort()
  },[path,attempt])
  function refresh(message=""){
    setBusy(true);setError("");setNotice(message);reload(n=>n+1)
  }
  async function change(id:string,{version,schedule}:Version,body:object,message:string,invalid?:(s:string)=>void){
    if(busy)return false
    setBusy(true);setError("");setNotice("")
    try{
      await api("/"+id,{version,schedule,...body})
      refresh(message)
      return true
    }catch(e){
      if(invalid&&e instanceof AddressError)invalid(e.message)
      else setError(errorText(e))
      setBusy(false)
      return false
    }
  }
  const feedback=<>
    <p role="status" className="mt-2 text-emerald-800">{busy?"Updating…":notice}</p>
    {error&&<p className={alertClass} role="alert">{error}</p>}
  </>
  return {data,busy,refresh,change,feedback}
}

export function GuestList({meeting}:{meeting:Meeting}){
  const {data,busy,refresh,change,feedback}=useInvites<List>("/"+meeting.id)
  const check=useValidation()
  const [email,setEmail]=useState("")
  const [problem,setProblem]=useState("")
  const outdated=data&&data.schedule!==(meeting.scheduleVersion??0)
  return <details className="sharing">
    <summary>Invite guests &amp; track RSVPs</summary>
    <p className="my-3">Invite a registered account to this occurrence. Guests see your name, meeting title and schedule.
      Use Share meeting separately for access to meeting content.</p>
    <p>Everyone invited gets an in-app invitation. Email requires a verified address and invitation emails enabled in Notifications → Preferences.</p>
    <button className="mt-3" disabled={busy} onClick={()=>refresh()}>Refresh guest list</button>
    {feedback}
    {outdated&&<p className={alertClass}>Meeting details changed. Reopen this meeting before inviting guests.</p>}
    {data&&!outdated&&<fieldset disabled={busy} className="min-w-0">
      {data.closed?<p>RSVPs have closed.</p>:<form {...check.events} className="grant" onSubmit={async e=>{
        e.preventDefault()
        if(!check.check(e.currentTarget)||!confirm("Invite "+email.trim()+" to "+meeting.title+"?"))return
        setProblem("")
        if(await change(meeting.id,data,{operation:"invite",email},"Invitation saved. Check email status below.",setProblem)){
          setEmail("");check.reset()
        }
      }}>
        <div className="grow"><TextField name="email" type="email" required maxLength={254} label="Registered email"
          className="mt-1 w-full" placeholder="name@example.com" value={email} error={check.feedback.email||problem}
          onChange={e=>{setProblem("");setEmail(e.target.value)}}/></div>
        <button className="primary" disabled={!email.trim()}>Send invitation</button>
      </form>}
      <h3>Guests ({data.rows.length})</h3>
      <p>{["Pending",...answers.map(a=>a[0])].map(a=>a+" "+data.rows.filter(g=>g.answer===a).length).join(" · ")}</p>
      {data.rows.map(g=><div key={g.key} className={card}>
        <strong>{g.name||"Unavailable account"}</strong> {g.email}
        <p><b>{g.answer}</b> · {g.delivery}</p>
        <div className={line}>
          {!data.closed&&g.answer!=="Declined"&&<button onClick={()=>{
            if(confirm("Resend to "+g.email+"?"))void change(meeting.id,data,{operation:"resend",key:g.key},"Invitation updated.")
          }}>Resend</button>}
          <button className="remove" onClick={()=>{
            if(confirm("Withdraw this invitation and remove its RSVP? Existing sharing permissions stay unchanged."))
              void change(meeting.id,data,{operation:"withdraw",key:g.key},"Invitation withdrawn.")
          }}>Withdraw</button>
        </div>
      </div>)}
    </fieldset>}
  </details>
}

export function InvitationInbox(){
  const {data,busy,refresh,change,feedback}=useInvites<{rows:Invite[]}>("")
  const [target]=useState(()=>new URLSearchParams(location.search).get("invite"))
  const panel=useRef<HTMLDetailsElement>(null)
  const rows=data?.rows??[]
  const match=rows.find(i=>i.key===target)
  useEffect(()=>{
    if(!target||!panel.current)return
    panel.current.open=true
    panel.current.scrollIntoView({block:"start"})
    const url=new URL(location.href)
    url.searchParams.delete("invite")
    history.replaceState(history.state,"",url)
  },[target])
  return <details ref={panel} className="sharing">
    <summary>Meeting invitations {data&&"· "+rows.filter(i=>!i.closed&&i.answer==="Pending").length+" pending"}</summary>
    <p className="my-3">Respond before the meeting starts. You can change your answer until then. Times are in Lagos time (WAT).</p>
    <button disabled={busy} onClick={()=>refresh()}>Refresh invitations</button>
    {feedback}
    {data&&target&&!match&&<p role="alert" className={alertClass}>Invitation unavailable. Check that you signed in with the invited account.</p>}
    {data&&!rows.length&&!target&&<p>No invitations yet.</p>}
    {(match?[match,...rows.filter(i=>i!==match)]:rows).map(i=><article key={i.key}
      className={card+(i===match?" bg-indigo-50":"")}>
      <strong>{i.title}</strong>
      <p>Organised by {i.host} · {i.date} · {i.start?i.start+"–"+i.end+" WAT":"Time unspecified"}</p>
      <p className="mt-2 font-semibold">Your RSVP · {i.answer}{i.closed?" · Closed":""}</p>
      {!i.closed&&<div className={line}>{answers.map(([answer,label])=>
        <button key={answer} aria-pressed={i.answer===answer} className={i.answer===answer?"primary":""}
          disabled={busy||i.answer===answer} onClick={()=>void change(i.id,i,{operation:"reply",key:i.key,answer},
            "RSVP saved for "+i.title+".")}>{label}</button>)}</div>}
    </article>)}
  </details>
}
