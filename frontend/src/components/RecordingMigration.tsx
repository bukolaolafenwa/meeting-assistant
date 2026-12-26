import {useEffect,useRef,useState} from "react";
import {API_URL} from "../api";
import {migrate,scan,type Recording} from "../recordingMigration";

const size=(rows:Recording[])=>(rows.reduce((n,r)=>n+r.size,0)/1048576).toFixed(2)+" MB";
const button="rounded-lg border border-indigo-200 bg-white px-4 py-2 font-medium text-indigo-700 disabled:opacity-50";
export default function RecordingMigration(){
  const [rows,setRows]=useState<Recording[]>([]);
  const [cloud,setCloud]=useState(0);
  const [scanned,setScanned]=useState(false);
  const [busy,setBusy]=useState<"scan"|"copy"|null>(null);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [skipped,setSkipped]=useState<Recording[]>([]);
  const current=useRef<AbortController|null>(null);
  const stop=useRef(false);
  useEffect(()=>()=>current.current?.abort(),[]);
  const selected=rows.filter(row=>!skipped.includes(row));

  async function run(kind:"scan"|"copy"){
    if(current.current) return;
    if(kind==="copy" && (!selected.length || !window.confirm(
      "Copy "+selected.length+" recordings ("+size(selected)+") to MongoDB Atlas? Check available cluster space first. Local files will stay on disk."
    ))) return;
    const controller=new AbortController();
    current.current=controller;
    stop.current=false;
    setBusy(kind);
    setError("");
    const session={api:API_URL,signal:controller.signal,progress:setMessage};
    let completed=0;
    try{
      if(kind==="scan"){
        setScanned(false);
        setSkipped([]);
        setRows([]);
        setMessage("Checking your account…");
        const result=await scan(session);
        setRows(result.local);
        setCloud(result.cloud);
        setScanned(true);
        setMessage(result.local.length?"Review your recordings before copying.":"No server-disk recordings found in your meetings.");
      } else {
        await migrate(session,selected,()=>stop.current,row=>{
          completed++;
          setRows(previous=>previous.filter(r=>r!==row));
          setCloud(n=>n+1);
        });
        setMessage((completed<selected.length?"Paused. ":"")+"Confirmed "+completed+" of "+selected.length+" selected recordings in MongoDB.");
      }
    }catch(e){
      if(!controller.signal.aborted){
        const item=kind==="copy"?selected[completed]:undefined;
        setMessage("");
        setError((item?"Stopped at "+item.title+" · version "+item.revision+". ":"")+
          (e instanceof Error?e.message:"Connection interrupted.")+" Scan again to check remaining files.");
      }
    }finally{
      current.current=null;
      if(!controller.signal.aborted) setBusy(null);
    }
  }
  return <details className="mt-6 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-indigo-950">Recording storage</summary>
    <p className="my-3">Scan all your meetings for current and previous recordings stored on the server. Copies keep the originals and do not trigger transcription.</p>
    <div className="flex flex-wrap items-center gap-2">
      <button className={button} type="button" disabled={!!busy} onClick={()=>void run("scan")}>
        {scanned?"Scan again":"Scan all meetings"}
      </button>
      {scanned && rows.length>0 && !busy && <button type="button" disabled={!selected.length || !!error}
        className="rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white disabled:opacity-50" onClick={()=>void run("copy")}>
        Copy selected to MongoDB ({selected.length})
      </button>}
      {busy==="copy" && <button type="button" className={button} onClick={()=>{stop.current=true;setMessage("Pausing after this file…")}}>Pause after this file</button>}
    </div>
    <p role="status" className="mt-3 font-medium">{message}</p>
    {error && <p role="alert" className="mt-2 text-red-800">{error}</p>}
    {scanned && <p className="my-2">{cloud} in MongoDB · {rows.length} on server disk · {size(selected)} selected</p>}
    {scanned && rows.length>0 && <>
      <p className="my-2 text-slate-700">Check free space in Atlas first. Sizes exclude database overhead. Keep this page open while copying.</p>
      <div className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-xl bg-white px-3">
        {rows.map(row=><label key={row.id+"-"+row.revision} className="flex items-center gap-3 py-3">
          <input type="checkbox" disabled={!!busy} checked={!skipped.includes(row)}
            onChange={()=>setSkipped(old=>old.includes(row)?old.filter(r=>r!==row):[...old,row])}/>
          <span className="min-w-0 flex-1 break-all"><strong>{row.title}</strong> · Version {row.revision}<br/>{row.originalName}</span>
          <span>{size([row])}</span>
        </label>)}
      </div>
    </>}
  </details>;
}
