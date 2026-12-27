import {test} from "node:test";
import assert from "node:assert/strict";
import {renamedGroups,updateOwners} from "../src/ownerChanges.ts";
const rows = ["Ada","Ada","Ben"].map((speaker,i)=>({speaker,start:i,end:i+1,text:"Hello"}));
const rename = (...names)=>rows.map((row,i)=>({...row,speaker:names[i]}));

test("only complete group renames qualify for a task prompt",()=>{
  assert.equal(renamedGroups(rows,rename("Eve","Ada","Ben")).size,0);
  assert.equal(renamedGroups(rows,rename("Eve","Sam","Ben")).size,0);
  assert.equal(renamedGroups(rows,rename("","","Ben")).size,0);
  assert.equal(renamedGroups(rows,rename("Eve","Eve","Ben").slice(1)).size,0);
  assert.deepEqual([...renamedGroups(rows,rename("Eve","Eve","Ben"))],[["Ada","Eve"]]);
});
test("owner changes preserve other fields, avoid partial matches and apply once",()=>{
  const tasks=["Ada","Ada Smith","Ben",""].map(owner=>({owner,status:"Done",due:"2026-12-21"}));
  const result=updateOwners(tasks,renamedGroups(rows,rename("Ben","Ben","Peter")));
  assert.deepEqual(result.map(t=>t.owner),["Ben","Ada Smith","Peter",""]);
  assert.deepEqual(result[0],{...tasks[0],owner:"Ben"});
  assert.equal(tasks[0].owner,"Ada");
});

test("speaker renames leave linked accounts unchanged",()=>{
  const items=[{owner:"Ada",assignee:"account"},{owner:"Ada",linked:true},{owner:"Ada"}]
  assert.deepEqual(updateOwners(items,new Map([["Ada","Lara"]])).map(t=>t.owner),["Ada","Ada","Lara"])
})
