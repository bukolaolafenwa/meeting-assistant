const test = require("node:test")
const assert = require("node:assert/strict")
const { once } = require("node:events")
const { randomBytes } = require("node:crypto")
const express = require("express")
const { Types } = require("mongoose")
const sift = require("node:module").createRequire(require.resolve("mongoose"))("sift")
const { TOTP } = require("otpauth")
const { User } = require("../dist/models/User")
const { Session } = require("../dist/models/Session")
const mail = require("../dist/services/emailAlerts")
const { authRouter } = require("../dist/routes/authRoutes")
const { setup, confirmSetup, counter, reserve } = require("../dist/services/twoFactor")
const { hashSessionToken, SESSION_COOKIE } = require("../dist/config/session")
const key = randomBytes(32).toString("hex")
const email = "test@example.org",
  password = "sample passphrase for test"
function configure(t) {
  const before = process.env.TWO_FACTOR_KEY
  process.env.TWO_FACTOR_KEY = key
  t.after(() => {
    if (before === undefined) delete process.env.TWO_FACTOR_KEY
    else process.env.TWO_FACTOR_KEY = before
  })
}
test("enrolment expires, binds to a session and seals the secret", (t) => {
  configure(t)
  const s = setup(email, "user:1:session")
  const app = new TOTP({ secret: s.secret })
  const code = app.generate()
  assert.equal(s.codes.length, 10)
  assert.equal(new Set(s.codes).size, 10)
  assert.equal(confirmSetup(s.ticket, "wrong", "id", code), undefined)
  const factor = confirmSetup(s.ticket, "user:1:session", "id", code)
  assert.ok(factor && !factor.factorSecret.includes(s.secret))
  assert.ok(!JSON.stringify(factor).includes(s.codes[0].replaceAll("-", "")))
  const future = Date.now() + 700000
  t.mock.method(Date, "now", () => future)
  assert.equal(
    confirmSetup(s.ticket, "user:1:session", "id", app.generate({ timestamp: future })),
    undefined,
  )
  assert.equal(counter(s.secret, "12345"), null)
})
async function fixture(t) {
  configure(t)
  const owner = {
    _id: new Types.ObjectId(),
    name: "Test",
    email,
    passwordHash: await require("argon2").hash(password),
  }
  const token = "a".repeat(64),
    sessions = [
      {
        _id: new Types.ObjectId(),
        userId: owner._id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + 600000),
      },
    ]
  const calls = []
  t.mock.method(mail, "configured", () => true)
  t.mock.method(mail, "deliver", async (...args) => {
    calls.push(args)
    return true
  })
  t.mock.method(
    mail.Alerts,
    "exists",
    async (q) => q.email === email && q.verified && q._id === String(owner._id),
  )
  t.mock.method(Session.collection, "deleteOne", async (filter) => {
    const i = sessions.findIndex(sift(filter))
    if (i >= 0) sessions.splice(i, 1)
    return { deletedCount: i >= 0 ? 1 : 0 }
  })
  t.mock.method(Session.collection, "insertOne", async (row) => {
    sessions.push(row)
    return { insertedId: row._id }
  })
  t.mock.method(Session.collection, "findOne", async (filter) => sessions.find(sift(filter)) ?? null)
  t.mock.method(User.collection, "findOne", async (filter) =>
    sift(filter)(owner) ? structuredOwner() : null,
  )
  function structuredOwner() {
    return { ...owner, securityEvents: owner.securityEvents?.slice() }
  }
  t.mock.method(User.collection, "updateOne", async (filter, u) => {
    if (!sift(filter)(owner)) return { modifiedCount: 0 }
    Object.assign(owner, u.$set)
    for (const k in u.$inc) owner[k] = (owner[k] || 0) + u.$inc[k]
    for (const k in u.$unset) delete owner[k]
    for (const k in u.$pull) owner[k] = owner[k].filter((v) => v !== u.$pull[k])
    for (const k in u.$push)
      owner[k] = [...(owner[k] || []), ...u.$push[k].$each].slice(u.$push[k].$slice)
    return { modifiedCount: 1, matchedCount: 1 }
  })
  t.mock.method(User.collection, "findOneAndUpdate", async (filter, update) => {
    const result = await User.collection.updateOne(filter, update)
    return result.modifiedCount ? structuredOwner() : null
  })
  const app = express()
  app.use(express.json(), require("cookie-parser")(), authRouter)
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => server.close())
  async function call(path, body, cookie = SESSION_COOKIE + "=" + token, method = body ? "POST" : "GET") {
    const r = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    })
    return {
      status: r.status,
      retryHeader: r.headers.get("retry-after"),
      cookies: r.headers.getSetCookie().map((c) => c.split(";")[0]),
      ...(await r.json()),
    }
  }
  return { owner, sessions, call, calls }
}
test("five guesses per account, then cooldown", async (t) => {
  const { owner } = await fixture(t)
  const attempt = () => reserve(String(owner._id))
  for (let i = 0; i < 5; i++) assert.equal(await attempt(), true)
  assert.equal(await attempt(), false)
  owner.factorUntil = new Date(0)
  assert.equal(await attempt(), true)
})
test("login requires both factors, rejects replay, recognises browsers and revokes sessions", async (t) => {
  const { call, owner, sessions, calls } = await fixture(t)
  const base = "/account/security"
  assert.equal((await call(base, undefined, "")).status, 401)
  assert.equal((await call(base + "/setup", { password: "bad", accountEmail: email })).status, 400)
  const s = await call(base + "/setup", { password, accountEmail: email })
  assert.equal(s.status, 200)
  assert.equal(
    (await call(base + "/setup", { password, accountEmail: "other@example.org" })).status,
    409,
  )
  const app = new TOTP({ secret: s.secret }),
    code = app.generate()
  assert.equal(
    (await call(base + "/enable", { accountEmail: email, ticket: s.ticket, code })).status,
    200,
  )
  assert.equal((await call(base)).status, 401)
  const login = (code, browser = "") => call("/login", { email, password, code }, browser)
  const prompt = await login()
  assert.ok(prompt.requiresFactor && !prompt.user && !prompt.cookies.length)
  assert.equal((await login(code)).status, 400)
  assert.equal(sessions.length, 0)
  const next = app.generate({ timestamp: (owner.factorStep + 1) * 30000 })
  const a = await login(next)
  assert.equal(a.status, 200)
  assert.equal((await login(next)).status, 400)
  const browser = a.cookies.find((c) => c.startsWith("meeting_browser="))
  assert.ok(browser)
  const b = await login(s.codes[0], browser)
  assert.equal(b.status, 200)
  assert.equal((await login(s.codes[0], browser)).status, 400)
  const cookie = b.cookies.join("; ")
  const data = await call(base, undefined, cookie)
  assert.equal(data.remaining, 9)
  assert.ok(data.events.some((e) => e.event === "Failed two-factor sign-in"))
  assert.ok(data.events.some((e) => e.event === "Signed in · recovery code"))
  assert.equal(calls.filter((c) => c[1].includes("New browser")).length, 1)
  assert.ok(!JSON.stringify([calls, data]).includes(s.secret))
  assert.equal(
    (await call(base + "/disable", { accountEmail: email, password, code: s.codes[1] }, cookie)).status,
    200,
  )
  assert.equal((await call(base, undefined, cookie)).status, 401)
  assert.equal(owner.factorSecret, undefined)
  assert.equal(owner.backupHashes, undefined)
})
test("password failures are private and unverified addresses receive no browser alerts", async (t) => {
  const { call, calls } = await fixture(t)
  mail.Alerts.exists.mock.mockImplementation(async () => null)
  assert.equal((await call("/login", { email, password: "incorrect" }, "")).status, 401)
  const login = await call("/login", { email, password }, "")
  assert.equal(login.status, 200)
  const page = await call("/account/security", undefined, login.cookies.join("; "))
  assert.equal(page.alerts, false)
  assert.equal(page.events[0].event, "New browser sign-in")
  assert.equal(page.events[1].event, "Failed sign-in")
  assert.equal(calls.length, 0)
})

test("password successes, prompts and code failures do not spend password attempts", async (t) => {
  const { loginLimiter } = require("../dist/services/signInLimit")
  await loginLimiter.resetKey("127.0.0.1")
  t.after(() => loginLimiter.resetKey("127.0.0.1"))
  const { owner, call } = await fixture(t)
  const login = (body) => call("/login", { email, password, ...body }, "")
  t.mock.method(require("argon2"), "verify", async (_, value) => value === password)
  for (let i = 0; i < 11; i++) assert.equal((await login({})).status, 200)
  const s = setup(email, "test")
  const app = new TOTP({secret:s.secret})
  Object.assign(owner, confirmSetup(s.ticket, "test", String(owner._id), app.generate()))
  for (let i = 0; i < 11; i++) assert.equal((await login({})).status, 202)
  assert.equal(owner.factorTries, undefined)
  for (let i = 0; i < 4; i++) assert.equal((await login({code:"bad"})).status, 400)
  const locked = await login({code:"bad"})
  assert.equal(locked.status, 429)
  assert.equal(locked.stage, "factor")
  assert.equal(String(locked.retryAfter), locked.retryHeader)
  assert.ok(locked.retryAfter > 0 && locked.retryAfter <= 300)
  owner.factorUntil = new Date(Date.now()+29000)
  const retry = await login({})
  assert.equal(retry.stage, "factor")
  assert.ok(retry.retryAfter > 0 && retry.retryAfter <= 29)
  assert.equal((await login({code:s.codes[0]})).status,429)
  assert.equal(owner.backupHashes.length,10)
  owner.factorUntil = new Date(0)
  assert.equal((await login({code:s.codes[0]})).status,200)
  assert.equal(owner.factorTries,undefined)
  for (let i = 0; i < 9; i++) {
    assert.equal((await login({password:"wrong",code:"123456"})).status,401)
  }
  assert.equal(owner.factorTries,undefined)
  assert.equal((await login({})).status,202)
  const blocked = await login({email:"unknown@example.org"})
  assert.equal(blocked.status,429)
  assert.equal(blocked.stage,"password")
  assert.equal(String(blocked.retryAfter),blocked.retryHeader)
  assert.ok(blocked.retryAfter > 0 && blocked.retryAfter <= 900)
  const again = await login({})
  assert.equal(again.status,429)
  assert.equal(again.stage,"password")
  assert.ok(again.retryAfter <= blocked.retryAfter)
})

async function privacyFixture(t) {
  const f = await fixture(t)
  const id = String(f.owner._id)
  t.mock.method(mail.Alerts.collection,"findOne",async filter=>{
    assert.equal(filter._id,id)
    return {verified:true,codeHash:"PRIVATE"}
  })
  const mid = new Types.ObjectId()
  const { Meeting } = require("../dist/models/Meeting")
  const { Workspace } = require("../dist/models/Workspace")
  const { Usage } = require("../dist/services/aiUsage")
  const { Conversation } = require("../dist/services/chats")
  const chats = [
    { owner:id, ids:[String(mid)], title:"Saved", updated:new Date(0), turns:[], lock:"PRIVATE" },
    { owner:id, ids:["missing"], title:"PRIVATE", updated:new Date(0), turns:[], until:new Date(Date.now()+120000) },
    { owner:"other", ids:[String(mid)], title:"PRIVATE", updated:new Date(0), turns:[] },
  ]
  for (const [model,rows] of [
    [Meeting,[{_id:mid,owner:id,title:"Review",audio:{filename:"PRIVATE"},members:["PRIVATE"]}]],
    [Usage,[{owner:id,feature:"Minutes",raw:"PRIVATE"}]],
    [Workspace,[{owner:id,name:"Staff",meetings:[mid],members:["PRIVATE"]}]],
    [Conversation,chats],
  ]) {
    const select = filter=>{
      assert.equal(String(filter.owner),id)
      return rows.filter(r=>r.owner===id)
    }
    t.mock.method(model,"countDocuments",async filter=>select(filter).length)
    t.mock.method(model,"find",filter=>({
      select(){return this},lean(){return this},async *cursor(){yield* select(filter)}
    }))
  }
  t.mock.method(Conversation.collection,"deleteMany",async filter=>{
    const removed=chats.filter(sift(filter))
    for(const row of removed)chats.splice(chats.indexOf(row),1)
    return {deletedCount:removed.length}
  })
  return {...f,chats}
}

test("privacy defaults, account guard, authentication and revision checks",async t=>{
  const {call,owner}=await privacyFixture(t)
  const path="/account/privacy"
  assert.equal((await call(path,undefined,"")).status,401)
  const snap=await call(path)
  assert.ok(snap.allowTeams&&snap.allowDirect&&snap.chats===2&&snap.meetings===1)
  const update={accountEmail:email,revision:0,allowDirect:false,allowTeams:true}
  // PUT uses the same test server and cookie as POST.
  assert.equal((await call(path,{...update,accountEmail:"other@example.org"},undefined,"PUT")).status,400)
  assert.equal((await call(path,update,undefined,"PUT")).revision,1)
  assert.equal(owner.blockDirectShares,true)
  assert.equal((await call(path,update,undefined,"PUT")).status,409)
})

test("personal export omits secrets, inaccessible chats and other accounts",async t=>{
  const {call,owner}=await privacyFixture(t)
  owner.knownBrowsers=["PRIVATE"]
  owner.recoveryHash="PRIVATE"
  const path="/account/privacy/export"
  assert.equal((await call(path,{accountEmail:email,password:"wrong"})).status,400)
  const file=await call(path,{accountEmail:email,password})
  assert.equal(file.status,200)
  assert.equal(file.meetings[0].title,"Review")
  assert.deepEqual(file.chats.map(c=>c.title),["Saved"])
  assert.equal(file.profile.email,email)
  assert.doesNotMatch(JSON.stringify(file),/PRIVATE|passwordHash|backupHashes|knownBrowsers|factorSecret/)
})

test("cleanup requires a fresh factor and preserves locked and unrelated chats",async t=>{
  const {call,owner,chats}=await privacyFixture(t)
  const s=setup(email,"context")
  Object.assign(owner,confirmSetup(s.ticket,"context",String(owner._id),new TOTP({secret:s.secret}).generate()))
  const path="/account/privacy/clear"
  const params={accountEmail:email,password,confirm:"CLEAR"}
  assert.equal((await call(path,{...params,confirm:"no"})).status,400)
  assert.equal((await call(path,params)).status,400)
  assert.equal(chats.length,3)
  assert.equal((await call(path,{...params,code:s.codes[0]})).chats,1)
  assert.equal(chats.length,2)
  assert.ok(chats.some(c=>c.owner==="other")&&chats.some(c=>c.until))
  owner.knownBrowsers=["example"]
  assert.equal((await call("/account/privacy/forget",{...params,code:s.codes[0]})).status,400)
  assert.equal((await call("/account/privacy/forget",{...params,code:s.codes[1]})).status,200)
  assert.equal(owner.knownBrowsers,undefined)
  assert.equal((await call("/account/privacy")).status,200)
})
