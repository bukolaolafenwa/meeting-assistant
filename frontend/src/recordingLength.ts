import {API_URL} from "./api"
import type {Row} from "./analytics"

export async function recordingLength(row:Row){
  const response=await fetch(API_URL+"/api/audio/"+row.id+"/file?revision="+row.revision,
    {credentials:"include",signal:AbortSignal.timeout(60000)})
  if(!response.ok) throw Error("Recording unavailable")
  const url=URL.createObjectURL(await response.blob())
  const audio=new Audio()
  try {
    return await new Promise<number>((resolve,reject)=>{
      const stop=setTimeout(()=>reject(Error("Metadata unavailable")),15000)
      const read=()=>{
        if(Number.isFinite(audio.duration)&&audio.duration>0){clearTimeout(stop);resolve(audio.duration)}
      }
      audio.onerror=()=>{clearTimeout(stop);reject(Error("Unsupported recording"))}
      audio.ondurationchange=read
      audio.onloadedmetadata=()=>{
        // WebM streams from MediaRecorder can lack an initial duration.
        if(!Number.isFinite(audio.duration)) audio.currentTime=1e7
        else read()
      }
      audio.preload="metadata"
      audio.src=url
    })
  } finally {
    audio.onerror=audio.onloadedmetadata=audio.ondurationchange=null
    audio.removeAttribute("src")
    audio.load()
    URL.revokeObjectURL(url)
  }
}
