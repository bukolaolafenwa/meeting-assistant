import {domainHint} from "../emailAddress"
import {useEffect,useId,useState,type ComponentProps,type FocusEvent,type FormEvent} from "react"
import {Circle,CheckCircle2,AlertCircle} from "lucide-react"
import {validate,remaining,strength,type Values} from "../validation"

type State=Record<string,string|undefined>
function progress(values:Values){
  return {level:strength(values.password??""),lengthOK:(values.password??"").length>=15&&(values.password??"").length<=128,
    matches:!!values.password&&values.password===values.confirm,changing:"current" in values,
    different:!!values.password&&!!values.current&&values.password!==values.current}
}
export function useValidation(){
  const [feedback,set]=useState<State>({})
  const [signInErrors,setSignInErrors]=useState<State>({})
  const [values,save]=useState(()=>progress({}))
  function check(form:HTMLFormElement,target?:string){
    if(!target)setSignInErrors({})
    const data:Values={}
    new FormData(form).forEach((v,k)=>{if(typeof v==="string")data[k]=v})
    save(progress(data))
    const next:State={}
    let first=""
    for(const key of Object.keys(data)){
      if(target&&key!==target&&feedback[key]===undefined)continue
      const problem=validate(key,data)
      next[key]=problem
      if(problem&&!first)first=key
    }
    set(next)
    if(!target&&first)focus(form,first)
    return !first
  }
  function focus(form:HTMLFormElement,key:string){
    requestAnimationFrame(()=>{
      const field=form.elements.namedItem(key)
      if(field instanceof HTMLInputElement){field.focus({preventScroll:true});field.scrollIntoView({block:"center"})}
    })
  }
  function handle(e:FormEvent<HTMLFormElement>|FocusEvent<HTMLFormElement>){
    if(!(e.target instanceof HTMLInputElement)||!e.target.name)return
    const key=e.target.name
    if(e.type==="input"&&(key==="email"||key==="login"))setSignInErrors({})
    check(e.currentTarget,key)
  }
  return {feedback:{...feedback,...signInErrors},values,check,reset(){set({});setSignInErrors({});save(progress({}))},
    rejectSignIn(form:HTMLFormElement,key:"email"|"login",message:string){
      setSignInErrors({[key]:message})
      focus(form,key)
    },
    reject(form:HTMLFormElement,key:string,problem:string){
      set(old=>({...old,[key]:problem}));focus(form,key)
    },
    events:{noValidate:true,onInput:handle,onBlur:handle}}
}

export function Result({id,error}:{id:string;error?:string}){
  if(!error)return null
  return <span id={id} role="alert" className="mt-1 flex items-start gap-1 text-sm font-medium text-red-700">
    <AlertCircle aria-hidden size={16} className="mt-0.5 shrink-0"/>{error}</span>
}

type Props=ComponentProps<"input">&{label:string;error?:string;labelClassName?:string}
export function TextField({label,error,id,labelClassName,...props}:Props){
  const generated=useId()
  const field=id??generated
  const hint=props.type==="email"&&!error&&typeof props.value==="string"?domainHint(props.value):undefined
  return <div className="ma-field">
    <label className={labelClassName??"block text-sm font-semibold text-slate-700"} htmlFor={field}>{label}</label>
    <input {...props} id={field} aria-invalid={!!error} aria-describedby={hint?field+"-hint":error?field+"-result":undefined}/>
    {hint?<p id={field+"-hint"} role="status" className="mt-1 text-sm text-amber-800">
      Did you mean <strong>@{hint}</strong>? Check the spelling before continuing.
    </p>:<Result id={field+"-result"} error={error}/>}
  </div>
}

export function PasswordGuide({values}:{values:ReturnType<typeof progress>}){
  const {level}=values
  const checks:[boolean,string][]=[
    [values.lengthOK,"15–128 characters"],
    [values.matches,"Passwords match"]
  ]
  if(values.changing)checks.push([values.different,"Different from your current password"])
  const description=["","Weak","Fair","Good","Strong"][level]
  return <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
    {level>0&&<>
      <div className="flex justify-between"><span>Estimated strength</span><strong aria-live="polite">{description}</strong></div>
      <div className="flex gap-1" aria-hidden>{[1,2,3,4].map(i=><span key={i} className={"h-1.5 flex-1 rounded-full "+(i>level?"bg-slate-200":level===1?"bg-red-600":level===2?"bg-amber-500":"bg-emerald-600")}/>)}</div>
    </>}
    {checks.map(([ok,label])=><div key={label} className={"flex items-center gap-2 "+(ok?"text-emerald-700":"")}>
      {ok?<CheckCircle2 size={16} aria-hidden/>:<Circle size={16} aria-hidden/>}
      <span className="sr-only">{ok?"Met":"Pending"}</span>{label}
    </div>)}
    <p className="text-xs">Try several unrelated words. Avoid repeated sequences and common passwords.</p>
  </div>
}

export function useTimer(end:number){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    setNow(Date.now())
    if(!end||end<=Date.now())return
    const tick=()=>{setNow(Date.now());if(Date.now()>=end)clearInterval(timer)}
    const timer=setInterval(tick,1000)
    document.addEventListener("visibilitychange",tick)
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",tick)}
  },[end])
  return remaining(end,now)
}
