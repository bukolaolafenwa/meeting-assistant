import {validEmail} from "../services/emailAddress"
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import * as argon2 from "argon2";
import { mongo } from "mongoose";
import { User } from "../models/User";
import { randomBytes } from "node:crypto";
import { Session } from "../models/Session";
import { requireAuth } from "../middleware/requireAuth";
import {
  SESSION_COOKIE,
  SESSION_DURATION,
  sessionCookieOptions,
  hashSessionToken,
} from "../config/session";

import {accountRouter,deviceName} from "./accountRoutes";

export const authRouter = Router();
authRouter.use("/account",accountRouter);

const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many registration attempts. Try again later.",
  },
});

authRouter.post("/register", registrationLimiter, async (req, res) => {
  const { name, email, password } = req.body ?? {};

  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string"
  ) {
    res.status(400).json({
      message: "Name, email, and password are required.",
    });
    return;
  }

  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanName || cleanName.length > 100) {
    res.status(400).json({
      message: "Name must contain between 1 and 100 characters.",
    });
    return;
  }

  if (!validEmail(cleanEmail)) {
    res.status(400).json({
      message: "Please provide a valid email address.",
    });
    return;
  }

  if (password.length < 15 || password.length > 128) {
    res.status(400).json({
      message: "Password must contain between 15 and 128 characters.",
    });
    return;
  }

  try {
    const existingUser = await User.exists({ email: cleanEmail });

    if (existingUser) {
      res.status(409).json({
        message: "An account with this email already exists.",
      });
      return;
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
    });

    res.status(201).json({
      message: "Account created successfully.",
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    // Handles simultaneous registrations using the same email.
    if (error instanceof mongo.MongoServerError && error.code === 11000) {
      res.status(409).json({
        message: "An account with this email already exists.",
      });
      return;
    }

    console.error(
      "Registration failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    res.status(500).json({
      message: "Could not create your account. Please try again.",
    });
  }
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many sign-in attempts. Please try again later.",
  },
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !validEmail(email) ||
    password.length === 0 ||
    password.length > 128
  ) {
    res.status(400).json({
      message: "Please provide your email and password.",
    });
    return;
  }

  try {
    const user = await User.findOne({
      email: email.trim().toLowerCase(),
    }).select("+passwordHash +sessionVersion");

    const validPassword = user
      ? await argon2.verify(user.passwordHash, password)
      : false;

    if (!user || !validPassword) {
      // Field-specific feedback reveals account membership. Only opt in during development.
      const showField = process.env.NODE_ENV === "development" &&
        process.env.LOGIN_FIELD_ERRORS === "true";
      res.status(401).json({
        ...(showField ? { field: user ? "password" : "email" } : {}),
        message: "Invalid email or password.",
      });
      return;
    }

    // Replace this browser's previous session when signing in again.
    const previousToken: unknown = req.cookies?.[SESSION_COOKIE];

    if (
      typeof previousToken === "string" &&
      /^[a-f0-9]{64}$/.test(previousToken)
    ) {
      await Session.deleteOne({
        tokenHash: hashSessionToken(previousToken),
      });
    }

    const token = randomBytes(32).toString("hex");

    await Session.create({
      userId: user._id,
      sessionVersion: user.sessionVersion ?? 0,
      device: deviceName(req.get("user-agent") ?? ""),
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + SESSION_DURATION),
    });

    res.cookie(SESSION_COOKIE, token, {
      ...sessionCookieOptions,
      maxAge: SESSION_DURATION,
    });

    res.setHeader("Cache-Control", "no-store");

    res.json({
      message: "Signed in successfully.",
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      },
    });
  } catch {
    res.status(500).json({
      message: "Could not sign in. Please try again.",
    });
  }
});

authRouter.get("/me", requireAuth, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");

  res.json({
    user: res.locals.user,
  });
});

authRouter.post("/logout", async (req, res) => {
  try {
    const token: unknown = req.cookies?.[SESSION_COOKIE];

    if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) {
      await Session.deleteOne({
        tokenHash: hashSessionToken(token),
      });
    }

    res.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    res.setHeader("Cache-Control", "no-store");

    res.json({ message: "Signed out successfully." });
  } catch {
    res.status(500).json({
      message: "Could not sign out. Please try again.",
    });
  }
});