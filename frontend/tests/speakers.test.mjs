import {test} from "node:test";
import assert from "node:assert/strict";
import {groupVoices} from "../src/voices.ts";
import {suggestions} from "../src/actionSuggestions.ts";

test("separate alternating synthetic pitches and omit silence",()=>{
  const frequencies=[125,200,125,200,0];
  const audio=Float32Array.from({length:40000},(_,i)=>Math.sin(2*Math.PI*i*frequencies[Math.floor(i/8000)]/8000));
  const rows=frequencies.map((_,i)=>({start:i,end:i+1}));
  assert.deepEqual(groupVoices(audio,rows,2),["Speaker 1","Speaker 2","Speaker 1","Speaker 2",undefined]);
  assert.throws(()=>groupVoices(audio,rows,4),/Too few/);
});
test("suggest tasks from labelled minutes and keep relative deadlines as text",()=>{
  assert.deepEqual(suggestions("5. Action items\n- **Task:** Prepare slides\nOwner: Ada\nDeadline: Friday\nTask: None"),[
    {task:"Prepare slides",owner:"Ada",deadline:"Friday"}
  ]);
  assert.deepEqual(suggestions("1. Tâche : Tester\nResponsable : Jean"),[{task:"Tester",owner:"Jean",deadline:""}]);
});
