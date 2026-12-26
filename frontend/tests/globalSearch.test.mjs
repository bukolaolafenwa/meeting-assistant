import test from "node:test";
import assert from "node:assert/strict";
import {highlights} from "../src/globalSearch.ts";
test("highlight exact phrases, mixed case and literal symbols without altering text",()=>{
  const text="Generator backup, A+B and generator BACKUP.";
  const parts=highlights(text,["generator backup","a+b"]);
  assert.equal(parts.join(""),text);
  assert.deepEqual(parts.filter((_,i)=>i%2),["Generator backup","A+B","generator BACKUP"]);
  assert.deepEqual(highlights("a.b",["."]),["a",".","b"]);
});
