import {useEffect,useState} from "react";
import {API_URL} from "../api";
import type {Chat} from "./MeetingQuestions";

type Row=Omit<Chat,"turns">;
const url=API_URL+"/api/questions/chats";
const button="cursor-pointer rounded-lg border border-indigo-200 bg-white px-3 py-2 font-medium text-indigo-700 disabled:opacity-50";
export default function ChatHistory({meeting,load,remove}:{meeting?:string;load:(chat:Chat)=>void;remove:(id:string)=>void}){
  const [page,setPage]=useState(1);
  const [revision,refresh]=useState(0);
  const [list,setList]=useState<{chats:Row[];more:boolean}>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setList(undefined);
    setError("");
    fetch(url+"?page="+page+(meeting?"&meeting="+encodeURIComponent(meeting):""),{
      credentials:"include",signal:controller.signal,cache:"no-store",
    }).then(async response=>{
      if(!response.ok) throw Error();
      const data=await response.json();
      if(!controller.signal.aborted) setList(data);
    }).catch(()=>{if(!controller.signal.aborted) setError("Could not load history. Try Refresh.");});
    return ()=>controller.abort();
  },[meeting,page,revision]);

  async function select(row:Row,deleting=false){
    if(busy || (deleting && !window.confirm("Permanently delete this chat and its saved answers? Your meetings will stay unchanged."))) return;
    setBusy(true);
    setError("");
    try {
      const response=await fetch(url+"/"+row._id,{
        credentials:"include",cache:"no-store",
        ...(deleting?{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:row.version})}:{}),
      });
      const data=await response.json();
      if(!response.ok){setError(data.message||"Could not update history.");return;}
      if(deleting){
        remove(row._id);
        if(list?.chats.length===1 && page>1) setPage(page-1);
        else refresh(x=>x+1);
      } else load(data);
    } catch {setError("Could not confirm the request. Refresh history.");}
    finally {setBusy(false);}
  }

  return <fieldset disabled={busy} className="my-3 min-w-0 rounded-xl bg-slate-50 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{meeting?"Chats about this meeting only":"Saved chats"}</h3>
      <button type="button" className={button} onClick={()=>refresh(x=>x+1)}>Refresh history</button>
    </div>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {!list && !error && <p role="status">Loading history…</p>}
    {list?.chats.length===0 && <p>No chats on this page.</p>}
    <ul className="max-h-80 divide-y divide-slate-200 overflow-auto">
      {list?.chats.map(row=><li key={row._id} className="flex items-center gap-3 py-3">
        <button type="button" className="min-w-0 flex-1 cursor-pointer break-words text-left text-indigo-700" onClick={()=>select(row)}>
          <strong>{row.title}</strong>
          <span className="block text-xs text-slate-600">{new Date(row.updated).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})} WAT · {row.version} of 20 questions · {row.ids.length} meeting{row.ids.length===1?"":"s"}</span>
        </button>
        <button type="button" aria-label={"Delete chat "+row.title} className="cursor-pointer text-rose-700" onClick={()=>select(row,true)}>Delete</button>
      </li>)}
    </ul>
    {(page>1||list?.more) && <div className="flex gap-3">
      <button type="button" className={button} disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
      <button type="button" className={button} disabled={!list?.more} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </fieldset>;
}
