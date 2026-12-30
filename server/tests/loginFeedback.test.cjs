const test = require("node:test")
const assert = require("node:assert/strict")
const { once } = require("node:events")
const express = require("express")
const argon = require("argon2")
const { User } = require("../dist/models/User")
const { authRouter } = require("../dist/routes/authRoutes")

test("login identifies a single field only with explicit development opt-in", async t => {
  const passwordHash = await argon.hash("correct sample password")
  t.mock.method(User, "findOne", ({email}) => ({
    select: async () => email === "known@example.org" ? {passwordHash} : null
  }))
  const app = express()
  app.use(express.json(), authRouter)
  const server = app.listen(0, "127.0.0.1")
  t.after(() => server.close())
  await once(server, "listening")
  async function login(email) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/login`, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({email,password:"wrong password"})
    })
    assert.equal(response.status,401)
    return response.json()
  }
  const known = "known@example.org", unknown = "unknown@example.org"
  const original = {...process.env}
  t.after(() => {
    for (const key of ["NODE_ENV","LOGIN_FIELD_ERRORS"]) {
      if (original[key] === undefined) delete process.env[key]
      else process.env[key] = original[key]
    }
  })
  process.env.NODE_ENV = "development"
  delete process.env.LOGIN_FIELD_ERRORS
  assert.equal((await login(known)).field,undefined)
  process.env.LOGIN_FIELD_ERRORS = "true"
  assert.equal((await login(known)).field,"password")
  assert.equal((await login(unknown)).field,"email")
  process.env.NODE_ENV = "production"
  const failure = await login(known)
  assert.equal(failure.field,undefined)
  assert.deepEqual(failure,await login(unknown))
})
