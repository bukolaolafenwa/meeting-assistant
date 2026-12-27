import { mode, publicInfo, copyToGrid, discardGrid, gridStream, localPath, type AudioRef } from "../services/audioStore";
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

// The client requests a revision. Storage paths and GridFS IDs never come from the client.
audioRouter.get("/:meetingId/history", requireOwnedMeeting, async (req,res)=>{
  const doc = await Meeting.findOne({_id:req.params.meetingId,owner:res.locals.user.id})
    .select("audio audioHistory recordingRevision");
  if (!doc) return res.sendStatus(404);
  const entries = doc.audioHistory.map(row=>({revision:row.revision,...publicInfo(row.audio)})).reverse();
  if (doc.audio) entries.unshift({revision:doc.recordingRevision,...publicInfo(doc.audio)});
  res.json({mode:mode(),current:doc.recordingRevision,entries});
});

export async function sendAudio(audio:AudioRef,res:import("express").Response) {
  res.setHeader("Content-Type",audio.mimeType);
  res.setHeader("X-Content-Type-Options","nosniff");
  if (audio.gridId) {
    res.setHeader("Accept-Ranges","bytes");
    const ranges=res.req.range(audio.size);
    if (ranges===-1) {
      res.setHeader("Content-Range","bytes */"+audio.size);
      res.status(416).end();
      return;
    }
    const part=Array.isArray(ranges) && ranges.type==="bytes" && ranges.length===1 ? ranges[0] : null;
    if (part) {
      res.status(206);
      res.setHeader("Content-Range",`bytes ${part.start}-${part.end}/${audio.size}`);
    }
    const start=part?.start ?? 0;
    const end=part ? part.end+1 : audio.size;
    res.setHeader("Content-Length",String(end-start));
    const stream=gridStream(audio.gridId,start,end);
    stream.on("error",()=>{
      if (res.headersSent) res.destroy();
      else { res.removeHeader("Content-Length"); res.status(503).end(); }
    });
    res.on("close",()=>stream.destroy());
    stream.pipe(res);
  } else {
    res.sendFile(localPath(audio.filename),error=>{
      if (!error) return;
      if (res.headersSent) res.destroy();
      else res.status(404).end();
    });
  }
}

audioRouter.get("/:meetingId/file",requireOwnedMeeting,async(req,res)=>{
  const doc=await Meeting.findOne({_id:req.params.meetingId,owner:res.locals.user.id})
    .select("audio recordingRevision");
  if (!doc?.audio) return res.sendStatus(404);
  if (String(doc.recordingRevision)!==req.query.revision)
    return res.status(409).json({message:"Recording changed. Reload this meeting."});
  await sendAudio(doc.audio,res);
});

audioRouter.get("/:meetingId/history/:revision",requireOwnedMeeting,async(req,res)=>{
  const doc=await Meeting.findOne({_id:req.params.meetingId,owner:res.locals.user.id})
    .select("audioHistory");
  const entry=doc?.audioHistory.find(row=>String(row.revision)===req.params.revision);
  if (!entry) return res.sendStatus(404);
  await sendAudio(entry.audio,res);
});

// Explicit migration leaves the original local file untouched.
audioRouter.post("/:meetingId/history/:revision/copy",requireOwnedMeeting,async(req,res)=>{
  if (mode()!=="gridfs") return res.sendStatus(403);
  const key={_id:req.params.meetingId,owner:res.locals.user.id};
  const doc=await Meeting.findOne(key).select("audio audioHistory recordingRevision");
  if (!doc) return res.sendStatus(404);
  const current=String(doc.recordingRevision)===req.params.revision;
  const index=doc.audioHistory.findIndex(row=>String(row.revision)===req.params.revision);
  const audio=current?doc.audio:doc.audioHistory[index]?.audio;
  if (!audio) return res.sendStatus(404);
  if (audio.gridId) return res.sendStatus(204);
  const id=await copyToGrid(audio);
  const prefix=current?"audio":"audioHistory."+index+".audio";
  const result=await Meeting.updateOne({...key,...revisionFilter(doc.recordingRevision),
    [prefix+".filename"]:audio.filename,[prefix+".gridId"]:null},
    {$set:{[prefix+".gridId"]:id}});
  if (!result.modifiedCount) {
    await discardGrid(id);
    return res.sendStatus(409);
  }
  return res.sendStatus(204);
});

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
    let uncertain = false;
    let gridId: string | undefined;

    try {
      const revision = Number(req.get("X-Recording-Revision"));
      const match = revisionFilter(revision);
      if (!match) {
        res.status(400).json({ message: "Recording revision required." });
        return;
      }
      const key = {_id:req.params.meetingId,owner:res.locals.user.id,...match};
      const existing = await Meeting.findOne(key).select("audio");
      if (!existing) {
        res.status(409).json({message:"Recording changed. Reload this meeting."});
        return;
      }
      const audio = {filename:file.filename, originalName:file.originalname,
        size:file.size, mimeType:file.mimetype, savedAt:new Date()};
      if (mode()==="gridfs") gridId=await copyToGrid(audio);
      // Do not delete an upload if the database may have committed it before disconnecting.
      uncertain = true;
      const previous = await Meeting.findOneAndUpdate(
        {...key, ...(existing.audio ? {"audio.gridId":existing.audio.gridId ?? null} : {})},
        {
          ...(existing.audio ? {$push:{audioHistory:{revision,audio:existing.audio}}} : {}),
          $inc: { recordingRevision: 1 },
          $set: {
            cleanupPending: false,
            minutesReviewedVersion: "",
            segments: [],
            audio: {...audio,gridId},
          },
        },
        {
          returnDocument: "before",
          runValidators: true,
        },
      ).select("audio");

      uncertain = false;
      if (!previous) {
        res.status(409).json({ message: "Recording changed. Reload this meeting." });
        return;
      }

      saved = true;

      res.json({
        recordingRevision: revision + 1,
        message: "Recording saved to your account.",
      });
    } catch {
      res.status(500).json({
        message: "Could not save the recording.",
      });
    } finally {
      if (gridId && !saved && !uncertain) await discardGrid(gridId).catch(()=>console.error("Grid cleanup failed"));
      if (gridId || (!saved && !uncertain)) {
        await unlink(file.path).catch(() => {
          console.error("Could not remove an unsuccessful upload.");
        });
      }
    }
  },
);