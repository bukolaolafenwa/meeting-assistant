import AccountPrivacy from "./AccountPrivacy"
import AccountSecurity from "./AccountSecurity"
import {useValidation,TextField,PasswordGuide,useTimer} from "./Validation"
import {clock} from "../validation"
import PasswordInput from "./PasswordInput"
import {useEffect,useRef,useState} from "react"
import {API_URL} from "../api"
import {useUnsavedChanges} from "../hooks/useUnsavedChanges"
import EmailPreferences from "./EmailPreferences"
import {picture,ProfilePicture} from "./ProfilePicture"

type Session={id:string;current:boolean;device:string;createdAt:string;expiresAt:string}
type Profile={name:string;jobTitle:string;organisation:string;bio:string;avatar:string;shareAvatar:boolean;revision:number}
type Account=Profile&{email:string;sessions:Session[]}
const field="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal text-slate-900"
const action="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
const link="font-semibold text-indigo-700 hover:underline disabled:opacity-50"
const panel="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
const label="block text-sm font-semibold text-slate-700"
const time=(s:string)=>new Date(s).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"})
async function request(path:string,body?:object,method=body?"POST":"GET",signal?:AbortSignal){
  const response=await fetch(API_URL+"/api/auth/account"+path,{credentials:"include",cache:"no-store",method,signal,
    ...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})})
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data)throw Object.assign(Error(data?.message||"Could not complete the request. Refresh and try again."),{status:response.status})
  return data
}
function passwords(form:HTMLFormElement){
  const values=new FormData(form)
  const password=String(values.get("password"))
  if(password!==values.get("confirm"))throw Error("The new passwords do not match.")
  return password
}
function NewPassword({validation}:{validation:ReturnType<typeof useValidation>}){
  return <>
    <PasswordInput label="New password" labelClassName={label} className={field} autoComplete="new-password"
      name="password" required minLength={15} maxLength={128} error={validation.feedback.password}/>
    <PasswordInput label="Confirm new password" labelClassName={label} className={field}
      autoComplete="new-password" name="confirm" required minLength={15} maxLength={128} error={validation.feedback.confirm}/>
    <PasswordGuide values={validation.values}/>
  </>
}
function message(e:unknown){return e instanceof Error?e.message:"Try again."}

export function Recovery({initial,close}:{initial:string;close:(notice:string)=>void}){
  const [email,setEmail]=useState(initial)
  const validation=useValidation()
  const [timing,setTiming]=useState({until:0,resend:0})
  const sent=!!timing.until
  const expires=useTimer(timing.until)
  const cooldown=useTimer(timing.resend)
  const codeRef=useRef<HTMLInputElement>(null)
  const [busy,wait]=useState(false)
  const [error,fail]=useState("")
  const [notice,say]=useState("")
  async function send(){
    wait(true);fail("");say("")
    try{
      const result=await request("/forgot",{email:email.trim()})
      const now=Date.now()
      setTiming({until:now+(result.validForSeconds??900)*1000,resend:now+(result.resendSeconds??120)*1000})
      if(codeRef.current)codeRef.current.value=""
      validation.reset();say(result.message)
      requestAnimationFrame(()=>codeRef.current?.focus())
    }catch(e){fail(message(e))}finally{wait(false)}
  }
  return <main className="grid min-h-screen place-items-center bg-slate-100 p-4">
    <form {...validation.events} className={panel+" w-full max-w-md"} onSubmit={async e=>{
      e.preventDefault()
      const form=e.currentTarget
      fail("")
      if(!validation.check(form))return
      if(!sent)return void send()
      wait(true);fail("")
      try{
        const code=String(new FormData(form).get("code")).trim()
        const result=await request("/reset",{email:email.trim(),code,password:passwords(form)})
        close(result.message)
      }catch(err){
        if((err as {status?:number}).status===400)validation.reject(form,"code",message(err))
        else fail(message(err))
      }finally{wait(false)}
    }}>
      <h1 className="text-2xl font-bold">Reset your password</h1>
      <p>Use the email address you verified in Meeting Assistant.</p>
      <fieldset className="space-y-4" disabled={busy}>
        <TextField label="Email" type="email" name="email" placeholder="name@example.com" autoComplete="username"
          className={field} required maxLength={254} value={email} error={validation.feedback.email}
          onChange={e=>{setEmail(e.target.value);setTiming({until:0,resend:0});say("");fail("")}}/>
        {notice&&<p role="status" className="text-sm text-slate-600">{notice}</p>}
        {sent&&<>
          <p className="text-sm font-semibold text-indigo-800">{expires?"Estimated code time remaining · "+clock(expires):"Request window ended. Request a new code if needed."}</p>
          <TextField label="Reset code" ref={codeRef} error={validation.feedback.code} placeholder="Paste your 32-character code"
            className={field} name="code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} required maxLength={40}/>
          <NewPassword validation={validation}/>
          <p className="text-sm">Resetting ends all your signed-in sessions.</p>
        </>}
        {error&&<p role="alert" className="text-rose-700">{error}</p>}
        <button className={action+" w-full"}>{busy?"Working…":sent?"Reset password":"Send reset code"}</button>
        {sent&&<button type="button" className={link} disabled={cooldown>0} onClick={()=>void send()}>{cooldown?"Resend in "+clock(cooldown):"Resend code"}</button>}
        <button type="button" className={link+" block"} onClick={()=>close("")}>Back to sign in</button>
      </fieldset>
    </form>
  </main>
}

export function AccountMenu({name,email,rename,signOut}:{name:string;email:string;rename:(s:string)=>void;signOut:()=>void}){
  const profile=useValidation()
  const change=useValidation()
  const [account,set]=useState<Account>()
  const [draft,update]=useState<Account>()
  const [open,toggle]=useState(false)
  const [busy,wait]=useState(false)
  const [error,fail]=useState("")
  const [notice,say]=useState("")
  const dialog=useRef<HTMLDialogElement>(null)
  const dirty=draft!==account
  useUnsavedChanges(dirty||busy)
  useEffect(()=>{
    const ctrl=new AbortController()
    request("",undefined,"GET",ctrl.signal).then((a:Account)=>{
      if(ctrl.signal.aborted)return
      if(a.email!==email)throw Error("Account changed. Reload this page.")
      set(a);update(a)
    }).catch(e=>{if(!ctrl.signal.aborted)fail(message(e))})
    return ()=>ctrl.abort()
  },[email,open])
  function close(){
    if(busy||(dirty&&!confirm("Discard unsaved profile changes?")))return
    profile.reset();change.reset();dialog.current?.close();toggle(false);update(account);fail("");say("")
  }
  async function run(work:()=>Promise<void>){
    wait(true);fail("");say("")
    try{await work()}catch(e){fail(message(e))}finally{wait(false)}
  }
  return <>
    <button type="button" className="flex items-center gap-2 rounded-lg p-1 font-semibold text-indigo-700 hover:bg-indigo-50" onClick={()=>{
      fail("");set(undefined);update(undefined);toggle(true);dialog.current?.showModal()
    }}><ProfilePicture name={name} value={account?.avatar}/>Account settings</button>
    <dialog ref={dialog} aria-label="Account settings" onCancel={e=>{e.preventDefault();close()}}
      className="m-auto max-h-[90vh] w-[min(94vw,46rem)] overflow-y-auto rounded-2xl bg-slate-50 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
      {open&&<>
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2"><h2 className="text-xl font-bold">Account settings</h2>
            <button type="button" disabled={busy} className={link} onClick={close}>Close</button></div>
          {error&&<p role="alert" className="mt-2 text-rose-700">{error}</p>}
          <p role="status" className="text-sm text-emerald-700">{busy?"Working…":notice}</p>
        </div>
        {!draft&&!error&&<p className="p-5">Loading account…</p>}
        {draft&&account&&<fieldset className="min-w-0 space-y-4 p-4" disabled={busy}>
          <form {...profile.events} className={panel} onSubmit={e=>{
            e.preventDefault()
            if(!profile.check(e.currentTarget))return
            void run(async()=>{
              const result=await request("",{accountEmail:email,name:draft.name,bio:draft.bio,jobTitle:draft.jobTitle,organisation:draft.organisation,
                avatar:draft.avatar,shareAvatar:draft.shareAvatar,revision:draft.revision},"PATCH")
              const saved={...account,...result}
              set(saved);update(saved);rename(saved.name);say("Profile saved.")
            })
          }}>
            <h3 className="text-lg font-bold">Profile</h3>
            <div className="flex flex-wrap items-center gap-3">
              <ProfilePicture name={draft.name} value={draft.avatar} size={76}/>
              <label className={label}>Choose picture · JPEG, PNG or WebP up to 5 MB
                <input type="file" className="mt-1 block w-full max-w-64" accept="image/jpeg,image/png,image/webp" onChange={e=>{
                  const file=e.target.files?.[0];e.target.value=""
                  if(file)void run(async()=>update({...draft,avatar:await picture(file)}))
                }}/>
              </label>
              {draft.avatar&&<button type="button" className={link} onClick={()=>update({...draft,avatar:"",shareAvatar:false})}>Remove picture</button>}
            </div>
            {draft.avatar&&<label className="block text-sm"><input type="checkbox" checked={draft.shareAvatar} onChange={e=>update({...draft,shareAvatar:e.target.checked})}/> Show my picture to participants in live rooms when supported</label>}
            <p className="break-all text-sm text-slate-600">{email} · Sign-in email</p>
            {(["name","jobTitle","organisation"] as const).map(k=><TextField key={k} name={k}
              label={{name:"Full name",jobTitle:"Job title",organisation:"Organisation"}[k]}
              placeholder={k==="name"?"Your full name":"Optional"} error={k==="name"?profile.feedback.name:undefined}
              className={field} required={k==="name"} maxLength={k==="organisation"?120:100}
              value={draft[k]} onChange={e=>update({...draft,[k]:e.target.value})}/>)}
            <label className={label}>About me<textarea className={field} rows={3} maxLength={400} value={draft.bio} onChange={e=>update({...draft,bio:e.target.value})}/></label>
            <button className={action} disabled={!dirty}>Save profile</button>
          </form>
          <div className={panel}>
            <h3 className="text-lg font-bold">Email verification and preferences</h3>
            <p className="text-sm">Verify your email to enable password recovery. You can keep all reminders off.</p>
            <EmailPreferences/>
          </div>
          <AccountSecurity email={email} signOut={signOut}/>
          <AccountPrivacy email={email}/>
          <form {...change.events} className={panel} onSubmit={e=>{
            e.preventDefault()
            const form=e.currentTarget
            if(!change.check(form))return
            void run(async()=>{
              const password=passwords(form)
              if(!confirm("Change password and sign out everywhere? Unsaved work will be lost."))return
              try{await request("/password",{current:new FormData(form).get("current"),password})}
              catch(err){
                if((err as {status?:number}).status===400){change.reject(form,"current",message(err));return}
                throw err
              }
              signOut()
            })
          }}>
            <h3 className="text-lg font-bold">Change password</h3>
            <input hidden autoComplete="username" value={email} readOnly/>
            <PasswordInput label="Current password" labelClassName={label} className={field}
              name="current" error={change.feedback.current} autoComplete="current-password" maxLength={128} required/>
            <NewPassword validation={change}/>
            <button className={action}>Change password and sign out</button>
          </form>
          <section className={panel}>
            <h3 className="text-lg font-bold">Active sessions</h3>
            <p className="text-sm">Sign-in times use your local clock. Device labels are approximate.</p>
            {account.sessions.map(s=><div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div><strong>{s.device}{s.current?" · This session":""}</strong>
                <p className="text-sm text-slate-600">{time(s.createdAt)} · Expires {time(s.expiresAt)}</p></div>
              {!s.current&&<button type="button" className={link} onClick={()=>void run(async()=>{
                await request("/sessions/"+s.id,undefined,"DELETE")
                const saved={...account,sessions:account.sessions.filter(row=>row.id!==s.id)}
                set(saved);if(!dirty)update(saved);say("Session ended.")
              })}>End session</button>}
            </div>)}
            <button className="font-semibold text-rose-700" type="button" onClick={()=>{
              if(confirm("Sign out on every device? Unsaved work will be lost."))void run(async()=>{await request("/logout-all",{});signOut()})
            }}>Sign out everywhere</button>
          </section>
        </fieldset>}
      </>}
    </dialog>
  </>
}
