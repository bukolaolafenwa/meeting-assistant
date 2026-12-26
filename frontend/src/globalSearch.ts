export const initialSearch={query:"",field:"all",from:"",to:"",page:1};
export type SearchState=typeof initialSearch;
export type Passage={seconds:number;revision:number;cleaned:boolean;excerpt?:string;words?:string[]};

export function highlights(text:string,words:string[]){
  const patterns=words.filter(Boolean).sort((a,b)=>b.length-a.length)
    .map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));
  if(!patterns.length) return [text];
  return text.split(new RegExp("("+patterns.join("|")+")","giu"));
}
