import type {Request} from "express"
import {isIP} from "node:net"

export function deviceName(agent:string){
  const browser=/Edg\//.test(agent)?"Edge":/Firefox|FxiOS/.test(agent)?"Firefox":/Chrome|CriOS/.test(agent)?"Chrome":/Safari/.test(agent)?"Safari":"Browser"
  const os=/Android/.test(agent)?"Android":/iPhone|iPad/.test(agent)?"iOS":/Macintosh/.test(agent)?"Mac":/Windows/.test(agent)?"Windows":/Linux/.test(agent)?"Linux":"unknown device"
  return browser+" on "+os
}

export function activity(req:Request){
  const ip=(req.ip??"").replace(/^::ffff:/i,"")
  const network=ip==="::1"||ip.startsWith("127.")?"Local device":
    isIP(ip)===4?ip.split(".").slice(0,3).join(".")+".x":
    isIP(ip)===6&&/^[a-f0-9]+:[a-f0-9]+:/i.test(ip)?ip.split(":").slice(0,2).join(":")+":…":""
  return {device:deviceName(req.get("user-agent")??""),network}
}

const escape=(text:string)=>text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&#39;")
const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})
const clock=(at:number)=>date.format(at)+" WAT"
type Details={email:string;at:number;device:string;network:string}
type Event=Details&({kind:"verify"|"reset";code:string}|{kind:"changed"})
export const validity={verify:10,reset:15} as const

export function securityEmail(event:Event){
  const {kind,email,at,device,network}=event
  const code=kind==="changed"?"":event.code
  if(kind==="verify"&&!/^\d{8}$/.test(code)||kind==="reset"&&!/^[a-f0-9]{32}$/.test(code))throw Error("Invalid code format")
  const title={verify:"Verify your email",reset:"Reset your password",changed:"Your password changed"}[kind]
  const subject={verify:"Your Meeting Assistant verification code",reset:"Your Meeting Assistant password reset code",changed:"Meeting Assistant password changed"}[kind]
  const intro={
    verify:"Enter this code in Meeting Assistant under Email notifications, then select Verify email.",
    reset:"Return to the password reset screen in Meeting Assistant. Paste the code below and choose a new password.",
    changed:"Your Meeting Assistant password was updated. We signed you out on all devices. Use your new password next time you sign in."
  }[kind]
  const warning={
    verify:"Do not share this code. If you didn’t request it, leave the address unverified and review your active sessions in Account settings.",
    reset:"Never share this code. If you didn’t request a reset, ignore this email. Your password hasn’t changed.",
    changed:"If you didn’t change your password, open Meeting Assistant directly and use Forgot password? immediately. Secure your email account too."
  }[kind]
  const [local,domain]=email.split("@")
  const rows=[
    ["Account",local.slice(0,1)+"•••@"+domain],
    [code?"Requested":"Changed",clock(at)],["Browser and device",device],
    ...(network?[["Network",network]]:[])
  ]
  const duration=kind==="changed"?"":"Valid for "+validity[kind]+" minutes · Single use"
  const caption=kind==="verify"?"Verification code":"Password reset code"
  const retry=code?"If the code expires, request another from the same screen. Only the newest code works.":""
  const footer="Meeting Assistant · Account security"
  const textContent=[title,intro,code&&caption+"\n"+code+"\n"+duration,retry,
    "Activity details\n"+rows.map(row=>row.join(" — ")).join("\n"),warning,footer].filter(Boolean).join("\n\n")
  const table='role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"'
  const htmlContent=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title></head>
<body style="margin:0;background:#f1f5f9;color:#17213c;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${title}. ${duration||"Review the activity below."}</div>
<table ${table} bgcolor="#f1f5f9"><tr><td align="center" style="padding:24px 10px">
<table ${table} style="max-width:560px;border:1px solid #e1e6ee;border-radius:18px;background:#ffffff" bgcolor="#ffffff">
<tr><td style="padding:24px 24px 20px;border-bottom:1px solid #e8eaf2">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="36" height="36" align="center" bgcolor="#4f46e5" style="border-radius:11px;color:white;font-size:15px;font-weight:bold">MA</td>
<td style="padding-left:10px;font-size:18px;color:#302884;font-weight:bold">Meeting Assistant</td>
</tr></table></td></tr>
<tr><td style="padding:26px 24px 24px">
<h1 style="margin:0 0 12px;color:#101931;font-size:26px;line-height:1.2">${title}</h1>
<p style="margin:0;color:#46546c;font-size:16px;line-height:1.55">${intro}</p>
${code?`<table ${table} style="margin-top:22px;table-layout:fixed"><tr><td align="center" bgcolor="#eef2ff" style="padding:20px 10px;border:1px solid #dbe1ff;border-radius:14px">
<div style="font-size:12px;font-weight:bold;color:#4235af;letter-spacing:1px;text-transform:uppercase">${caption}</div>
<div dir="ltr" style="margin:10px 0;color:#242061;font-family:Consolas,monospace;font-weight:bold;word-break:break-all;user-select:all;font-size:${kind==="verify"?"30px;letter-spacing:3px":"17px"}">${code}</div>
<div style="font-size:13px;color:#424f72">${duration}</div>
</td></tr></table>
<p style="margin:14px 0 0;font-size:14px;line-height:1.5;color:#52617a">${retry}</p>`:""}
<h2 style="margin:24px 0 8px;font-size:16px;color:#17213c">Activity details</h2>
<table ${table} style="table-layout:fixed">${rows.map(([key,value])=>`<tr>
<td width="41%" valign="top" style="padding:10px 4px 10px 0;border-top:1px solid #e8eaf2;font-size:14px;color:#546278">${key}</td>
<td valign="top" style="padding:10px 0;border-top:1px solid #e8eaf2;font-size:14px;color:#17213c;overflow-wrap:anywhere;word-break:break-word">${escape(value)}</td>
</tr>`).join("")}</table>
<table ${table} style="margin-top:18px"><tr><td bgcolor="#fffbeb" style="padding:14px 16px;border-left:3px solid #e8a427;border-radius:6px;color:#713e12;font-size:14px;line-height:1.5">
<strong>${code?"Keep your code private":"Was this you?"}</strong><br>${warning}</td></tr></table>
</td></tr></table>
<p style="font-size:13px;color:#586782;margin:18px 0 0">${footer}</p>
</td></tr></table></body></html>`
  return {subject,textContent,htmlContent}
}
