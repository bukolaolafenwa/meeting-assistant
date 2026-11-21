import { useState } from "react";
import MeetingForm from "../components/MeetingForm";
import MeetingCard from "../components/MeetingCard";
import type { Meeting } from "../types/meeting";

type DashboardProps = {
  meetings: Meeting[];
  onCreateMeeting: (
  meeting: Omit<Meeting, "id">,
) => Promise<void>;
  onOpenMeeting: (id: string) => void;
};

function Dashboard({
  meetings,
  onCreateMeeting,
  onOpenMeeting,
}: DashboardProps) {
  const [showForm, setShowForm] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");

const query = searchQuery.trim().toLowerCase();

const filteredMeetings = meetings.filter((meeting) => {
  if (!query) return true;

  let transcript = "";
  let minutes = "";

  try {
    transcript =
      localStorage.getItem(`meeting-transcript-${meeting.id}`) || "";

    minutes =
      localStorage.getItem(`meeting-minutes-${meeting.id}`) || "";
  } catch {
    // Meeting details can still be searched if storage is unavailable.
  }

  const searchableText = [
    meeting.title,
    meeting.date,
    meeting.attendees,
    meeting.agenda,
    transcript,
    minutes,
  ]
    .join(" ")
    .toLowerCase();

  return searchableText.includes(query);
});

  async function handleCreateMeeting(
  meeting: Omit<Meeting, "id">,
): Promise<void> {
  await onCreateMeeting(meeting);
  setShowForm(false);
}

  return (
    <>
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-indigo-600">
            Meeting Assistant
          </p>

          <h1 className="mt-2 text-3xl font-bold text-slate-900">
            Your meetings
          </h1>

          <p className="mt-2 text-slate-600">
            Keep your discussions, decisions, and minutes together.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((previous) => !previous)}
          aria-expanded={showForm}
          aria-controls="meeting-form"
          className="rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 cursor-pointer"
        >
          {showForm ? "Close form" : "+ Create meeting"}
        </button>
      </header>

      {showForm && (
        <MeetingForm onCreateMeeting={handleCreateMeeting} />
      )}

      <div className="mt-8">
  <label
    htmlFor="meeting-search"
    className="block font-medium text-slate-700"
  >
    Search previous meetings
  </label>

  <input
    id="meeting-search"
    type="search"
    value={searchQuery}
    onChange={(event) => setSearchQuery(event.target.value)}
    placeholder="Search titles, attendees, transcripts, or minutes..."
    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
  />

  <p role="status" className="mt-2 text-sm text-slate-500">
    {filteredMeetings.length} of {meetings.length} meetings shown
  </p>
</div>

      <section aria-label="Meeting list" className="mt-8">
  {meetings.length === 0 ? (
    <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
      <h2 className="text-xl font-semibold text-slate-900">
        No meetings yet
      </h2>

      <p className="mt-3 text-slate-600">
        Click “Create meeting” to add your first meeting.
      </p>
    </div>
  ) : filteredMeetings.length === 0 ? (
    <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
      <h2 className="text-xl font-semibold text-slate-900">
        No matching meetings
      </h2>

      <p className="mt-3 text-slate-600">
        Try another keyword or clear your search.
      </p>

      <button
        type="button"
        onClick={() => setSearchQuery("")}
        className="mt-4 font-medium text-indigo-600 hover:underline cursor-pointer"
      >
        Clear search
      </button>
    </div>
  ) : (
    <div className="grid gap-5 md:grid-cols-2">
      {filteredMeetings.map((meeting) => (
        <MeetingCard
          key={meeting.id}
          meeting={meeting}
          onOpenMeeting={onOpenMeeting}
        />
      ))}
    </div>
  )}
</section>
    </>
  );
}

export default Dashboard;