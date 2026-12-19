import { revisionFilter } from "../services/recording";
import { Router } from "express";
import type { RequestHandler } from "express";
import { isValidObjectId } from "mongoose";
import multer from "multer";
import path from "node:path";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Meeting } from "../models/Meeting";
import { requireAuth } from "../middleware/requireAuth";

export const audioRouter = Router();

audioRouter.use(requireAuth);
audioRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const uploadDirectory = path.resolve("uploads");
mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_req, _file, callback) => {
      callback(null, randomUUID());
    },
  }),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!file.mimetype.startsWith("audio/")) {
      callback(new Error("Please upload an audio file."));
      return;
    }

    callback(null, true);
  },
});

// Check ownership before accepting an uploaded file.
const requireOwnedMeeting: RequestHandler = async (req, res, next) => {
  const meetingId = req.params.meetingId;

  if (
    typeof meetingId !== "string" ||
    !isValidObjectId(meetingId)
  ) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  try {
    const meeting = await Meeting.exists({
      _id: meetingId,
      owner: res.locals.user.id,
    });

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    next();
  } catch {
    res.status(500).json({
      message: "Could not check meeting access.",
    });
  }
};

// Read saved recording information.
audioRouter.get("/:meetingId", requireOwnedMeeting, async (req, res) => {
  try {
    const meeting = await Meeting.findOne({
      _id: req.params.meetingId,
      owner: res.locals.user.id,
    }).select("audio recordingRevision");

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    res.json({
      recordingRevision: meeting.recordingRevision,
      audio: meeting.audio
        ? {
            originalName: meeting.audio.originalName,
            mimeType: meeting.audio.mimeType,
            size: meeting.audio.size,
          }
        : null,
    });
  } catch {
    res.status(500).json({
      message: "Could not load recording information.",
    });
  }
});

// Serve a recording only to its meeting owner.
audioRouter.get(
  "/:meetingId/file",
  requireOwnedMeeting,
  async (req, res, next) => {
    try {
      const meeting = await Meeting.findOne({
        _id: req.params.meetingId,
        owner: res.locals.user.id,
      }).select("audio recordingRevision");

      if (!meeting) {
        res.status(404).json({ message: "Meeting not found." });
        return;
      }

      if (!meeting.audio) {
        res.status(404).json({ message: "No saved recording." });
        return;
      }

      if (String(meeting.recordingRevision) !== req.query.revision) {
        res.status(409).json({ message: "Recording changed. Reload this meeting." });
        return;
      }
      res.setHeader("Content-Type", meeting.audio.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.sendFile(
        path.join(uploadDirectory, meeting.audio.filename),
        (error) => {
          if (!error) return;

          if (res.headersSent) {
            next(error);
            return;
          }

          res.status(404).json({
            message: "The saved audio file is unavailable.",
          });
        },
      );
    } catch {
      if (!res.headersSent) {
        res.status(500).json({
          message: "Could not load the recording.",
        });
      }
    }
  },
);

// Save or replace this meeting's recording.
audioRouter.put(
  "/:meetingId",
  requireOwnedMeeting,
  upload.single("audio"),
  async (req, res) => {
    const file = req.file;

    if (!file || file.size === 0) {
      if (file) {
        await unlink(file.path).catch(() => {});
      }

      res.status(400).json({
        message: "Please provide a non-empty audio recording.",
      });
      return;
    }

    let saved = false;

    try {
      const revision = Number(req.get("X-Recording-Revision"));
      const match = revisionFilter(revision);
      if (!match) {
        res.status(400).json({ message: "Recording revision required." });
        return;
      }
      // Return the previous document so its old file can be removed.
      const previous = await Meeting.findOneAndUpdate(
        {
          _id: req.params.meetingId,
          owner: res.locals.user.id,
          ...match,
        },
        {
          $inc: { recordingRevision: 1 },
          $set: {
            cleanupPending: false,
            minutesReviewedVersion: "",
            segments: [],
            audio: {
              filename: file.filename,
              originalName: file.originalname,
              mimeType: file.mimetype,
              size: file.size,
            },
          },
        },
        {
          new: false,
          runValidators: true,
        },
      ).select("audio");

      if (!previous) {
        res.status(409).json({ message: "Recording changed. Reload this meeting." });
        return;
      }

      saved = true;

      if (previous.audio?.filename) {
        await unlink(
          path.join(uploadDirectory, previous.audio.filename),
        ).catch(() => {
          console.error("Could not remove replaced meeting audio.");
        });
      }

      res.json({
        recordingRevision: revision + 1,
        message: "Recording saved to your account.",
      });
    } catch {
      res.status(500).json({
        message: "Could not save the recording.",
      });
    } finally {
      if (!saved) {
        await unlink(file.path).catch(() => {
          console.error("Could not remove an unsuccessful upload.");
        });
      }
    }
  },
);