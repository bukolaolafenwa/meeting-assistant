export type Provider = "Local" | "Groq" | "ElevenLabs";
export type Group = {
  _id:{provider:Provider;feature:string};
  count:number; failed:number; tokens:number; seconds:number; characters:number; measured:number;
};
export function totals(groups:Group[]) {
  const out={Groq:0,Local:0,ElevenLabs:0,failed:0,tokens:0,seconds:0,characters:0,missing:0};
  for(const row of groups){
    out[row._id.provider]+=row.count;
    if(row._id.provider==="Local") continue;
    out.failed+=row.failed;
    out.tokens+=row.tokens;
    out.seconds+=row.seconds;
    out.characters+=row.characters;
    out.missing+=row.count-row.measured;
  }
  return out;
}
export function units(row:{tokens?:number;seconds?:number;characters?:number}){
  if(row.tokens!=null) return row.tokens.toLocaleString("en-GB")+" tokens";
  if(row.seconds!=null) return row.seconds.toLocaleString("en-GB")+" s audio";
  if(row.characters!=null) return row.characters.toLocaleString("en-GB")+" characters";
  return "Unreported";
}
