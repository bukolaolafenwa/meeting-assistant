import type { RequestHandler } from "express";
import { Session } from "../models/Session";
import { User } from "../models/User";
import {
  SESSION_COOKIE,
  hashSessionToken,
  sessionCookieOptions,
} from "../config/session";

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];

  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    res.status(401).json({ message: "Please sign in." });
    return;
  }

  try {
    const session = await Session.findOne({
      tokenHash: hashSessionToken(token),
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      res.clearCookie(SESSION_COOKIE, sessionCookieOptions);
      res.status(401).json({
        message: "Your session has expired. Please sign in again.",
      });
      return;
    }

    const user = await User.findById(session.userId).select(
      "_id name email +sessionVersion",
    );

    if (!user || (user.sessionVersion ?? 0) !== (session.sessionVersion ?? 0)) {
      await Session.deleteOne({ _id: session._id });
      res.clearCookie(SESSION_COOKIE, sessionCookieOptions);
      res.status(401).json({ message: "Please sign in again." });
      return;
    }

    res.locals.sessionId = String(session._id);
    res.locals.sessionVersion = user.sessionVersion ?? 0;
    res.locals.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
    };

    next();
  } catch {
    res.status(500).json({
      message: "Could not verify your session. Please try again.",
    });
  }
};