import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { Secret, TOTP } from "otpauth"
import { User } from "../models/User"

export function ready() {
  return /^[a-f0-9]{64}$/i.test(process.env.TWO_FACTOR_KEY ?? "")
}
function key() {
  if (!ready()) throw Error("Authenticator key unavailable")
  return Buffer.from(process.env.TWO_FACTOR_KEY!, "hex")
}
function seal(value: string, context: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  cipher.setAAD(Buffer.from(context))
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url")
}
function open(value: string, context: string) {
  const raw = Buffer.from(value, "base64url")
  const cipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12))
  cipher.setAAD(Buffer.from(context))
  cipher.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString("utf8")
}
const digest = (value: string) => createHash("sha256").update(value).digest("hex")
const otp = (secret: string, label = "Meeting Assistant") =>
  new TOTP({
    issuer: "Meeting Assistant",
    label,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  })
export function setup(email: string, context: string) {
  const secret = new Secret({ size: 20 }).base32
  const codes = Array.from({ length: 10 }, () => randomBytes(16).toString("hex"))
  const pending = { secret, hashes: codes.map(digest), until: Date.now() + 600000 }
  return {
    secret,
    uri: otp(secret, email).toString(),
    codes: codes.map((c) => c.match(/.{8}/g)!.join("-")),
    ticket: seal(JSON.stringify(pending), "setup:" + context),
  }
}
export function counter(secret: string, token: string, now = Date.now()) {
  if (!/^\d{6}$/.test(token)) return null
  const delta = otp(secret).validate({ token, timestamp: now, window: 1 })
  return delta === null ? null : Math.floor(now / 30000) + delta
}
export function confirmSetup(ticket: string, context: string, id: string, code: string) {
  try {
    const { secret, hashes, until } = JSON.parse(open(ticket, "setup:" + context))
    if (until <= Date.now()) return
    const step = counter(secret, code)
    if (step === null) return
    return {
      factorSecret: seal(secret, "active:" + id),
      factorStep: step,
      backupHashes: hashes as string[],
    }
  } catch {
    return
  }
}
export const version = (n: number) => n || { $in: [null, 0] }
// Reserve a guess before checking it. All browsers share the account's five attempts.
export async function reserve(id: string) {
  return !!(await reserveWindow(id))
}
const factorLimit = 5
export async function factorLock(id: string) {
  const state = await User.findById(id).select("+factorUntil +factorTries").lean()
  return state?.factorUntil && +state.factorUntil > Date.now() && (state.factorTries ?? 0) >= factorLimit
    ? state.factorUntil : null
}

export async function reserveWindow(id: string) {
  const now = new Date()
  await User.updateOne(
    { _id: id, $or: [{ factorUntil: null }, { factorUntil: { $lte: now } }] },
    { $set: { factorUntil: new Date(+now + 300000), factorTries: 0 } },
  )
  const result = await User.findOneAndUpdate(
    { _id: id, factorUntil: { $gt: now }, factorTries: { $lt: factorLimit } },
    { $inc: { factorTries: 1 } },
    { returnDocument: "after" },
  ).select("_id +factorUntil").lean()
  return result?.factorUntil
}
export const resetAttempts = { factorTries: 1, factorUntil: 1 } as const
export async function consume(id: string, rev: number, secret: string, code: string, disable = false) {
  const base = { _id: id, sessionVersion: version(rev), factorSecret: secret }
  const remove = {
    $inc: { sessionVersion: 1 },
    $unset: {
      ...resetAttempts,
      factorSecret: 1,
      factorStep: 1,
      backupHashes: 1,
      recoveryHash: 1,
      recoveryUntil: 1,
      recoverySent: 1,
    },
  } as const
  const compact = code.replace(/[- ]/g, "").toLowerCase()
  if (/^[a-f0-9]{32}$/.test(compact)) {
    const hash = digest(compact)
    const result = await User.updateOne(
      { ...base, backupHashes: hash },
      disable ? remove : { $pull: { backupHashes: hash }, $unset: resetAttempts },
    )
    return result.modifiedCount ? "recovery" : null
  }
  const step = counter(open(secret, "active:" + id), code)
  if (step === null) return null
  const result = await User.updateOne(
    { ...base, factorStep: { $lt: step } },
    disable ? remove : { $set: { factorStep: step }, $unset: resetAttempts },
  )
  return result.modifiedCount ? "app" : null
}
