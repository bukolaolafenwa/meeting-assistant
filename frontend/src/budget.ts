export const fields = {
  groqDay:"Daily Groq requests",groqMonth:"Monthly Groq requests",
  speechDay:"Daily ElevenLabs characters",speechMonth:"Monthly ElevenLabs characters",
};
export const keys=Object.keys(fields) as (keyof typeof fields)[];
export type Values<T>=Record<keyof typeof fields,T>;

export function threshold(used:number,limit:number|null) {
  if(limit===null) return 0;
  if(used>=limit) return 100;
  if(used*10>=limit*8) return 80;
  return used*2>=limit ? 50 : 0;
}

export function parseLimits(draft:Values<string>){
  const result={} as Values<number|null>;
  for(const key of keys){
    const s=draft[key].trim();
    if(s && (!/^\d+$/.test(s) || Number(s)>100000000)) return null;
    result[key]=s ? Number(s) : null;
  }
  return result;
}
