import { speechFetch } from "../services/aiUsage";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../middleware/requireAuth";
import { Meeting } from "../models/Meeting";

export const speechRouter = Router();
let retryAfter = 0;

speechRouter.post("/:meetingId/:kind", requireAuth, rateLimit({
  windowMs: 60_000,
  limit: 5,
  keyGenerator: (_req, res) => res.locals.user.id,
}), async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const useDevice = () => res.status(503).json({ fallback: "device" });
  const { meetingId, kind } = req.params;
  if (kind !== "minutes" && kind !== "recap") {
    res.sendStatus(404);
    return;
  }
  // Reject oversized requests before database access or provider billing.
  const limit = kind === "minutes" ? 2000 : 1000;
  const text = req.body?.text;
  if (typeof meetingId !== "string" || !/^[a-f\d]{24}$/i.test(meetingId) || typeof text !== "string" ||
      !text.trim() || text.length > limit) {
    res.sendStatus(400);
    return;
  }
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  const voice = process.env.ELEVENLABS_VOICE_ID?.trim();
  if (!key || !voice || Date.now() < retryAfter) {
    useDevice();
    return;
  }
  try {
    const meeting = await Meeting.findOne({
      _id: meetingId, owner: res.locals.user.id,
    }).select(kind === "minutes"
      ? "minutes minutesLanguage minutesSourceTranscript transcript recordingRevision minutesRevision"
      : "recapText recapLanguage recordingRevision recapRevision").lean();
    if (!meeting) {
      res.sendStatus(404);
      return;
    }
    const current = kind === "minutes"
      ? meeting.minutes === text && meeting.minutesLanguage === req.body.language &&
        (meeting.minutesSourceTranscript ?? "") === (meeting.transcript ?? "")
      : meeting.recapText === text && meeting.recapLanguage === req.body.language;
    const sourceRevision = kind === "minutes" ? meeting.minutesRevision : meeting.recapRevision;
    if (!current || (sourceRevision ?? 0) !== (meeting.recordingRevision ?? 0)) {
      res.sendStatus(409);
      return;
    }
    if (res.destroyed) return;
    const url = "https://api.elevenlabs.io/v1/text-to-speech/" +
      encodeURIComponent(voice) + "?output_format=mp3_44100_128";
    const response = await speechFetch(res.locals.user.id, kind, Array.from(text).length, url, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ model_id: "eleven_multilingual_v2", text }),
      signal: AbortSignal.timeout(kind === "minutes" ? 30_000 : 12_000),
    });
    if (response.headers.get("x-app-budget")==="blocked") {
      res.status(429).json({fallback:"device",budget:true});
      return;
    }
    if (!response.ok) {
      const reason = await response.text();
      if (/quota_exceeded|insufficient_credits/i.test(reason)) {
        retryAfter = Date.now() + 60 * 60_000;
      } else if (response.status === 429) {
        retryAfter = Date.now() + 60_000;
      }
      useDevice();
      return;
    }
    if (!response.headers.get("content-type")?.startsWith("audio/mpeg")) {
      useDevice();
      return;
    }
    const data = Buffer.from(await response.arrayBuffer());
    if (!data.length) {
      useDevice();
      return;
    }
    res.type("audio/mpeg").send(data);
  } catch {
    if (!res.headersSent && !res.destroyed) useDevice();
  }
});
