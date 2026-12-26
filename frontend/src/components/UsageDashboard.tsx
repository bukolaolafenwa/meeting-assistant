import BudgetLimits from "./BudgetLimits";
import { useEffect, useState } from "react";
import { API_URL } from "../api";
import { totals, units, type Group, type Provider } from "../usage";

type Activity = {
  at:string; feature:string; provider:Provider; status:number;
  tokens?:number; seconds?:number; characters?:number;
};
type Report = {groups:Group[];recent:Activity[]};
const time=new Intl.DateTimeFormat("en-GB",{
  timeZone:"Africa/Lagos",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",
});
const number=(n:number)=>n.toLocaleString("en-GB");

export default function UsageDashboard(){
  const [open,setOpen]=useState(false);
  const [days,setDays]=useState("7");
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState<Report>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!open) return;
    const refresh=()=>setRevision(v=>v+1);
    window.addEventListener("meeting:usage",refresh);
    return ()=>window.removeEventListener("meeting:usage",refresh);
  },[open]);
  useEffect(()=>{
    if(!open) return;
    const controller=new AbortController();
    setError(false);
    setData(undefined);
    fetch(API_URL+"/api/usage?days="+days,{
      credentials:"include",cache:"no-store",signal:controller.signal,
    }).then(async response=>{
      if(!response.ok) throw Error();
      const report=await response.json();
      if(!controller.signal.aborted) setData(report);
    }).catch(()=>{if(!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[open,days,revision]);

  const sum=totals(data?.groups??[]);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}
    className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <summary className="cursor-pointer text-lg font-bold text-indigo-800">AI usage</summary>
    {open && <div className="mt-4 space-y-4 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label>Period (WAT)
          <select value={days} onChange={e=>setDays(e.target.value)} className="ml-2 rounded-lg border border-slate-300 p-2">
            <option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
          </select>
        </label>
        <button type="button" className="cursor-pointer font-semibold text-indigo-700" onClick={()=>setRevision(v=>v+1)}>Refresh usage</button>
      </div>
      <BudgetLimits revision={revision}/>
      <p>Activity recorded for your account since tracking began. Attempts include retries and errors. Check your provider for billing and remaining credits.</p>
      {error ? <p role="alert" className="text-rose-700">Usage unavailable. Try Refresh usage.</p> :
        !data ? <p role="status">Loading usage…</p> : !data.recent.length ?
        <p role="status">No recorded activity in this period.</p> : <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([["Groq attempts",sum.Groq],["ElevenLabs attempts",sum.ElevenLabs],["Local Q&A",sum.Local],["Failed attempts",sum.failed]] as const)
            .map(([label,n])=><div key={label} className="rounded-xl bg-indigo-50 p-3">
              {label}<strong className="block text-xl text-indigo-900">{number(n)}</strong>
            </div>)}
        </div>
        <p>Reported by Groq · <b>{units({tokens:sum.tokens})}</b> · <b>{units({seconds:sum.seconds})}</b></p>
        <p>ElevenLabs input attempted · <b>{units({characters:sum.characters})}</b></p>
        {sum.missing>0 && <p className="text-amber-800">Usage totals exclude {sum.missing} {sum.missing===1?"attempt":"attempts"} with no reported measurements.</p>}
        <h3 className="font-semibold text-slate-900">Activity by feature</h3>
        <div className="divide-y divide-slate-100">
          {data.groups.map(g=><div key={g._id.feature} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{g._id.feature} · {g._id.provider}</span>
            <span><b>{number(g.count)}</b>{g.failed>0 && <span className="text-rose-700"> · {g.failed} failed</span>}</span>
          </div>)}
        </div>
        <h3 className="font-semibold text-slate-900">Recent activity · latest {data.recent.length} (WAT)</h3>
        <ol className="divide-y divide-slate-100">
          {data.recent.map((a,i)=><li key={i} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div><strong>{a.feature}</strong> · {a.provider}
              <div className="text-slate-500">{time.format(new Date(a.at))}</div>
            </div>
            {a.provider==="Local" ? <span className="font-medium text-emerald-700">No provider request</span> :
              <span className={a.status>=200 && a.status<300?"":"text-rose-700"}>
                {a.status?"HTTP "+a.status:"No response"} · {units(a)}
              </span>}
          </li>)}
        </ol>
        <p className="text-xs">Local Q&A includes saved searches and task lookups answered without contacting a provider. Browser-only activity is excluded.</p>
      </>}
    </div>}
  </details>;
}
