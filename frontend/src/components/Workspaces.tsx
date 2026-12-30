import {TextField,useValidation} from "./Validation"
import {useEffect,useState} from "react"
import {API_URL} from "../api"
import type {Meeting} from "../types/meeting"
import "./sharing.css"

type Role="Owner"|"Viewer"|"Editor"
type Summary={id:string;name:string;role:Role;owner:string;count:number;people:number}
type Person={name:string;email?:string;id?:string;role:Role}
type Team={id:string;name:string;version:number;role:Role;people:Person[];meetings:Pick<Meeting,"title"|"date"|"id">[]}
type Props={meetings:Meeting[];selected:string;select:(id:string)=>void;open:(id:string,owned:boolean)=>void}

async function api<T>(path:string,body?:object,signal?:AbortSignal):Promise<T>{
  const response=await fetch(API_URL+"/api/workspaces"+path,{
    credentials:"include",cache:"no-store",signal,
    ...(body?{method:path?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})
  })
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result) throw Error(result?.message||"Unable to load workspaces. Check your connection.")
  return result
}
function message(e:unknown){return e instanceof Error?e.message:"Please try again."}

export default function Workspaces({meetings,selected,select,open}:Props){
  const [expanded,setExpanded]=useState(!!selected)
  const [teams,setTeams]=useState<Summary[]>([])
  const [team,setTeam]=useState<Team>()
  const [attempt,setAttempt]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const [notice,setNotice]=useState("")
  const [name,setName]=useState("")
  const addressCheck=useValidation()
  const [addError,setAddError]=useState("")
  const [email,setEmail]=useState("")
  const [role,setRole]=useState<Role>("Viewer")
  const [link,setLink]=useState("")
  const refresh=()=>setAttempt(n=>n+1)

  useEffect(()=>{
    if(!expanded) return
    const controller=new AbortController()
    const signal=controller.signal
    setBusy(true);setError("");setTeam(undefined)
    void (async()=>{
      try{
        const list=await api<{teams:Summary[]}>("",undefined,signal)
        if(signal.aborted)return
        setTeams(list.teams)
        if(!selected) return
        if(!list.teams.some(t=>t.id===selected)){
          select("");setNotice("This workspace is no longer available.");return
        }
        const current=await api<Team>("/"+selected,undefined,signal)
        if(!signal.aborted)setTeam(current)
      }catch(e){if(!signal.aborted)setError(message(e))}
      finally{if(!signal.aborted)setBusy(false)}
    })()
    return ()=>controller.abort()
  },[expanded,selected,attempt,select])

  function reset(){addressCheck.reset();setAddError("");setEmail("");setRole("Viewer");setLink("")}
  async function change(operation:string,values:object,confirmation:string,success:string){
    if(busy||(confirmation&&!confirm(confirmation)))return
    if(operation==="add")setAddError("")
    setBusy(true);setError("");setNotice("")
    try{
      if(operation==="create"){
        const result=await api<{id:string}>("",{name})
        setName("");select(result.id)
      }else{
        if(!team||team.id!==selected)throw Error("Refresh the workspace first.")
        await api("/"+team.id,{operation,...values,version:team.version})
        if(operation==="delete"||operation==="leave")select("")
      }
      reset();setNotice(success);refresh()
    }catch(e){
      if(operation==="add")setAddError(message(e))
      else setError(message(e))
      setBusy(false)
    }
  }
  const admin=team?.role==="Owner"
  const available=meetings.filter(m=>!team?.meetings.some(row=>row.id===m.id))
  const separate="Direct shares and other workspace permissions will remain unchanged."
  return <details className="sharing workspaces" open={expanded}
    onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary>Team workspaces</summary>
    <p className="my-3">Organise meetings for a group. Only meetings the workspace owner links here are shared.</p>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    <p role="status" className="text-emerald-800">{busy?"Updating workspaces…":notice}</p>
    <fieldset disabled={busy} className="min-w-0">
      <form className="grant" onSubmit={e=>{e.preventDefault();void change("create",{},"","Private workspace created.")}}>
        <label className="grow">New workspace<input required maxLength={80} placeholder="e.g. Project team"
          value={name} onChange={e=>setName(e.target.value)}/></label>
        <button className="primary" disabled={!name.trim()}>Create workspace</button>
        <button type="button" onClick={()=>{setNotice("");refresh()}}>Refresh teams</button>
      </form>
      {!teams.length&&!busy&&!error&&<p>No workspaces yet. Create one above or ask an owner to add your registered email.</p>}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {teams.map(t=><button type="button" key={t.id} aria-pressed={selected===t.id} className="team"
          onClick={()=>{setNotice("");reset();select(t.id);if(t.id===selected)refresh()}}>
          <b>{t.name}</b><span>{t.role} · Led by {t.owner}</span>
          <span>{t.people} {t.people===1?"person":"people"} · {t.count} {t.count===1?"meeting":"meetings"}</span>
        </button>)}
      </div>
      {team&&team.id===selected&&<>
        <div className="mt-5 rounded-xl bg-indigo-50 p-4">
          <h2 className="text-lg font-bold text-indigo-950">{team.name} · {team.role}</h2>
          <p>Viewers can read meeting details, attendees, agendas, transcripts, minutes and tasks. Editors can also change the original transcript, draft minutes and tasks. Membership covers all current and future linked meetings. Audio requires separate direct permission.</p>
        </div>
        <h3>Workspace meetings ({team.meetings.length})</h3>
        {admin&&<form className="grant" onSubmit={e=>{
          e.preventDefault()
          void change("link",{meeting:link},"Share “"+available.find(m=>m.id===link)?.title+"” with all current and future members of "+team.name+"?","Meeting linked.")
        }}>
          <label className="grow">Your meetings<select value={link} required onChange={e=>setLink(e.target.value)}>
            <option value="">{available.length?"Choose a meeting…":"No more meetings to link"}</option>
            {available.map(m=><option value={m.id} key={m.id}>{m.title} · {m.date}</option>)}
          </select></label>
          <button disabled={!link} className="primary">Link meeting</button>
        </form>}
        {!team.meetings.length&&<p>No meetings linked yet.</p>}
        {team.meetings.map(m=><div className="grant" key={m.id}>
          <div className="grow"><b>{m.title}</b><p>{m.date}</p></div>
          <button onClick={()=>open(m.id,admin)}>Open meeting</button>
          {admin&&<button className="remove" onClick={()=>change("unlink",{meeting:m.id},
            "Unlink “"+m.title+"”? The original meeting stays in your account. "+separate,"Meeting unlinked.")}>Unlink</button>}
        </div>)}
        <h3>People ({team.people.length})</h3>
        {admin&&<>
          <p>Confirm the account first. Email ownership is unverified. Access starts immediately and no email is sent. Everyone in the workspace can see member names and roles.</p>
          <form {...addressCheck.events} className="grant" onSubmit={e=>{
            e.preventDefault()
            if(!addressCheck.check(e.currentTarget))return
            void change("add",{email,role},"Add "+email.trim()+" as "+role+" to "+team.name+"? This includes all "+team.meetings.length+" linked meetings and future links.","Member added.")
          }}>
            <div className="grow"><TextField name="email" label="Registered email" type="email" autoComplete="off"
              required maxLength={254} value={email} className="mt-1 w-full" placeholder="name@example.com"
              error={addressCheck.feedback.email||addError}
              onChange={e=>{setAddError("");setEmail(e.target.value)}}/></div>
            <label>New member role<select value={role} onChange={e=>setRole(e.target.value as Role)}>
              <option>Viewer</option><option>Editor</option></select></label>
            <button className="primary" disabled={!email.trim()}>Add member</button>
          </form>
        </>}
        {team.people.map((p,i)=>{
          const next=p.role==="Editor"?"Viewer":"Editor"
          return <div key={p.id??i} className="grant">
            <div className="grow"><b>{p.name}</b>{p.email&&<p>{p.email}</p>}</div>
            <span className="badge">{p.role}</span>
            {admin&&p.role!=="Owner"&&<>
              <button onClick={()=>change("role",{account:p.id,role:next},"Make "+(p.email||p.name)+" a "+next+" for all workspace meetings? "+separate,"Role updated.")}>Make {next}</button>
              <button className="remove" onClick={()=>change("remove",{account:p.id},"Remove "+(p.email||p.name)+" from "+team.name+"? "+separate,"Member removed.")}>Remove member</button>
            </>}
          </div>
        })}
        <p>{separate}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {admin?<><button onClick={()=>{
            const value=prompt("New workspace name",team.name)
            if(value?.trim()&&value.trim()!==team.name)void change("rename",{name:value},"","Workspace renamed.")
          }}>Rename workspace</button>
          <button className="remove" onClick={()=>change("delete",{},"Delete "+team.name+" and remove all its memberships? The meetings stay in your account. "+separate,"Workspace deleted.")}>Delete workspace</button></>:
          <button className="remove" onClick={()=>change("leave",{},"Leave "+team.name+"? "+separate,"You left the workspace.")}>Leave workspace</button>}
        </div>
      </>}
    </fieldset>
  </details>
}
