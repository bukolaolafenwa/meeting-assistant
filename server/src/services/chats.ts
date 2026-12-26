import { randomUUID } from "node:crypto";
import { Schema, model } from "mongoose";
import type {Claim,Source} from "./meetingQA";

export type Answer={
  mode:string; sources:Source[]; claims:Claim[]; message:string; partial:boolean; excluded:boolean;
};
export type Turn={question:string;answer:Answer;at:Date};
type Chat={
  _id:string;owner:string;ids:string[];title:string;updated:Date;version:number;
  turns:Turn[];bytes:number;lock?:string;until?:Date;
};
const schema=new Schema<Chat>({
  _id:String,owner:String,ids:[String],title:String,updated:Date,version:Number,
  turns:[Schema.Types.Mixed],bytes:Number,lock:String,until:Date,
},{versionKey:false});
schema.index({owner:1,updated:-1});
export const Conversation=model<Chat>("MeetingChat",schema);
export const validChat=(id:unknown):id is string=>typeof id==="string" && /^[a-f0-9-]{36}$/.test(id);
export const available=()=>({$or:[{until:{$exists:false}},{until:{$lte:new Date()}}]});
export const maxTurns=20;

// Reserve an existing thread before incurring provider costs. A crashed process
// releases its lease automatically. Only the holder can commit its answer.
export async function acquire(owner:string,ids:string[],id:string,version:number){
  const lock=randomUUID();
  const chat=await Conversation.findOneAndUpdate(
    {_id:id,owner,ids,version,...available()},
    {$set:{lock,until:new Date(Date.now()+120000)}},
    {new:true,projection:{turns:{$slice:-3},bytes:1,version:1,lock:1}}
  ).lean<Pick<Chat,"turns"|"bytes"> | null>();
  if(!chat) return null;
  const filter={_id:id,owner,version,lock};
  return {
    history:chat.turns,bytes:chat.bytes,
    release:()=>Conversation.updateOne(filter,{$unset:{lock:1,until:1}}),
    append:async(turn:Turn,bytes:number)=>{
      const result=await Conversation.updateOne(filter,{
        $push:{turns:turn},$set:{updated:turn.at},$inc:{version:1,bytes},$unset:{lock:1,until:1}
      });
      return result.matchedCount===1;
    },
  };
}
export async function firstChat(owner:string,ids:string[],turn:Turn,bytes:number){
  const id=randomUUID();
  await Conversation.create({_id:id,owner,ids,title:turn.question.slice(0,100),updated:turn.at,
    version:1,turns:[turn],bytes});
  return id;
}

export function context(turns:Turn[]){
  return turns.slice(-3).map(({question,answer})=>({
    question:question.slice(0,300),
    summary:(answer.claims.length?answer.claims.slice(0,4).map(c=>c.answer).join(" · "):
      answer.sources[0]?.text??"").slice(0,400)
  }));
}

export function retrievalQuery(question:string,history:ReturnType<typeof context>){
  if(!history.length || !/\b(it|its|this|that|those|these|they|them|their|he|she|his|her|above|former|latter|more|again|else|ones?)\b|^(and |what about |how about |who was assigned|when is |when was |which of |who is responsible|who owns|what was decided|what is the deadline|explain\b|elaborate\b|summarize\b|continue\b)/i.test(question))
    return question;
  const previous=history.slice(-2).reverse().map(h=>h.question+" "+h.summary).join(" ");
  return question+" "+previous;
}
