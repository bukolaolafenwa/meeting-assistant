import {test} from "node:test";
import assert from "node:assert/strict";
import {threshold,parseLimits} from "../src/budget.ts";
test("budget thresholds include exact boundaries, paused and unlimited",()=>{
  assert.deepEqual([49,50,79,80,99,100,101].map(n=>threshold(n,100)),[0,50,50,80,80,100,100]);
  assert.equal(threshold(0,0),100);
  assert.equal(threshold(100,null),0);
});
test("blank removes cap, zero pauses, invalid entries cannot save",()=>{
  const draft={groqDay:"0",groqMonth:"",speechDay:"15",speechMonth:"30"};
  assert.deepEqual(parseLimits(draft),{groqDay:0,groqMonth:null,speechDay:15,speechMonth:30});
  for(const value of ["-1","1.5","1e4","abc","100000001"]) assert.equal(parseLimits({...draft,groqDay:value}),null);
});
