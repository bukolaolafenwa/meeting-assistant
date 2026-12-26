import { useEffect, useRef, useState } from "react";
import type { Meeting } from "../types/meeting";
import { API_URL } from "../api";
import { formatDay } from "../deadlines";

type Source = {meetingId:string;title:string;date:string;label:string;text:string;seconds?:number};
type Result = {
  mode:"ai"|"local"|"tasks"; message:string; sources:Source[]; partial:boolean; excluded:boolean;
  claims:{answer:string;source:number;quote:string}[];
};
const examples=["What decisions were made?","Which action items are outstanding?","What were the key points?"];
const link="cursor-pointer rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50";
const label=(m:Meeting)=>m.title+" · "+formatDay(m.date)+(m.startTime?" · "+m.startTime+" WAT":"");
function time(n:number) {
  return [Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].map(x=>String(x).padStart(2,"0")).join(":");
}

export default function MeetingQuestions({meetings,onOpen}:{
  meetings:Meeting[];onOpen?:(id:string)=>void;
}) {
  const [ids,setIds]=useState<string[]>(()=>onOpen?[]:[meetings[0].id]);
  const [question,setQuestion]=useState("");
  const [result,setResult]=useState<Result>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [expanded,setExpanded]=useState<number[]>([]);
  const [submitted,setSubmitted]=useState("");
  const feedback=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(result || error) feedback.current?.scrollIntoView({block:"nearest"});
  },[result,error]);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  const sorted=[...meetings].sort((a,b)=>b.date.localeCompare(a.date));
  function clear(){
    setResult(undefined); setError(""); setExpanded([]);
  }
  function cancel(){
    active.current?.abort(); active.current=null; setBusy(false);
  }
  async function ask(mode:"local"|"ai") {
    if(!question.trim() || !ids.length || active.current) return;
    clear();
    setSubmitted(question.trim());
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    const timer=setTimeout(()=>controller.abort(),40000);
    try {
      const response=await fetch(API_URL+"/api/questions",{
        method:"POST", credentials:"include", cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ids,question:question.trim(),mode}),
      });
      const data=await response.json();
      if(active.current!==controller) return;
      if(!response.ok || !Array.isArray(data.sources) || !Array.isArray(data.claims)){
        setError(data.message || "Could not read the answer. Try again.");
        return;
      }
      setResult(data);
      window.dispatchEvent(new Event("meeting:usage"));
    } catch {
      if(active.current===controller) setError("Couldn’t reach the meeting server. Check your connection and try again.");
    } finally {
      clearTimeout(timer);
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }
  const canAsk=!!ids.length && !!question.trim() && !busy;
  return <details className="mt-6 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm sm:p-6">
    <summary className="cursor-pointer text-lg font-bold text-indigo-800">
      {onOpen?"Ask about your meetings":"Ask about this meeting"}
    </summary>
    <p className="my-3 text-sm text-slate-600">Answers use saved content. Save recent edits first. Each question starts fresh.</p>
    <fieldset disabled={busy} className="min-w-0">
      {onOpen && <div className="mb-4">
        <label className="block text-sm font-semibold">Choose up to five meetings
          <select className="mt-2 block w-full min-w-0 rounded-lg border border-slate-300 p-3" value=""
            disabled={ids.length>=5} onChange={e=>{clear();setIds([...ids,e.target.value]);}}>
            <option value="" disabled>{ids.length===5?"Five meetings selected":"Select a meeting…"}</option>
            {sorted.filter(m=>!ids.includes(m.id)).map(m=><option key={m.id} value={m.id}>{label(m)}</option>)}
          </select>
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          {meetings.filter(m=>ids.includes(m.id)).map(m=><button type="button" key={m.id}
            className={link+" max-w-full break-words text-left"} aria-label={"Remove "+label(m)}
            onClick={()=>{clear();setIds(ids.filter(id=>id!==m.id));}}>{label(m)} ×</button>)}
        </div>
      </div>}
      <div className="mb-3 flex flex-wrap gap-2">
        {examples.map(q=><button key={q} type="button" className={link} onClick={()=>setQuestion(q)}>{q}</button>)}
      </div>
      <label className="block font-medium">Your question
        <textarea rows={2} maxLength={500} value={question}
          placeholder="Who agreed to follow up on the generator issue?"
          className="mt-2 block w-full rounded-xl border border-slate-300 p-3"
          onChange={e=>setQuestion(e.target.value)}
          onKeyDown={e=>{
            if(e.key==="Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing){
              e.preventDefault();
              void ask("ai");
            }
          }}/>
      </label>
      <p className="my-3 text-sm text-slate-600">Search stays on your server. General outstanding task lists use saved tasks for free. Other Groq requests send the question and selected text excerpts to Groq and use your quota. Audio stays private.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!canAsk} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={()=>void ask("ai")} title="Ask with ⌘ Enter or Ctrl Enter">{busy?"Checking…":"Ask Groq"}</button>
        <button type="button" disabled={!canAsk} className={link} onClick={()=>void ask("local")}>Search without AI</button>
        <button type="button" className={link} onClick={()=>{clear();setQuestion("");}}>Clear question</button>
      </div>
    </fieldset>
    {busy && <div className="mt-3 flex items-center gap-3"><span role="status">Checking saved evidence…</span><button type="button" className={link} onClick={cancel}>Cancel</button></div>}
    {(result || error) && <div ref={feedback} className="mt-4 scroll-mt-4 break-words rounded-lg bg-indigo-50 p-3 text-sm">
      <p className="font-semibold text-indigo-950">Submitted question · {submitted}</p>
      {question.trim()!==submitted && <p className="mt-1 text-amber-900">Your question has changed. Submit it to update the result below.</p>}
      {error && <p role="alert" className="mt-2 text-rose-700">{error}</p>}
      {result && <p role="status" className="mt-1">{result.message}</p>}
    </div>}
    {result && <section className="mt-4 space-y-3 break-words rounded-xl bg-slate-50 p-4 text-sm">
      <h3 className="text-base font-semibold">{result.mode==="ai"?"Groq answer":result.mode==="tasks"?"Outstanding tracked tasks":"Saved evidence"}</h3>
      {result.excluded && <p className="text-amber-900">Some content was out of date and excluded. Review the latest recording and saved text.</p>}
      {result.partial && <p>Showing a selection of matching passages. Narrow your question for more detail.</p>}
      {result.claims.map((claim,i)=>{
        const ref=result.sources[claim.source-1];
        return <article key={i} className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="font-semibold">{claim.answer}</p>
          <blockquote className="my-2 whitespace-pre-wrap border-l-2 border-indigo-300 pl-3">{claim.quote}</blockquote>
          <button type="button" className="text-left font-medium text-indigo-700 underline" onClick={()=>{
            setExpanded(old=>[...old,claim.source]);
            requestAnimationFrame(()=>document.getElementById("evidence-"+claim.source)?.focus());
          }}>Source {claim.source} · {ref.title} · {formatDay(ref.date)} · {ref.label}{ref.seconds!==undefined?" · "+time(ref.seconds):""}</button>
        </article>;
      })}
      {!!result.sources.length && <h4 className="font-semibold">Sources ({result.sources.length})</h4>}
      {result.sources.map((s,i)=><details key={i} className="rounded-lg bg-white p-3"
        open={!result.claims.length || expanded.includes(i+1)}
        onToggle={event=>{
          const open=event.currentTarget.open;
          setExpanded(old=>open ? old.includes(i+1)?old:[...old,i+1] : old.filter(n=>n!==i+1));
        }}>
        <summary id={"evidence-"+(i+1)} className="cursor-pointer font-medium text-indigo-700">
          {i+1}. {s.title} · {formatDay(s.date)} · {s.label}{s.seconds!==undefined?" · "+time(s.seconds):""}
        </summary>
        <p className="my-2 whitespace-pre-wrap">{s.text}</p>
        {onOpen && <button type="button" className={link} onClick={()=>onOpen(s.meetingId)}>Open meeting</button>}
      </details>)}
    </section>}
  </details>;
}
