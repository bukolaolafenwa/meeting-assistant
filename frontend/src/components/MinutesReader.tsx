import { useEffect, useRef, useState } from "react";

type MinutesReaderProps = {
  text: string;
  minutesLanguage: string;
  disabled: boolean;
};

function MinutesReader({
  text,
  minutesLanguage,
  disabled,
}: MinutesReaderProps) {
  const languageCodes: Record<string, string> = {
    English: "en-GB",
    French: "fr-FR",
    Spanish: "es-ES",
    Portuguese: "pt-PT",
    German: "de-DE",
  };

  const [language, setLanguage] = useState(
    languageCodes[minutesLanguage] || "en-GB",
  );
  const [isReading, setIsReading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [error, setError] = useState("");

  const [readingStatus, setReadingStatus] = useState("");

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  function stopReading() {
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      utteranceRef.current = null;
    }

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    setIsReading(false);
    setIsPaused(false);
    setReadingStatus("Reading stopped.");
  }

  useEffect(() => {
    return () => {
      const utterance = utteranceRef.current;

      if (utterance) {
        utterance.onend = null;
        utterance.onerror = null;

        if ("speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
      }
    };
  }, []);

  function pauseReading() {
  if (!isReading || isPaused) return;

  window.speechSynthesis.pause();
  setIsPaused(true);
  setReadingStatus("Reading paused. Click Resume to continue.");
}

function resumeReading() {
  if (!isReading || !isPaused) return;

  window.speechSynthesis.resume();
  setIsPaused(false);
  setReadingStatus("Reading minutes aloud...");
}

  function readMinutes() {
    if (!text.trim() || disabled) return;

    if (
      !("speechSynthesis" in window) ||
      !("SpeechSynthesisUtterance" in window)
    ) {
      setError("Reading aloud is unavailable in this browser.");
      return;
    }

    stopReading();
    setError("");

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = 1;

    const voices = window.speechSynthesis.getVoices();

    const matchingVoice = voices.find((voice) =>
      voice.lang.toLowerCase().startsWith(
        language.split("-")[0].toLowerCase(),
      ),
    );

    if (matchingVoice) {
      utterance.voice = matchingVoice;
    }

    utterance.onend = () => {
    utteranceRef.current = null;
    setIsReading(false);
    setReadingStatus(
    'Finished reading. Click "Read minutes aloud" to listen again.',
  );
};

    utterance.onerror = () => {
      utteranceRef.current = null;
      setIsReading(false);
      setReadingStatus("");
      setError("Could not read the minutes. Try another voice language.");
    };

    utteranceRef.current = utterance;
    setIsReading(true);
    setReadingStatus("Reading minutes aloud...");
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="mt-6 rounded-xl bg-slate-50 p-4">
      <label
        htmlFor="reading-language"
        className="block font-medium text-slate-700"
      >
        Reading voice language
      </label>

      <select
        id="reading-language"
        value={language}
        onChange={(event) => setLanguage(event.target.value)}
        disabled={isReading || disabled}
        className="mt-2 rounded-lg border border-slate-300 bg-white px-4 py-2"
      >
        <option value="en-GB">English</option>
        <option value="fr-FR">French</option>
        <option value="es-ES">Spanish</option>
        <option value="pt-PT">Portuguese</option>
        <option value="de-DE">German</option>
      </select>

      <p className="mt-2 text-sm text-slate-500">
        Match the voice language to the minutes. This does not translate
        the text. Voices depend on your device.
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={readMinutes}
          disabled={disabled || isReading || !text.trim()}
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
        >
          Read minutes aloud
        </button>

        <button
        type="button"
        onClick={isPaused ? resumeReading : pauseReading}
        disabled={!isReading}
        className="rounded-lg border border-indigo-600 px-4 py-2 font-medium text-indigo-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
>
  {isPaused ? "Resume reading" : "Pause reading"}
</button>

        <button
          type="button"
          onClick={stopReading}
          disabled={!isReading}
          className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 disabled:opacity-50 cursor-pointer"
        >
          Stop reading
        </button>
      </div>

      <p role="status" className="mt-3 text-sm text-slate-600">
  {readingStatus}
      </p>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export default MinutesReader;