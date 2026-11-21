import type { CookieOptions } from "express";
import { createHash } from "node:crypto";

export const SESSION_COOKIE = "meeting_session";

export const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;

export const sessionCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}