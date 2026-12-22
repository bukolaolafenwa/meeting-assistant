// Exploratory clustering of voiced frames. Labels are relative to this recording only.
type Passage = {start:number;end:number};
function profile(samples:Float32Array, row:Passage) {
  const first=Math.max(0,Math.floor(row.start*8000));
  const last=Math.min(samples.length,Math.floor(row.end*8000))-400;
  if(last-first<1200) return null;
  const pitches:number[]=[];
  const shape=[0,0,0,0];
  const step=Math.max(320,Math.floor((last-first)/48));
  for(let i=first;i<last;i+=step){
    let power=0;
    for(let n=0;n<280;n++) power+=samples[i+n]**2;
    if(power<0.001) continue;
    const corr=(lag:number)=>{
      let other=0,cross=0;
      for(let n=0;n<280;n++){
        const x=samples[i+n+lag];
        cross+=samples[i+n]*x;
        other+=x*x;
      }
      return cross/Math.sqrt(power*other+1e-15);
    };
    let best=0.55, period=0;
    for(let lag=23;lag<=110;lag++){
      const score=corr(lag)*(1-lag*0.001);
      if(score>best){best=score;period=lag;}
    }
    if(!period) continue;
    pitches.push(Math.log(8000/period));
    for(let k=0;k<4;k++) shape[k]+=corr(k+1);
  }
  if(pitches.length<4) return null;
  pitches.sort((a,b)=>a-b);
  return [pitches[Math.floor(pitches.length/2)]*3,...shape.map(x=>x/pitches.length)];
}
export function groupVoices(samples:Float32Array, rows:Passage[], count:number) {
  const features=rows.map(row=>profile(samples,row));
  const points=features.filter(x=>x!==null);
  if(count<2 || count>6 || !Number.isInteger(count) || points.length<count*2)
    throw Error("Too few clear passages. Label the speakers manually or select fewer speakers.");
  const distance=(a:number[],b:number[])=>a.reduce((sum,x,j)=>sum+(x-b[j])**2,0);
  const centers=[points[0]];
  while(centers.length<count){
    const scores=points.map(x=>Math.min(...centers.map(c=>distance(x,c))));
    const max=Math.max(...scores);
    if(max<0.04) throw Error("Voices sound too similar. Try manual labels.");
    centers.push(points[scores.indexOf(max)]);
  }
  function nearest(x:number[]){
    const scores=centers.map(c=>distance(x,c));
    return scores.indexOf(Math.min(...scores));
  }
  for(let pass=0;pass<10;pass++){
    const groups=points.map(nearest);
    centers.forEach((center,k)=>{
      const members=points.filter((_,i)=>groups[i]===k);
      if(members.length) centers[k]=center.map((_,j)=>members.reduce((s,x)=>s+x[j],0)/members.length);
    });
  }
  return features.map(x=>x ? "Speaker "+(nearest(x)+1) : undefined);
}
export async function suggestVoices(file:File, rows:Passage[], count:number){
  if(Math.max(...rows.map(row=>row.end))>1800 || file.size>25*1024*1024)
    throw Error("For recordings over 30 minutes or 25 MB, label speakers manually.");
  const ctx=new OfflineAudioContext(1,1,8000);
  const audio=await ctx.decodeAudioData(await file.arrayBuffer());
  return groupVoices(audio.getChannelData(0),rows,count);
}
