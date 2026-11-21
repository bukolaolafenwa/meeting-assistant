import { useRef, useState } from "react";
import type { Meeting } from "../types/meeting";
import MinutesReader from "./MinutesReader";

type MeetingMinutesProps = {
  meeting: Meeting;
  transcript: string;
  disabled: boolean;
};

function MeetingMinutes({
  meeting,
  transcript,
  disabled,
}: MeetingMinutesProps) {
  const meetingId = meeting.id;

  const [minutes, setMinutes] = useState(() => {
    try {
      return (
        localStorage.getItem(`meeting-minutes-${meetingId}`) || ""
      );
    } catch {
      return "";
    }
  });


  const [isGenerating, setIsGenerating] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [reviewedVersion, setReviewedVersion] = useState(() => {
  try {
    return (
      localStorage.getItem(`meeting-minutes-reviewed-${meetingId}`) ||
      ""
    );
  } catch {
    return "";
  }
});

const [outputLanguage, setOutputLanguage] = useState("English");

const [minutesLanguage, setMinutesLanguage] = useState(() => {
  try {
    return (
      localStorage.getItem(`meeting-minutes-language-${meetingId}`) ||
      "English"
    );
  } catch {
    return "English";
  }
});

  // Track the transcript used for the current draft.
  const [sourceTranscript, setSourceTranscript] = useState(() => {
    try {
      return (
        localStorage.getItem(`meeting-minutes-source-${meetingId}`) ||
        ""
      );
    } catch {
      return "";
    }
  });

  const requestRef = useRef(false);

  const sourceChanged =
    minutes !== "" && sourceTranscript !== transcript;

  const isReviewed =
  minutes.trim() !== "" &&
  reviewedVersion === JSON.stringify({ minutes, sourceTranscript }) &&
  !sourceChanged;

  async function generateMinutes() {
    if (disabled || requestRef.current || !transcript.trim()) return;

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
        "http://localhost:5001/api/minutes/generate",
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

function saveMinutes() {
  try {
    localStorage.setItem(
      `meeting-minutes-${meetingId}`,
      minutes,
    );

    localStorage.setItem(
      `meeting-minutes-source-${meetingId}`,
      sourceTranscript,
    );

    // Save the language here:
    localStorage.setItem(
      `meeting-minutes-language-${meetingId}`,
      minutesLanguage,
    );

    setStatus("Draft minutes saved in this browser.");
    setError("");
  } catch {
    setStatus("");
    setError(
      "Could not save the minutes. Copy the text before leaving.",
    );
  }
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


function markAsReviewed() {
  if (!minutes.trim() || sourceChanged) return;

  const version = JSON.stringify({
    minutes,
    sourceTranscript,
  });

  try {
    localStorage.setItem(
      `meeting-minutes-${meetingId}`,
      minutes,
    );

    localStorage.setItem(
      `meeting-minutes-source-${meetingId}`,
      sourceTranscript,
    );

    // Save the language here too:
    localStorage.setItem(
      `meeting-minutes-language-${meetingId}`,
      minutesLanguage,
    );

    localStorage.setItem(
      `meeting-minutes-reviewed-${meetingId}`,
      version,
    );

    setReviewedVersion(version);
    setStatus("Minutes saved and marked as reviewed.");
    setError("");
  } catch {
    setStatus("");
    setError("Could not save the review status. Please try again.");
  }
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
    disabled={disabled || isGenerating}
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
        disabled={disabled || isGenerating || !transcript.trim()}
        className="mt-4 rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
      >
        {isGenerating ? "Generating..." : "Generate draft minutes"}
      </button>

      {sourceChanged && (
        <p role="status" className="mt-4 text-sm text-amber-800">
          The transcript differs from the one used for these minutes.
          Review the draft or generate it again.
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
              setStatus("You have unsaved changes.");
            }}
            disabled={disabled || isGenerating}
            rows={18}
            className="mt-3 w-full rounded-lg border border-slate-300 p-4 leading-relaxed text-slate-700 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />

        <MinutesReader
  key={`${minutesLanguage}:${minutes}`}
  text={minutes}
  minutesLanguage={minutesLanguage}
  disabled={disabled || isGenerating}
/>

          <button
            type="button"
            onClick={saveMinutes}
            disabled={disabled || isGenerating}
            className="mt-4 rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            Save draft minutes
          </button>


          <button
            type="button"
            onClick={downloadMinutes}
            disabled={disabled || isGenerating || !minutes.trim()}
            className="mt-4 rounded-lg border border-indigo-600 px-5 py-3 font-medium text-indigo-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-3 cursor-pointer"
        >
  Download minutes (.txt)
</button>

<button
  type="button"
  onClick={markAsReviewed}
  disabled={
    disabled ||
    isGenerating ||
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
        {isGenerating
          ? "Preparing draft minutes. Keep this screen open."
          : status}
      </p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}

export default MeetingMinutes;