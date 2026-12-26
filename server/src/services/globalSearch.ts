const fields=["all","title","attendees","agenda","transcript","minutes","recap","tasks","owners","speakers"];
function day(value:string){
  if(!value) return true;
  const d=new Date(value+"T00:00:00Z");
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+d) && d.toISOString().startsWith(value);
}
export function parseSearch(input:unknown){
  if(!input || typeof input!=="object") return null;
  const {query,field="all",from="",to="",page=1}=input as Record<string,unknown>;
  if(typeof query!=="string" || query.length>200 || typeof field!=="string" || !fields.includes(field) ||
    typeof from!=="string" || typeof to!=="string" || !day(from) || !day(to) || (from && to && from>to) ||
    typeof page!=="number" || !Number.isInteger(page) || page<1 || page>1000) return null;
  const text=query.trim().replace(/\s+/g," ");
  const quoted=text.length>=2 && text.startsWith('"') && text.endsWith('"');
  const phrase=(quoted?text.slice(1,-1):text).trim();
  const words=[...new Set(quoted?[phrase]:phrase.split(" "))];
  if(!phrase || words.length>20) return null;
  return {phrase,words,field,from,to,page};
}
type Options=NonNullable<ReturnType<typeof parseSearch>>;
type Doc={
  _id:unknown;title:string;date:string;agenda?:string;attendees?:string;transcript?:string;
  minutes?:string;minutesSourceTranscript?:string;recapText?:string;recapSourceMinutes?:string;
  transcriptRevision?:number;recordingRevision?:number;minutesRevision?:number;recapRevision?:number;
  segments?:{text?:string|null;cleaned?:string|null;speaker?:string|null;start?:number|null}[];
  actions?:{task?:string|null;owner?:string|null;due?:string|null;deadline?:string|null;status?:string|null}[];
};
type Hit={id:string;title:string;date:string;label:string;excerpt:string;review:boolean;
  jump?:{seconds:number;revision:number;cleaned:boolean}};
function literal(s:string){return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"iu");}
const size=10;

// Keep only the requested prefix of each rank. Incoming meetings are newest first.
export function collector(options:Options){
  const exact=literal(options.phrase), terms=options.words.map(literal);
  const ranks:Hit[][]=Array.from({length:6},()=>[]);
  let count=0;
  function visit(m:Doc){
    const revision=m.recordingRevision??0;
    const current=(m.transcriptRevision??0)===revision;
    const minutesOK=current && (m.minutesRevision??0)===revision && (m.minutesSourceTranscript??"")===(m.transcript??"");
    const recapOK=minutesOK && (m.recapRevision??0)===revision && (m.recapSourceMinutes??"")===(m.minutes??"");
    function add(field:string,label:string,value?:string|null,review=false,start?:number|null,cleaned=false,context=""){
      if(!value || (options.field!=="all" && options.field!==field)) return;
      const text=value.replace(/\s+/g," ").trim();
      const match=exact.exec(text);
      let at=match?.index??-1;
      if(!match){
        const indexes=terms.map(term=>text.search(term));
        if(indexes.includes(-1)) return;
        at=Math.min(...indexes);
      }
      const timed=!review && typeof start==="number" && Number.isFinite(start) && start>=0;
      const rank=(match?0:3)+(field==="title"?0:timed?1:2);
      count++;
      if(ranks[rank].length>=options.page*size) return;
      const left=Math.max(0,at-80),right=at+Math.max(155,options.phrase.length+50);
      const excerpt=(left?"…":"")+text.slice(left,right)+(right<text.length?"…":"")+
        (context?" · "+context.slice(0,160):"");
      ranks[rank].push({id:String(m._id),title:m.title,date:m.date,label,excerpt,review,
        ...(timed?{jump:{seconds:start,revision,cleaned}}:{})});
    }
    add("title","Title",m.title);
    if(options.field==="all") add("date","Meeting date",m.date);
    add("attendees","Attendees",m.attendees);
    add("agenda","Agenda",m.agenda);
    add("minutes","Minutes",m.minutes,!minutesOK);
    add("recap","Recap",m.recapText,!recapOK);
    for(const a of m.actions??[]){
      const details=[a.owner,a.status,a.due||a.deadline].filter(Boolean).join(" · ");
      if(options.field==="owners") add("owners","Task owner",a.owner,false,null,false,a.task??"");
      else add("tasks","Action item",[a.task,details].filter(Boolean).join(" · "));
    }
    if(["all","transcript","speakers"].includes(options.field)){
      const before=count;
      for(const s of m.segments??[]){
        const label=s.speaker?" · "+s.speaker.slice(0,80):"";
        if(options.field==="speakers") add("speakers","Speaker",s.speaker,!current,s.start,false,s.text??"");
        else {
          const prefix=options.field==="all" && s.speaker?s.speaker+" · ":"";
          if(s.text) add("transcript","Original passage"+label,prefix+s.text,!current,s.start);
          if(s.cleaned && s.cleaned!==s.text) add("transcript","Cleaned passage"+label,prefix+s.cleaned,!current,s.start,true);
        }
      }
      // Include manual edits and matches spanning multiple passages.
      if(count===before || m.transcript?.trim()!==m.segments?.map(s=>s.text).join(" ").trim())
        add("transcript","Saved transcript",m.transcript,!current);
    }
  }
  return {visit,finish:()=>({count,words:options.words,pageSize:size,
    hits:ranks.flat().slice((options.page-1)*size,options.page*size)})};
}
