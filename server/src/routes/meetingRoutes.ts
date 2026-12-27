import { reserve, schedule, ScheduleConflict } from "../services/schedule";
import { keepAssignments, parseActions } from "../services/actions";
import { cleanPassages, cleanupFailure } from "../services/cleanup";
import { rateLimit } from "express-rate-limit";
import { editFilter, revisionFilter, parseSegments } from "../services/recording";
import { Router } from "express";
import { isValidObjectId } from "mongoose";
import { Meeting } from "../models/Meeting";
import { requireAuth } from "../middleware/requireAuth";

export const meetingRouter = Router();

meetingRouter.use(requireAuth);

function toMeetingResponse(meeting: {
  _id: { toString(): string };
  title: string;
  date: string;
  startTime?:string; endTime?:string; remindMinutes?:number; scheduleVersion?:number;
  attendees: string;
  agenda: string;
}) {
  return {
    id: meeting._id.toString(),
    title: meeting.title,
    date: meeting.date,
    startTime:meeting.startTime ?? "", endTime:meeting.endTime ?? "",
    remindMinutes:meeting.remindMinutes ?? 0, scheduleVersion:meeting.scheduleVersion ?? 0,
    attendees: meeting.attendees,
    agenda: meeting.agenda,
  };
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

// Create a meeting owned by the signed-in user.
meetingRouter.post("/", async (req, res) => {
  const { title, date, attendees = "", agenda = "" } = req.body ?? {};

  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.trim().length > 200 ||
    typeof date !== "string" ||
    !isCalendarDate(date) ||
    typeof attendees !== "string" ||
    attendees.length > 5000 ||
    typeof agenda !== "string" ||
    agenda.length > 10000
  ) {
    res.status(400).json({
      message:
        "Provide a title, valid meeting date, and text within the allowed lengths.",
    });
    return;
  }

  try {
    const plan = schedule(date,req.body);
    if (!plan) return res.status(400).json({message:"Check the start and end times, reminder and repeat count."});
    const owner=res.locals.user.id;
    const records=plan.dates.map(day=>({
      owner,title:title.trim(),date:day,attendees:attendees.trim(),agenda:agenda.trim(),
      startTime:plan.startTime,endTime:plan.endTime,remindMinutes:plan.remindMinutes,
    }));
    // A failed series must not leave a partial set of meetings.
    const created=await reserve(owner,plan,undefined,async session=>
      session ? Meeting.insertMany(records,{session,ordered:true}) : [await Meeting.create(records[0])]);
    const meetings=created.map(toMeetingResponse);
    res.status(201).json({meeting:meetings[0],meetings});
  } catch (error) {
    if(error instanceof ScheduleConflict) return res.status(409).json({message:error.message});
    if((error as {code?:number}).code===20)
      return res.status(503).json({message:"Timed and repeating meetings require MongoDB Atlas or a replica set."});
    res.status(500).json({
      message: "Could not create the meeting.",
    });
  }
});


// List or search only the signed-in user's meetings.
meetingRouter.get("/", async (req, res) => {
  const rawQuery = req.query.q;

  if (
    rawQuery !== undefined &&
    (typeof rawQuery !== "string" || rawQuery.length > 200)
  ) {
    res.status(400).json({
      message: "Search must be text containing at most 200 characters.",
    });
    return;
  }

  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";

  // Escape special characters so search treats them as ordinary text.
  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const searchFields = [
    "title",
    "date",
    "attendees",
    "agenda",
    "transcript",
    "minutes",
    "recapText",
  ];

  try {
    const meetings = await Meeting.find({
      owner: res.locals.user.id,
      ...(query
        ? {
            $or: searchFields.map((field) => ({
              [field]: {
                $regex: escapedQuery,
                $options: "i",
              },
            })),
          }
        : {}),
    })
      .select("title date attendees agenda startTime endTime remindMinutes scheduleVersion")
      .sort({ createdAt: -1 });

    res.setHeader("Cache-Control", "no-store");

    res.json({
      meetings: meetings.map(toMeetingResponse),
    });
  } catch {
    res.status(500).json({
      message: "Could not load meetings.",
    });
  }
});

// List only the signed-in user's meetings.
// meetingRouter.get("/", async (_req, res) => {
//   try {
//     const meetings = await Meeting.find({
//       owner: res.locals.user.id,
//     }).sort({ createdAt: -1 });

//     res.setHeader("Cache-Control", "no-store");

//     res.json({
//       meetings: meetings.map(toMeetingResponse),
//     });
//   } catch {
//     res.status(500).json({
//       message: "Could not load meetings.",
//     });
//   }
// });

// One owner-scoped query. Keep recordings, transcripts and private notes out of the response.
meetingRouter.get("/action-dashboard", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const meetings = await Meeting.find({
    owner: res.locals.user.id, "actions.0": { $exists: true },
  }).select("title date actionVersion actions.id actions.task actions.owner actions.deadline actions.due actions.status").lean();
  return res.json({ tasks: meetings.flatMap(meeting => meeting.actions.map(action => ({
    meetingId: String(meeting._id), title: meeting.title, date: meeting.date,
    version: meeting.actionVersion ?? 0, id: action.id, task: action.task,
    owner: action.owner ?? "", deadline: action.deadline ?? "", due: action.due ?? "", status: action.status,
  }))) });
});

// Use the same revision as the meeting editor. Only the selected status may change.
meetingRouter.patch("/:meetingId/actions/:actionId/status", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { meetingId, actionId } = req.params;
  const { status, version } = req.body ?? {};
  const check = editFilter("actionVersion", version);
  if (!isValidObjectId(meetingId) || !/^[\w-]{1,64}$/.test(actionId) ||
      !check || version === undefined || !["Open", "In progress", "Done"].includes(status)) {
    return res.status(400).json({ message: "Invalid task, status or revision." });
  }
  const doc = await Meeting.findOneAndUpdate({
    _id: meetingId, owner: res.locals.user.id, "actions.id": actionId, ...check,
  }, {
    $set: { "actions.$.status": status }, $inc: { actionVersion: 1 },
  }, { returnDocument: "after", runValidators: true }).select("actionVersion");
  if (!doc) return res.status(409).json({ message: "Refresh tasks before trying again." });
  return res.json({ version: doc.actionVersion });
});

// Open a meeting only if it belongs to the signed-in user.
meetingRouter.get("/:meetingId", async (req, res) => {
  const { meetingId } = req.params;

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  try {
    const meeting = await Meeting.findOne({
      _id: meetingId,
      owner: res.locals.user.id,
    });

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      meeting: toMeetingResponse(meeting),
    });
  } catch {
    res.status(500).json({
      message: "Could not load the meeting.",
    });
  }
});

// Load a transcript only if the meeting belongs to this user.
meetingRouter.get("/:meetingId/transcript", async (req, res) => {
  const { meetingId } = req.params;

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  try {
    const meeting = await Meeting.findOne({
      _id: meetingId,
      owner: res.locals.user.id,
    }).select("transcriptVersion cleanupPending transcript segments recordingRevision transcriptRevision");

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      recordingRevision: meeting.recordingRevision,
      version: meeting.transcriptVersion ?? 0,
      cleanupPending: meeting.cleanupPending === true,
      transcriptRevision: meeting.transcriptRevision,
      segments: meeting.segments,
      transcript: meeting.transcript ?? "",
    });
  } catch {
    res.status(500).json({
      message: "Could not load the transcript.",
    });
  }
});

meetingRouter.post("/:meetingId/transcript/clean", rateLimit({
  message: { code: "APP_LIMIT", message: "Wait one minute before requesting another cleanup." },
  windowMs: 60000, limit: 3, keyGenerator: (_req, res) => res.locals.user.id,
}), async (req, res) => {
  res.set("Cache-Control", "no-store");
  const match = revisionFilter(req.body?.recordingRevision);
  const input = parseSegments(req.body?.segments);
  if (!match || !input?.length || !isValidObjectId(req.params.meetingId)) {
    res.sendStatus(400);
    return;
  }
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  let reading = true;
  try {
    const meeting = await Meeting.findOne({
      _id: req.params.meetingId, owner: res.locals.user.id, ...match,
    }).select("segments recordingRevision transcriptRevision");
    if (!meeting || meeting.recordingRevision !== meeting.transcriptRevision ||
        meeting.segments.length !== input.length || input.some((row, index) => {
          const saved = meeting.segments[index];
          return row.text !== saved.text || row.start !== saved.start || row.end !== saved.end;
        })) {
      res.status(409).json({ message: "Save the current recording and transcript before cleanup." });
      return;
    }
    if (!process.env.GROQ_API_KEY) {
      res.status(503).json({ message: "Groq is unavailable. You can still edit manually." });
      return;
    }
    reading = false;
    const lines = await cleanPassages(input.map(row => row.text), process.env.GROQ_API_KEY, controller.signal, res.locals.user.id);
    res.json({ lines });
  } catch (error) {
    if (res.destroyed || controller.signal.aborted) return;
    const failure = reading
      ? { status: 503, code: "CLEAN_DATABASE", message: "Could not load the saved passages. Check MongoDB." }
      : cleanupFailure(error);
    console.warn("Transcript cleanup:", failure.code);
    res.status(failure.status).json({ code: failure.code, message: failure.message });
  }
});

// Save a transcript only if the meeting belongs to this user.
meetingRouter.put("/:meetingId/transcript", async (req, res) => {
  const { meetingId } = req.params;
  const { transcript } = req.body ?? {};

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  if (
    typeof transcript !== "string" ||
    transcript.length > 100000
  ) {
    res.status(400).json({
      message: "The transcript must contain at most 100,000 characters.",
    });
    return;
  }

  const edits = editFilter("transcriptVersion", req.body?.version);
  if (!edits) {
    res.status(400).json({ message: "Invalid edit version." });
    return;
  }
  const revision = req.body?.recordingRevision;
  const match = revisionFilter(revision);
  if (!match) {
    res.status(400).json({ message: "Recording revision required." });
    return;
  }
  const segments = parseSegments(req.body?.segments ?? []);
  if (!segments) {
    res.status(400).json({ message: "Invalid timestamped transcript." });
    return;
  }
  try {
    const meeting = await Meeting.findOneAndUpdate(
      {
        _id: meetingId,
        owner: res.locals.user.id,
        ...match,
        ...edits,
      },
      {
        $inc: { transcriptVersion: 1 },
        $set: { transcript, segments, cleanupPending: req.body.cleanupPending === true, transcriptRevision: revision },
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("transcript transcriptVersion");

    if (!meeting) {
      res.status(409).json({ message: "Recording or text changed elsewhere. Copy your edits and reload this meeting." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      version: meeting.transcriptVersion,
      message: "Transcript saved.",
      transcript: meeting.transcript ?? "",
    });
  } catch {
    res.status(500).json({
      message: "Could not save the transcript.",
    });
  }
});

// Load saved minutes belonging to the signed-in user.
meetingRouter.get("/:meetingId/minutes", async (req, res) => {
  const { meetingId } = req.params;

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  try {
    const meeting = await Meeting.findOne({
      _id: meetingId,
      owner: res.locals.user.id,
    }).select(
      "minutesVersion minutesRevision minutes minutesSourceTranscript minutesLanguage minutesReviewedVersion",
    );

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      version: meeting.minutesVersion ?? 0,
      minutesRevision: meeting.minutesRevision,
      minutes: meeting.minutes ?? "",
      sourceTranscript: meeting.minutesSourceTranscript ?? "",
      minutesLanguage: meeting.minutesLanguage ?? "English",
      reviewedVersion: meeting.minutesReviewedVersion ?? "",
    });
  } catch {
    res.status(500).json({
      message: "Could not load saved minutes.",
    });
  }
});

// Save draft or reviewed minutes belonging to the signed-in user.
meetingRouter.put("/:meetingId/minutes", async (req, res) => {
  const { meetingId } = req.params;

  const {
    minutes,
    sourceTranscript,
    minutesLanguage,
    markReviewed,
  } = req.body ?? {};

  const languages = [
    "English",
    "French",
    "Spanish",
    "Portuguese",
    "German",
  ];

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  if (
    typeof minutes !== "string" ||
    minutes.length > 100000 ||
    typeof sourceTranscript !== "string" ||
    sourceTranscript.length > 100000 ||
    typeof minutesLanguage !== "string" ||
    !languages.includes(minutesLanguage) ||
    typeof markReviewed !== "boolean"
  ) {
    res.status(400).json({
      message: "Provide valid minutes, source transcript, and language.",
    });
    return;
  }

  if (markReviewed && !minutes.trim()) {
    res.status(400).json({
      message: "Empty minutes cannot be marked as reviewed.",
    });
    return;
  }

  const reviewedVersion = markReviewed
    ? JSON.stringify({
        minutes,
        sourceTranscript,
        minutesLanguage,
      })
    : "";

  const edits = editFilter("minutesVersion", req.body?.version);
  if (!edits) {
    res.status(400).json({ message: "Invalid edit version." });
    return;
  }
  const revision = req.body?.recordingRevision;
  const match = revisionFilter(revision);
  if (!match) {
    res.status(400).json({ message: "Recording revision required." });
    return;
  }
  try {
    // When reviewing, the saved transcript must still match the source.
    const meeting = await Meeting.findOneAndUpdate(
      {
        _id: meetingId,
        owner: res.locals.user.id,
        ...match,
        ...edits,
        ...(revision > 0 ? { transcriptRevision: revision } : {}),
        ...(markReviewed || req.body.automatic === true ? { transcript: sourceTranscript } : {}),
      },
      {
        $inc: { minutesVersion: 1 },
        $set: {
          minutes,
          minutesRevision: revision,
          minutesSourceTranscript: sourceTranscript,
          minutesLanguage,
          minutesReviewedVersion: reviewedVersion,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("_id minutesVersion");

    if (!meeting) {
      const ownedMeeting = await Meeting.exists({
        _id: meetingId,
        owner: res.locals.user.id,
      });

      if (!ownedMeeting) {
        res.status(404).json({ message: "Meeting not found." });
        return;
      }

      res.status(409).json({
        message:
          "The recording or transcript changed. Reload the meeting. Save the current transcript and generate minutes again before marking them as reviewed.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      version: meeting.minutesVersion,
      message: markReviewed
        ? "Minutes saved and marked as reviewed."
        : "Draft minutes saved to your account.",
      reviewedVersion,
    });
  } catch {
    res.status(500).json({
      message: "Could not save the minutes.",
    });
  }
});


// Load the signed-in user's meeting recap.
meetingRouter.get("/:meetingId/recap", async (req, res) => {
  const { meetingId } = req.params;

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  try {
    const meeting = await Meeting.findOne({
      _id: meetingId,
      owner: res.locals.user.id,
    }).select("recapVersion recapRevision recapText recapSourceMinutes recapLanguage");

    if (!meeting) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      version: meeting.recapVersion ?? 0,
      recapRevision: meeting.recapRevision,
      recap: {
        text: meeting.recapText ?? "",
        sourceMinutes: meeting.recapSourceMinutes ?? "",
        language: meeting.recapLanguage ?? "English",
      },
    });
  } catch {
    res.status(500).json({
      message: "Could not load the recap.",
    });
  }
});

// Save the signed-in user's meeting recap.
meetingRouter.put("/:meetingId/recap", async (req, res) => {
  const { meetingId } = req.params;
  const { text, sourceMinutes, language } = req.body ?? {};

  const languages = [
    "English",
    "French",
    "Spanish",
    "Portuguese",
    "German",
  ];

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  if (
    typeof text !== "string" ||
    text.length > 100000 ||
    typeof sourceMinutes !== "string" ||
    sourceMinutes.length > 100000 ||
    typeof language !== "string" ||
    !languages.includes(language)
  ) {
    res.status(400).json({
      message: "Provide valid recap text, source minutes, and language.",
    });
    return;
  }

  const edits = editFilter("recapVersion", req.body?.version);
  if (!edits) {
    res.status(400).json({ message: "Invalid edit version." });
    return;
  }
  const revision = req.body?.recordingRevision;
  const match = revisionFilter(revision);
  if (!match) {
    res.status(400).json({ message: "Recording revision required." });
    return;
  }
  try {
    const meeting = await Meeting.findOneAndUpdate(
      {
        _id: meetingId,
        owner: res.locals.user.id,
        ...match,
        ...edits,
        ...(req.body.automatic === true ? { minutes: sourceMinutes, minutesRevision: revision, minutesLanguage: language as (typeof Meeting)["prototype"]["minutesLanguage"] } : {}),
      },
      {
        $inc: { recapVersion: 1 },
        $set: {
          recapRevision: revision,
          recapText: text,
          recapSourceMinutes: sourceMinutes,
          recapLanguage: language,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    ).select("_id recapVersion");

    if (!meeting) {
      res.status(409).json({ message: "Recording or text changed elsewhere. Copy your edits and reload this meeting." });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    res.json({
      version: meeting.recapVersion,
      message: "Recap saved to your account.",
    });
  } catch {
    res.status(500).json({
      message: "Could not save the recap.",
    });
  }
});

// Update meeting details belonging to the signed-in user.
meetingRouter.patch("/:meetingId", async (req, res) => {
  const { meetingId } = req.params;
  const { title, date, attendees, agenda } = req.body ?? {};

  if (!isValidObjectId(meetingId)) {
    res.status(404).json({ message: "Meeting not found." });
    return;
  }

  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.trim().length > 200 ||
    typeof date !== "string" ||
    !isCalendarDate(date) ||
    typeof attendees !== "string" ||
    attendees.length > 5000 ||
    typeof agenda !== "string" ||
    agenda.length > 10000
  ) {
    res.status(400).json({
      message: "Provide a title, valid date, and details within the allowed lengths.",
    });
    return;
  }

  const details = {
    title: title.trim(),
    date,
    attendees: attendees.trim(),
    agenda: agenda.trim(),
  };

  try {
    const existing = await Meeting.findOne({
      _id: meetingId,
      owner: res.locals.user.id,
    }).select("title date attendees agenda startTime endTime remindMinutes scheduleVersion");

    if (!existing) {
      res.status(404).json({ message: "Meeting not found." });
      return;
    }

    const plan=schedule(date,{
      startTime:existing.startTime,endTime:existing.endTime,remindMinutes:existing.remindMinutes,
      ...req.body,
    },true);
    if(!plan) return res.status(400).json({message:"Check the meeting times and reminder."});
    const current=existing.scheduleVersion ?? 0;
    if ((req.body.scheduleVersion ?? 0)!==current)
      return res.status(409).json({message:"Meeting changed in another tab. Refresh before editing."});
    const slotChanged=existing.date!==date || existing.startTime!==plan.startTime || existing.endTime!==plan.endTime;
    const changed =
      existing.title !== details.title ||
      existing.date !== details.date ||
      existing.attendees !== details.attendees ||
      existing.agenda !== details.agenda;

    if (!changed && !slotChanged && existing.remindMinutes===plan.remindMinutes) {
      res.setHeader("Cache-Control", "no-store");
      res.json({ meeting: toMeetingResponse(existing) });
      return;
    }

    const updated = await reserve(res.locals.user.id,plan,meetingId,async session=>Meeting.findOneAndUpdate(
      {
        _id: meetingId,
        owner: res.locals.user.id,
        ...editFilter("scheduleVersion",current),
        title: existing.title,
        date: existing.date,
        attendees: existing.attendees,
        agenda: existing.agenda,
      },
      {
        $set: {
          ...details,
          startTime:plan.startTime,endTime:plan.endTime,remindMinutes:plan.remindMinutes,
          scheduleVersion:current+1,
          ...(changed || slotChanged ? {minutesReviewedVersion:""} : {}),
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
        session,
      },
    ));

    if (!updated) {
      res.status(409).json({
        message:
          "Meeting details changed elsewhere. Reopen the meeting before editing again.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");
    res.json({ meeting: toMeetingResponse(updated) });
  } catch (error) {
    if(error instanceof ScheduleConflict) return res.status(409).json({message:error.message});
    if((error as {code?:number}).code===20)
      return res.status(503).json({message:"Timed and repeating meetings require MongoDB Atlas or a replica set."});
    res.status(500).json({
      message: "Could not update meeting details.",
    });
  }
});
// Tasks belong to the meeting and survive reprocessing and recording changes.
meetingRouter.get("/:meetingId/actions", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const _id = req.params.meetingId;
  if (!isValidObjectId(_id)) return res.sendStatus(404);
  const doc = await Meeting.findOne({ _id, owner: res.locals.user.id }).select("actions actionVersion");
  if (!doc) return res.sendStatus(404);
  return res.json({ items: doc.actions ?? [], version: doc.actionVersion ?? 0 });
});

meetingRouter.put("/:meetingId/actions", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const _id = req.params.meetingId;
  if (!isValidObjectId(_id)) return res.sendStatus(404);
  const actions = parseActions(req.body?.items);
  const check = editFilter("actionVersion", req.body?.version);
  if (req.body?.version === undefined || !actions || !check) return res.status(400).json({
    message: "Check task names, dates and the 150 item limit."
  });
  const key={ _id, owner: res.locals.user.id, ...check };
  const before=await Meeting.findOne(key).select("actions");
  if(!before) return res.status(409).json({message:"Tasks changed. Refresh before editing."});
  const doc = await Meeting.findOneAndUpdate(key,
    { $set: { actions:keepAssignments(actions,before.actions??[]) }, $inc: { actionVersion: 1 } }, { new: true, runValidators: true })
    .select("actionVersion");
  if (!doc) return res.status(409).json({ message: "Tasks changed elsewhere. Copy your edits before reloading." });
  return res.json({ version: doc.actionVersion });
});
