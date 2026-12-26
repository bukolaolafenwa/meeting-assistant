import { useEffect, useState } from "react";
import type { Meeting } from "../types/meeting";
import { downloadCalendar, isoDay, lagosDay, monthDays, phase, slot } from "../calendar";
import { formatDay } from "../deadlines";

const monthName=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
const button="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50";
const tabs=["Upcoming","Selected day","Past"] as const;

export default function MeetingCalendar({meetings,onOpen,onSchedule}:{
  meetings:Meeting[]; onOpen:(id:string)=>void; onSchedule:(day:string)=>void;
}) {
  const [now,setNow]=useState(Date.now);
  const today=lagosDay(now);
  const [selected,setSelected]=useState(today);
  const [tab,setTab]=useState<typeof tabs[number]>("Upcoming");
  const [expanded,setExpanded]=useState(true);
  const month=selected.slice(0,7);
  const first=new Date(month+"-01T00:00:00Z");
  useEffect(()=>{
    const tick=()=>setNow(Date.now());
    const timer=setInterval(tick,30000);
    window.addEventListener("focus",tick);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",tick);};
  },[]);
  function pick(day:string){setSelected(day);setTab("Selected day");}
  function move(n:number) {
    const next=new Date(first);
    next.setUTCMonth(first.getUTCMonth()+n);
    if(next.getUTCFullYear()>=1000 && next.getUTCFullYear()<=9999) pick(isoDay(next));
  }
  const counts=new Map<string,number>();
  for(const m of meetings) counts.set(m.date,(counts.get(m.date)??0)+1);
  const visible=meetings.filter(m=>tab==="Selected day" ? m.date===selected :
    (phase(m,now)==="Past")===(tab==="Past")).sort((a,b)=>
      (a.date+(a.startTime||"")).localeCompare(b.date+(b.startTime||""))*(tab==="Past"?-1:1));
  return <section aria-label="Meeting calendar" className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold">Meeting calendar</h2>
      <button type="button" aria-expanded={expanded} className="text-sm font-semibold text-indigo-700" onClick={()=>setExpanded(!expanded)}>
        {expanded?"Hide calendar":"Show calendar"}
      </button>
    </header>
    {expanded && <div className="mt-4 grid gap-6 lg:grid-cols-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong aria-live="polite">{monthName.format(first)}</strong>
          <div className="flex gap-1">
            <button type="button" aria-label="Previous month" className={button} onClick={()=>move(-1)}>‹</button>
            <button type="button" className={button} onClick={()=>pick(today)}>Today</button>
            <button type="button" aria-label="Next month" className={button} onClick={()=>move(1)}>›</button>
          </div>
        </div>
        <div className="my-3 grid grid-cols-7 gap-1 text-center text-sm">
          {["Mo","Tu","We","Th","Fr","Sa","Su"].map(d=><span key={d} className="py-1 text-xs text-slate-500">{d}</span>)}
          {monthDays(month).map(day=>{
            const count=counts.get(day)??0;
            return <button type="button" key={day} onClick={()=>pick(day)}
              aria-label={formatDay(day)+", "+count+" meetings"} aria-pressed={selected===day}
              aria-current={day===today?"date":undefined}
              className={`flex min-h-11 flex-col items-center justify-center rounded-lg ${selected===day?"bg-indigo-600 text-white":day===today?"bg-indigo-100 font-bold text-indigo-800":day.startsWith(month)?"text-slate-800 hover:bg-slate-100":"text-slate-400"}`}>
              {Number(day.slice(-2))}
              <span className={`h-1.5 w-1.5 rounded-full ${count?"bg-current":""}`}/>
            </button>;
          })}
        </div>
        <p className="text-xs text-slate-600">A dot marks a meeting day. Times use Lagos time (WAT).</p>
        <button type="button" className={button+" mt-3"} onClick={()=>onSchedule(selected)}>+ Schedule for {formatDay(selected)}</button>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap gap-1">
          {tabs.map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}
            className={tab===t?"rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white":button}>{t}</button>)}
        </div>
        <p role="status" className="my-3 text-sm text-slate-600">{tab==="Selected day"?formatDay(selected):tab==="Upcoming"?"Now and upcoming":"Past meetings"} · {visible.length}</p>
        <div className="max-h-64 overflow-y-auto">
          {!visible.length && <p className="rounded-xl bg-slate-50 p-4 text-sm">No meetings in this view.</p>}
          {visible.map(m=><article key={m.id} className="flex items-center gap-2 border-b border-slate-100 py-3">
            <div className="min-w-0 flex-1">
              <button type="button" className="break-words text-left font-semibold text-indigo-700 hover:underline" onClick={()=>onOpen(m.id)}>{m.title}</button>
              <p className="text-sm text-slate-600">{formatDay(m.date)} · {slot(m)}</p>
              {phase(m,now)==="In progress" && <span className="text-sm text-emerald-700">In progress</span>}
            </div>
            <button type="button" aria-label={"Export "+m.title+" to calendar"} className={button} onClick={()=>downloadCalendar([m])}>.ics</button>
          </article>)}
        </div>
        <button type="button" disabled={!visible.length} className={button+" mt-3"} onClick={()=>downloadCalendar(visible)}>Export this view (.ics)</button>
        <p className="mt-2 text-xs text-slate-600">Includes titles, dates, times and reminders. Import the file into your calendar. Later edits require a new export.</p>
      </div>
    </div>}
  </section>;
}
