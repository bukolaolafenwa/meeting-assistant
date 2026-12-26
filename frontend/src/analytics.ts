export type Entry={kind:"Decision"|"Issue";key:string;text:string;version:number;resolved:boolean;manual:boolean}
export type Row={id:string;title:string;date:string;revision:number;recorded:boolean;seconds:number|null;
  tasks:{owner:string;task:string;status:string;due:string}[];entries:Entry[]}
export type Data={rows:Row[];today:string;signature:string;included:number;eligible:number;shortened:boolean;stale:number;
  report?:{savedAt?:string;unsaved?:boolean;omitted?:number;items:{kind:string;text:string;references:{id:string;quote:string}[]}[]}}
export type Interval="Day"|"Week"|"Month"
export const shift=(day:string,n:number)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10)
export function frequency(rows:Row[],from:string,to:string,interval:Interval){
  const counts=new Map<string,number>()
  const key=(date:string)=>interval==="Day"?date:interval==="Month"?date.slice(0,7):shift(date,-((new Date(date).getUTCDay()+6)%7))
  // Fill gaps without traversing every calendar day of a long custom period.
  for(let day=key(from);day<=key(to);){
    counts.set(day,0)
    if(counts.size>366) return []
    day=interval==="Month"?shift(day+"-01",32).slice(0,7):shift(day,interval==="Week"?7:1)
  }
  for(const row of rows) counts.set(key(row.date),(counts.get(key(row.date))??0)+1)
  return Array.from(counts,([label,count])=>({label,count}))
}
export const percent=(n:number,total:number)=>total?Math.round(100*n/total)+"%":"—"
export function duration(seconds:number|null){
  if(seconds===null) return "—"
  const s=Math.round(seconds)
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,"0")).join(":")
}
export function totals({rows,today}:Data){
  const owners=new Map<string,{name:string;total:number;done:number;overdue:number;progress:number}>()
  const entries=rows.flatMap(row=>row.entries.map(e=>({...e,row})))
  const tasks=rows.flatMap(row=>row.tasks.map(t=>({...t,row,late:t.status!=="Done"&&!!t.due&&t.due<today})))
  for(const t of tasks){
    const key=t.owner.trim().toLowerCase()
    const o=owners.get(key)??{name:t.owner,total:0,done:0,overdue:0,progress:0}
    o.total++
    if(t.status==="Done") o.done++
    if(t.status==="In progress") o.progress++
    if(t.late) o.overdue++
    owners.set(key,o)
  }
  const recordings=rows.filter(r=>r.recorded)
  const measured=recordings.filter(r=>r.seconds!==null)
  const seconds=measured.reduce((n,r)=>n+(r.seconds??0),0)
  const done=tasks.filter(t=>t.status==="Done").length
  const cards=[
    ["Meetings",rows.length],["Recorded time",duration(measured.length?seconds:null)],
    ["Average recording",duration(measured.length?seconds/measured.length:null)],["Decisions",entries.filter(e=>e.kind==="Decision").length],
    ["Tasks",tasks.length],["Completed",done],["Outstanding",tasks.length-done],["Overdue",tasks.filter(t=>t.late).length],
    ["Completion",percent(done,tasks.length)],["Unresolved issues",entries.filter(e=>e.kind==="Issue"&&!e.resolved).length]
  ] as const
  return {entries,tasks,recordings,measured,cards,owners:[...owners.values()].sort((a,b)=>b.overdue-a.overdue||a.name.localeCompare(b.name))}
}
export function csv(data:Data,from:string,to:string){
  const {entries,tasks,cards,owners}=totals(data)
  const records=[
    ["Type","Date / period","Meeting","Item","Owner","Status","Due date","Value","Evidence"],
    ...cards.map(([k,v])=>["Summary",from+" to "+to,"",k,"","","",v]),
    ...data.rows.map(r=>["Meeting",r.date,r.title,"Recording length (hh:mm:ss)","","","",r.recorded?duration(r.seconds):"No recording"]),
    ...owners.map(o=>["Owner","","","Completion",o.name,o.done+" of "+o.total,"",percent(o.done,o.total),o.overdue+" overdue"]),
    ...tasks.map(t=>["Task",t.row.date,t.row.title,t.task,t.owner,t.status,t.due,t.late?"Overdue":""]),
    ...entries.map(e=>[e.kind,e.row.date,e.row.title,e.text,"",e.kind==="Issue"?(e.resolved?"Resolved":"Unresolved"):"","","",e.manual?"Manual":"Minutes"]),
    ...(data.report?.items??[]).flatMap(i=>i.references.map(ref=>{
      const r=data.rows.find(m=>m.id===ref.id)
      return ["AI · "+i.kind,r?.date,r?.title,i.text,"","Review","","",ref.quote]
    }))
  ]
  return "\uFEFF"+records.map(row=>row.map(v=>{
    const s=String(v??"")
    return '"'+(/^\s*[=+@-]|^[\r\n\t]/.test(s)?"'":"")+s.replace(/"/g,'""')+'"'
  }).join(",")).join("\r\n")
}
