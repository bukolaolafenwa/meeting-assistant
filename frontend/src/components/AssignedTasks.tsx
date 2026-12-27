import {useEffect,useRef,useState} from "react"
import {API_URL} from "../api"
import {group,statuses,type Row,type Status} from "../actionDashboard"
import {formatDay,localDay} from "../deadlines"

type Assignment=Row&{assignmentId:string;from:string;own:boolean}
type Props={target?:{id:string};ownerTasks:Row[];onChange:()=>void}
const base=API_URL+"/api/assignments"
const control="max-w-full rounded-lg border border-slate-300 bg-white p-2 text-sm disabled:opacity-60"

export default function AssignedTasks({target,ownerTasks,onChange}:Props){
  const [items,setItems]=useState<Assignment[]>([])
  const [filter,setFilter]=useState("All")
  const [error,setError]=useState("")
  const [notice,setNotice]=useState("")
  const [saving,setSaving]=useState(false)
  const [loading,setLoading]=useState(true)
  const [reload,setReload]=useState(0)
  const [selected,setSelected]=useState("")
  const panel=useRef<HTMLDetailsElement>(null)
  const lock=useRef(false)
  useEffect(()=>{
    if(!target)return
    setFilter("All");setSelected(target.id)
    if(panel.current)panel.current.open=true
    panel.current?.scrollIntoView({block:"start"})
    setReload(n=>n+1)
  },[target])
  useEffect(()=>{
    const refresh=()=>{if(!lock.current&&!document.hidden)setReload(n=>n+1)}
    const timer=window.setInterval(refresh,60000)
    document.addEventListener("visibilitychange",refresh)
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh)}
  },[])
  useEffect(()=>{
    if(saving)return
    const controller=new AbortController()
    setLoading(true)
    fetch(base,{credentials:"include",cache:"no-store",signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error()
      const data=await response.json()
      if(!controller.signal.aborted){setItems(data.items);setError("")}
    }).catch(()=>{
      if(!controller.signal.aborted){setItems([]);setError("Could not load your assignments. Refresh to try again.")}
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return ()=>controller.abort()
  },[ownerTasks,reload,saving])

  async function update(item:Assignment,status:Status){
    if(lock.current||loading||status===item.status)return
    lock.current=true;setSaving(true);setNotice("")
    try{
      const response=await fetch(base+"/"+item.meetingId+"/"+encodeURIComponent(item.id),{
        method:"PATCH",credentials:"include",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({operation:"status",assignmentId:item.assignmentId,status,version:item.version})
      })
      const result=await response.json()
      if(!response.ok||result.version!==item.version+1)throw Error(result.message||"Could not confirm the update.")
      setNotice("Status saved.")
      onChange()
    }catch(e){setNotice(e instanceof Error?e.message:"Check your assignments before retrying.")}
    finally{lock.current=false;setSaving(false)}
  }
  const today=localDay()
  const rows=items.filter(t=>filter==="All"||t.status===filter||(filter==="Overdue"&&group(t,today)==="Overdue"))
    .sort((a,b)=>Number(b.assignmentId===selected)-Number(a.assignmentId===selected)||
      Number(a.status==="Done")-Number(b.status==="Done")||(a.due||"z").localeCompare(b.due||"z"))
  return <details ref={panel} className="mt-5 rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
    <summary className="cursor-pointer font-bold text-indigo-800">Assigned to me · {items.filter(t=>t.status!=="Done").length} outstanding</summary>
    <p className="my-3 text-sm text-slate-600">These tasks are linked to your account. Updating a status changes the original task.</p>
    <div className="flex flex-wrap items-center gap-3">
      <select aria-label="Filter my assignments" className={control} value={filter} onChange={e=>{setFilter(e.target.value);setSelected("")}}>
        {["All",...statuses,"Overdue"].map(s=><option key={s}>{s}</option>)}
      </select>
      <button className={control+" font-semibold text-indigo-700"} disabled={saving||loading} onClick={()=>{setNotice("");setReload(n=>n+1)}}>Refresh assignments</button>
      <span role="status">{saving?"Saving…":loading?"Refreshing…":notice}</span>
    </div>
    {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
    {!loading&&!error&&selected&&!items.some(t=>t.assignmentId===selected)&&<p>This assignment is no longer available.</p>}
    {!loading&&!error&&!rows.length&&<p className="mt-3">{items.length?"No matching assignments.":"No tasks assigned to your account yet."}</p>}
    {rows.map(t=><article key={t.assignmentId} className={"mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3 "+(selected===t.assignmentId?"bg-indigo-50":"")}>
      <div className="min-w-0 grow basis-64 break-words">
        <h3 className="font-semibold">{t.task}</h3>
        <p className="text-sm text-slate-600">{t.title} · {formatDay(t.date)} · {t.own?"Self-assigned":"From "+t.from}</p>
        <p className={group(t,today)==="Overdue"?"font-semibold text-rose-700":"text-sm"}>
          {t.due?group(t,today)+" · "+formatDay(t.due):"No confirmed date"+(t.deadline?" · "+t.deadline:"")}
        </p>
      </div>
      <select className={control} disabled={saving||loading} aria-label={"Status for "+t.task} value={t.status}
        onChange={e=>void update(t,e.target.value as Status)}>
        {statuses.map(s=><option key={s}>{s}</option>)}
      </select>
    </article>)}
  </details>
}
