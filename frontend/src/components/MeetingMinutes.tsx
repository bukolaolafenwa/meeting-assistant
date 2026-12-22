import { useAutosave } from "../hooks/useAutosave";
import { API_URL } from "../api";
import { useEffect, useRef, useState } from "react";
import type { Meeting } from "../types/meeting";
import MinutesReader from "./MinutesReader";
import MeetingRecap from "./MeetingRecap";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";


type MeetingMinutesProps = {
  meeting: Meeting;
  transcript: string;
  recordingRevision: number;
  disabled: boolean;
  reportMinutes: (text: string) => void;
  reportBlocked: (value: boolean) => void;
  outputLanguage: string;
  setOutputLanguage: (language: string) => void;
};

function MeetingMinutes({
  meeting,
  transcript,
  recordingRevision,
  disabled, reportMinutes, reportBlocked, outputLanguage, setOutputLanguage,
}: MeetingMinutesProps) {
  const meetingId = meeting.id;

  const version = useRef(0);
  const [origin, setOrigin] = useState(0);
  const [minutes, setMinutes] = useState("");
const [sourceTranscript, setSourceTranscript] = useState("");
const [reviewedVersion, setReviewedVersion] = useState("");
const [recapBlocked, setRecapBlocked] = useState(true);
const [minutesLanguage, setMinutesLanguage] = useState("English");

const [isGenerating, setIsGenerating] = useState(false);
const [isLoadingMinutes, setIsLoadingMinutes] = useState(true);
const [isSavingMinutes, setIsSavingMinutes] = useState(false);

const [status, setStatus] = useState("");
const [error, setError] = useState("");
const [loadError, setLoadError] = useState("");

const requestRef = useRef(false);

const [savedMinutesSnapshot, setSavedMinutesSnapshot] = useState(
  JSON.stringify({
    minutes: "",
    sourceTranscript: "",
    minutesLanguage: "English",
    reviewedVersion: "",
  }),
);

const currentMinutesSnapshot = JSON.stringify({
  minutes,
  sourceTranscript,
  minutesLanguage,
  reviewedVersion,
});

useUnsavedChanges(
  (!isLoadingMinutes &&
    currentMinutesSnapshot !== savedMinutesSnapshot) ||
    isGenerating ||
    isSavingMinutes,
);


const isBusy =
  disabled ||
  isGenerating ||
  isLoadingMinutes ||
  isSavingMinutes ||
  loadError !== "";

useEffect(() => {
  const controller = new AbortController();

  async function restoreMinutes() {
    try {
      const response = await fetch(
        `${API_URL}/api/meetings/${meetingId}/minutes`,
        {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Could not load saved minutes.",
        );
      }

      const languages = [
        "English",
        "French",
        "Spanish",
        "Portuguese",
        "German",
      ];

      if (
        typeof result.minutes !== "string" ||
        typeof result.sourceTranscript !== "string" ||
        typeof result.minutesLanguage !== "string" ||
        !languages.includes(result.minutesLanguage) ||
        typeof result.reviewedVersion !== "string"
      ) {
        throw new Error("The server returned invalid minutes data.");
      }

      if (controller.signal.aborted) return;

      version.current = result.version ?? 0;
      setOrigin(result.minutesRevision);
      setMinutes(result.minutes);
      setSourceTranscript(result.sourceTranscript);
      setMinutesLanguage(result.minutesLanguage);
      if (result.minutes) setOutputLanguage(result.minutesLanguage);
      setReviewedVersion(result.reviewedVersion);
      setSavedMinutesSnapshot(
  JSON.stringify({
    minutes: result.minutes,
    sourceTranscript: result.sourceTranscript,
    minutesLanguage: result.minutesLanguage,
    reviewedVersion: result.reviewedVersion,
  }),
);
      setLoadError("");
      setStatus(result.minutes ? "Saved minutes restored." : "");
    } catch (error) {
      if (controller.signal.aborted) return;

      setLoadError(
        error instanceof Error
          ? error.message
          : "Could not load saved minutes.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingMinutes(false);
      }
    }
  }

  void restoreMinutes();

  return () => controller.abort();
}, [meetingId]);


  const sourceChanged =
    minutes !== "" && (origin !== recordingRevision || sourceTranscript !== transcript);

  const dirty = currentMinutesSnapshot !== savedMinutesSnapshot;
  const blocked = dirty || isGenerating || isLoadingMinutes || isSavingMinutes || !!loadError || recapBlocked;
  useEffect(() => reportBlocked(blocked), [blocked, reportBlocked]);
  useAutosave(currentMinutesSnapshot, dirty,
    !isBusy && !sourceChanged && origin === recordingRevision && !!minutes.trim() && !error, saveMinutes);

  useEffect(() => {
    reportMinutes(!disabled && !dirty && !sourceChanged ? minutes : "");
  }, [disabled, dirty, sourceChanged, minutes, reportMinutes]);

  const isReviewed =
  minutes.trim() !== "" &&
  reviewedVersion ===
    JSON.stringify({
      minutes,
      sourceTranscript,
      minutesLanguage,
    }) &&
  !sourceChanged;

  async function generateMinutes() {
    if (isBusy || requestRef.current || !transcript.trim()) return;

    if (
      minutes &&
      !window.confirm(
        "Generate new minutes? This will replace the text currently in the minutes editor.",
      )
    ) {
      return;
    }

    requestRef.current = true;
    setIsGenerating(true);
    setError("");
    setStatus("");

    const source = transcript;
    const language = outputLanguage;

    try {
      const response = await fetch(
        `${API_URL}/api/minutes/generate`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
          transcript: source,
          outputLanguage: language,
          meeting: {
          title: meeting.title,
          date: meeting.date,
          attendees: meeting.attendees,
          agenda: meeting.agenda,
  },
}),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Could not generate draft minutes.",
        );
      }

      if (typeof result.minutes !== "string") {
        throw new Error("The server returned invalid minutes.");
      }

      setMinutes(result.minutes);
      setOrigin(recordingRevision);
      setReviewedVersion("");
      setMinutesLanguage(language);
      setSourceTranscript(source);
      setStatus("Draft ready. Review, edit, and save it.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not generate draft minutes.",
      );
    } finally {
      requestRef.current = false;
      setIsGenerating(false);
    }
  }

async function persistMinutes(markReviewed: boolean) {
  if (isBusy || origin !== recordingRevision || requestRef.current) return;

  if (markReviewed && (!minutes.trim() || sourceChanged)) return;

  requestRef.current = true;
  setIsSavingMinutes(true);
  setError("");
  setStatus("");

  try {
    const response = await fetch(
      `${API_URL}/api/meetings/${meetingId}/minutes`,
      {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          minutes,
          sourceTranscript,
          minutesLanguage,
          recordingRevision,
          version: version.current,
          markReviewed,
        }),
      },
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.message || "Could not save the minutes.",
      );
    }

    if (typeof result.reviewedVersion !== "string") {
      throw new Error("The server returned an invalid review status.");
    }

    version.current = result.version ?? version.current + 1;
    setReviewedVersion(result.reviewedVersion);
    setSavedMinutesSnapshot(
  JSON.stringify({
    minutes,
    sourceTranscript,
    minutesLanguage,
    reviewedVersion: result.reviewedVersion,
  }),
);
    setStatus(
      markReviewed
        ? "Minutes saved and marked as reviewed."
        : "Draft minutes saved to your account.",
    );
  } catch (error) {
    setError(
      error instanceof Error
        ? error.message
        : "Could not save the minutes. Copy the text before leaving.",
    );
    setStatus("Changes have not been saved.");
  } finally {
    requestRef.current = false;
    setIsSavingMinutes(false);
  }
}

function saveMinutes() {
  void persistMinutes(false);
}

function markAsReviewed() {
  void persistMinutes(true);
}

function downloadMinutes() {
  if (!minutes.trim()) return;

  const content = [
    `Meeting: ${meeting.title}`,
    `Meeting date: ${meeting.date}`,
    isReviewed
  ? "Status: Reviewed by user"
  : "Status: Draft — pending review",
    "",
    minutes,
  ].join("\n");

  const blob = new Blob([content], {
    type: "text/plain;charset=utf-8",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  const safeTitle =
    meeting.title
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "meeting";

  link.href = url;
  link.download =
  `${safeTitle}-${meeting.date}-${isReviewed ? "reviewed" : "draft"}-minutes.txt`;

  document.body.appendChild(link);
  link.click();
  link.remove();                                                

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

  return (
    <section className="mt-8 border-t border-slate-200 pt-6">
      <h2 className="text-xl font-semibold text-slate-900">
        Meeting minutes
      </h2>

      <p className="mt-3">
  <span
    className={`inline-block rounded-full px-3 py-1 text-sm font-medium ${
      isReviewed
        ? "bg-emerald-100 text-emerald-800"
        : "bg-amber-100 text-amber-800"
    }`}
  >
    {isReviewed ? "Reviewed" : "Draft — awaiting review"}
  </span>
</p>

      <p className="mt-2 text-sm text-slate-600">
        Generate minutes from the current transcript, then review
        names, decisions, responsibilities, and deadlines.
      </p>

    <div className="mt-5">
  <label
    htmlFor="minutes-language"
    className="block font-medium text-slate-700"
  >
    Language for new minutes
  </label>

  <select
    id="minutes-language"
    value={outputLanguage}
    onChange={(event) => setOutputLanguage(event.target.value)}
    disabled={isBusy}
    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 focus:border-indigo-600 focus:outline-none sm:max-w-xs"
  >
    <option value="English">English</option>
    <option value="French">French</option>
    <option value="Spanish">Spanish</option>
    <option value="Portuguese">Portuguese</option>
    <option value="German">German</option>
  </select>

  <p className="mt-2 text-sm text-slate-500">
    Applies when you generate minutes. Existing minutes stay unchanged
    until you generate a new draft.
  </p>
</div>

      <button
        type="button"
        onClick={generateMinutes}
        disabled={isBusy || !transcript.trim()}
        className="mt-4 rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
      >
        {isGenerating ? "Generating..." : "Generate draft minutes"}
      </button>

      {sourceChanged && (
        <p role="status" className="mt-4 text-sm text-amber-800">
          The recording or transcript changed. Generate new minutes before approval.
        </p>
      )}

      {(minutes !== "" || sourceTranscript !== "") && (
        <div className="mt-6">
          <label
            htmlFor="meeting-minutes"
            className="block font-medium text-slate-700"
          >
            Review and edit draft minutes
          </label>

          <textarea
            id="meeting-minutes"
            value={minutes}
            onChange={(event) => {
              setMinutes(event.target.value);
              setError("");
              setStatus("Unsaved changes. Non-empty edits save automatically when current.");
            }}
            readOnly={isBusy}
            rows={18}
            className="mt-3 w-full rounded-lg border border-slate-300 p-4 leading-relaxed text-slate-700 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />

        <MinutesReader
          key={`${meetingId}:${minutesLanguage}:${minutes}`}
          minutesMeetingId={meetingId}
          savedAndCurrent={!sourceChanged && currentMinutesSnapshot === savedMinutesSnapshot}
          text={minutes}
          minutesLanguage={minutesLanguage}
          disabled={isBusy}
        />

          <button
            type="button"
            onClick={saveMinutes}
            disabled={disabled || isGenerating || origin !== recordingRevision}
            className="mt-4 rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            Save draft minutes
          </button>


          <button
            type="button"
            onClick={downloadMinutes}
            disabled={isBusy || !minutes.trim()}
            className="mt-4 rounded-lg border border-indigo-600 px-5 py-3 font-medium text-indigo-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-3 cursor-pointer"
        >
  Download minutes (.txt)
</button>

<button
  type="button"
  onClick={markAsReviewed}
  disabled={
    isBusy ||
    !minutes.trim() ||
    sourceChanged ||
    isReviewed
  }
  className="mt-4 rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-3 cursor-pointer"
>
  {isReviewed ? "Reviewed" : "Save and mark as reviewed"}
</button>
        </div>
      )}

     <p role="status" className="mt-3 text-sm text-slate-600">
  {isLoadingMinutes
    ? "Loading saved minutes..."
    : isSavingMinutes
      ? "Saving minutes..."
      : isGenerating
        ? "Preparing draft minutes. Keep this screen open."
        : status}
</p>

{loadError && (
  <div className="mt-3">
    <p role="alert" className="text-sm text-red-600">
      {loadError}
    </p>

    <button
      type="button"
      onClick={() => window.location.reload()}
      className="mt-2 cursor-pointer font-medium text-indigo-600 hover:underline"
    >
      Reload and try again
    </button>
  </div>
)}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}


      <MeetingRecap
  key={meetingId}
  meetingId={meetingId}
  minutes={minutes}
  minutesLanguage={minutesLanguage}
  recordingRevision={recordingRevision}
  reportBlocked={setRecapBlocked}
  disabled={isBusy || sourceChanged}
/>
    </section>
  );
}

export default MeetingMinutes;