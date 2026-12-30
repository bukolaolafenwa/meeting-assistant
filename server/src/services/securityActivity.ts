import { randomBytes } from "node:crypto"
import type { Request, Response } from "express"
import { User } from "../models/User"
import { activity } from "./securityEmail"
import { Alerts, configured, deliver } from "./emailAlerts"
import { hashSessionToken, sessionCookieOptions } from "../config/session"

export async function record(req: Request, id: string, event: string, alertEmail?: string) {
  if (!id) return
  const entry = { at: new Date(), event, ...activity(req) }
  try {
    await User.updateOne({ _id: id }, { $push: { securityEvents: { $each: [entry], $slice: -50 } } })
  } catch {
    console.warn("Security history write failed.")
  }
  if (!alertEmail || !configured()) return
  const email = alertEmail
  void (async () => {
    if (!(await Alerts.exists({ _id: id, email, verified: true }))) return
    const time = entry.at.toLocaleString("en-GB", { timeZone: "Africa/Lagos" })
    const text = [
      event,
      time + " WAT",
      entry.device,
      entry.network,
      "If this was you, no action is needed. Otherwise open Meeting Assistant, review active sessions and change your password. Never share sign-in codes.",
    ]
      .filter(Boolean)
      .join("\n\n")
    if (!(await deliver(email, "Meeting Assistant · " + event, text)))
      console.warn("Security alert delivery unconfirmed.")
  })().catch(() => console.warn("Could not send security alert."))
}

// Recognition only suppresses repeat email. It never replaces authentication.
export async function signedIn(
  req: Request,
  res: Response,
  id: string,
  email: string,
  known: string[],
  method: string,
) {
  const name = "meeting_browser"
  const old = req.cookies?.[name]
  const recognised =
    typeof old === "string" && /^[a-f0-9]{64}$/.test(old) && known.includes(hashSessionToken(old))
  if (!recognised) {
    const token = randomBytes(32).toString("hex")
    await User.updateOne(
      { _id: id },
      { $push: { knownBrowsers: { $each: [hashSessionToken(token)], $slice: -12 } } },
    )
    res.cookie(name, token, { ...sessionCookieOptions, maxAge: 90 * 86400000 })
  }
  const event = (recognised ? "Signed in" : "New browser sign-in") + method
  await record(req, id, event, !recognised || method.includes("recovery") ? email : undefined)
}
