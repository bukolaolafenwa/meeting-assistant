import {useState} from "react";
import type {Segment} from "./TranscriptTimeline";
import {suggestVoices} from "../voices";

export default function SpeakerTools({file,segments,disabled,update,setBusy,attendees}:{
  file:File; segments:Segment[]; disabled:boolean; update:(rows:Segment[])=>void;
  setBusy:(value:boolean)=>void; attendees:string;
}){
  const [count,setCount]=useState(2);
  const [working,setWorking]=useState(false);
  const [notice,setNotice]=useState("");
  const labels=[...new Set(segments.map(s=>s.speaker).filter(Boolean))];
  const choices=[...new Set([...labels,...attendees.split(/[,;\n]/).map(x=>x.trim()),...Array.from({length:count},(_,i)=>"Speaker "+(i+1))])];
  async function analyze(){
    if(disabled || working) return;
    setWorking(true);
    setBusy(true);
    setNotice("");
    try{
      const guesses=await suggestVoices(file,segments,count);
      const available=guesses.filter((g,i)=>g && !segments[i].speaker).length;
      if(!available) {setNotice("No unlabelled voiced passages found.");return;}
      if(window.confirm("Apply estimated groups to "+available+" unlabelled passages? Review by ear. Labels will autosave.")){
        update(segments.map((row,i)=>row.speaker || !guesses[i] ? row : {...row,speaker:guesses[i]}));
        setNotice("Check each label against the recording before renaming groups.");
      }
    }catch(e){setNotice(e instanceof Error ? e.message : "Could not analyse audio. Enter labels manually.");}
    finally{setWorking(false);setBusy(false);}
  }
  const button="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50";
  return <div className="my-3 rounded-xl bg-slate-50 p-3 text-sm">
    <strong>Speakers · {labels.length} labelled</strong>
    <p className="my-2">Type a name beside a passage or try local voice grouping. It estimates one voice per passage using pitch and tone. Overlapping or similar voices can be grouped incorrectly. Review before sharing.</p>
    <datalist id="speaker-list">{choices.filter(Boolean).map(name=><option key={name} value={name}/>)}</datalist>
    <div className="flex flex-wrap items-center gap-2">
      <label>Expected speakers <select className={button} value={count} onChange={e=>setCount(Number(e.target.value))}>
        {[2,3,4,5,6].map(n=><option key={n}>{n}</option>)}
      </select></label>
      <button type="button" disabled={disabled || working} className={button} onClick={analyze}>{working?"Analysing…":"Suggest speakers (experimental)"}</button>
      {labels.map(name=><button key={name} type="button" disabled={disabled} className={button} onClick={()=>{
        const next=window.prompt("Rename all passages for "+name+". Leave blank to clear the group.",name)?.trim();
        if(next===undefined || next===name) return;
        if(next.length>60){setNotice("Use up to 60 characters.");return;}
        if((!next || labels.includes(next)) && !window.confirm(next?"Merge these groups?":"Clear this label from every passage?")) return;
        update(segments.map(s=>s.speaker===name?{...s,speaker:next||undefined}:s));
      }}>Rename {name}</button>)}
    </div>
    {notice && <p role="status" className="mt-2 text-indigo-800">{notice}</p>}
  </div>;
}
