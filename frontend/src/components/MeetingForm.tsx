import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Meeting } from "../types/meeting";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";


type MeetingFormProps = {
  onCreateMeeting: (
    meeting: Omit<Meeting, "id">,
  ) => Promise<void>;
  initialValues?: Omit<Meeting, "id">;
  onCancel?: () => void;
};

function MeetingForm({
  onCreateMeeting,
  initialValues,
  onCancel,
}: MeetingFormProps) {
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [date, setDate] = useState(initialValues?.date ?? "");
  const [attendees, setAttendees] = useState(
    initialValues?.attendees ?? "",
  );
  const [agenda, setAgenda] = useState(initialValues?.agenda ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const savingRef = useRef(false);


  const isEditing = initialValues !== undefined;

const hasChanges =
  title !== (initialValues?.title ?? "") ||
  date !== (initialValues?.date ?? "") ||
  attendees !== (initialValues?.attendees ?? "") ||
  agenda !== (initialValues?.agenda ?? "");

useUnsavedChanges(hasChanges || isSaving);

function handleCancel() {
  if (isSaving || savingRef.current) return;

  if (
    hasChanges &&
    !window.confirm("Discard your changes to meeting details?")
  ) {
    return;
  }

  onCancel?.();
}

  async function handleSubmit(
  event: FormEvent<HTMLFormElement>,
) {
  event.preventDefault();

  if (savingRef.current || !title.trim() || !date) return;

  savingRef.current = true;
  setIsSaving(true);
  setError("");

  try {
    await onCreateMeeting({
      title: title.trim(),
      date,
      attendees: attendees.trim(),
      agenda: agenda.trim(),
    });
  } catch (error) {
    setError(
      error instanceof Error
        ? error.message
        : "Could not save your meeting. Please try again.",
    );
  } finally {
    savingRef.current = false;
    setIsSaving(false);
  }
}

  const inputClasses =
    "mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 " +
    "focus:border-indigo-600 focus:outline-none focus:ring-2 " +
    "focus:ring-indigo-200";

  return (
    <section
      id="meeting-form"
      className="mt-8 rounded-2xl bg-white p-6 shadow-sm sm:p-8"
    >
      <h2 className="text-xl font-semibold text-slate-900">
        {isEditing ? "Edit meeting details" : "Create a meeting"}
      </h2>

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div>
          <label htmlFor="title" className="font-medium text-slate-700">
            Meeting title
          </label>

          <input
            id="title"
            type="text"
            value={title}
            maxLength={200}
            disabled={isSaving}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Weekly team meeting"
            required
            className={inputClasses}
          />
        </div>

        <div>
          <label htmlFor="date" className="font-medium text-slate-700">
            Meeting date
          </label>

          <input
            id="date"
            type="date"
            value={date}
            disabled={isSaving}
            onChange={(event) => setDate(event.target.value)}
            required
            className={inputClasses}
          />
        </div>

        <div>
          <label
            htmlFor="attendees"
            className="font-medium text-slate-700"
          >
            Attendees (optional)
          </label>

          <textarea
            id="attendees"
            value={attendees}
            maxLength={5000}
            disabled={isSaving}
            onChange={(event) => setAttendees(event.target.value)}
            placeholder="Enter attendees’ names"
            rows={2}
            className={inputClasses}
          />
        </div>

        <div>
          <label htmlFor="agenda" className="font-medium text-slate-700">
            Agenda (optional)
          </label>

          <textarea
            id="agenda"
            value={agenda}
            maxLength={10000} 
            disabled={isSaving}
            onChange={(event) => setAgenda(event.target.value)}
            placeholder="What will be discussed?"
            rows={4}
            className={inputClasses}
          />
        </div>

       {error && (
  <p role="alert" className="text-sm text-red-700">
    {error}
  </p>
)}

<button
  type="submit"
  disabled={isSaving}
  className="cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
>
  {isSaving
  ? "Saving meeting..."
  : isEditing
    ? "Save changes"
    : "Create meeting"}
</button>

{onCancel && (
  <button
    type="button"
    onClick={handleCancel}
    disabled={isSaving}
    className="ml-3 cursor-pointer rounded-lg border border-slate-300 px-5 py-3 font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
  >
    Cancel
  </button>
)}
      </form>
    </section>
  );
}

export default MeetingForm;