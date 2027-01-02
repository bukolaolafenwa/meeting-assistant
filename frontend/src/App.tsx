import {reminderLink} from "./reminderLink";
import {initialSearch,type Passage} from "./globalSearch";
import { useEffect, useState } from "react";
import Dashboard from "./pages/Dashboard";
import MeetingDetails from "./pages/MeetingDetails";
import type { Meeting } from "./types/meeting";

const SELECTED_MEETING_KEY = "meeting-assistant-selected-meeting";
const MEETINGS_URL = "http://localhost:5001/api/meetings";

function isMeeting(value: unknown): value is Meeting {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const meeting = value as Record<string, unknown>;

  return (
    typeof meeting.id === "string" &&
    typeof meeting.title === "string" &&
    typeof meeting.date === "string" &&
    typeof meeting.attendees === "string" &&
    typeof meeting.agenda === "string"
  );
}

function App() {
  const [destination]=useState(()=>reminderLink(window.location.search));
  const [search,setSearch]=useState(initialSearch);
  const [passage,setPassage]=useState<Passage>();
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [trashNotice,setTrashNotice]=useState("");
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [selectedMeetingId, setSelectedMeetingId] = useState<
    string | null
  >(() => {
    try {
      if(destination)return destination.startsWith("meeting-")?destination.slice(8):null;
      return sessionStorage.getItem(SELECTED_MEETING_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (selectedMeetingId) {
        sessionStorage.setItem(
          SELECTED_MEETING_KEY,
          selectedMeetingId,
        );
      } else {
        sessionStorage.removeItem(SELECTED_MEETING_KEY);
      }
    } catch {
      // Navigation still works if storage is unavailable.
    }
  }, [selectedMeetingId]);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchMeetings() {
      try {
        const response = await fetch(MEETINGS_URL, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.message || "Could not load your meetings.",
          );
        }

        const records: unknown = result.meetings;

        if (
          !Array.isArray(records) ||
          !records.every(isMeeting)
        ) {
          throw new Error("The server returned invalid meeting data.");
        }

        if (controller.signal.aborted) return;

        setMeetings(records);
        setLoadError("");

        // Restore the selected meeting only if this account can access it.
        setSelectedMeetingId((currentId) =>
          records.some((meeting) => meeting.id === currentId)
            ? currentId
            : null,
        );
      } catch (error) {
        if (controller.signal.aborted) return;

        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not load your meetings.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void fetchMeetings();

    return () => controller.abort();
  }, [loadAttempt]);

  async function handleCreateMeeting(
    meeting: Omit<Meeting, "id">,
  ): Promise<void> {
    const response = await fetch(MEETINGS_URL, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(meeting),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.message || "Could not save your meeting.",
      );
    }

    if (!isMeeting(result.meeting)) {
      throw new Error("The server returned invalid meeting data.");
    }

    const created:Meeting[] = result.meetings ?? [result.meeting];
    if (!Array.isArray(created) || !created.length || !created.every(isMeeting)) {
      throw new Error("Unexpected response. Refresh before retrying.");
    }

    setMeetings((previous) => [...created, ...previous]);
  }


  async function handleUpdateMeeting(
  id: string,
  details: Omit<Meeting, "id">,
): Promise<void> {
  const response = await fetch(`${MEETINGS_URL}/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(details),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.message || "Could not update meeting details.",
    );
  }

  if (!isMeeting(result.meeting)) {
    throw new Error("The server returned invalid meeting data.");
  }

  const updatedMeeting = result.meeting;

  setMeetings((previous) =>
    previous.map((meeting) =>
      meeting.id === id ? updatedMeeting : meeting,
    ),
  );
}


  function retryLoading() {
    setIsLoading(true);
    setLoadError("");
    setLoadAttempt((previous) => previous + 1);
  }

  useEffect(()=>{
    if(!destination||isLoading||loadError)return;
    const url=new URL(window.location.href);
    url.searchParams.delete("update");
    window.history.replaceState(window.history.state,"",url);
  },[destination,isLoading,loadError]);

  const selectedMeeting = meetings.find(
    (meeting) => meeting.id === selectedMeetingId,
  );

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-10">
      <div className="mx-auto max-w-5xl">
        {!isLoading&&!loadError&&destination.startsWith("meeting-")&&!meetings.some(m=>m.id===destination.slice(8))&&
          <p role="alert">Meeting unavailable. Check that you signed in with the account that received the reminder.</p>}
        {isLoading ? (
          <p role="status" className="text-slate-600">
            Loading your meetings...
          </p>
        ) : loadError ? (
          <div className="rounded-xl bg-white p-6 shadow-sm">
            <p role="alert" className="text-red-700">
              {loadError}
            </p>

            <button
              type="button"
              onClick={retryLoading}
              className="mt-4 cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700"
            >
              Try again
            </button>
          </div>
        ) : selectedMeeting ? (
          <MeetingDetails
            key={selectedMeeting.id}
            meeting={selectedMeeting}
            passage={passage}
            onBack={() => {setPassage(undefined);setSelectedMeetingId(null);}}
            onUpdateMeeting={handleUpdateMeeting}
          />
        ) : (
          <Dashboard
            trashNotice={trashNotice}
            onTrashChanged={notice=>{
              setTrashNotice(notice);
              setSearch(initialSearch);
              window.scrollTo(0,0);
              retryLoading();
            }}
            meetings={meetings}
            onCreateMeeting={handleCreateMeeting}
            search={search} setSearch={setSearch}
            onOpenMeeting={(id,jump)=>{setPassage(jump);setSelectedMeetingId(id);if(!jump) window.scrollTo(0,0);}}
          />
        )}
      </div>
    </main>
  );
}

export default App;