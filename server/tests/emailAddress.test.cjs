const test=require("node:test")
const assert=require("node:assert/strict")
const {validEmail}=require("../dist/services/emailAddress")
test("API email checks reject malformed input and allow common addresses",()=>{
  for(const email of [null,{},false,"a..b@test.org","a@foo..com","a@-example.org","a@x.c","a@@x.com","a@x.12","a@x_.org"])
    assert.equal(validEmail(email),false)
  for(const email of ["a@b.ng"," Ada.O+team@dept.example.edu.ng ","a@my-site.org"])assert.equal(validEmail(email),true)
})
