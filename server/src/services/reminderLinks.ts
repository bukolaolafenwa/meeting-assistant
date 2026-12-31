export function appOrigin(){
  const raw=process.env.CLIENT_ORIGIN || "http://localhost:5173"
  try{
    const url=new URL(raw)
    if(url.username||url.password||url.search||url.hash||url.pathname!=="/")return
    if(url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname))return url.origin
  }catch{ /* Omit links if the configured frontend origin is invalid. */ }
}

export function reminderMessage(lines:string[],updates:Map<string,string[]>){
  const intro="Updates for your account (WAT). A task can appear in more than one count."
  const footer="Sign in with the account that received this email. Manage email alerts in Notifications > Preferences."
  const origin=appOrigin()
  const links:{title:string;href:string}[]=[]
  if(origin){
    let tasks=0,meetings=0
    for(const [target,labels] of updates){
      if(links.length>=20)break
      if(!/^task-[a-f0-9-]{36}$|^meeting-[a-f0-9]{24}$/.test(target))continue
      const title=target.startsWith("task-")?"View task "+(++tasks)+" · "+labels.join(", "):"Open meeting "+(++meetings)
      links.push({title,href:origin+"/?update="+target})
    }
    if(updates.size>20)links.push({title:"View all assignments",href:origin+"/?update=tasks"},{title:"View all meetings",href:origin+"/?update=meetings"})
    links.push({title:"Manage email preferences",href:origin+"/?update=preferences"})
  }
  const esc=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
  const textContent=[intro,"",...lines,"",...links.map(l=>l.title+"\n"+l.href),"",footer].join("\n")
  const htmlContent=`<div style="font:16px/1.5 Arial,sans-serif;color:#172033;max-width:560px;margin:auto">
    <h2>Meeting Assistant</h2><p>${esc(intro)}</p>
    <ul>${lines.map(s=>"<li>"+esc(s)+"</li>").join("")}</ul>
    ${links.map(l=>'<p><a style="color:#4338ca;font-weight:bold" href="'+esc(l.href)+'">'+esc(l.title)+'</a></p>').join("")}
    <p style="color:#475569">${esc(footer)}</p></div>`
  return {textContent,htmlContent}
}
