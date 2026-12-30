import {emailError} from "./emailAddress.ts"
export type Values=Record<string,string>
export function validate(name:string,v:Values){
  const value=v[name]??""
  switch(name){
    case "name": return !value.trim()?"Enter your full name.":value.length>100?"Use up to 100 characters.":""
    case "email": return emailError(value)
    case "login": return value?"":"Enter your password."
    case "current": return value?"":"Enter your current password."
    case "password": return value.length<15||value.length>128?"Use 15–128 characters.":
      value===v.current?"Choose a password different from your current one.":""
    case "confirm": return !value?"Confirm your password.":value!==v.password?"The passwords do not match.":""
    case "code": return /^[a-f0-9]{32}$/i.test(value.trim())?"":"Paste the complete 32-character reset code from your email."
    case "verification": return /^\d{8}$/.test(value)?"":"Enter all eight digits from your verification email."
    default:return ""
  }
}

// A local estimate only. Keep strength suggestions separate from the server's password policy.
export function strength(value:string){
  if(!value)return 0
  if(value.length<12||new Set(value.toLowerCase()).size<6||/(password|qwerty|123456|abcdef|letmein)|^(.{1,10})\1+$/i.test(value))return 1
  const varied=[/[a-z]/,/[A-Z]/,/\d/,/[^a-zA-Z\d]/].filter(r=>r.test(value)).length
  if(value.length<15)return 2
  if(value.length>=20&&(varied>=3||value.trim().split(/\s+/).length>=4))return 4
  return varied>=3||value.length>=18?3:2
}
export function clock(seconds:number){
  return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,"0")).join(":")
}
export function remaining(end:number,now:number){
  return Math.max(0,Math.ceil((end-now)/1000))
}
