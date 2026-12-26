import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Meeting, MeetingDraft } from "../types/meeting";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";


type MeetingFormProps = {
  onCreateMeeting: (
    meeting: MeetingDraft,
  ) => Promise<void>;
  defaultDate?: string;
  initialValues?: Omit<Meeting, "id">;
  onCancel?: () => void;
};

function MeetingForm({
  onCreateMeeting,
  initialValues,
  defaultDate="",
  onCancel,
}: MeetingFormProps) {
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [date, setDate] = useState(initialValues?.date ?? defaultDate);
  const [startTime,setStart]=useState(initialValues?.startTime ?? "");
  const [endTime,setEnd]=useState(initialValues?.endTime ?? "");
  const [remindMinutes,setReminder]=useState(initialValues?.remindMinutes ?? 0);
  const [repeat,setRepeat]=useState<NonNullable<MeetingDraft["repeat"]>>("none");
  const [count,setCount]=useState("4");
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
  date !== (initialValues?.date ?? defaultDate) ||
  startTime !== (initialValues?.startTime ?? "") || endTime !== (initialValues?.endTime ?? "") ||
  remindMinutes !== (initialValues?.remindMinutes ?? 0) || repeat !== "none" ||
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

  if ((startTime || endTime) && (!startTime || !endTime || startTime>=endTime)) {
    setError("Choose both times and an end later on the same day.");
    return;
  }
  savingRef.current = true;
  setIsSaving(true);
  setError("");

  try {
    await onCreateMeeting({
      title: title.trim(),
      date, startTime, endTime, remindMinutes:startTime ? remindMinutes : 0,
      scheduleVersion:initialValues?.scheduleVersion ?? 0,
      ...(!isEditing ? {repeat,count:repeat==="none"?1:Number(count)} : {}),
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
            type="date" min="1000-01-01" max="9999-12-31"
            value={date}
            disabled={isSaving}
            onChange={(event) => setDate(event.target.value)}
            required
            className={inputClasses}
          />
        </div>

        <fieldset disabled={isSaving} className="rounded-xl bg-slate-50 p-4">
          <legend className="font-semibold">Schedule · Lagos (WAT, UTC+1)</legend>
          <p className="mb-3 text-sm text-slate-600">Leave both times empty for a date-only meeting. Timed meetings must end the same day.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Start time<input type="time" className={inputClasses} value={startTime}
              onChange={e=>setStart(e.target.value)}/></label>
            <label>End time<input type="time" className={inputClasses} value={endTime}
              onChange={e=>setEnd(e.target.value)}/></label>
            <label>Reminder<select className={inputClasses} disabled={!startTime} value={startTime?remindMinutes:0}
              onChange={e=>setReminder(Number(e.target.value))}>
              <option value={0}>Off</option>
              {[5,10,15,30,60,1440].map(n=><option key={n} value={n}>{n===1440?"1 day":n===60?"1 hour":n+" minutes"} before</option>)}
            </select></label>
            {!isEditing && <label>Repeat<select value={repeat} className={inputClasses}
              onChange={e=>setRepeat(e.target.value as typeof repeat)}>
              <option value="none">Does not repeat</option><option value="daily">Daily</option>
              <option value="weekly">Weekly</option><option value="fortnightly">Every two weeks</option>
              <option value="monthly">Monthly</option>
            </select></label>}
            {repeat!=="none" && <label>Total meetings (including first)
              <input type="number" required min="2" max="26" value={count} onChange={e=>setCount(e.target.value)} className={inputClasses}/>
            </label>}
          </div>
          {repeat!=="none" && <p className="mt-3 text-sm text-slate-700">Creates {count} separate meetings. Edit each one individually.
            {repeat==="monthly" && " Short months use their last day if needed."}</p>}
          {startTime && remindMinutes>0 && <p className="mt-3 text-sm text-slate-600">Check the dashboard bell before the meeting starts. No invitations are sent.</p>}
        </fieldset>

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
    : repeat==="none" ? "Create meeting" : `Create ${count} meetings`}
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