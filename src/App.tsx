import { useEffect, useState } from "react";
import Dashboard from "./pages/Dashboard";
import MeetingDetails from "./pages/MeetingDetails";
import type { Meeting } from "./types/meeting";

const STORAGE_KEY = "meeting-assistant-meetings";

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

function loadMeetings(): Meeting[] {
  try {
    const savedMeetings = localStorage.getItem(STORAGE_KEY);

    if (!savedMeetings) return [];

    const parsed: unknown = JSON.parse(savedMeetings);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter(isMeeting);
  } catch {
    return [];
  }
}

function App() {
  const [meetings, setMeetings] = useState<Meeting[]>(loadMeetings);

    const [selectedMeetingId, setSelectedMeetingId] = useState<
    string | null
  >(() => {
    try {
      return sessionStorage.getItem(
        "meeting-assistant-selected-meeting",
      );
    } catch {
      return null;
    }
  });

  const [storageError, setStorageError] = useState("");

  useEffect(() => {
  try {
    if (selectedMeetingId) {
      sessionStorage.setItem(
        "meeting-assistant-selected-meeting",
        selectedMeetingId,
      );
    } else {
      sessionStorage.removeItem(
        "meeting-assistant-selected-meeting",
      );
    }
  } catch {
    // Navigation still works if storage is unavailable.
  }
}, [selectedMeetingId]);

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(meetings));
    } catch {
      // Warn before leaving if the browser could not save changes.
      window.addEventListener("beforeunload", handleBeforeUnload);

      return () => {
        window.removeEventListener("beforeunload", handleBeforeUnload);
      };
    }
  }, [meetings]);

  function handleCreateMeeting(meeting: Meeting) {
    const updatedMeetings = [meeting, ...meetings];

    setMeetings(updatedMeetings);

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(updatedMeetings),
      );

      setStorageError("");
    } catch {
      setStorageError(
        "Your browser could not save this meeting. It is available in this session, but may be lost when you leave.",
      );
    }
  }

  const selectedMeeting = meetings.find(
    (meeting) => meeting.id === selectedMeetingId,
  );

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-10">
      <div className="mx-auto max-w-5xl">
        {storageError && (
          <p
            role="alert"
            className="mb-6 rounded-lg bg-red-50 p-4 text-red-700"
          >
            {storageError}
          </p>
        )}

        {selectedMeeting ? (
          <MeetingDetails
            meeting={selectedMeeting}
            onBack={() => setSelectedMeetingId(null)}
          />
        ) : (
          <Dashboard
            meetings={meetings}
            onCreateMeeting={handleCreateMeeting}
            onOpenMeeting={setSelectedMeetingId}
          />
        )}
      </div>
    </main>
  );
}

export default App;