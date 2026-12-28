import {useCallback,useEffect,useState} from "react"
import {API_URL} from "../api"

const categories=[
  ["assignments","Active tasks assigned to me"],
  ["deadlines","My assigned tasks due tomorrow, due today or overdue"],
  ["meetings","Upcoming meetings I own with reminders enabled"]
] as const
type Settings=Record<typeof categories[number][0],boolean>&{
  email:string;verified:boolean;available:boolean;pending:boolean;outcome?:string;lastAttempt?:string
}
const button="rounded-lg border border-indigo-200 bg-white px-3 py-2 font-semibold text-indigo-700 disabled:opacity-50"
const url=API_URL+"/api/email-alerts"

export default function EmailPreferences(){
  const [data,setData]=useState<Settings>()
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState("")
  const [code,setCode]=useState("")
  const [error,setError]=useState("")
  const load=useCallback(async(signal?:AbortSignal)=>{
    const response=await fetch(url,{credentials:"include",signal,cache:"no-store"})
    if(!response.ok)throw Error("Could not load email settings.")
    const settings=await response.json()
    if(!signal?.aborted)setData(settings)
  },[])
  useEffect(()=>{
    const controller=new AbortController()
    load(controller.signal).catch(()=>{if(!controller.signal.aborted)setError("Could not load email settings.")})
    return ()=>controller.abort()
  },[load])
  async function submit(path:string,body:object,message:string){
    setBusy(true);setError("");setNotice("")
    try{
      if(path!=="/refresh"){
        const response=await fetch(url+path,{method:path?"POST":"PATCH",credentials:"include",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
        if(!response.ok){
          const result=await response.json().catch(()=>null)
          setError(result?.message||"Could not update email settings.")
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
        <button type="button" className={button} onClick={()=>void submit("/code",{},"Check your inbox for an eight-digit code. It expires in 10 minutes.")}>
          {data.pending?"Resend code":"Send verification code"}</button>
        {data.pending&&<div className="flex flex-wrap items-center gap-2">
          <label>Verification code <input className="w-32 rounded-lg border bg-white p-2" inputMode="numeric" autoComplete="one-time-code"
            maxLength={8} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>
          <button type="button" disabled={code.length!==8} className={button} onClick={()=>void submit("/verify",{code},"Email verified. Choose your reminders below.")}>Verify email</button>
        </div>}
      </>}
      {data.verified&&<>
        <p>Turning a category on includes current matches. The server checks about once a minute. Each new reminder stage can trigger an email.</p>
        {categories.map(([category,label])=><label key={category} className="flex items-center gap-3">
          <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={data[category]} disabled={!data.available&&!data[category]}
            onChange={e=>void submit("",{category,enabled:e.target.checked},"Email settings saved.")}/>{label}</label>)}
        <button type="button" className={button} onClick={()=>void submit("",{category:"all",enabled:false},"All email reminders switched off.")}>Turn off all emails</button>
        {data.lastAttempt&&<p>Last reminder attempt · {new Date(data.lastAttempt).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})} WAT · {data.outcome}</p>}
      </>}
    </>}
    <div><button type="button" className="font-semibold text-indigo-700" onClick={()=>void submit("/refresh",{},"")}>Refresh email settings</button></div>
    {error&&<p role="alert" className="text-rose-700">{error}</p>}
    <p role="status">{busy?"Please wait…":notice}</p>
  </fieldset>
}
