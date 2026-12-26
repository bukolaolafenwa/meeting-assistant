import {checkBudget} from "./budget";
import { Schema, model, connection } from "mongoose";
import { localDate } from "./reminders";

type GroqFeature = "Transcription" | "Transcript cleanup" | "Minutes" | "Recap" | "Meeting Q&A" | "Meeting analytics";
type Feature = GroqFeature | "Minutes speech" | "Recap speech" | "Task lookup" | "Saved search";
type Metrics = { tokens?: number; seconds?: number; characters?: number };
type Event = Metrics & {
  owner: string; at: Date; feature: Feature; provider: "Groq" | "ElevenLabs" | "Local";
  status: number;
};

// Only fixed labels, counters and account ownership. No prompts, responses or meeting IDs.
const schema = new Schema<Event>({
  owner: String, at: {type: Date, expires: 31 * 86400}, feature: String,
  provider: String, status: Number, tokens: Number, seconds: Number, characters: Number,
}, {bufferCommands:false, versionKey:false});
schema.index({owner:1, at:-1});
export const Usage = model<Event>("AiUsage", schema);

async function record(event: Omit<Event,"at">) {
  try {
    if (connection.readyState !== 1) return;
    await Usage.create({...event, at:new Date()});
  } catch {
    // Never trigger an SDK retry just because logging failed.
    console.warn("Could not save AI usage.");
  }
}

export function localUsage(owner:string, feature:"Task lookup"|"Saved search") {
  return record({owner,feature,provider:"Local",status:200});
}

export function metrics(feature:GroqFeature, data:any):Metrics {
  if (feature==="Transcription") {
    const seconds=data?.duration;
    return Number.isFinite(seconds) && seconds>=0 ? {seconds} : {};
  }
  const tokens=data?.usage?.total_tokens;
  return Number.isSafeInteger(tokens) && tokens>=0 ? {tokens} : {};
}

// Instrument fetch so each cleanup batch, minutes section and SDK retry counts.
export function groqFetch(owner:string, feature:GroqFeature):typeof fetch {
  return async (url,init) => {
    // The SDK probes FormData support with a local data: URL before uploads.
    const target=new URL(typeof url==="string" ? url : "url" in url ? url.url : url.href);
    if(target.origin!=="https://api.groq.com") return fetch(url,init);
    const blocked=await checkBudget(owner,"groq",1);
    if(blocked) return blocked;
    const base={owner,feature,provider:"Groq" as const};
    let response:Response;
    try { response=await fetch(url,init); }
    catch(error) { await record({...base,status:0}); throw error; }
    let values:Metrics={};
    if(response.ok) {
      try { values=metrics(feature,await response.clone().json()); }
      catch { /* Preserve the original response for the SDK. */ }
    }
    await record({...base,status:response.status,...values});
    return response;
  };
}

export async function speechFetch(owner:string, kind:"minutes"|"recap", characters:number,
  url:string, init:RequestInit) {
  const blocked=await checkBudget(owner,"speech",characters);
  if(blocked) return new Response(null,{status:403,headers:{"x-app-budget":"blocked"}});
  const feature=kind==="minutes" ? "Minutes speech" as const : "Recap speech" as const;
  const base={owner,feature,provider:"ElevenLabs" as const,characters};
  let response:Response;
  try { response=await fetch(url,init); }
  catch(error) { await record({...base,status:0}); throw error; }
  await record({...base,status:response.status});
  return response;
}

export function periodStart(days:number, now=new Date()) {
  const first=new Date(localDate("Africa/Lagos",now)+"T00:00:00+01:00");
  first.setUTCDate(first.getUTCDate()-days+1);
  return first;
}

export async function summary(owner:string,days:number) {
  const since=periodStart(days);
  const [result]=await Usage.aggregate([
    {$match:{owner,at:{$gte:since}}},
    {$sort:{at:-1,_id:-1}},
    {$facet:{
      recent:[{$limit:15},{$project:{_id:0,owner:0}}],
      groups:[{$group:{
        _id:{provider:"$provider",feature:"$feature"},count:{$sum:1},
        failed:{$sum:{$cond:[{$and:[{$gte:["$status",200]},{$lt:["$status",300]}]},0,1]}},
        tokens:{$sum:"$tokens"},seconds:{$sum:"$seconds"},characters:{$sum:"$characters"},
        measured:{$sum:{$cond:[{$or:[{$isNumber:"$tokens"},{$isNumber:"$seconds"},{$isNumber:"$characters"}]},1,0]}},
      }},{$sort:{"_id.provider":1,"_id.feature":1}}],
    }},
  ]);
  return result;
}
