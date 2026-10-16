import { useState } from "react";
import type { FormEvent } from "react";
import type { Meeting } from "../types/meeting";

type MeetingFormProps = {
  onCreateMeeting: (meeting: Meeting) => void;
};

function MeetingForm({ onCreateMeeting }: MeetingFormProps) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [attendees, setAttendees] = useState("");
  const [agenda, setAgenda] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!title.trim()) return;

    onCreateMeeting({
      id: crypto.randomUUID(),
      title: title.trim(),
      date,
      attendees: attendees.trim(),
      agenda: agenda.trim(),
    });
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
        Create a meeting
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
            onChange={(event) => setAgenda(event.target.value)}
            placeholder="What will be discussed?"
            rows={4}
            className={inputClasses}
          />
        </div>

        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 cursor-pointer"
        >
          Create meeting
        </button>
      </form>
    </section>
  );
}

export default MeetingForm;