import {reminderLink} from "../reminderLink";
import type { Meeting } from "../types/meeting";
import AssignedTasks from "./AssignedTasks";
import NotificationCenter from "./NotificationCenter";
import { useEffect, useState } from "react";
import { API_URL } from "../api";
import { formatDay, localDay } from "../deadlines";
import { afterSave, filterTasks, group, ownerSummary, statuses, views, type Row, type Status, type View } from "../actionDashboard";

const control = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 disabled:opacity-50";
const link = "cursor-pointer text-sm font-semibold text-indigo-700 hover:underline disabled:opacity-50";
const pageSize = 5;
const base = API_URL + "/api/meetings";

export default function ActionDashboard({onOpenMeeting,schedule}: {schedule?:Meeting[]; onOpenMeeting: (id: string) => void}) {
  const [target,setTarget]=useState<{id:string}|undefined>(()=>{
    const value=reminderLink(window.location.search);
    return value==="tasks"?{id:""}:value.startsWith("task-")?{id:value.slice(5)}:undefined;
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [today, setToday] = useState(localDay);
  const [view, setView] = useState<View>("All");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState("Loading tasks…");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const update = () => setToday(localDay());
    const timer = window.setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(base + "/action-dashboard", {
          credentials: "include", cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.tasks)) throw Error();
        if (controller.signal.aborted) return;
        setRows(data.tasks);
        setOwner(old => data.tasks.some((row: Row) => row.owner.trim() === old) ? old : "");
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load current tasks. Refresh tasks to try again.");
      } finally {
        if (!controller.signal.aborted) setBusy("");
      }
    }
    void load();
    return () => controller.abort();
  }, [reload]);

  async function change(row: Row, next: Status) {
    if (busy || error || row.status === next) return;
    setBusy("Saving status…");
    setNotice("");
    try {
      const response = await fetch(base + "/" + row.meetingId + "/actions/" + row.id + "/status", {
        method: "PATCH", credentials: "include", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({status: next, version: row.version}),
      });
      if (response.status === 409) {
        setError("Tasks changed elsewhere. Refresh tasks and review the latest status before retrying.");
        return;
      }
      const data = await response.json();
      if (!response.ok || data.version !== row.version + 1) throw Error();
      setRows(old => afterSave(old, row, next, data.version));
      setNotice("Status saved.");
    } catch {
      setError("Couldn’t confirm the update. Refresh tasks to check the saved status.");
    } finally { setBusy(""); }
  }

  function selectView(next: View) {
    setQuery(""); setStatus(""); setView(next); setPage(0);
  }
  const owners = [...new Set(rows.map(row => row.owner.trim()).filter(Boolean))].sort();
  const results = filterTasks(rows, today, view, query, owner, status);
  const last = Math.max(0, Math.ceil(results.length / pageSize) - 1);
  const current = Math.min(page, last);
  const start = current * pageSize;
  const totals = ownerSummary(rows, today, owner);

  return <>
    <NotificationCenter schedule={schedule} tasks={rows} onOpenMeeting={onOpenMeeting} onAssigned={id=>setTarget({id})}/>
    <AssignedTasks target={target} onChange={()=>setReload(n=>n+1)} ownerTasks={rows}/>
    <section aria-label="Action items across meetings" className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Action items</h2>
        <p className="break-words text-sm text-slate-600" role="status">
          {owner && <strong>{owner} · </strong>}Across all meetings{rows.length > 0 && ` · ${totals.Done} of ${totals.All} done`}
        </p>
      </div>
      <div className="flex gap-4">
        <button type="button" className={link} disabled={!!busy} onClick={()=>{
          setBusy("Loading tasks…"); setError(""); setNotice(""); setReload(v=>v+1);
        }}>Refresh tasks</button>
        <button type="button" className={link} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded ? "Hide tasks" : "Show tasks"}
        </button>
      </div>
    </header>
    <p role="status" className="text-sm text-emerald-800">{busy || notice}</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {expanded && (rows.length === 0
      ? !busy && !error && <p className="mt-4 text-sm text-slate-600">Open a meeting to add a task or track a suggestion from its minutes.</p>
      : <>
        <div className="my-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {views.map(name => <button key={name} type="button" aria-pressed={view===name}
            onClick={()=>selectView(name)} className={`rounded-xl border p-2 text-left text-xs font-medium sm:p-3 ${view===name
              ? "border-indigo-600 bg-indigo-600 text-white" : name==="Overdue"
              ? "border-rose-100 bg-rose-50 text-rose-800" : "border-slate-100 bg-slate-50 text-slate-700 hover:border-indigo-300"}`}>
            {name}<span className="block text-xl font-bold tabular-nums">{totals[name]}</span>
          </button>)}
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <input type="search" aria-label="Search tasks" placeholder="Search tasks, meetings or owners" className={control+" sm:col-span-2"}
            value={query} onChange={e=>{setQuery(e.target.value); setPage(0);}}/>
          <select aria-label="Filter by owner" className={control} value={owner} onChange={e=>{setOwner(e.target.value);setPage(0);}}>
            <option value="">All owners</option>{owners.map(name=><option key={name}>{name}</option>)}
          </select>
          <select aria-label="Filter by status" className={control} value={status} onChange={e=>{setStatus(e.target.value); setPage(0);}}>
            <option value="">All statuses</option>{statuses.map(name=><option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="my-3 flex flex-wrap justify-between gap-2 text-xs text-slate-600">
          <span>Only confirmed dates count. Next 7 days starts tomorrow.</span>
          <button type="button" className={link} onClick={()=>{setOwner(""); selectView("All");}}>Clear filters</button>
        </div>
        {!results.length && <p className="py-3 text-sm">No tasks match these filters.</p>}
        <ul>{results.slice(start, start+pageSize).map(row=>{
          const bucket = group(row,today);
          return <li key={row.meetingId+":"+row.id} className="grid gap-2 border-t border-slate-100 py-3 sm:grid-cols-[1fr_11rem_9rem] sm:items-center">
            <div className="min-w-0 break-words">
              <p className="font-semibold text-slate-900">{row.task}</p>
              <p className="text-sm text-slate-600">{row.owner.trim() || "Unassigned"} · <button type="button" className={link+" max-w-full text-left break-words"}
                disabled={!!busy} onClick={()=>onOpenMeeting(row.meetingId)}>{row.title} · {formatDay(row.date)}</button></p>
            </div>
            <div className={`text-sm break-words ${bucket==="Overdue" ? "text-rose-700" : "text-slate-700"}`}>
              <strong>{bucket==="No date" ? "No confirmed date" : bucket}</strong>
              <p>{row.due ? formatDay(row.due) : row.deadline}</p>
            </div>
            <select className={control} aria-label={"Status for "+row.task+" in "+row.title}
              value={row.status} disabled={!!busy || !!error} onChange={e=>void change(row,e.target.value as Status)}>
              {statuses.map(name=><option key={name}>{name}</option>)}
            </select>
          </li>;
        })}</ul>
        {results.length>0 && <footer className="flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
          <span>{start+1}–{Math.min(start+pageSize,results.length)} of {results.length} tasks</span>
          {last>0 && <div className="flex gap-3">
            <button type="button" className={link} disabled={!current} onClick={()=>setPage(current-1)}>Previous</button>
            <button type="button" className={link} disabled={current===last} onClick={()=>setPage(current+1)}>Next</button>
          </div>}
        </footer>}
      </>)}
    </section>
  </>;
}
