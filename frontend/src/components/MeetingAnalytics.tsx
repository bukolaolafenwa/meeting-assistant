import {useEffect,useRef,useState} from "react"
import {API_URL} from "../api"
import {lagosDay} from "../calendar"
import {csv,frequency,percent,shift,totals,type Data,type Interval,type Row} from "../analytics"
import {recordingLength} from "../recordingLength"
import "./analytics.css"

async function request(path:string,body:object){
  const response=await fetch(API_URL+"/api/analytics"+path,{method:"POST",credentials:"include",cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
  if(!response.ok){
    const info=await response.json().catch(()=>null)
    throw Error(info?.message|| (response.status===409?"The record changed. Refresh this report.":"Request failed. Check your connection and sign-in."))
  }
  if(!path) return await response.json() as Data
}

export default function MeetingAnalytics({onOpen}:{onOpen:(id:string)=>void}){
  const today=lagosDay(Date.now())
  const [period,setPeriod]=useState("30")
  const [from,setFrom]=useState(shift(today,-29))
  const [to,setTo]=useState(today)
  const [interval,setInterval]=useState<Interval>("Week")
  const [data,setData]=useState<Data>()
  const [busy,setBusy]=useState("")
  const [error,setError]=useState("")
  const [filter,setFilter]=useState("All")
  const [kind,setKind]=useState("Issue")
  const [meeting,setMeeting]=useState("")
  const [draft,setDraft]=useState("")
  const feedback=useRef<HTMLDivElement>(null)
  const stop=useRef(false)
  const running=useRef(false)
  useEffect(()=>{stop.current=false;return ()=>{stop.current=true}},[])
  async function run(label:string,work:()=>Promise<void>){
    if(running.current) return
    running.current=true
    setBusy(label);setError("")
    try {await work()}catch(e){setError(e instanceof Error?e.message:"Unable to load the report.");feedback.current?.scrollIntoView({block:"nearest"})}
    finally{running.current=false;setBusy("")}
  }
  async function load(start=from,end=to,generate=false){
    if(!start||!end||start>end) throw Error("Choose a valid start and end date.")
    const report=await request("",{from:start,to:end,generate,signature:data?.signature})
    if(!report?.rows.some(r=>r.id===meeting)) setMeeting("")
    setData(report)
  }
  function change(start:string,end:string){
    setFrom(start);setTo(end);setData(undefined);setError("");setMeeting("");setFilter("All")
  }
  function saveEntry(body:object,clear=false){
    void run("Saving register…",async()=>{
      await request("/entry",body)
      if(clear){setDraft("");setFilter("All")}
      await load()
    })
  }
  function download(report:Data){
    const a=document.createElement("a")
    a.href=URL.createObjectURL(new Blob([csv(report,from,to)],{type:"text/csv;charset=utf-8"}))
    a.download="meeting-report-"+from+"-"+to+".csv"
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  const stats=data&&totals(data)
  const missing=stats?.recordings.filter(r=>r.seconds===null)??[]
  function measure(){
    if(!confirm("Download "+missing.length+" current recordings in sequence to measure their length? Only the duration is saved. No AI is used.")) return
    stop.current=false
    void run("Measuring…",async()=>{
      let failed=0
      for(const [i,row] of missing.entries()){
        if(stop.current) break
        setBusy("Measuring "+(i+1)+" of "+missing.length+"…")
        try {
          const seconds=await recordingLength(row)
          await request("/duration",{id:row.id,revision:row.revision,seconds})
        } catch {failed++}
      }
      await load()
      if(failed) setError(failed+" recording(s) could not be measured. Check playback or try another browser.")
    })
  }
  const trend=data?frequency(data.rows,from,to,interval):[]
  const peak=Math.max(1,...trend.map(t=>t.count))
  const source=(row:Row)=><button type="button" className="source" onClick={()=>onOpen(row.id)}>{row.title} · {row.date}</button>
  const entries=stats?.entries.filter(e=>filter==="All"||filter===e.kind||
    (filter==="Unresolved"&&e.kind==="Issue"&&!e.resolved))??[]
  return <details className="ma mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    onToggle={e=>{if(e.currentTarget.open&&!data&&period!=="custom") void run("Loading…",()=>load())}}>
    <summary className="cursor-pointer font-bold text-indigo-800">Meeting analytics</summary>
    <fieldset disabled={!!busy} className="min-w-0">
      <div className="tools controls">
        <label>Meeting dates (WAT)
          <select value={period} onChange={e=>{
            const p=e.target.value;setPeriod(p)
            if(p!=="custom"){
              const end=lagosDay(Date.now()),start=shift(end,1-Number(p))
              change(start,end);setInterval(p==="7"?"Day":p==="365"?"Month":"Week")
              void run("Loading…",()=>load(start,end))
            }
          }}>
            {[7,30,90,365].map(n=><option key={n} value={n}>Last {n} days</option>)}
            <option value="custom">Custom dates</option>
          </select>
        </label>
        {period==="custom"&&<>
          <label>From<input type="date" value={from} onChange={e=>change(e.target.value,to)}/></label>
          <label>To<input type="date" value={to} onChange={e=>change(from,e.target.value)}/></label>
        </>}
        <button onClick={()=>run("Loading…",()=>load())}>{data?"Refresh report":"View report"}</button>
        {data&&<><button onClick={()=>download(data)}>Export CSV</button>
        <button onClick={()=>{document.body.classList.add("print-meetings");try{window.print()}finally{document.body.classList.remove("print-meetings")}}}>Print / Save PDF</button></>}
      </div>
    </fieldset>
    <div ref={feedback} role="status" className="controls">{busy} {busy.startsWith("Measuring")&&<button onClick={()=>{stop.current=true}}>Stop after this file</button>}</div>
    {error&&<p role="alert" className="text-red-700 controls">{error}</p>}
    {data&&stats&&<fieldset disabled={!!busy} className="min-w-0">
      <p className="mt-4"><b>{from} – {to}</b> · All meeting records in range, including scheduled meetings. Task status as of {data.today} WAT.</p>
      {!data.rows.length?<p>No meetings in this period. Try a wider date range.</p>:<>
        <div className="metrics">{stats.cards.map(([label,value])=><div key={label}>{label}<strong>{value}</strong></div>)}</div>
        <p>{stats.measured.length} of {stats.recordings.length} current recordings measured (hh:mm:ss). Missing lengths and previous versions are excluded.</p>
        {missing.length>0&&<button className="controls mt-2" onClick={measure}>Measure recordings ({missing.length})</button>}
        <div className="tools"><h3>Meeting frequency</h3>
          <select className="controls" aria-label="Chart interval" value={interval} onChange={e=>setInterval(e.target.value as Interval)}>
            <option>Day</option><option>Week</option><option>Month</option>
          </select>
        </div>
        <p>{interval==="Week"?"Week beginning Monday":interval} · Only dates inside the selected period count.</p>
        <div className="trends">
          {!trend.length&&<p>Choose a wider interval or a shorter date range.</p>}
          {trend.map(t=><div className="trend" key={t.label}><span>{t.label}</span><div><i style={{width:100*t.count/peak+"%"}}/></div><b>{t.count}</b></div>)}
        </div>
        <h3>Task completion by owner</h3>
        <p>Overdue includes unfinished tasks with a confirmed due date before today.</p>
        {!stats.owners.length&&<p>No tracked tasks.</p>}
        {stats.owners.map(o=><div className="ownerLine" key={o.name}>
          <b>{o.name}</b><span>{o.done} of {o.total} done · {o.progress} in progress · {o.total-o.progress-o.done} open · {o.overdue} overdue</span>
          <strong>{percent(o.done,o.total)}</strong><div><i style={{width:percent(o.done,o.total)}}/></div>
        </div>)}
        <h3>Outstanding tasks</h3>
        <div className="trends">{stats.tasks.filter(t=>t.status!=="Done").map((t,i)=><article key={i}>
          <b>{t.task}</b> · {t.owner} · {t.status} · {t.due||"No date"} {t.late&&<strong className="text-red-700">Overdue</strong>}<br/>{source(t.row)}
        </article>)}{stats.tasks.every(t=>t.status==="Done")&&<p>No outstanding tasks.</p>}</div>
        <h3>Decision register &amp; issues</h3>
        <p>Review entries from saved minutes. Resolving an issue leaves tasks unchanged. {data.stale>0&&data.stale+(data.stale===1?" set of outdated minutes excluded.":" sets of outdated minutes excluded.")}</p>
        <div className="tools controls">
          <select aria-label="Register filter" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option>All</option><option>Decision</option><option>Issue</option><option>Unresolved</option>
          </select>
          <span>Showing {entries.length} of {stats.entries.length} · Exports include all entries</span>
        </div>
        <div className="trends">{stats.entries.map(e=><article key={e.key} className={entries.includes(e)?"":"printOnly"}>
          <b>{e.kind}{e.kind==="Issue"&&(e.resolved?" · Resolved":" · Unresolved")}</b> · {e.manual?"Manual":"Minutes"}
          <p>{e.text}</p>{source(e.row)}
          <div className="controls flex flex-wrap gap-2">
            {e.kind==="Issue"&&<button onClick={()=>saveEntry({id:e.row.id,key:e.key,version:e.version,resolved:!e.resolved})}>{e.resolved?"Reopen":"Mark resolved"}</button>}
            {e.manual&&<button onClick={()=>{if(confirm("Remove this manual entry?"))saveEntry({id:e.row.id,key:e.key,version:e.version,remove:true})}}>Remove</button>}
          </div>
        </article>)}</div>
        {!entries.length&&<p className="controls">No matching entries.</p>}
        <form className="controls" onSubmit={e=>{e.preventDefault();saveEntry({id:meeting,kind,text:draft},true)}}>
          <div className="tools">
            <select aria-label="Entry type" value={kind} onChange={e=>setKind(e.target.value)}><option>Issue</option><option>Decision</option></select>
            <select required aria-label="Source meeting" value={meeting} onChange={e=>setMeeting(e.target.value)}>
              <option value="">Choose a meeting…</option>{data.rows.map(m=><option key={m.id} value={m.id}>{m.title} · {m.date}</option>)}
            </select>
            <input required maxLength={700} aria-label="Register text" placeholder="Enter a decision or issue" value={draft} onChange={e=>setDraft(e.target.value)}/>
            <button disabled={!draft.trim()||!meeting}>Add to register</button>
          </div>
        </form>
        <h3>AI insights</h3>
        <p>Coverage · {data.included} of {data.eligible} meetings with saved content, newest first. {data.shortened&&"Some excerpts are shortened."}</p>
        {data.report?<>
          {data.report.savedAt?<p>Saved {new Date(data.report.savedAt).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})} WAT</p>:
            <p role="alert" className="text-red-700">Saving could not be confirmed. Export these results before refreshing. Running analysis again may use more credits.</p>}
          {!!data.report.omitted&&<p>Findings omitted due to invalid citations or format · {data.report.omitted}</p>}
          <p>Check suggestions against the quoted sources.</p>
          {!data.report.items.length&&<p>No supported findings in the excerpts.</p>}
          {data.report.items.map((item,i)=><article key={i}><b>{item.kind}</b><p>{item.text}</p>
            {item.references.map(ref=><blockquote key={ref.id}>“{ref.quote}”<br/>{source(data.rows.find(r=>r.id===ref.id)!)}</blockquote>)}
          </article>)}</>:<div className="controls">
            <p>On request, Groq receives titles, dates and excerpts from tasks, the register and current minutes or transcripts. Uses your budget. Results are saved for this period and content.</p>
            <button className="generate" disabled={!data.included} onClick={()=>run("Analysing…",()=>load(from,to,true))}>{busy==="Analysing…"?"Analysing…":"Analyse unresolved issues & topics"}</button>
          </div>}
      </>}
    </fieldset>}
  </details>
}
