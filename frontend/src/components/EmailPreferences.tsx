import {TextField,useTimer} from "./Validation"
import {clock,validate} from "../validation"
import {useCallback,useEffect,useState,useRef} from "react"
import {API_URL} from "../api"

const categories=[
  ["invitations","New meeting invitations and resends (sign in to RSVP)"],
  ["assignments","Active tasks assigned to me"],
  ["deadlines","My assigned tasks due tomorrow, due today or overdue"],
  ["meetings","Upcoming meetings I own with reminders enabled"]
] as const
type Settings=Record<typeof categories[number][0],boolean>&{
  expiresAt:number;resendAt:number;email:string;verified:boolean;available:boolean;pending:boolean;outcome?:string;lastAttempt?:string
}
const button="rounded-lg border border-indigo-200 bg-white px-3 py-2 font-semibold text-indigo-700 disabled:opacity-50"
const url=API_URL+"/api/email-alerts"

export default function EmailPreferences(){
  const [data,setData]=useState<Settings>()
  const input=useRef<HTMLInputElement>(null)
  const [problem,report]=useState<string>()
  const cooldown=useTimer(data?.resendAt??0)
  const expires=useTimer(data?.expiresAt??0)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState("")
  const [code,setCode]=useState("")
  const [error,setError]=useState("")
  const load=useCallback(async(signal?:AbortSignal)=>{
    const response=await fetch(url,{credentials:"include",signal,cache:"no-store"})
    if(!response.ok)throw Error("Could not load email settings.")
    const settings=await response.json()
    const now=Date.now()
    if(!signal?.aborted)setData({...settings,expiresAt:now+(settings.expiresIn??0),resendAt:now+(settings.resendIn??0)})
  },[])
  useEffect(()=>{
    const controller=new AbortController()
    load(controller.signal).catch(()=>{if(!controller.signal.aborted)setError("Could not load email settings.")})
    return ()=>controller.abort()
  },[load])
  async function submit(path:string,body:object,message:string){
    if(path==="/verify"){
      const issue=validate("verification",{verification:code})
      if(issue){report(issue);input.current?.focus();return}
    }
    setBusy(true);setError("");setNotice("");report(undefined)
    try{
      if(path!=="/refresh"){
        const response=await fetch(url+path,{method:path?"POST":"PATCH",credentials:"include",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
        if(!response.ok){
          const result=await response.json().catch(()=>null)
          if(path==="/verify"&&response.status===400){
            report(result?.message||"Check your verification code.")
            requestAnimationFrame(()=>input.current?.focus())
          }else setError(result?.message||"Could not update email settings.")
        }else{setNotice(message);setCode("")}
      }
      await load()
    }catch{setError("Could not confirm your email settings. Refresh to check.")}
    finally{setBusy(false)}
  }
  return <fieldset disabled={busy} className="mt-5 min-w-0 space-y-3 rounded-xl bg-indigo-50 p-4 text-sm">
    <legend className="font-semibold text-indigo-900">Email notifications</legend>
    <p>Optional and separate from in-app reminders. Reminder emails include counts and links. Sign in to see details. Times use Lagos time (WAT).</p>
    {data&&<>
      <p className="break-all font-semibold">{data.email} · {data.verified?"Verified":"Unverified"}</p>
      {!data.available&&<p>Email delivery is disabled on this server.</p>}
      {!data.verified&&data.available&&<>
        <button type="button" className={button} disabled={cooldown>0}
          onClick={()=>void submit("/code",{},"Check your inbox for an eight-digit code.")}>
          {cooldown?"Resend in "+clock(cooldown):data.pending||data.expiresAt>Date.now()?"Resend code":"Send verification code"}</button>
        {data.pending&&expires>0?<div className="space-y-2">
          <p className="font-semibold text-indigo-800">Code expires in {clock(expires)}</p>
          <TextField label="Verification code" ref={input} autoComplete="one-time-code" inputMode="numeric"
            className="mt-1 block w-full max-w-xs rounded-lg border bg-white p-2" placeholder="8 digits"
            error={problem} value={code} onBlur={()=>report(old=>old||validate("verification",{verification:code}))}
            onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void submit("/verify",{code},"Email verified. Choose your reminders below.")}}}
            onChange={e=>{const value=e.target.value.replace(/\s/g,"");setCode(value);report(validate("verification",{verification:value}))}}/>
          <button type="button" className={button} onClick={()=>void submit("/verify",{code},"Email verified. Choose your reminders below.")}>Verify email</button>
        </div>:data.pending?<p role="status">Code expired. Request a new code.</p>:problem&&<p role="alert" className="text-red-700">{problem}</p>}
      </>}
      {data.verified&&<>
        <p>Invitation emails apply to future sends. Other categories include current matches. The server checks about once a minute. Each new reminder stage can trigger an email.</p>
        {categories.map(([category,label])=><label key={category} className="flex items-center gap-3">
          <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={data[category]} disabled={!data.available&&!data[category]}
            onChange={e=>void submit("",{category,enabled:e.target.checked},"Email settings saved.")}/>{label}</label>)}
        <button type="button" className={button} onClick={()=>void submit("",{category:"all",enabled:false},"Reminder and invitation emails switched off.")}>Turn off all emails</button>
        {data.lastAttempt&&<p>Last reminder attempt · {new Date(data.lastAttempt).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})} WAT · {data.outcome}</p>}
      </>}
    </>}
    <div><button type="button" className="font-semibold text-indigo-700" onClick={()=>void submit("/refresh",{},"")}>Refresh email settings</button></div>
    {error&&<p role="alert" className="text-rose-700">{error}</p>}
    <p role="status">{busy?"Please wait…":data?.pending&&!expires?"":notice}</p>
  </fieldset>
}
