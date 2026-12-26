import test from "node:test";
import assert from "node:assert/strict";
import {group,filterTasks,afterSave,ownerSummary} from "../src/actionDashboard.ts";

const today="2026-12-26";
const a={meetingId:"m1",id:"first",task:"Send notes",version:1,title:"Faculty",owner:"Ada",status:"Open",due:"2026-12-25"};
const b={...a,id:"second",owner:"Bukola",due:"",deadline:"Tomorrow"};
const c={...a,meetingId:"m2",title:"Planning",status:"Done"};

test("confirmed deadlines use non-overlapping calendar buckets across the new year",()=>{
  for(const [due,bucket] of [["2026-12-25","Overdue"],[today,"Due today"],["2026-12-27","Next 7 days"],["2027-01-02","Next 7 days"],["2027-01-03","Later"]])
    assert.equal(group({...a,due},today),bucket);
  assert.equal(group(b,today),"No date");
  assert.equal(group(c,today),"Done");
});
test("search, owner and status combine with due filters and unfinished tasks sort first",()=>{
  const find=(view="All",q="",owner="",status="")=>filterTasks([c,b,a],today,view,q,owner,status);
  assert.deepEqual(find(),[a,b,c]);
  assert.deepEqual(find("All","facULTY","Bukola","Open"),[b]);
  assert.deepEqual(find("Overdue","ada"),[a]);
  assert.deepEqual(find("All","notes","","Done"),[c]);
});
test("status updates advance sibling versions and isolate identical IDs in other meetings",()=>{
  const rows=afterSave([a,b,c],a,"In progress",2);
  assert.deepEqual(rows,[{...a,status:"In progress",version:2},{...b,version:2},c]);
});

test("owner cards match the list for each view and reset to all owners", () => {
  const rows = [
    {...a, owner:"David"}, b, {...c, owner:"Bukola"},
    {...a, id:"late", owner:" Bukola "},
    {...a, id:"soon", owner:"Bukola", due:"2026-12-27"},
  ];
  assert.deepEqual(ownerSummary(rows, today, "Bukola"), {
    All:4, Overdue:1, "Due today":0, "Next 7 days":1, "No date":1, Done:1,
  });
  for (const owner of ["Bukola", "David", ""]) {
    const totals = ownerSummary(rows, today, owner);
    for (const [view,count] of Object.entries(totals)) {
      assert.equal(count,filterTasks(rows,today,view,"",owner,"").length);
    }
  }
});

test("saving a status changes only the relevant owner and overall counts", () => {
  const rows = [a,b,c];
  const updated = afterSave(rows,a,"Done",2);
  assert.equal(ownerSummary(updated,today,"Ada").Overdue,0);
  assert.equal(ownerSummary(updated,today,"Ada").Done,2);
  assert.equal(ownerSummary(updated,today,"").Done,2);
  assert.deepEqual(ownerSummary(updated,today,"Bukola"),ownerSummary(rows,today,"Bukola"));
});
