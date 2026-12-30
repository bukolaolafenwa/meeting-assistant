import {useEffect,useRef} from "react"

export async function picture(file:File){
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5242880)
    throw Error("Choose a JPEG, PNG or WebP image up to 5 MB.")
  const image=await createImageBitmap(file)
  try{
    const canvas=document.createElement("canvas")
    canvas.width=canvas.height=96
    const ctx=canvas.getContext("2d")!
    const side=Math.min(image.width,image.height)
    ctx.fillStyle="white";ctx.fillRect(0,0,96,96)
    ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,96,96)
    const pixels=ctx.getImageData(0,0,96,96).data
    let raw=""
    for(let i=0;i<pixels.length;i+=4)raw+=String.fromCharCode(pixels[i],pixels[i+1],pixels[i+2])
    return btoa(raw)
  }finally{image.close()}
}

export function ProfilePicture({name,value,size=40}:{name:string;value?:string;size?:number}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    if(!value||!ref.current)return
    const ctx=ref.current.getContext("2d")!
    const raw=atob(value),data=ctx.createImageData(96,96)
    for(let i=0,j=0;i<raw.length;i+=3,j+=4){
      data.data[j]=raw.charCodeAt(i);data.data[j+1]=raw.charCodeAt(i+1)
      data.data[j+2]=raw.charCodeAt(i+2);data.data[j+3]=255
    }
    ctx.putImageData(data,0,0)
  },[value])
  const style={width:size,height:size}
  return value?<canvas aria-label="Profile picture" className="shrink-0 rounded-full" style={style} width={96} height={96} ref={ref}/>:
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-indigo-100 font-bold text-indigo-800" style={style}>
      {name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase()||"?"}</span>
}
