import UsageDashboard from "../components/UsageDashboard";
import MeetingQuestions from "../components/MeetingQuestions";
import MeetingCalendar from "../components/MeetingCalendar";
import ActionDashboard from "../components/ActionDashboard";
import RecordingMigration from "../components/RecordingMigration";
import { useEffect, useState } from "react";
import MeetingForm from "../components/MeetingForm";
import MeetingCard from "../components/MeetingCard";
import type { Meeting, MeetingDraft } from "../types/meeting";

type DashboardProps = {
  meetings: Meeting[];
  onCreateMeeting: (
    meeting: MeetingDraft,
  ) => Promise<void>;
  onOpenMeeting: (id: string) => void;
};

type SearchResult = {
  query: string;
  ids: string[];
  error: string;
};

function Dashboard({
  meetings,
  onCreateMeeting,
  onOpenMeeting,
}: DashboardProps) {
  const [defaultDate,setDefaultDate]=useState("");
  const [created,setCreated]=useState("");
  const [showForm, setShowForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [searchResult, setSearchResult] = useState<SearchResult>({
    query: "",
    ids: [],
    error: "",
  });

  const query = searchQuery.trim();

  useEffect(() => {
    if (!query) return;

    const controller = new AbortController();

    // Wait briefly so we do not send a request for every keystroke.
    const timeoutId = window.setTimeout(() => {
      async function searchMeetings() {
        try {
          const response = await fetch(
            `http://localhost:5001/api/meetings?q=${encodeURIComponent(query)}`,
            {
              credentials: "include",
              cache: "no-store",
              signal: controller.signal,
            },
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(
              result.message || "Could not search your meetings.",
            );
          }

          const records: unknown = result.meetings;

          if (!Array.isArray(records)) {
            throw new Error("The server returned invalid search results.");
          }

          const ids = records.map((record: unknown) => {
            if (
              typeof record !== "object" ||
              record === null ||
              !("id" in record) ||
              typeof record.id !== "string"
            ) {
              throw new Error(
                "The server returned invalid search results.",
              );
            }

            return record.id;
          });

          if (controller.signal.aborted) return;

          setSearchResult({
            query,
            ids,
            error: "",
          });
        } catch (error) {
          if (controller.signal.aborted) return;

          setSearchResult({
            query,
            ids: [],
            error:
              error instanceof Error
                ? error.message
                : "Could not search your meetings.",
          });
        }
      }

      void searchMeetings();
    }, 300);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [query, meetings]);

  const isSearching =
    query !== "" && searchResult.query !== query;

  const searchError =
    query !== "" && searchResult.query === query
      ? searchResult.error
      : "";

  const filteredMeetings = !query
    ? meetings
    : isSearching || searchError
      ? []
      : meetings.filter((meeting) =>
          searchResult.ids.includes(meeting.id),
        );

  async function handleCreateMeeting(
    meeting: MeetingDraft,
  ): Promise<void> {
    await onCreateMeeting(meeting);
    setCreated((meeting.count && meeting.count>1 ? "Created "+meeting.count+" meetings" : "Created one meeting")+
      " for “"+meeting.title+"” starting "+meeting.date+".");
    setDefaultDate("");
    setShowForm(false);
    setSearchQuery("");
  }

  function openMeeting(id:string) {
    if (!showForm || window.confirm("Leave the form and discard the unsaved meeting?")) onOpenMeeting(id);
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
          onClick={() => {setCreated("");setDefaultDate("");setShowForm(true);}}
          hidden={showForm}
          aria-expanded={showForm}
          aria-controls="meeting-form"
          className="cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700"
        >
          + Create meeting
        </button>
      </header>
      {created && <p role="status" className="mt-3 break-words text-emerald-800">{created}</p>}
      {showForm ? (
        <MeetingForm defaultDate={defaultDate} onCreateMeeting={handleCreateMeeting}
          onCancel={()=>{setShowForm(false);setDefaultDate("");}}/>
      ) : (
        <MeetingCalendar meetings={meetings} onOpen={onOpenMeeting} onSchedule={day=>{
          setCreated("");setDefaultDate(day);setShowForm(true);
          requestAnimationFrame(()=>document.getElementById("title")?.focus());
        }}/>
      )}
      {!showForm && meetings.length>0 && <MeetingQuestions meetings={meetings} onOpen={openMeeting}/>}
      {!showForm && <UsageDashboard/>}
      <ActionDashboard onOpenMeeting={openMeeting} schedule={meetings}/>
      <RecordingMigration />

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
          maxLength={200}
          placeholder="Search details, transcripts, minutes, or recaps..."
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
        />

        <p className="mt-2 text-sm text-slate-500">
          Searches content saved to your account.
        </p>

        <p role="status" className="mt-2 text-sm text-slate-500">
          {isSearching
            ? "Searching your meetings..."
            : searchError
              ? ""
              : `${filteredMeetings.length} of ${meetings.length} meetings shown`}
        </p>
      </div>

      <section
        aria-label="Meeting list"
        aria-busy={isSearching}
        className="mt-8"
      >
        {isSearching ? (
          <p className="text-slate-600">
            Finding matching meetings...
          </p>
        ) : searchError ? (
          <div className="rounded-2xl bg-white p-6 shadow-sm">
            <p role="alert" className="text-red-700">
              {searchError}
            </p>

            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 cursor-pointer font-medium text-indigo-600 hover:underline"
            >
              Clear search
            </button>
          </div>
        ) : meetings.length === 0 ? (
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
              className="mt-4 cursor-pointer font-medium text-indigo-600 hover:underline"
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
                onOpenMeeting={openMeeting}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default Dashboard;