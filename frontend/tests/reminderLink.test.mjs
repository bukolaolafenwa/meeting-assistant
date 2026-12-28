import {test} from "node:test"
import assert from "node:assert/strict"
import {reminderLink} from "../src/reminderLink.ts"

test("email navigation only accepts known destinations and complete IDs",()=>{
  for(const target of ["task-12345678-1234-1234-1234-123456789abc","meeting-"+"a".repeat(24),"preferences","tasks","meetings"])
    assert.equal(reminderLink("?update="+target),target)
  for(const target of ["","https://example.org","task-abc","meeting-42","preferences%2Fother"])
    assert.equal(reminderLink("?update="+target),"")
})
