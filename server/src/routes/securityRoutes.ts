import { Router } from "express"
import { rateLimit } from "express-rate-limit"
import * as argon from "argon2"
import { User } from "../models/User"
import { Alerts, configured } from "../services/emailAlerts"
import { record } from "../services/securityActivity"
import {
  ready,
  setup,
  confirmSetup,
  consume,
  version,
  reserve,
  resetAttempts,
} from "../services/twoFactor"
import { SESSION_COOKIE, sessionCookieOptions } from "../config/session"

// Mounted after requireAuth and no-store middleware in accountRoutes.
export const securityRouter = Router()
securityRouter.get("/", async (_, res) => {
  const id = res.locals.user.id
  const user = await User.findOne({ _id: id, sessionVersion: version(res.locals.sessionVersion) })
    .select("email +factorSecret +backupHashes +securityEvents")
    .lean()
  if (!user) return res.sendStatus(401)
  const alerts = configured() && !!(await Alerts.exists({ _id: id, email: user.email, verified: true }))
  return res.json({
    enabled: !!user.factorSecret,
    available: ready(),
    alerts,
    remaining: user.backupHashes?.length ?? 0,
    events: (user.securityEvents ?? []).reverse(),
  })
})
securityRouter.post(
  "/:action",
  rateLimit({
    windowMs: 900000,
    limit: 15,
    message: { message: "Too many requests. Wait 15 minutes." },
  }),
  async (req, res) => {
    const id: string = res.locals.user.id,
      rev: number = res.locals.sessionVersion
    const action = req.params.action
    const context = [id, rev, res.locals.sessionId].join(":")
    const filter = { _id: id, sessionVersion: version(rev) }
    const user = await User.findOne(filter).select("email +passwordHash +factorSecret")
    if (!user) return res.sendStatus(401)
    if (req.body?.accountEmail !== user.email)
      return res.status(409).json({ message: "Account changed. Reload the page." })
    const { password, ticket, code } = req.body
    if (action === "setup" || action === "disable") {
      if (
        typeof password !== "string" ||
        !password ||
        password.length > 128 ||
        !(await argon.verify(user.passwordHash, password))
      ) {
        await record(req, id, "Security settings password rejected")
        return res.status(400).json({ message: "Check your current password." })
      }
    }
    if (action === "setup" && !user.factorSecret) {
      if (!ready()) return res.status(503).json({ message: "Authenticator setup is unavailable." })
      return res.json(setup(user.email, context))
    }
    if (typeof code !== "string" || !code || code.length > 64)
      return res.status(400).json({ message: "Enter your code." })
    if (!(await reserve(id)))
      return res.status(429).json({ message: "Too many attempts. Wait five minutes." })
    let event = ""
    if (
      action === "enable" &&
      !user.factorSecret &&
      typeof ticket === "string" &&
      ticket.length < 4096
    ) {
      const factor = confirmSetup(ticket, context, id, code.trim())
      if (
        factor &&
        (
          await User.updateOne(
            { ...filter, factorSecret: null },
            {
              $set: factor,
              $inc: { sessionVersion: 1 },
              $unset: { ...resetAttempts, recoveryHash: 1, recoverySent: 1, recoveryUntil: 1 },
            },
          )
        ).modifiedCount
      )
        event = "Two-factor authentication enabled"
    } else if (action === "disable" && user.factorSecret) {
      if (await consume(id, rev, user.factorSecret, code.trim(), true))
        event = "Two-factor authentication disabled"
    }
    if (!event) {
      await record(req, id, "Security settings code rejected")
      return res
        .status(400)
        .json({ message: "Invalid or used code. Try a fresh code or restart setup after ten minutes." })
    }
    await record(req, id, event, user.email)
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions)
    return res.json({ message: event })
  },
)
