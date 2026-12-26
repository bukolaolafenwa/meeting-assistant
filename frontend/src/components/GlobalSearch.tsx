import {useEffect,useRef,useState} from "react";
import {API_URL} from "../api";
import {formatDay} from "../deadlines";
import {clock} from "./RecordingMonitor";
import {highlights,initialSearch,type Passage,type SearchState} from "../globalSearch";

type Hit={id:string;title:string;date:string;label:string;excerpt:string;review:boolean;jump?:Passage};
type Results={count:number;pageSize:number;words:string[];hits:Hit[]};
const fields={all:"All content",title:"Titles",attendees:"Attendees",agenda:"Agendas",
  transcript:"Transcripts",minutes:"Minutes",recap:"Recaps",tasks:"Action items",owners:"Task owners",speakers:"Speakers"};
const input="mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 focus:ring-2 focus:ring-indigo-300";
const button="cursor-pointer rounded-lg border border-indigo-200 bg-white px-3 py-2 font-semibold text-indigo-700 disabled:opacity-40";
function mark(text:string,words:string[]){
  return highlights(text,words).map((part,i)=>i%2?<mark key={i} className="rounded bg-amber-200">{part}</mark>:part);
}

export default function GlobalSearch({state,setState,onOpen,ids}:{
  state:SearchState;setState:(value:SearchState)=>void;onOpen:(id:string,jump?:Passage)=>void;ids:Set<string>;
}){
  const box=useRef<HTMLInputElement>(null);
  const [reply,setReply]=useState<{key:string;result?:Results;error?:string}>();
  const [attempt,retry]=useState(0);
  const key=JSON.stringify(state);
  const query=state.query.trim();
  const invalid=!!(state.from && state.to && state.from>state.to);
  const result=reply?.key===key?reply.result:undefined;
  const error=reply?.key===key?reply.error:"";
  function change(next:Partial<SearchState>){
    setReply(undefined);
    setState({...state,page:1,...next});
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==="k"){
        e.preventDefault();
        box.current?.focus();
        box.current?.select();
      }
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  useEffect(()=>{
    if(!query || invalid) return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch(API_URL+"/api/search",{method:"POST",credentials:"include",cache:"no-store",
          headers:{"Content-Type":"application/json"},body:key,signal:controller.signal});
        const data=await response.json();
        if(controller.signal.aborted) return;
        if(!response.ok || !Array.isArray(data.hits)) setReply({key,error:data.message||"Search unavailable."});
        else setReply({key,result:data});
      } catch {
        if(!controller.signal.aborted) setReply({key,error:"Could not reach the meeting server."});
      }
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[key,query,invalid,attempt]);

  function move(page:number){
    change({page});
    box.current?.scrollIntoView({block:"center"});
  }
  return <section role="search" aria-label="Global meeting search" className="mt-6 rounded-2xl border border-indigo-100 bg-white p-4 text-sm text-slate-700 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label htmlFor="meeting-search" className="text-lg font-bold text-slate-900">Search all meetings</label>
      <span className="text-slate-500">⌘ K / Ctrl K</span>
    </div>
    <input ref={box} id="meeting-search" type="search" maxLength={200} value={state.query}
      onChange={e=>change({query:e.target.value})} className={input+" text-base"}
      onKeyDown={e=>{if(e.key==="Escape") {e.preventDefault();change(initialSearch);}}}
      placeholder="Search topics, decisions, names or tasks"/>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label className="min-w-0">Content type
        <select value={state.field} onChange={e=>change({field:e.target.value})} className={input}>
          {Object.entries(fields).map(([value,name])=><option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      <label className="min-w-0">Meeting date from
        <input type="date" value={state.from} onChange={e=>change({from:e.target.value})} className={input}/>
      </label>
      <label className="min-w-0">Meeting date to
        <input type="date" value={state.to} onChange={e=>change({to:e.target.value})} className={input}/>
      </label>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p>Use quotes for an exact phrase. Searches saved content without AI credits.</p>
      <button type="button" className="cursor-pointer font-semibold text-indigo-700" onClick={()=>{change(initialSearch);box.current?.focus();}}>Clear search</button>
    </div>
    {invalid?<p role="alert" className="mt-3 text-rose-700">Choose an end date on or after the start date.</p>:query && <>
      {error?<p role="alert" className="mt-3 text-rose-700">{error} <button type="button" className={button} onClick={()=>{setReply(undefined);retry(x=>x+1);}}>Retry</button></p>:
        <p role="status" className="mt-3 font-semibold">{!result?"Searching…":result.count?
          result.hits.length?`${(state.page-1)*result.pageSize+1}–${(state.page-1)*result.pageSize+result.hits.length} of ${result.count} matching sections and passages`:"Results changed. Go back to the first page.":
          "No matches. Try fewer words or widen the dates."}</p>}
      {result && <>
        <ol className="mt-3 max-h-[32rem] divide-y divide-slate-200 overflow-auto" key={key}>
          {result.hits.map((hit,i)=><li key={i} className="break-words py-4 pr-2">
            <p className="font-semibold text-indigo-700">{hit.label} · {formatDay(hit.date)}</p>
            <h3 className="mt-1 text-base font-bold text-slate-900">{mark(hit.title,result.words)}</h3>
            <p className="my-2">{mark(hit.excerpt,result.words)}</p>
            {hit.review && <p className="mb-2 text-amber-800">Earlier content · Check against the latest recording or edits.</p>}
            {ids.has(hit.id)?<div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={()=>onOpen(hit.id)}>Open meeting</button>
              {hit.jump && <button type="button" className={button} onClick={()=>onOpen(hit.id,{...hit.jump!,excerpt:hit.excerpt,words:result.words})}>Jump to {clock(hit.jump.seconds)}</button>}
            </div>:<p>Refresh this page to load the new meeting.</p>}
          </li>)}
        </ol>
        {(result.count>result.pageSize || state.page>1) && <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={state.page===1} className={button} onClick={()=>move(result.hits.length?state.page-1:1)}>Previous</button>
          Page {state.page}
          <button type="button" disabled={state.page>=1000||state.page*result.pageSize>=result.count} className={button} onClick={()=>move(state.page+1)}>Next</button>
          {result.count>10000 && <span>Refine your search to see beyond the first 10,000 matches.</span>}
        </div>}
      </>}
    </>}
  </section>;
}
