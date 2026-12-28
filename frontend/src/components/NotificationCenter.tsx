import {reminderLink} from "../reminderLink";
import EmailPreferences from "./EmailPreferences";
import type { Meeting } from "../types/meeting";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "../api";
import { formatDay } from "../deadlines";
import type { Row } from "../actionDashboard";

const labels = {assigned:"Assigned to me",meeting:"Starting soon",overdue:"Overdue", today:"Due today", tomorrow:"Due tomorrow", upcoming:"Due in 2–7 days"};
type Kind = keyof typeof labels;
type AlertItem = {
  assignmentId?:string; key:string; meetingId:string; title:string; task:string; owner:string;
  meetingTime?:string; due:string; kind:Kind; firstSeen:string; read:boolean; dismissed:boolean;
};
type Inbox = {
  active:AlertItem[]; history:AlertItem[]; unread:number;
  enabled:Record<Kind,boolean>; revision:number;
};
type Change = {action:"readAll"} | {action:"read"|"dismiss"; key:string}
  | {action:"preference";kind:Kind;enabled:boolean};
const tabs = ["Inbox","History","Preferences"] as const;
const link = "cursor-pointer text-sm font-semibold text-indigo-700 hover:underline disabled:opacity-50";
const colors = {assigned:"text-indigo-700",meeting:"text-teal-700",overdue:"text-rose-700", today:"text-amber-800", tomorrow:"text-indigo-700", upcoming:"text-slate-700"};

export default function NotificationCenter({tasks,onOpenMeeting,schedule,onAssigned}:{
  onAssigned:(id:string)=>void;
  schedule?:Meeting[];
  tasks:Row[]; onOpenMeeting:(id:string)=>void;
}) {
  const [data,setData] = useState<Inbox>();
  const [preferencesLink]=useState(()=>reminderLink(window.location.search)==="preferences");
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{if(preferencesLink)panel.current?.scrollIntoView({block:"start"})},[preferencesLink]);
  const [open,setOpen] = useState(preferencesLink);
  const [tab,setTab] = useState<typeof tabs[number]>(preferencesLink?"Preferences":"Inbox");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [pending,setPending] = useState<{kind:Kind;enabled:boolean}>();
  const version = useRef(0);
  const running = useRef<AbortController | null>(null);
  const queued = useRef(false);

  const request = useCallback(async function send(change?: Change): Promise<void> {
    if (running.current) {
      if (!change) queued.current=true;
      return;
    }
    const controller = new AbortController();
    running.current=controller;
    setBusy(true);
    if (change?.action==="preference") setPending(change);
    const timeout = window.setTimeout(()=>controller.abort(),15000);
    try {
      const response = await fetch(API_URL+"/api/notifications",{
        method:"POST",credentials:"include",signal:controller.signal,cache:"no-store",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
          revision:version.current,...(change ?? {action:"sync"})}),
      });
      if (running.current!==controller) return;
      if (response.status===409) {
        setError("Reminders changed in another tab. Refresh before trying again.");
        return;
      }
      if (!response.ok) throw Error();
      const next:Inbox = await response.json();
      if (running.current!==controller) return;
      version.current=next.revision;
      setData(next);
      setError("");
    } catch {
      if (running.current===controller) setError("Couldn’t confirm the latest reminders. Refresh to try again.");
    } finally {
      clearTimeout(timeout);
      if (running.current===controller) {
        running.current=null;
        setPending(undefined);
        setBusy(false);
        if (queued.current) { queued.current=false; void send(); }
      }
    }
  },[]);

  useEffect(()=>{
    const refresh = ()=>{ if (!document.hidden) void request(); };
    const timer = window.setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      running.current?.abort();
      running.current=null;
      queued.current=false;
    };
  },[request]);
  useEffect(()=>{
    // Also refresh after the dashboard loads tasks or confirms a status change.
    const timer = window.setTimeout(()=>void request(),100);
    return ()=>clearTimeout(timer);
  },[tasks,request,schedule]);

  const items = tab==="Inbox" ? data?.active : data?.history;
  const locked = busy || !!error;
  return <section ref={panel} aria-label="Task notifications" className="mt-6 rounded-2xl border border-indigo-100 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 p-4">
      <button type="button" aria-expanded={open} aria-controls="reminder-panel"
        className="flex cursor-pointer items-center gap-2 font-semibold text-slate-900"
        onClick={()=>{setOpen(!open);if (!open) void request();}}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-indigo-600">
          <path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 6-2.5 8h17C20.5 15 18 15 18 9M10 20a2.5 2.5 0 0 0 4 0M12 2v1"/>
        </svg>
        Notifications
        <span aria-live="polite" className="rounded-full bg-indigo-600 px-2.5 py-1 text-xs text-white">
          {data ? data.unread+" unread" : error ? "Unavailable" : "Checking…"}
        </span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {(open || error) && <button type="button" className={link} disabled={busy} onClick={()=>void request()}>Refresh reminders</button>}
    </div>
    {error && <p role="alert" className="px-4 pb-3 text-sm text-rose-700">{error}</p>}
    <div id="reminder-panel" hidden={!open} className="border-t border-slate-100 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map(name=><button type="button" key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}
          className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab===name?"bg-indigo-600 text-white":"bg-slate-100 text-slate-700"}`}>{name}</button>)}
        {tab==="Inbox" && !!data?.unread && <button type="button" className={link+" ml-auto"} disabled={locked}
          onClick={()=>void request({action:"readAll"})}>Mark all as read</button>}
      </div>
      <p className="my-3 text-sm text-slate-600">{tab==="History"
        ? "Up to 100 dismissed or past reminders. Dates and task details reflect the earlier reminder."
        : "For your account across all meetings. Assignments appear here. Deadline reminders use confirmed dates only. Manage optional email alerts in Preferences."}</p>
      {open && tab==="Preferences" && <EmailPreferences/>}
      {data && (tab==="Preferences" ? <fieldset disabled={locked}>
        <legend className="font-semibold">Show reminders for</legend>
        <div className="my-3 grid gap-2 sm:grid-cols-2">
          {(Object.keys(labels) as Kind[]).map(kind=><label key={kind} className="flex items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={pending?.kind===kind ? pending.enabled : data.enabled[kind]}
              onChange={e=>void request({action:"preference",kind,enabled:e.target.checked})}/>
            {labels[kind]}
          </label>)}
        </div>
        <p className="text-xs text-slate-600">{pending ? "Saving…" : "Changes save automatically."} Dismissing a reminder applies to its current stage only.</p>
      </fieldset> : <div className="max-h-96 overflow-y-auto">
        {!items?.length && <p className="rounded-lg bg-slate-50 p-4 text-sm">{tab==="Inbox"?"No active reminders.":"No past reminders yet."}</p>}
        {items?.map(item=><article key={item.key} className={`mb-2 rounded-xl border p-3 text-sm ${item.read?"border-slate-200":"border-indigo-200 bg-indigo-50"}`}>
          <p className={colors[item.kind]+" font-semibold"}>
            {!item.read && "● Unread · "}{labels[item.kind]} · {item.due?formatDay(item.due):"No confirmed date"}
          </p>
          <h3 className="my-1 break-words font-semibold text-slate-900">{item.task}</h3>
          <p className="break-words text-slate-600">{item.meetingTime || ((item.owner.trim() || "Unassigned")+" · "+item.title)}</p>
          {tab==="History" ? <p className="mt-2 text-xs text-slate-600">
            {item.dismissed?"Dismissed":"Archived"} · First shown {formatDay(item.firstSeen)}
          </p> : <div className="mt-2 flex flex-wrap gap-4">
            <button type="button" className={link} onClick={()=>item.assignmentId?onAssigned(item.assignmentId):onOpenMeeting(item.meetingId)}>{item.assignmentId?"View assignment":"Open meeting"}</button>
            {!item.read && <button type="button" className={link} disabled={locked} onClick={()=>void request({action:"read",key:item.key})}>Mark as read</button>}
            <button type="button" className={link} disabled={locked} onClick={()=>void request({action:"dismiss",key:item.key})}>Dismiss</button>
          </div>}
        </article>)}
      </div>)}
    </div>
  </section>;
}
