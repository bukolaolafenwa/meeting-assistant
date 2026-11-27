import { useContext, useEffect } from "react";
import type { Meeting } from "../types/meeting";
import MeetingAudio from "../components/MeetingAudio";
import { UnsavedChangesContext } from "../hooks/useUnsavedChanges";


type MeetingDetailsProps = {
  meeting: Meeting;
  onBack: () => void;
};

function MeetingDetails({
  meeting,
  onBack,
}: MeetingDetailsProps) {
const registry = useContext(UnsavedChangesContext);

if (!registry) {
  throw new Error("MeetingDetails must be rendered inside AuthGate.");
}

const unsavedChanges = registry;

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      const needsWarning = Array.from(
        unsavedChanges.values()
      ).some(Boolean);

      if (!needsWarning) return;

      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [unsavedChanges]);

  function handleBack() {
    const needsWarning = Array.from(
      unsavedChanges.values(),
    ).some(Boolean);

    if (
      needsWarning &&
      !window.confirm(
        "This meeting has unsaved changes or work in progress. Leave anyway? Unsaved work will be lost.",
      )
    ) {
      return;
    }

    onBack();
  }

  return (
    <>
      <button
        type="button"
        onClick={handleBack}
        className="cursor-pointer font-medium text-indigo-600 hover:underline"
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