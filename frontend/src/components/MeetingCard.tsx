import {MoveToTrash} from "./MeetingTrash"
import { slot } from "../calendar";
import type { Meeting } from "../types/meeting";

type MeetingCardProps = {
  meeting: Meeting;
  onTrashChanged?:(notice:string)=>void;
  onOpenMeeting: (id: string) => void;
};

function MeetingCard({
  meeting,
  onOpenMeeting,onTrashChanged,
}: MeetingCardProps) {
  let statusLabel = "Meeting created";
let statusClasses = "bg-slate-100 text-slate-700";

try {
  const savedMinutes =
    localStorage.getItem(`meeting-minutes-${meeting.id}`) || "";

  const savedSource =
    localStorage.getItem(`meeting-minutes-source-${meeting.id}`) || "";

  const savedTranscript =
    localStorage.getItem(`meeting-transcript-${meeting.id}`) || "";

  const reviewedVersion =
    localStorage.getItem(`meeting-minutes-reviewed-${meeting.id}`) ||
    "";

  if (savedMinutes.trim()) {
    const isReviewed =
      reviewedVersion ===
        JSON.stringify({
          minutes: savedMinutes,
          sourceTranscript: savedSource,
        }) &&
      savedSource === savedTranscript;

    statusLabel = isReviewed
      ? "Reviewed minutes saved"
      : "Draft minutes saved";

    statusClasses = isReviewed
      ? "bg-emerald-100 text-emerald-800"
      : "bg-amber-100 text-amber-800";
  }
} catch {
  // Keep the default badge if browser storage is unavailable.
}


  return (
    <article className="rounded-2xl bg-white p-6 shadow-sm">
      <span
  className={`inline-block rounded-full px-3 py-1 text-sm font-medium ${statusClasses}`}
>
  {statusLabel}
</span>

      <h2 className="mt-4 text-xl font-semibold text-slate-900">
        {meeting.title}
      </h2>

      <p className="mt-2 text-sm text-slate-500">
        <time dateTime={meeting.date}>{meeting.date}</time> · {slot(meeting)}
      </p>

      <p className="mt-4 whitespace-pre-wrap text-slate-700">
        <strong>Attendees:</strong>{" "}
        {meeting.attendees || "Not provided"}
      </p>

      <p className="mt-3 whitespace-pre-wrap text-slate-700">
        <strong>Agenda:</strong>{" "}
        {meeting.agenda || "Not provided"}
      </p>

      <button
        type="button"
        onClick={() => onOpenMeeting(meeting.id)}
        className="mt-6 rounded-lg border border-indigo-600 px-4 py-2 font-medium text-indigo-600 hover:bg-indigo-50 cursor-pointer"
      >
        Open meeting
      </button>
      {onTrashChanged && <MoveToTrash meeting={meeting} onChanged={onTrashChanged}/>}
    </article>
  );
}

export default MeetingCard;