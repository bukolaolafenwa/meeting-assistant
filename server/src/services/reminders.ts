import { randomUUID } from "node:crypto";

export const kinds = ["assigned", "overdue", "today", "tomorrow", "upcoming", "meeting"] as const;
type Kind = typeof kinds[number];
type Task = {
  assignmentId?:string; meetingTime?: string; meetingId: string; title: string; id: string; task: string; owner: string; due: string; status: string;
};
export type Reminder = Omit<Task, "status"> & {
  key: string; kind: Kind; firstSeen: string; read: boolean; dismissed: boolean;
};
export type State = {
  enabled: Record<Kind,boolean>;
  current: Reminder[];
  history: Reminder[];
};
export function emptyState(): State {
  return {enabled:{assigned:true,overdue:true, today:true, tomorrow:true, upcoming:true, meeting:true},current:[],history:[]};
}

export function localDate(zone: unknown, now = new Date()) {
  if (typeof zone !== "string" || !zone || zone.length > 100) return null;
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      year:"numeric",month:"2-digit",day:"2-digit",timeZone:zone,
    }).format(now);
  } catch { return null; }
}

export function stage(due: string, today: string): Kind | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return;
  const time = Date.parse(due);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== due) return;
  const days = (time - Date.parse(today)) / 86400000;
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 7) return "upcoming";
}

export type Command =
  | {action:"sync" | "readAll"}
  | {action:"read" | "dismiss"; key:string}
  | {action:"preference"; kind:Kind; enabled:boolean};

export function parseCommand(body: Record<string,unknown>): Command | null {
  const {action,key,kind,enabled} = body;
  if (action === "sync" || action === "readAll") return {action};
  if ((action === "read" || action === "dismiss") && typeof key === "string" && /^[a-f0-9-]{36}$/.test(key))
    return {action,key};
  if (action === "preference" && kinds.includes(kind as Kind) && typeof enabled === "boolean")
    return {action,kind:kind as Kind,enabled};
  return null;
}

const identity = (r: Pick<Reminder,"assignmentId"|"meetingId"|"id"|"due"|"kind">) =>
  JSON.stringify([r.meetingId,r.id,r.due,r.kind,r.assignmentId]);

export function reconcile(previous: State, tasks: Task[], today: string, command: Command): State {
  const enabled = {...emptyState().enabled,...previous.enabled};
  if (command.action === "preference") enabled[command.kind] = command.enabled;
  // Drop reminders, including dismissed history, when access or assignment ends.
  const activeLinks=new Set(tasks.map(t=>t.assignmentId).filter(Boolean));
  const visible=(r:Reminder)=>!r.assignmentId||activeLinks.has(r.assignmentId);
  const pending = new Map(previous.current.filter(visible).map(row=>[identity(row),row]));
  const current: Reminder[] = [];
  const history = previous.history.filter(visible);
  for (const task of tasks) {
    if (task.status === "Done") continue;
    const kind = task.meetingTime ? "meeting" : stage(task.due,today) ?? (task.assignmentId ? "assigned" : undefined);
    if (!kind) continue;
    const ref = identity({...task,kind});
    const prior = pending.get(ref);
    pending.delete(ref);
    // Keep existing read/dismiss state while a category is muted.
    if (!enabled[kind] && !prior) continue;
    const row: Reminder = {
      ...(task.assignmentId ? {assignmentId:task.assignmentId} : {}),
      ...(task.meetingTime ? {meetingTime:task.meetingTime} : {}),
      meetingId:task.meetingId, title:task.title, id:task.id, task:task.task,
      owner:task.owner, due:task.due, kind, key:prior?.key ?? randomUUID(),
      firstSeen:prior?.firstSeen ?? today, read:prior?.read ?? false, dismissed:prior?.dismissed ?? false,
    };
    if (prior && enabled[kind] && !row.dismissed) {
      if (command.action==="readAll" || (command.action==="read" && command.key===row.key)) row.read=true;
      if (command.action==="dismiss" && command.key===row.key) {
        row.read=true;
        row.dismissed=true;
        history.unshift({...row});
      }
    }
    current.push(row);
  }
  // A completed, removed, rescheduled or newly urgent task retires its old alert.
  for (const row of pending.values()) {
    if (!row.dismissed) history.unshift({...row,read:true});
  }
  current.sort((a,b)=>a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
  return {enabled,current,history:history.slice(0,100)};
}

export function inbox(state: State) {
  const active = state.current.filter(r=>state.enabled[r.kind] && !r.dismissed);
  return {active,history:state.history,enabled:state.enabled,unread:active.filter(r=>!r.read).length};
}
