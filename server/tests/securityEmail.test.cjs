const test=require("node:test")
const assert=require("node:assert/strict")
const {securityEmail,activity}=require("../dist/services/securityEmail")
const details={email:"person@example.org",at:Date.parse("2026-12-31T23:05:00Z"),
  ...activity({ip:"::ffff:192.0.2.15",get:()=>"Macintosh Chrome/120"})}
for(const [kind,code,minutes] of [["verify","12345678",10],["reset","a1".repeat(16),15]]){
  test(kind+" sends selectable code in both formats, with masked activity and Lagos time",()=>{
    const mail=securityEmail({...details,kind,code})
    for(const body of [mail.htmlContent,mail.textContent]){
      assert.equal(body.split(code).length,2)
      assert.ok(body.includes(minutes+" minutes"))
      assert.match(body,/1 Jan 2027.*00:05 WAT/)
      assert.match(body,/Chrome on Mac/)
      assert.match(body,/192\.0\.2\.x/)
      assert.doesNotMatch(body,/192\.0\.2\.15|person@example.org|<script|href=|src=/)
    }
    assert.ok(!mail.subject.includes(code))
    assert.throws(()=>securityEmail({...details,kind,code:"<bad>"}))
  })
}
test("password change alert carries no OTP and escapes account details",()=>{
  const mail=securityEmail({...details,kind:"changed",email:"<a@<img>.test"})
  assert.doesNotMatch(mail.htmlContent,/<img|Verification code|Password reset code|Single use/)
  assert.match(mail.htmlContent,/&lt;img&gt;/)
  assert.match(mail.textContent,/signed you out/)
})
test("no guessed network address for missing IP",()=>{
  assert.equal(activity({get:()=>undefined}).network,"")
  assert.equal(activity({ip:"::1",get:()=>undefined}).network,"Local device")
})
