import type { Meeting } from "../types/meeting";
import MeetingAudio from "../components/MeetingAudio";

type MeetingDetailsProps = {
  meeting: Meeting;
  onBack: () => void;
};

function MeetingDetails({
  meeting,
  onBack,
}: MeetingDetailsProps) {
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="font-medium text-indigo-600 hover:underline cursor-pointer"
      >
        ← Back to meetings
      </button>

      <header className="mt-6">
        <p className="font-semibold text-indigo-600">
          Meeting details
        </p>

        <h1 className="mt-2 text-3xl font-bold text-slate-900">
          {meeting.title}
        </h1>

        <p className="mt-3 text-slate-600">
          <time dateTime={meeting.date}>{meeting.date}</time>
        </p>
      </header>

      <section
        aria-label="Meeting information"
        className="mt-8 rounded-2xl bg-white p-6 shadow-sm"
      >
        <h2 className="text-lg font-semibold text-slate-900">
          Attendees
        </h2>

        <p className="mt-2 whitespace-pre-wrap text-slate-600">
          {meeting.attendees || "No attendees provided."}
        </p>

        <h2 className="mt-6 text-lg font-semibold text-slate-900">
          Agenda
        </h2>

        <p className="mt-2 whitespace-pre-wrap text-slate-600">
          {meeting.agenda || "No agenda provided."}
        </p>
      </section>

     <MeetingAudio key={meeting.id} meeting={meeting} />
    </>
  );
}

export default MeetingDetails;