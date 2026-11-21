import { useRef, useState } from "react";
import MinutesReader from "./MinutesReader";

type MeetingRecapProps = {
  meetingId: string;
  minutes: string;
  minutesLanguage: string;
  disabled: boolean;
};

type SavedRecap = {
  text: string;
  sourceMinutes: string;
  language: string;
};

function loadRecap(meetingId: string): SavedRecap {
  const empty = {
    text: "",
    sourceMinutes: "",
    language: "English",
  };

  try {
    const stored = localStorage.getItem(`meeting-recap-${meetingId}`);

    if (!stored) return empty;

    const parsed: unknown = JSON.parse(stored);

    if (typeof parsed !== "object" || parsed === null) {
      return empty;
    }

    const value = parsed as Record<string, unknown>;

    if (
      typeof value.text !== "string" ||
      typeof value.sourceMinutes !== "string" ||
      typeof value.language !== "string"
    ) {
      return empty;
    }

    return {
      text: value.text,
      sourceMinutes: value.sourceMinutes,
      language: value.language,
    };
  } catch {
    return empty;
  }
}

function MeetingRecap({
  meetingId,
  minutes,
  minutesLanguage,
  disabled,
}: MeetingRecapProps) {
  const [draft, setDraft] = useState<SavedRecap>(() =>
    loadRecap(meetingId),
  );

  const [isGenerating, setIsGenerating] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const requestRef = useRef(false);

  const sourceChanged =
    draft.text !== "" &&
    (draft.sourceMinutes !== minutes ||
      draft.language !== minutesLanguage);

  async function generateRecap() {
    if (disabled || requestRef.current || !minutes.trim()) return;

    if (
      draft.text &&
      !window.confirm(
        "Generate a new recap? This will replace the recap in the editor.",
      )
    ) {
      return;
    }

    requestRef.current = true;
    setIsGenerating(true);
    setStatus("");
    setError("");

    const source = minutes;
    const language = minutesLanguage;

    try {
      const response = await fetch(
        "http://localhost:5001/api/minutes/recap",
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            minutes: source,
            outputLanguage: language,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not generate recap.");
      }

      if (typeof result.recap !== "string" || !result.recap.trim()) {
        throw new Error("The server returned an invalid recap.");
      }

      setDraft({
        text: result.recap.trim(),
        sourceMinutes: source,
        language,
      });

      setStatus("Recap ready. Review and save it.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not generate the recap.",
      );
    } finally {
      requestRef.current = false;
      setIsGenerating(false);
    }
  }

  function saveRecap() {
    try {
      localStorage.setItem(
        `meeting-recap-${meetingId}`,
        JSON.stringify(draft),
      );

      setStatus("Recap saved in this browser.");
      setError("");
    } catch {
      setStatus("");
      setError("Could not save the recap. Copy it before leaving.");
    }
  }

  return (
    <section className="mt-8 border-t border-slate-200 pt-6">
      <h2 className="text-xl font-semibold text-slate-900">
        Short meeting recap
      </h2>

      <p className="mt-2 text-sm text-slate-600">
        Summarise the current minutes for a quick review before your
        next meeting. Check action progress with the people responsible.
      </p>

      <p className="mt-2 text-sm text-slate-500">
        New recap language: {minutesLanguage}
      </p>

      <button
        type="button"
        onClick={generateRecap}
        disabled={disabled || isGenerating || !minutes.trim()}
        className="mt-4 rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isGenerating ? "Generating recap..." : "Generate recap"}
      </button>

      {sourceChanged && (
        <p role="status" className="mt-4 text-sm text-amber-800">
          The minutes or their language have changed since this recap
          was generated. Review it or generate a new recap.
        </p>
      )}

      {(draft.text !== "" || draft.sourceMinutes !== "") && (
        <div className="mt-5">
          <label
            htmlFor="meeting-recap"
            className="block font-medium text-slate-700"
          >
            Review and edit recap
          </label>

          <textarea
            id="meeting-recap"
            value={draft.text}
            onChange={(event) => {
              setDraft((previous) => ({
                ...previous,
                text: event.target.value,
              }));
              setStatus("You have unsaved changes.");
            }}
            disabled={disabled || isGenerating}
            rows={8}
            className="mt-3 w-full rounded-lg border border-slate-300 p-4 leading-relaxed text-slate-700 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />

          <button
            type="button"
            onClick={saveRecap}
            disabled={disabled || isGenerating}
            className="mt-4 rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            Save recap
          </button>

          <MinutesReader
            key={`${draft.language}:${draft.text}`}
            text={draft.text}
            minutesLanguage={draft.language}
            disabled={disabled || isGenerating}
          />
        </div>
      )}

      <p role="status" className="mt-3 text-sm text-slate-600">
        {isGenerating ? "Preparing your recap..." : status}
      </p>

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
  disabled={disabled || isGenerating}
/>
    </section>
  );
}

export default MeetingRecap;