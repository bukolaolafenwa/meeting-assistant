import {useEffect,useState} from "react";
import {API_URL} from "../api";
import {fields,keys,parseLimits,threshold,type Values} from "../budget";

type Budget={version:number;limits:Values<number|null>;used:Values<number>;day:string};
type Draft={version:number;inputs:Values<string>};
const endpoint=API_URL+"/api/usage/budget";
const fmt=(n:number)=>n.toLocaleString("en-GB");

export default function BudgetLimits({revision}:{revision:number}){
  const [data,setData]=useState<Budget>();
  const [draft,setDraft]=useState<Draft>();
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const [failed,setFailed]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(saving) return;
    const controller=new AbortController();
    fetch(endpoint,{credentials:"include",cache:"no-store",signal:controller.signal})
      .then(async r=>{
        if(!r.ok) throw Error();
        const value=await r.json();
        if(!controller.signal.aborted){setData(value);setFailed(false);}
      }).catch(()=>{if(!controller.signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[revision,refresh,saving]);
  function edit(){
    if(!data) return;
    const inputs={} as Values<string>;
    for(const key of keys) inputs[key]=String(data.limits[key]??"");
    setDraft({version:data.version,inputs});
    setMessage("");
  }
  async function save(){
    if(!draft || saving) return;
    const limits=parseLimits(draft.inputs);
    if(!limits){setMessage("Use whole numbers from 0 to 100,000,000 or leave blank.");return;}
    setSaving(true);
    setMessage("");
    try {
      const r=await fetch(endpoint,{method:"PUT",credentials:"include",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({limits,version:draft.version})});
      if(!r.ok){
        setMessage(r.status===409?"Limits changed elsewhere. Cancel and edit the latest limits.":"Could not save limits. Refresh and check.");
        return;
      }
      setData(old=>old && {...old,limits,version:draft.version+1});
      setDraft(undefined);
      setMessage("Limits saved. Existing usage still counts.");
    } catch {setMessage("Save unconfirmed. Refresh and check your limits.");}
    finally {setSaving(false);}
  }

  return <section className="space-y-3 rounded-xl border border-indigo-100 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold text-slate-900">Budget limits</h3>
      {data && !draft && !failed && <button type="button" onClick={edit} className="cursor-pointer font-semibold text-indigo-700">Edit limits</button>}
    </div>
    <p>Account limits reset at midnight and on the first of each month (WAT). These counters start when budget tracking is installed and stay independent of the report period.</p>
    <p>Each attempt counts, including retries and failures. One meeting may need several requests. A speech request must fit both remaining allowances.</p>
    {failed && <p role="alert" className="text-rose-700">Limits may be out of date. <button type="button" className="underline" onClick={()=>setRefresh(x=>x+1)}>Reload limits</button></p>}
    {!data && !failed && <p>Loading limits…</p>}
    {data && <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
      {keys.map(key=>{
        const used=data.used[key], cap=data.limits[key], level=threshold(used,cap);
        const color=level===100?"text-rose-700":level>=50?"text-amber-800":"text-slate-700";
        return <div key={key} className="rounded-lg bg-slate-50 p-3">
          <div className="font-semibold">{fields[key]}</div>
          <div className={color}>{fmt(used)} used · {cap===null?"No limit":cap===0?"Paused":fmt(Math.max(0,cap-used))+" of "+fmt(cap)+" left"}</div>
          {cap!==null && cap>0 && <>
            <progress aria-label={fields[key]} className="w-full accent-indigo-600" value={Math.min(used,cap)} max={cap}/>
            {level>0 && <p className={color}>{level===100?"100% reached · Blocked":level+"% threshold reached"}</p>}
          </>}
        </div>;
      })}
    </div>}
    {draft && <fieldset disabled={saving} className="space-y-3">
      <legend className="font-medium">Leave blank for no limit. Enter 0 to pause. Changes apply after saving.</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {keys.map(key=><label key={key}>{fields[key]}
          <input inputMode="numeric" placeholder="No limit" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2" value={draft.inputs[key]}
            onChange={e=>{setMessage("");setDraft({...draft,inputs:{...draft.inputs,[key]:e.target.value}});}}/>
        </label>)}
      </div>
      <button type="button" className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-white" onClick={save}>{saving?"Saving…":"Save limits"}</button>
      <button type="button" className="ml-4 cursor-pointer text-indigo-700" onClick={()=>{setDraft(undefined);setMessage("");setRefresh(x=>x+1);}}>Cancel</button>
    </fieldset>}
    {message && <p role="status" className="font-medium">{message}</p>}
  </section>;
}
