import { useEffect, useState } from "react";
import { API_URL } from "../api";

type Entry = { revision:number; originalName:string; size:number; storage:"gridfs"|"local"; savedAt:string|null };
type History = { current:number; mode:string; entries:Entry[] };
const mb=(bytes:number)=>(bytes/1048576).toFixed(2)+" MB";
const button="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 disabled:opacity-50";

export default function RecordingHistory({meetingId,revision,disabled}:{
  meetingId:string; revision:number; disabled:boolean;
}) {
  const base=API_URL+"/api/audio/"+meetingId+"/history";
  const [data,setData]=useState<History>();
  const [refresh,setRefresh]=useState(0);
  const [preview,setPreview]=useState<number>();
  const [error,setError]=useState("");
  const [copying,setCopying]=useState<number>();
  useEffect(()=>{
    const controller=new AbortController();
    void (async()=>{
      try {
        const response=await fetch(base,{credentials:"include",cache:"no-store",signal:controller.signal});
        if(!response.ok) throw Error();
        const result:History=await response.json();
        if(!Array.isArray(result.entries)) throw Error();
        if(!controller.signal.aborted) setData(result);
      } catch {
        if(!controller.signal.aborted) setError("Could not load recording history. Check the server and try again.");
      }
    })();
    return ()=>controller.abort();
  },[base,refresh]);

  async function copy(entry:Entry){
    if (!window.confirm("Copy this recording to your configured MongoDB database? It will use database space. The local file will be kept.")) return;
    setCopying(entry.revision);
    setError("");
    try {
      const response=await fetch(base+"/"+entry.revision+"/copy",{method:"POST",credentials:"include"});
      if(!response.ok) throw Error();
      setRefresh(n=>n+1);
    } catch { setError("Copy could not be confirmed. Refresh history and check database space and the original file."); }
    finally { setCopying(undefined); }
  }
  async function download(entry:Entry){
    try {
      const response=await fetch(base+"/"+entry.revision,{credentials:"include"});
      if(!response.ok) throw Error();
      const blob=await response.blob();
      if(blob.size!==entry.size) throw Error();
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);
      link.download=entry.originalName;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch { setError("Could not download this recording."); }
  }
  return <section className="mt-5 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold text-slate-900">Recording history</h3>
      <button className={button} type="button" disabled={copying!==undefined}
        onClick={()=>{setError("");setRefresh(n=>n+1)}}>Refresh history</button>
    </div>
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {data && <>
      <p className="my-2 text-sm text-slate-600">{data.entries.length} saved · {mb(data.entries.reduce((n,e)=>n+e.size,0))} in this meeting · New recordings go to {data.mode==="gridfs"?"MongoDB":"server disk"}.</p>
      <p className="text-sm text-slate-600">Audio only. To reuse a previous recording, download it and upload it to a new meeting.</p>
      {data.current!==revision && <p role="alert">This meeting changed. Save any edits separately and reload before continuing.</p>}
      <ul className="mt-3 max-h-96 divide-y divide-slate-200 overflow-y-auto">
        {data.entries.map(entry=><li key={entry.revision} className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="break-all font-medium">{entry.revision===data.current?"Current":"Previous"} · {entry.originalName}</p>
              <p className="text-sm text-slate-600">Version {entry.revision} · {entry.storage==="gridfs"?"MongoDB":"Server disk"} · {mb(entry.size)}
              {entry.savedAt && " · "+new Date(entry.savedAt).toLocaleString()}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {entry.revision!==data.current && <>
                <button className={button} type="button" disabled={disabled}
                  onClick={()=>setPreview(preview===entry.revision?undefined:entry.revision)}>
                  {preview===entry.revision?"Close player":"Listen"}</button>
                <button type="button" className={button} onClick={()=>void download(entry)}>Download</button>
              </>}
              {data.mode==="gridfs" && entry.storage==="local" &&
                <button className={button} type="button" disabled={disabled||copying!==undefined}
                  onClick={()=>void copy(entry)}>{copying===entry.revision?"Copying…":"Copy to MongoDB"}</button>}
            </div>
          </div>
          {!disabled && preview===entry.revision && <audio controls crossOrigin="use-credentials"
            className="mt-2 w-full" src={base+"/"+entry.revision}
            onError={()=>setError("Playback unavailable. Try downloading this recording.")}/>}
        </li>)}
      </ul>
    </>}
  </section>;
}
