import test from "node:test"
import assert from "node:assert/strict"
import {totals,frequency,duration,csv} from "../src/analytics.ts"
const first={date:"2026-12-31",recorded:true,seconds:75,title:'=SUM(1,2)',entries:[],tasks:[
  {task:'Send "report"',owner:"Ada",status:"Done",due:"2026-12-31"},
  {task:"Book room",owner:"ada",status:"Open",due:"2027-01-01"}]}
const next={date:"2027-01-02",recorded:true,seconds:null,entries:[{kind:"Issue",resolved:false}],tasks:[
  {task:"Call",owner:"Ada",status:"In progress",due:"2026-12-31"},
  {task:"Check",owner:"Unassigned",status:"Open",due:""}]}
const data={rows:[first,next],today:"2027-01-01"}
test("counts by owner exclude completed, undated and due-today tasks from overdue",()=>{
  const result=totals(data)
  assert.deepEqual(result.owners[0],{name:"Ada",total:3,overdue:1,progress:1,done:1})
  assert.equal(Object.fromEntries(result.cards)["Completion"],"25%")
  assert.equal(Object.fromEntries(result.cards)["Unresolved issues"],1)
})
test("unknown lengths do not lower averages and empty reports show no rate",()=>{
  assert.equal(Object.fromEntries(totals(data).cards)["Average recording"],"00:01:15")
  assert.equal(Object.fromEntries(totals({rows:[]}).cards)["Completion"],"—")
  assert.equal(duration(3601),"01:00:01")
})
test("calendar buckets include gaps and preserve Monday weeks across years",()=>{
  const values=i=>frequency(data.rows,first.date,next.date,i).map(t=>t.count)
  assert.deepEqual(values("Day"),[1,0,1])
  assert.deepEqual(values("Month"),[1,1])
  assert.deepEqual(values("Week"),[2])
})
test("CSV protects formulas, quotes and source metadata",()=>{
  const result=csv(data,first.date,next.date)
  assert.ok(result.includes('"\'=SUM(1,2)"'))
  assert.ok(result.includes('Send ""report""'))
  assert.ok(result.includes("Overdue"))
})
