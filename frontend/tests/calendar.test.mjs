import test from "node:test";
import assert from "node:assert/strict";
import {monthDays,phase,calendarFile,lagosDay} from "../src/calendar.ts";
const m={id:"abc",date:"2027-01-01",title:"Team, Q1; review",agenda:"private notes",attendees:"private names",startTime:"00:15",endTime:"01:15",remindMinutes:15};

test("Monday-first calendar includes each day once, including leap days",()=>{
  const days=monthDays("2028-02");
  assert.equal(days[0],"2028-01-31");
  assert.equal(days.at(-1),"2028-03-05");
  assert.ok(days.includes("2028-02-29"));
  assert.equal(new Set(days).size,days.length);
});
test("Lagos midnight, end boundary and date-only meetings",()=>{
  const now=Date.parse("2026-12-31T23:15:00Z");
  assert.equal(lagosDay(now),m.date);
  assert.equal(phase(m,now-1),"Upcoming");
  assert.equal(phase(m,now),"In progress");
  assert.equal(phase(m,now+3600000),"Past");
  assert.equal(phase({date:m.date},now),"Today");
});
test("ICS carries UTC timestamps, transparent date-only days and optional alarms",()=>{
  const data=calendarFile([m,{date:"2027-01-02",id:"xyz",title:"Second"}]);
  assert.ok(data.includes("DTSTART:20261231T231500Z"));
  assert.ok(data.includes("DTEND:20270101T001500Z"));
  assert.ok(data.includes("TRIGGER:-PT15M"));
  assert.ok(data.includes("DTSTART;VALUE=DATE:20270102"));
  assert.ok(data.includes("SUMMARY:Team\\, Q1\\; review"));
  assert.equal(data.match(/BEGIN:VEVENT/g).length,2);
  assert.ok(!data.includes("private"));
});
test("multibyte titles fold safely and cannot inject calendar properties",()=>{
  const title="🎯".repeat(70)+"\r\nLOCATION:extra";
  const data=calendarFile([{...m,title}]);
  assert.ok(!data.includes("\r\nLOCATION:"));
  assert.ok(data.split("\r\n").every(line=>Buffer.byteLength(line)<=75));
  assert.ok(data.replaceAll("\r\n ","").includes("🎯".repeat(70)));
});
