import {AddToGoogle} from "../components/GoogleCalendar"
import {GuestList} from "../components/Invitations"
import {ShareMeeting} from "../components/Sharing";
import type {Passage} from "../globalSearch";
import MeetingQuestions from "../components/MeetingQuestions";
import { downloadCalendar,slot } from "../calendar";
import { useContext, useEffect, useState } from "react";
import type { Meeting } from "../types/meeting";
import MeetingAudio from "../components/MeetingAudio";
import MeetingForm from "../components/MeetingForm";
import { UnsavedChangesContext } from "../hooks/useUnsavedChanges";

type MeetingDetailsProps = {
  meeting: Meeting;
  passage?:Passage;
  onBack: () => void;
  onUpdateMeeting: (
    id: string,
    details: Omit<Meeting, "id">,
  ) => Promise<void>;
};

function MeetingDetails({
  passage,
  meeting,
  onBack,
  onUpdateMeeting,
}: MeetingDetailsProps) {
  const registry = useContext(UnsavedChangesContext);

  if (!registry) {
    throw new Error("MeetingDetails must be rendered inside AuthGate.");
  }

  const unsavedChanges = registry;

  const [isEditing, setIsEditing] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      const needsWarning = Array.from(
        unsavedChanges.values(),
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

  function startEditing() {
    const needsWarning = Array.from(
      unsavedChanges.values(),
    ).some(Boolean);

    if (needsWarning) {
      window.alert(
        "Save your changes and finish any recording or request before editing meeting details.",
      );
      return;
    }

    setStatus("");
    setIsEditing(true);
  }

  async function saveDetails(details: Omit<Meeting, "id">) {
    const changed =
      details.title !== meeting.title ||
      details.date !== meeting.date ||
      details.startTime !== meeting.startTime || details.endTime !== meeting.endTime ||
      details.attendees !== meeting.attendees ||
      details.agenda !== meeting.agenda;

    await onUpdateMeeting(meeting.id, details);

    setIsEditing(false);
    setStatus(
      changed
        ? "Meeting details updated. Check existing minutes against the new details before marking them as reviewed again."
        : "Meeting details saved.",
    );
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
          <time dateTime={meeting.date}>{meeting.date}</time> · {slot(meeting)}
          {!!meeting.remindMinutes && <span> · Reminder {meeting.remindMinutes===1440?"1 day":meeting.remindMinutes+" min"} before</span>}
        </p>
        <button type="button" className="mt-2 font-semibold text-indigo-700" onClick={()=>downloadCalendar([meeting])}>Export to calendar (.ics)</button>
        <AddToGoogle key={meeting.id} id={meeting.id}/>
      </header>

      {status && (
        <p role="status" className="mt-4 text-sm text-emerald-800">
          {status}
        </p>
      )}

      {isEditing ? (
        <MeetingForm
          initialValues={meeting}
          onCreateMeeting={saveDetails}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <>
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

            <button
              type="button"
              onClick={startEditing}
              className="mt-5 cursor-pointer rounded-lg border border-indigo-600 px-5 py-3 font-medium text-indigo-600 hover:bg-indigo-50"
            >
              Edit meeting details
            </button>
          </section>

          <GuestList key={meeting.id+"-"+meeting.scheduleVersion} meeting={meeting}/>
          <ShareMeeting id={meeting.id}/>
          <MeetingQuestions meetings={[meeting]}/>
          <MeetingAudio passage={passage} key={meeting.id} meeting={meeting} />
        </>
      )}
    </>
  );
}

export default MeetingDetails;