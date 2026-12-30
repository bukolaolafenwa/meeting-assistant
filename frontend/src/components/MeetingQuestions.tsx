import ChatHistory from "./ChatHistory";
import { useId, useEffect, useRef, useState } from "react";
import type { Meeting } from "../types/meeting";
import { API_URL } from "../api";
import { formatDay } from "../deadlines";

type Source = {meetingId:string;title:string;date:string;label:string;text:string;seconds?:number};
type Result = {
  mode:"ai"|"local"|"tasks"; message:string; sources:Source[]; partial:boolean; excluded:boolean;
  claims:{answer:string;source:number;quote:string}[];
};
type Turn={question:string;answer:Result;at:string};
export type Chat={_id:string;title:string;version:number;updated:string;ids:string[];turns:Turn[]};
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
  const [chat,setChat]=useState<Chat>();
  const [temporary,setTemporary]=useState<Turn>();
  const [saving,setSaving]=useState(true);
  const [history,setHistory]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const feedback=useRef<HTMLDivElement>(null);
  const latest=temporary??chat?.turns.at(-1);
  const previous=chat?.turns.slice(0,temporary?undefined:-1)??[];
  useEffect(()=>{
    if(latest || error) feedback.current?.scrollIntoView({block:"nearest"});
  },[latest,error]);
  const full=(chat?.version??0)>=20;
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  useEffect(()=>{
    const clear=()=>{setHistory(false);setChat(undefined)}
    window.addEventListener("meeting:chats-cleared",clear)
    return ()=>window.removeEventListener("meeting:chats-cleared",clear)
  },[])
  const sorted=[...meetings].sort((a,b)=>b.date.localeCompare(a.date));
  function reset(){
    setTemporary(undefined);setChat(undefined);setQuestion("");setError("");setHistory(false);
  }
  function load(row:Chat){
    if(row.ids.some(id=>!meetings.some(m=>m.id===id))){
      setHistory(false);setError("Refresh the page to load the linked meetings.");return;
    }
    reset();setSaving(true);setChat(row);setIds(row.ids);
  }
  function cancel(){
    active.current?.abort(); active.current=null; setBusy(false);
  }
  async function ask(mode:"local"|"ai") {
    if(!question.trim() || !ids.length || active.current || full || history || (saving && temporary)) return;
    setError("");
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    const timer=setTimeout(()=>controller.abort(),40000);
    try {
      const response=await fetch(API_URL+"/api/questions",{
        method:"POST", credentials:"include", cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ids,question:question.trim(),mode,saveChat:saving,
          chatId:chat?._id,version:chat?.version}),
      });
      const data=await response.json();
      if(active.current!==controller) return;
      if(!response.ok || !Array.isArray(data.sources) || !Array.isArray(data.claims)){
        setError(data.message || "Could not read the answer. Try again.");
        return;
      }
      const turn={question:question.trim(),answer:data,at:data.at??new Date().toISOString()};
      if(saving && data.chatId){
        setChat({_id:data.chatId,ids,title:chat?.title??turn.question,updated:turn.at,
          version:data.version,turns:[...(chat?.turns??[]),turn]});
        setTemporary(undefined);
        setQuestion("");
      } else {
        setTemporary(turn);
        if(saving) setError("Save unconfirmed. Copy this answer and check History before asking again.");
      }
      window.dispatchEvent(new Event("meeting:usage"));
    } catch {
      if(active.current===controller) setError("Couldn’t reach the meeting server. Check History before retrying.");
    } finally {
      clearTimeout(timer);
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }
  const canAsk=!!ids.length && !!question.trim() && !busy && !full && !(saving && temporary);
  return <details className="mt-6 rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm sm:p-6">
    <summary className="cursor-pointer text-lg font-bold text-indigo-800">
      {onOpen?"Ask about your meetings":"Ask about this meeting"}
    </summary>
    <p className="my-3 text-sm text-slate-600">Answers use saved meeting content. Save recent edits first. Earlier answers are snapshots and may be out of date.</p>
    <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <button type="button" disabled={busy} className={link} onClick={()=>setHistory(!history)}>{history?"Close history":"History"}</button>
      <button type="button" disabled={busy} className={link} onClick={reset}>New chat</button>
      {chat?<span className="font-medium text-emerald-800">Saved · {chat.version}/20 questions</span>:
        <label className="flex items-center gap-2"><input type="checkbox" disabled={busy || history} checked={saving}
          onChange={e=>{setSaving(e.target.checked);setTemporary(undefined);setError("");}}/>Save chat to my account</label>}
    </div>
    {history && <ChatHistory meeting={onOpen?undefined:meetings[0].id} load={load}
      remove={id=>{if(chat?._id===id){setChat(undefined);setQuestion("");setTemporary(undefined);setError("");}}}/>}
    {!history && <>
    {chat && <p className="mb-3 break-words text-sm"><strong>{chat.title}</strong> · {full?"Start a new chat to continue.":"Start a new chat to change meetings."}</p>}
    {!saving && <p className="mb-3 text-sm">One-off mode. Each question starts fresh and stays out of History.</p>}
    <fieldset disabled={busy} className="min-w-0">
      {onOpen && <div className="mb-4">
        {!chat && <label className="block text-sm font-semibold">Choose up to five meetings
          <select className="mt-2 block w-full min-w-0 rounded-lg border border-slate-300 p-3" value=""
            disabled={ids.length>=5} onChange={e=>{setTemporary(undefined);setIds([...ids,e.target.value]);}}>
            <option value="" disabled>{ids.length===5?"Five meetings selected":"Select a meeting…"}</option>
            {sorted.filter(m=>!ids.includes(m.id)).map(m=><option key={m.id} value={m.id}>{label(m)}</option>)}
          </select>
        </label>}
        <div className="mt-2 flex flex-wrap gap-2">
          {meetings.filter(m=>ids.includes(m.id)).map(m=><button type="button" key={m.id} disabled={!!chat}
            className={link+" max-w-full break-words text-left"} aria-label={chat?label(m):"Remove "+label(m)}
            onClick={()=>{setTemporary(undefined);setIds(ids.filter(id=>id!==m.id));}}>{label(m)}{!chat && " ×"}</button>)}
        </div>
      </div>}
      {previous.length>0 && <div className="mb-4 max-h-96 space-y-2 overflow-auto">
        {previous.map((turn,i)=><details key={chat?._id+"-"+i} className="rounded-lg bg-slate-50 p-3">
          <summary className="cursor-pointer break-words font-medium text-indigo-800">{i+1}. {turn.question}</summary>
          <AnswerCard turn={turn} onOpen={onOpen}/>
        </details>)}
      </div>}
      <div className="mb-3 flex flex-wrap gap-2">
        {examples.map(q=><button key={q} type="button" className={link} onClick={()=>setQuestion(q)}>{q}</button>)}
      </div>
      <label className="block font-medium">{chat?"Ask a follow-up":"Your question"}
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
      <p className="my-3 text-sm text-slate-600">{saving?"Questions, answers and sources are saved until you delete the chat. ":""}Search without AI and general task lookups run locally. Ask Groq may send your question, selected excerpts{saving?" and up to three recent exchanges, including local results":""} to Groq and use your quota. Audio stays private.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!canAsk} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={()=>void ask("ai")} title="Ask with ⌘ Enter or Ctrl Enter">{busy?"Checking…":"Ask Groq"}</button>
        <button type="button" disabled={!canAsk} className={link} onClick={()=>void ask("local")}>Search without AI</button>
        <button type="button" className={link} onClick={()=>{setQuestion("");setError("");if(!saving)setTemporary(undefined);}}>Clear question</button>
      </div>
    </fieldset>
    {busy && <div className="mt-3 flex items-center gap-3"><span role="status">Checking saved evidence…</span><button type="button" className={link} onClick={cancel}>Cancel</button></div>}
    <div ref={feedback}>
      {error && <p role="alert" className="mt-3 text-rose-700">{error}</p>}
      {latest && <AnswerCard key={latest.at} turn={latest} onOpen={onOpen}/>}
    </div>
    </>}
  </details>;
}

function AnswerCard({turn,onOpen}:{turn:Turn;onOpen?:(id:string)=>void}){
  const [expanded,setExpanded]=useState<number[]>([]);
  const prefix=useId();
  const result=turn.answer;
  return <section className="mt-4 space-y-3 break-words rounded-xl bg-slate-50 p-4 text-sm">
      <div className="rounded-lg bg-indigo-50 p-3">
        <p className="font-semibold text-indigo-950">Submitted question · {turn.question}</p>
        <p role="status" className="mt-1">{result.message}</p>
      </div>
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
            requestAnimationFrame(()=>document.getElementById(prefix+"-evidence-"+claim.source)?.focus());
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
        <summary id={prefix+"-evidence-"+(i+1)} className="cursor-pointer font-medium text-indigo-700">
          {i+1}. {s.title} · {formatDay(s.date)} · {s.label}{s.seconds!==undefined?" · "+time(s.seconds):""}
        </summary>
        <p className="my-2 whitespace-pre-wrap">{s.text}</p>
        {onOpen && <button type="button" className={link} onClick={()=>onOpen(s.meetingId)}>Open meeting</button>}
      </details>)}
    </section>;
}
