import type { Meeting } from "./types/meeting";

export const isoDay = (d:Date)=>d.toISOString().slice(0,10);
export const lagosDay = (now:number)=>isoDay(new Date(now+3600000));

export function monthDays(month:string) {
  const first = new Date(month+"-01T00:00:00Z");
  const offset = (first.getUTCDay()+6)%7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  return Array.from({length:Math.ceil((offset+end.getUTCDate())/7)*7},
    (_,i)=>isoDay(new Date(+first+(i-offset)*86400000)));
}

const instant = (day:string,time:string)=>Date.parse(day+"T"+time+":00+01:00");
export function phase(m:Meeting,now:number) {
  if (!m.startTime || !m.endTime) return m.date<lagosDay(now)?"Past":m.date===lagosDay(now)?"Today":"Upcoming";
  if (instant(m.date,m.endTime)<=now) return "Past";
  return instant(m.date,m.startTime)<=now ? "In progress" : "Upcoming";
}
export const slot = (m:Meeting)=>m.startTime ? m.startTime+"–"+m.endTime+" WAT" : "Time unspecified";

const stamp = (time:number)=>new Date(time).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
const escapeText = (value:string)=>value.replace(/\\/g,"\\\\").replace(/\r\n?|\n/g,"\\n").replace(/[,;]/g,"\\$&");
function fold(line:string) {
  const encoder = new TextEncoder();
  let bytes=0, result="";
  for (const char of line) {
    const length=encoder.encode(char).length;
    if (bytes+length>75) { result+="\r\n "; bytes=1; }
    result+=char;
    bytes+=length;
  }
  return result;
}

// Explicit UTC times work across calendar apps. Keep notes and attendees private.
export function calendarFile(meetings:Meeting[], now=Date.now()) {
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Meeting Assistant//Calendar//EN","CALSCALE:GREGORIAN"];
  for (const m of meetings) {
    lines.push("BEGIN:VEVENT","UID:"+m.id+"@meeting-assistant.local","DTSTAMP:"+stamp(now),
      "SEQUENCE:"+(m.scheduleVersion ?? 0),"SUMMARY:"+escapeText(m.title));
    if (m.startTime && m.endTime) {
      lines.push("DTSTART:"+stamp(instant(m.date,m.startTime)),"DTEND:"+stamp(instant(m.date,m.endTime)));
      if(m.remindMinutes) lines.push("BEGIN:VALARM","ACTION:DISPLAY","DESCRIPTION:Meeting reminder",
        "TRIGGER:-PT"+m.remindMinutes+"M","END:VALARM");
    } else {
      lines.push("DTSTART;VALUE=DATE:"+m.date.replace(/-/g,""),"TRANSP:TRANSPARENT");
    }
    lines.push("END:VEVENT");
  }
  return [...lines,"END:VCALENDAR"].map(fold).join("\r\n")+"\r\n";
}
export function downloadCalendar(meetings:Meeting[]) {
  const url=URL.createObjectURL(new Blob([calendarFile(meetings)],{type:"text/calendar;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;
  link.download=meetings.length===1?"meeting-"+meetings[0].date+".ics":"meetings.ics";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
