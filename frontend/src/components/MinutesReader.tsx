import { useEffect, useRef, useState } from "react";

type Props = {
  text: string;
  minutesLanguage: string;
  disabled: boolean;
  recapMeetingId?: string;
  minutesMeetingId?: string;
  savedAndCurrent?: boolean;
};
const codes: Record<string, string> = {
  English: "en-GB", French: "fr-FR", Spanish: "es-ES",
  Portuguese: "pt-PT", German: "de-DE",
};
const api = (import.meta.env.VITE_API_URL ?? "http://localhost:5001").replace(/\/+$/, "");
let stopActive: (() => void) | undefined;

export default function MinutesReader({
  text, minutesLanguage, disabled, recapMeetingId, minutesMeetingId, savedAndCurrent,
}: Props) {
  const [mode, setMode] = useState("device");
  const [language, setLanguage] = useState(minutesLanguage);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused">("idle");
  const [message, setMessage] = useState("");
  const [download, setDownload] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  const session = useRef<AbortController | null>(null);
  const cache = useRef("");
  const busy = state !== "idle";
  const kind = minutesMeetingId ? "minutes" : "recap";
  const meetingId = minutesMeetingId ?? recapMeetingId;
  const limit = kind === "minutes" ? 2000 : 1000;
  const eligible = Boolean(meetingId && text.length <= limit && language === minutesLanguage &&
    (kind === "recap" || savedAndCurrent));

  function clearPlayer() {
    const audio = player.current;
    if (audio) {
      audio.onended = audio.onerror = null;
      audio.pause();
      player.current = null;
    }
    if (speech.current) {
      speech.current.onend = speech.current.onerror = null;
      speech.current = null;
      window.speechSynthesis.cancel();
    }
  }

  function release() {
    session.current?.abort();
    session.current = null;
    clearPlayer();
  }

  useEffect(() => () => {
    release();
    if (cache.current) URL.revokeObjectURL(cache.current);
    cache.current = "";
  }, []);

  function finish(note: string) {
    release();
    setState("idle");
    setMessage(note);
  }

  async function listen(deviceOnly = false) {
    if (busy || disabled || !text.trim()) return;
    stopActive?.();
    const controller = new AbortController();
    const { signal } = controller;
    session.current = controller;
    const stop = () => finish("Stopped.");
    stopActive = stop;
    signal.addEventListener("abort", () => {
      if (stopActive === stop) stopActive = undefined;
    }, { once: true });

    function device(fallback: boolean, budget=false) {
      if (signal.aborted) return;
      clearPlayer();
      const synth = window.speechSynthesis;
      if (!synth || !window.SpeechSynthesisUtterance) {
        finish("Speech is unavailable here. You can still read the text.");
        return;
      }
      const lang = codes[language] ?? "en-GB";
      const chunks = text.trim().match(/.{1,180}(?:\s+|$)|.{1,180}/gs) ?? [];
      let index = 0;
      function next() {
        if (signal.aborted) return;
        if (index >= chunks.length) return finish("Finished reading.");
        try {
          const item = new SpeechSynthesisUtterance(chunks[index++]);
          speech.current = item;
          item.lang = lang;
          const voices = synth.getVoices().filter(v => v.lang.split("-")[0] === lang.split("-")[0]);
          item.voice = voices.find(v => v.localService) ?? voices[0] ?? null;
          item.onend = next;
          item.onerror = () => {
            if (!signal.aborted) finish("Voice unavailable. Try the device button or another language.");
          };
          synth.speak(item);
        } catch {
          finish("Could not start speech. Try the device button.");
        }
      }
      setState("playing");
      setMessage(budget ? "Budget protection active. Using your device voice." : fallback ? "AI audio unavailable. Using your device voice." : "Using your device voice.");
      if (synth.paused) synth.resume();
      next();
    }

    if (deviceOnly || mode !== "auto" || !eligible) return device(false);
    setState("loading");
    setMessage("Preparing " + kind + " audio…");
    try {
      if (!cache.current) {
        const response = await fetch(api + "/api/speech/" + meetingId + "/" + kind, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: minutesLanguage }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(kind === "minutes" ? 35_000 : 15_000)]),
        });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/mpeg")) {
          const info=response.status===429 ? await response.json().catch(()=>null) : null;
          return device(true,info?.budget===true);
        }
        const blob = await response.blob();
        if (signal.aborted) return;
        if (!blob.size) return device(true);
        cache.current = URL.createObjectURL(blob);
        setDownload(cache.current);
      }
      if (signal.aborted) return;
      const audio = new Audio(cache.current);
      player.current = audio;
      audio.onended = () => finish("Finished reading.");
      audio.onerror = () => {
        URL.revokeObjectURL(cache.current);
        cache.current = "";
        setDownload("");
        device(true);
      };
      await audio.play();
      if (!signal.aborted && player.current === audio) {
        setState("playing");
        setMessage("Playing ElevenLabs audio.");
      }
    } catch {
      if (!signal.aborted && !speech.current) device(true);
    }
  }

  async function togglePause() {
    const audio = player.current;
    if (state === "playing") {
      if (audio) audio.pause();
      else window.speechSynthesis.pause();
      setState("paused");
      setMessage("Paused.");
    } else if (state === "paused") {
      const current = session.current;
      try {
        if (audio) await audio.play();
        else window.speechSynthesis.resume();
        if (session.current === current && audio === player.current) {
          setState("playing");
          setMessage("Reading resumed.");
        }
      } catch {
        if (session.current === current && player.current === audio) finish("Click Listen to restart.");
      }
    }
  }

  const button = "rounded-lg border border-indigo-300 px-4 py-2 text-indigo-800 disabled:opacity-50";
  return (
    <section className="mt-6 rounded-xl bg-slate-50 p-4">
      <div className="flex flex-wrap gap-4">
        <label>Voice language
          <select className="ml-2 rounded border p-2" disabled={busy || disabled}
            value={language} onChange={e => setLanguage(e.target.value)}>
            {Object.keys(codes).map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        {eligible && <label>Playback
          <select className="ml-2 rounded border p-2" disabled={busy || disabled}
            value={mode} onChange={e => setMode(e.target.value)}>
            <option value="device">Device voice</option>
            <option value="auto">Automatic</option>
          </select>
        </label>}
      </div>
      {kind === "minutes" && (
        <p className="mt-3 text-sm font-medium text-slate-700">
          {text.length.toLocaleString("en-US")} characters · ElevenLabs limit {limit.toLocaleString("en-US")}
        </p>
      )}
      <p className="mt-2 text-sm text-slate-600">
        {text.length > limit
          ? "Above the AI limit. Listen reads all the text using your device without using ElevenLabs credits."
          : kind === "minutes" && !savedAndCurrent
            ? "Save current minutes to enable Automatic. Device playback is available now."
            : eligible && mode === "auto"
              ? "Listen sends the saved " + kind + " to ElevenLabs and may use credits. Device speech takes over if unavailable."
              : "Uses browser speech. Voice language does not translate the text."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={button} disabled={busy || disabled || !text.trim()}
          onClick={() => void listen()}>Listen</button>
        <button type="button" className={button} disabled={!busy || state === "loading"}
          onClick={() => void togglePause()}>{state === "paused" ? "Resume" : "Pause"}</button>
        <button type="button" className={button} disabled={!busy}
          onClick={() => finish("Stopped.")}>Stop</button>
        {eligible && mode === "auto" && !busy &&
          <button type="button" className={button} disabled={disabled}
            onClick={() => void listen(true)}>Use device now</button>}
        {download && eligible && <a href={download} download={`meeting-${kind}.mp3`}
          className="text-indigo-700 underline">Download MP3</a>}
      </div>
      <p role="status" className="mt-2 text-sm">{message}</p>
    </section>
  );
}
