export function reminderLink(search:string){
  const value=new URLSearchParams(search).get("update")??""
  if(value==="preferences"||value==="meetings"||value==="tasks")return value
  if(/^meeting-[a-f0-9]{24}$/.test(value)||/^task-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value))return value
  return ""
}
