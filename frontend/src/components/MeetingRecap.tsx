import { useAutosave } from "../hooks/useAutosave";
import { API_URL } from "../api";
import { useEffect, useRef, useState } from "react";
import MinutesReader from "./MinutesReader";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";

type MeetingRecapProps = {
  meetingId: string;
  minutes: string;
  minutesLanguage: string;
  recordingRevision: number;
  disabled: boolean;
  reportBlocked: (value: boolean) => void;
};

type SavedRecap = {
  text: string;
  sourceMinutes: string;
  language: string;
};

const languages = [
  "English",
  "French",
  "Spanish",
  "Portuguese",
  "German",
];

function isSavedRecap(value: unknown): value is SavedRecap {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const recap = value as Record<string, unknown>;

  return (
    typeof recap.text === "string" &&
    typeof recap.sourceMinutes === "string" &&
    typeof recap.language === "string" &&
    languages.includes(recap.language)
  );
}

function MeetingRecap({
  meetingId,
  minutes,
  minutesLanguage,
  recordingRevision,
  disabled, reportBlocked,
}: MeetingRecapProps) {
  const version = useRef(0);
  const [origin, setOrigin] = useState(0);
  const [draft, setDraft] = useState<SavedRecap>({
    text: "",
    sourceMinutes: "",
    language: "English",
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  const requestRef = useRef(false);

  const [savedRecapSnapshot, setSavedRecapSnapshot] = useState(
  JSON.stringify({
    text: "",
    sourceMinutes: "",
    language: "English",
  }),
);

useUnsavedChanges(
  (!isLoading && JSON.stringify(draft) !== savedRecapSnapshot) ||
    isGenerating ||
    isSaving,
);

  const isBusy =
    disabled ||
    isLoading ||
    isGenerating ||
    isSaving ||
    loadError !== "";

  const sourceChanged =
    draft.text !== "" &&
    (origin !== recordingRevision || draft.sourceMinutes !== minutes ||
      draft.language !== minutesLanguage);

  const dirty = JSON.stringify(draft) !== savedRecapSnapshot;
  const blocked = dirty || isGenerating || isLoading || isSaving || !!loadError;
  useEffect(() => reportBlocked(blocked), [blocked, reportBlocked]);
  useAutosave(JSON.stringify(draft), dirty,
    !isBusy && !sourceChanged && origin === recordingRevision && !!draft.text.trim() && !error, saveRecap);

  useEffect(() => {
    const controller = new AbortController();

    async function restoreRecap() {
      try {
        const response = await fetch(
          `${API_URL}/api/meetings/${meetingId}/recap`,
          {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.message || "Could not load the recap.",
          );
        }

        if (!isSavedRecap(result.recap)) {
          throw new Error("The server returned invalid recap data.");
        }

        if (controller.signal.aborted) return;

        version.current = result.version ?? 0;
        setOrigin(result.recapRevision);
        setDraft({ text: result.recap.text, sourceMinutes: result.recap.sourceMinutes, language: result.recap.language });
        setSavedRecapSnapshot(
  JSON.stringify({
    text: result.recap.text,
    sourceMinutes: result.recap.sourceMinutes,
    language: result.recap.language,
  }),
);
        setLoadError("");
        setStatus(
          result.recap.text ? "Saved recap restored." : "",
        );
      } catch (error) {
        if (controller.signal.aborted) return;

        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not load the recap.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void restoreRecap();

    return () => controller.abort();
  }, [meetingId]);

  async function generateRecap() {
    if (isBusy || requestRef.current || !minutes.trim()) return;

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
        `${API_URL}/api/minutes/recap`,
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
        throw new Error(
          result.message || "Could not generate recap.",
        );
      }

      if (
        typeof result.recap !== "string" ||
        !result.recap.trim()
      ) {
        throw new Error("The server returned an invalid recap.");
      }

      setOrigin(recordingRevision);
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

  async function saveRecap() {
    if (isBusy || requestRef.current) return;

    requestRef.current = true;
    setIsSaving(true);
    setStatus("");
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/api/meetings/${meetingId}/recap`,
        {
          method: "PUT",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...draft, recordingRevision, version: version.current }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Could not save the recap.",
        );
      }

      version.current = result.version ?? version.current + 1;
      setSavedRecapSnapshot(JSON.stringify(draft));
      setStatus("Recap saved to your account.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save the recap. Copy it before leaving.",
      );
      setStatus("Changes have not been saved.");
    } finally {
      requestRef.current = false;
      setIsSaving(false);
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
        disabled={isBusy || !minutes.trim()}
        className="mt-4 cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isGenerating ? "Generating recap..." : "Generate recap"}
      </button>

      {sourceChanged && (
        <p role="status" className="mt-4 text-sm text-amber-800">
          The recording, minutes or language changed since this recap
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
              setError("");
              setDraft((previous) => ({
                ...previous,
                text: event.target.value,
              }));
              setStatus("Unsaved changes. Non-empty edits save automatically when current.");
            }}
            readOnly={isBusy}
            rows={8}
            className="mt-3 w-full rounded-lg border border-slate-300 p-4 leading-relaxed text-slate-700 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />

          <button
            type="button"
            onClick={saveRecap}
            disabled={isBusy || origin !== recordingRevision}
            className="mt-4 cursor-pointer rounded-lg bg-emerald-700 px-5 py-3 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? "Saving recap..." : "Save recap"}
          </button>

          <MinutesReader
            recapMeetingId={sourceChanged ? undefined : meetingId}
            key={`${draft.language}:${draft.text}`}
            text={draft.text}
            minutesLanguage={draft.language}
            disabled={isBusy}
          />
        </div>
      )}

      <p role="status" className="mt-3 text-sm text-slate-600">
        {isLoading
          ? "Loading saved recap..."
          : isSaving
            ? "Saving recap..."
            : isGenerating
              ? "Preparing your recap..."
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
    </section>
  );
}

export default MeetingRecap;