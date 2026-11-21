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
  attendees: string;
  agenda: string;
}) {
  return {
    id: meeting._id.toString(),
    title: meeting.title,
    date: meeting.date,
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
    const meeting = await Meeting.create({
      owner: res.locals.user.id,
      title: title.trim(),
      date,
      attendees: attendees.trim(),
      agenda: agenda.trim(),
    });

    res.status(201).json({
      meeting: toMeetingResponse(meeting),
    });
  } catch {
    res.status(500).json({
      message: "Could not create the meeting.",
    });
  }
});

// List only the signed-in user's meetings.
meetingRouter.get("/", async (_req, res) => {
  try {
    const meetings = await Meeting.find({
      owner: res.locals.user.id,
    }).sort({ createdAt: -1 });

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