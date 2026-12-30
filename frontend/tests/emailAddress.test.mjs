import test from "node:test"
import assert from "node:assert/strict"
import {domainHint,emailError} from "../src/emailAddress.ts"
import {validate} from "../src/validation.ts"
test("block incomplete addresses and malformed mailbox or domain",()=>{
  for(const email of ["","abc","abc@","@a.com","x@@a.org","bad name@test.org","a@foo","a@foo.c",
    "x.@test.org",".x@test.org","x..y@test.org","a@foo..org","x@foo.org.","a@-foo.org","a@foo-.org",
    "a@a_b.com","a@foo.123","a@foo.c0m","a@foo,com","a".repeat(65)+"@example.com","x@"+"a".repeat(64)+".co"]){
    assert.ok(validate("email",{email}),email)
  }
})
test("allow aliases, subdomains, Nigerian addresses and non-blocking typo hints",()=>{
  for(const email of [" B.O+work@example.com.ng ","a@b.ng","first-last@tech-studio.edu.ng","o'neil@ex.org","a@gmial.com"])
    assert.equal(emailError(email),"")
  assert.equal(domainHint("user@GMIAL.com"),"gmail.com")
  assert.equal(domainHint("user@example.org"),undefined)
})
