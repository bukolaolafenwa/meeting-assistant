import { checkDeadline, formatDay, localDay } from "../deadlines";
import { renamedGroups, updateOwners } from "../ownerChanges";
import type { Segment } from "./TranscriptTimeline";
import { useEffect, useRef, useState } from "react";
import { API_URL } from "../api";
import { useAutosave } from "../hooks/useAutosave";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import { suggestions, type Task } from "../actionSuggestions";

type DatedTask = Task & { manualCreatedOn?: string };
type Person={id:string;name:string;email:string;via:string};
type Item = DatedTask & { assignee?:string; linked?:boolean; id:string; status:string; due:string };
const input = "w-full rounded-lg border border-slate-300 bg-white p-2 text-sm";
const button = "rounded-lg border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700 disabled:opacity-50";
const normalize = (s:string) => s.trim().toLowerCase();
function DeadlineHint({row, meetingDate, confirm}:{
  row: DatedTask & {due?: string};
  meetingDate: string;
  confirm?: (date: string) => void;
}) {
  const {suggestion, warning} = checkDeadline(row.deadline, meetingDate, row.due, row.manualCreatedOn);
  if (!suggestion && !warning) return null;
  return <div className={`sm:col-span-2 flex flex-wrap items-center gap-2 rounded-lg p-3 text-sm ${
    warning ? "bg-amber-50 text-amber-900" : "bg-indigo-50 text-indigo-900"
  }`}>
    <span role="status">{warning} {suggestion && <>Suggested date <strong>{formatDay(suggestion)}</strong></>}</span>
    {suggestion && confirm && <button type="button" className={button + " bg-white"}
      onClick={()=>confirm(suggestion)}>
      {row.due ? "Replace confirmed date" : "Use suggested date"}
    </button>}
  </div>;
}

export default function ActionTracker({workspace,shared=false,meetingDate,meetingId,minutes,attendees,passages}:{
  workspace?:string; shared?:boolean; meetingDate:string; passages:Segment[];
  meetingId:string; minutes:string; attendees:string;
}) {
  const url = API_URL + (shared?"/api/sharing/":"/api/meetings/") + meetingId + "/actions" + (workspace?"?workspace="+encodeURIComponent(workspace):"");
  const [items,setItems] = useState<Item[]>([]);
  const [people,setPeople]=useState<Person[]>([]);
  const [refresh,setRefresh]=useState(0);
  const [accountNote,setAccountNote]=useState("");
  const [peopleError,setPeopleError]=useState("");
  const [assigning,setAssigning]=useState(false);
  const directory=API_URL+"/api/assignments/"+meetingId;
  useEffect(()=>{
    if(shared)return;
    const controller=new AbortController();
    setPeopleError("");
    fetch(directory,{credentials:"include",cache:"no-store",signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!controller.signal.aborted)setPeople(data.people);
    }).catch(()=>{if(!controller.signal.aborted)setPeopleError("Could not load eligible accounts. Refresh people to try again.")});
    return ()=>controller.abort();
  },[directory,refresh,shared]);
  const previous = useRef(passages);
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const speakers = [...new Set(passages.map(row=>row.speaker?.trim() || "").filter(Boolean))];
  const owners = [...new Set(items.filter(r=>!r.assignee&&!r.linked).map(row=>row.owner.trim()).filter(Boolean))];
  const choices = [...new Set([...speakers,...(attendees || "").split(/[,;\n]/).map(s=>s.trim()).filter(Boolean)])];
  const [saved,setSaved] = useState("[]");
  const [ready,setReady] = useState(false);
  const [error,setError] = useState("");
  const [filter,setFilter] = useState("All");
  const [saving,setSaving] = useState(false);
  const version = useRef(0);
  const lock = useRef(false);
  const snapshot = JSON.stringify(items);
  const dirty = snapshot !== saved;
  const valid = items.every(row => row.task.trim());
  const date = localDay();
  const late = (row:Item) => row.status !== "Done" && !!row.due && row.due < date;
  useUnsavedChanges(dirty || saving);
  useEffect(()=>{
    const controller = new AbortController();
    void (async()=>{
      try {
        const response = await fetch(url,{credentials:"include",signal:controller.signal,cache:"no-store"});
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.items) || !Number.isSafeInteger(data.version)) throw Error();
        if (controller.signal.aborted) return;
        version.current=data.version;
        setItems(data.items);
        setSaved(JSON.stringify(data.items));
        setReady(true);
      } catch {
        if (!controller.signal.aborted) setError("Could not load tasks. Reload before editing.");
      }
    })();
    return ()=>controller.abort();
  },[url]);
  async function assign(item:Item,assignee:string){
    if(shared||dirty||lock.current||!ready||assignee===(item.assignee??""))return;
    const person=people.find(p=>p.id===assignee);
    if(!confirm(person?"Assign “"+item.task+"” to "+person.name+" ("+person.email+")? This replaces the owner label and allows status updates.":"Unassign this account and clear the owner label?"))return;
    lock.current=true;setAssigning(true);setSaving(true);setAccountNote("");
    try{
      const response=await fetch(directory+"/"+encodeURIComponent(item.id),{method:"PATCH",credentials:"include",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"assign",assignee,version:version.current})});
      const result=await response.json();
      if(!response.ok||result.version!==version.current+1)throw Error(result.message||"Could not confirm assignment.");
      version.current=result.version;
      const next=items.map(r=>r.id===item.id?result.item:r);
      setItems(next);setSaved(JSON.stringify(next));
      setAccountNote(person?"Assigned to "+person.name+".":"Account unassigned.");
    }catch(e){setAccountNote(e instanceof Error?e.message:"Refresh the meeting to check the assignment.")}
    finally{lock.current=false;setSaving(false);setAssigning(false)}
  }
  async function save(){
    if (lock.current || !dirty || !valid || !ready) return;
    lock.current=true;
    setError("");
    setSaving(true);
    try {
      const response = await fetch(url,{method:"PUT",credentials:"include",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({items,version:version.current})});
      const data=await response.json();
      if (!response.ok || data.version !== version.current+1) throw Error(data.message || "Task save failed.");
      version.current=data.version;
      setSaved(snapshot);
      setError("");
    } catch(e) { setError(e instanceof Error ? e.message : "Could not save tasks."); }
    finally { lock.current=false; setSaving(false); }
  }
  useAutosave(snapshot,dirty,ready && valid && !saving && !error,save);
  useEffect(()=>{
    if (!ready || previous.current === passages) return;
    const changes = renamedGroups(previous.current, passages);
    previous.current = passages;
    const agreed = new Map<string,string>();
    for (const [oldName,newName] of changes) {
      const count = items.filter(row=>!row.assignee&&!row.linked&&row.owner.trim()===oldName).length;
      if (count && window.confirm(
        `Speaker saved as “${newName}”. Also change the owner of all ${count} tracked tasks assigned to “${oldName}”, including hidden or completed tasks? Cancel keeps the existing owners.`
      )) agreed.set(oldName,newName);
    }
    if (agreed.size) setItems(current=>updateOwners(current,agreed));
  },[ready,passages,items]);

  function reassign(){
    if (!owners.includes(from) || !speakers.includes(to) || from===to) return;
    const count = items.filter(row=>!row.assignee&&!row.linked&&row.owner.trim()===from).length;
    if (!window.confirm(`Change all ${count} tracked tasks from “${from}” to “${to}”? This includes hidden and completed tasks.`)) return;
    setItems(updateOwners(items,new Map([[from,to]])));
    setFrom("");
    setTo("");
    setFilter("All");
  }

  function add(task:DatedTask){
    if(items.length>=150) return;
    setFilter("All");
    setItems([...items,{...task,id:crypto.randomUUID(),due:"",status:"Open"}]);
  }
  function change(id:string,patch:Partial<Item>){
    setItems(items.map(item=>item.id===id ? {...item,...patch} : item));
  }
  const badge = saving
    ? ["bg-blue-50 text-blue-800", "Saving tasks…"]
    : error
    ? ["bg-red-50 text-red-800", "Save failed"]
    : !valid
    ? ["bg-amber-50 text-amber-900", "Enter a task name or remove the empty task."]
    : dirty
    ? ["bg-amber-50 text-amber-900", "Unsaved changes"]
    : ["bg-emerald-50 text-emerald-800", "✓ All changes saved"];
  const proposed=suggestions(minutes).filter(task=>!items.some(row=>normalize(row.task)===normalize(task.task)));
  return <section className="mt-8 border-t border-slate-200 pt-6">
    <h2 className="text-xl font-semibold">Action items</h2>
    <p className="my-2 text-sm text-slate-600">{shared?"Only the meeting owner can link registered accounts.":"Typing a name adds a label only. After tasks save, choose a registered account to assign a task. Recipients can enable email reminders in Preferences."}</p>
    {error && <p role="alert" className="my-2 text-red-700">{error}</p>}
    {!shared&&<div className="my-3 rounded-lg bg-indigo-50 p-3 text-sm">
      <p>Choose yourself or a person with meeting or workspace access. Confirm their account first. Losing all meeting access pauses the assignment. Restoring access makes it visible again.</p>
      <button type="button" className={button+" mt-2 bg-white"} onClick={()=>setRefresh(n=>n+1)}>Refresh people</button>
      {peopleError&&<p role="alert" className="text-red-700">{peopleError}</p>}
      <p role="status">{accountNote}</p>
    </div>}
    <fieldset disabled={assigning} className="min-w-0">
    {!ready ? (!error && "Loading tasks…") : <>
      <p className="text-sm text-slate-600">
        New manual tasks use the day you add them. Tasks from minutes and older tasks use the meeting date.
        “Next Monday” means the first Monday after the meeting. Use DD/MM/YYYY for slash dates.
        Only confirmed dates count towards overdue tasks.
      </p>
      {proposed.length>0 && <div className="my-4 rounded-xl bg-indigo-50 p-4">
        <h3 className="font-semibold">Suggestions from saved minutes</h3>
        <p className="text-sm">Check the owner and deadline before tracking each task.</p>
        {proposed.map((row,i)=><div className="mt-3 flex flex-wrap items-center justify-between gap-2" key={i}>
          <div className="min-w-0"><p className="min-w-0 break-words text-sm">{row.task} · {row.owner || "Unassigned"} · {row.deadline || "No deadline"}</p>
          <DeadlineHint row={row} meetingDate={meetingDate}/></div>
          <button type="button" className={button} disabled={items.length>=150} onClick={()=>add(row)}>Track task</button>
        </div>)}
      </div>}
      <div className="my-4 flex flex-wrap items-center gap-3">
        <strong>{items.filter(row=>row.status==="Done").length} of {items.length} done · {items.filter(late).length} overdue</strong>
        <select className={button} aria-label="Filter action items" value={filter} onChange={e=>setFilter(e.target.value)}>
          {["All","Open","In progress","Done","Overdue"].map(v=><option key={v}>{v}</option>)}
        </select>
        <button type="button" disabled={items.length>=150} className={button} onClick={()=>add({task:"",owner:"",deadline:"",manualCreatedOn:localDay()})}>+ Add task</button>
        <button type="button" className={button} disabled={!dirty || !valid || saving} onClick={save}>
          {error && dirty ? "Retry save" : "Save tasks"}
        </button>
        <span role="status" aria-atomic="true"
          className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold ${badge[0]}`}>
          {saving && <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"/>}
          {badge[1]}
        </span>
      </div>
      <p className="text-sm text-slate-600">
        {!items.length && !dirty && "No tracked items yet. "}
        {error && dirty ? "Check the error above before retrying." : "Tasks save automatically after a short pause."}
      </p>
      <datalist id="action-owners">{choices.map(name=><option key={name} value={name}/>)}</datalist>
      {!!speakers.length && !!owners.length && (
        <details className="mt-4 rounded-xl border border-slate-200 p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-indigo-700">Update task owners</summary>
          <p className="my-2">Choose a saved speaker for all tasks belonging to one owner. To change just one task, edit its Owner field below.</p>
          <div className="flex flex-wrap items-center gap-2">
            <select className={button} aria-label="Current task owner" value={owners.includes(from)?from:""}
              onChange={e=>setFrom(e.target.value)}>
              <option value="">Current owner</option>
              {owners.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
            <select className={button} aria-label="New speaker owner" value={speakers.includes(to)?to:""}
              onChange={e=>setTo(e.target.value)}>
              <option value="">New owner</option>
              {speakers.map(name=><option key={name} value={name}>{name}</option>)}
            </select>
            <button type="button" className={button} onClick={reassign}
              disabled={saving || !valid || !owners.includes(from) || !speakers.includes(to) || from===to}>
              Update matching tasks
            </button>
          </div>
        </details>
      )}
      {items.filter(row=>filter==="All" || row.status===filter || (filter==="Overdue" && late(row)) || !row.task.trim()).map(row=>
        <div key={row.id} className="mt-3 grid gap-3 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2">
          <label className="sm:col-span-2">Task<input className={input} value={row.task} maxLength={500} onChange={e=>change(row.id,{task:e.target.value})}/></label>
          {!shared&&<label className="sm:col-span-2 min-w-0">Registered account
            <select className={input+" min-w-0 max-w-full"} disabled={dirty||saving||!ready}
              value={row.assignee??""} onChange={e=>void assign(row,e.target.value)}>
              <option value="">{row.assignee?"Unassign account":"Name only · No account linked"}</option>
              {row.assignee&&!people.some(p=>p.id===row.assignee)&&<option value={row.assignee}>{row.owner} · Access unavailable or refreshing</option>}
              {people.map(p=><option key={p.id} value={p.id}>{p.name} · {p.email} · {p.via}</option>)}
            </select>
            {dirty&&<span className="text-slate-600">Available once all tasks are saved.</span>}
          </label>}
          <label>Owner{(row.assignee||row.linked)&&" · Linked"}<input readOnly={!!row.assignee||!!row.linked} className={input} list="action-owners" value={row.owner} maxLength={100} onChange={e=>change(row.id,{owner:e.target.value})}/></label>
          <label>Deadline as stated<input className={input} placeholder="Tomorrow, next Monday, in two weeks…" value={row.deadline} maxLength={100} onChange={e=>change(row.id,{deadline:e.target.value})}/>
            <span className="mt-1 block text-xs text-slate-600">
              Relative to {row.manualCreatedOn ? "task creation" : "meeting date"} · {formatDay(row.manualCreatedOn ?? meetingDate) || "unavailable"}
            </span>
          </label>
          <label>Confirmed due date {late(row)&&<strong className="text-red-700">Overdue</strong>}<input className={input} type="date" value={row.due} onChange={e=>change(row.id,{due:e.target.value})}/></label>
          <label>Status<select className={input} value={row.status} onChange={e=>change(row.id,{status:e.target.value})}>
            {["Open","In progress","Done"].map(v=><option key={v}>{v}</option>)}
          </select></label>
          <DeadlineHint row={row} meetingDate={meetingDate} confirm={due=>change(row.id,{due})}/>
          <button type="button" className="justify-self-start text-red-700" onClick={()=>{
            if (!row.task || window.confirm("Remove this tracked task?")) setItems(items.filter(x=>x.id!==row.id));
          }}>Remove task</button>
        </div>)}
    </>}
    </fieldset>
  </section>;
}
