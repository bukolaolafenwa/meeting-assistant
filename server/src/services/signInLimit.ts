import type { Response } from "express"
import { rateLimit, type AugmentedRequest } from "express-rate-limit"

export function retryLater(res: Response, stage: "password" | "factor", until: Date) {
  const retryAfter = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000))
  const message = stage === "password"
    ? "Too many unsuccessful sign-in attempts."
    : "Too many incorrect verification codes."
  return res.set("Cache-Control", "no-store").set("Retry-After", String(retryAfter))
    .status(429).json({ stage, retryAfter, message })
}

const windowMs = 15 * 60 * 1000
export const loginLimiter = rateLimit({
  windowMs,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Reserve in-flight requests, then keep only actual credential failures.
  // Sending a code must never exempt an incorrect password.
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.locals.passwordFailed !== true,
  handler(req, res) {
    const { resetTime } = (req as AugmentedRequest).rateLimit
    return retryLater(res, "password", resetTime ?? new Date(Date.now() + windowMs))
  },
})
