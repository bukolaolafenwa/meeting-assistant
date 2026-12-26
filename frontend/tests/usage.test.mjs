import test from "node:test";
import assert from "node:assert/strict";
import {totals,units} from "../src/usage.ts";

test("local answers stay separate from provider attempts and missing measurements",()=>{
  const base={count:2,failed:0,tokens:0,seconds:0,characters:0,measured:0};
  assert.deepEqual(totals([
    {...base,_id:{provider:"Local"}},
    {...base,_id:{provider:"Groq"},tokens:10,failed:1,measured:1},
    {...base,_id:{provider:"ElevenLabs"},characters:220,measured:2},
  ]),{Local:2,Groq:2,ElevenLabs:2,failed:1,tokens:10,seconds:0,characters:220,missing:1});
  assert.equal(units({}),"Unreported");
  assert.equal(units({tokens:0}),"0 tokens");
  assert.equal(units({seconds:3.1}),"3.1 s audio");
});
