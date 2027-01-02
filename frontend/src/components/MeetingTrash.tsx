import {useEffect,useState} from "react"
import {RotateCcw,Trash2} from "lucide-react"
import {API_URL} from "../api"

type Item={id:string;title:string;date:string;trashedAt:string}
type Props={onChanged:(message:string)=>void}
const message=(error:unknown)=>error instanceof Error?error.message:"Refresh and try again."

async function request(path:string,signal?:AbortSignal){
  const response=await fetch(API_URL+"/api/trash"+path,{
    credentials:"include",cache:"no-store",signal,method:path?"PUT":"GET"
  })
  const result=await response.json().catch(()=>null)
  if(!response.ok||!result)throw Error(result?.message||"Could not update Trash. Refresh and try again.")
  return result
}

export function MoveToTrash({meeting,onChanged}:Props & {meeting:Pick<Item,"id"|"title">}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  async function move(){
    if(!window.confirm("Move “"+meeting.title+"” to Trash? This hides the meeting from everyone and removes its synced events on the next sync. You can restore it later."))return
    setBusy(true)
    setError("")
    try{
      await request("/"+meeting.id)
      onChanged("Moved “"+meeting.title+"” to Trash. Open Trash to restore it.")
    }catch(e){setError(message(e));setBusy(false)}
  }
  return <>
    <button type="button" disabled={busy} onClick={move}
      className="mt-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
      <Trash2 size={17} aria-hidden/>{busy?"Moving…":"Move to Trash"}
    </button>
    {error&&<p role="alert" className="mt-2 text-rose-700">{error}</p>}
  </>
}

export function MeetingTrash({onChanged}:Props){
  const [open,setOpen]=useState(false)
  const [rows,setRows]=useState<Item[]>()
  const [error,setError]=useState("")
  const [busy,setBusy]=useState("")
  useEffect(()=>{
    if(!open)return
    const controller=new AbortController()
    setRows(undefined)
    setError("")
    request("",controller.signal).then(data=>{
      if(!controller.signal.aborted)setRows(data.meetings)
    }).catch(e=>{if(!controller.signal.aborted)setError(message(e))})
    return ()=>controller.abort()
  },[open])
  async function restore(row:Item){
    if(!window.confirm("Restore “"+row.title+"”? Existing shares, current workspace members, invitations and eligible calendar sync will regain access."))return
    setBusy(row.id)
    setError("")
    try{
      await request("/"+row.id+"/restore")
      onChanged("Restored “"+row.title+"” to All meetings.")
    }catch(e){setError(message(e));setBusy("")}
  }
  return <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
    <button type="button" disabled={!!busy} aria-expanded={open} onClick={()=>setOpen(!open)}
      className="flex items-center gap-2 font-semibold text-indigo-700">
      <Trash2 size={18} aria-hidden/>Trash <span aria-hidden>{open?"▴":"▾"}</span>
    </button>
    {open&&<>
      <p className="my-3 text-sm text-slate-600">Only you can see these meetings. They stay here until you restore them. Recordings and notes are retained.</p>
      {!rows&&!error&&<p role="status">Loading…</p>}
      {rows?.length===0&&<p>Trash is empty.</p>}
      {rows?.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3">
        <div className="min-w-0 break-words"><strong>{row.title}</strong>
          <p className="text-sm text-slate-600">{row.date} · Moved to Trash {new Date(row.trashedAt).toLocaleDateString()}</p>
        </div>
        <button type="button" disabled={!!busy} onClick={()=>restore(row)}
          className="flex items-center gap-2 rounded-lg border border-indigo-200 px-3 py-2 font-medium text-indigo-700 disabled:opacity-50">
          <RotateCcw size={16} aria-hidden/>{busy===row.id?"Restoring…":"Restore"}
        </button>
      </div>)}
      {error&&<p role="alert" className="text-rose-700">{error}</p>}
    </>}
  </section>
}
