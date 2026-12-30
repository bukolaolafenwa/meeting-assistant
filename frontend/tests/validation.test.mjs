import test from "node:test"
import assert from "node:assert/strict"
import {validate,strength,clock,remaining} from "../src/validation.ts"
test("registration checks do not impose new requirements on sign-in",()=>{
  assert.ok(validate("name",{name:"  "}))
  assert.ok(validate("email",{email:"example@"}))
  assert.equal(validate("email",{email:" a@b.org "}),"")
  assert.equal(validate("login",{login:"short"}),"")
  assert.ok(validate("password",{password:"short"}))
  assert.equal(validate("password",{password:"a".repeat(15)}),"")
  assert.ok(validate("password",{password:"a".repeat(129)}))
})
test("matching passwords and reuse check",()=>{
  const password="a secure long phrase"
  assert.ok(validate("password",{password,current:password}))
  assert.ok(validate("confirm",{password,confirm:password+" "}))
  assert.equal(validate("confirm",{password,confirm:password}),"")
  assert.ok(strength(password)>strength("a".repeat(25)))
})
test("email and recovery codes use different formats",()=>{
  assert.ok(validate("verification",{verification:"a2345678"}))
  assert.equal(validate("verification",{verification:"12345678"}),"")
  assert.ok(validate("code",{code:"12345678"}))
  assert.equal(validate("code",{code:"AB".repeat(16)}),"")
})
test("countdowns use deadlines and stop at zero",()=>{
  assert.equal(clock(remaining(120000,0)),"02:00")
  assert.equal(clock(remaining(600000,599900)),"00:01")
  assert.equal(clock(remaining(600000,690000)),"00:00")
})
