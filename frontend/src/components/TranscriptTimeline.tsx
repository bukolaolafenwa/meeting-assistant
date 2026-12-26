import SpeakerTools from "./SpeakerTools";
import { API_URL } from "../api";
import { exportTranscript } from "./transcriptExport";
import { useEffect, useRef, useState, type RefObject } from "react";
import { clock } from "./RecordingMonitor";

export type Segment = { start: number; end: number; text: string; cleaned?: string; speaker?: string; bookmarked?: boolean };

export default function TranscriptTimeline({
  initiallyClean=false,
  file, attendees, player, segments, meetingId, title, revision, update, applyText, setCleaning, disabled, canClean, saveMessage,
}: {
  initiallyClean?:boolean;
  file: File;
  attendees: string;
  title: string;
  meetingId: string;
  revision: number;
  update: (next: Segment[]) => void;
  applyText: (text: string) => void;
  setCleaning: (active: boolean) => void;
  disabled: boolean;
  canClean: boolean;
  saveMessage: string;
  player: RefObject<HTMLAudioElement | null>;
  segments: Segment[];
}) {
  const [clean, setClean] = useState(initiallyClean);
  const [onlyStars, setOnlyStars] = useState(false);
  const [notice, setNotice] = useState("");
  const [format, setFormat] = useState("txt");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const available = segments.every(row => row.cleaned);
  const showingClean = available && clean;
  const selected = showingClean ? segments.map(row => ({ ...row, text: row.cleaned! })) : segments;
  const words = selected.reduce((count, row) => count + (row.text.match(/\S+/g)?.length ?? 0), 0);
  const duration = segments.at(-1)?.end ?? 0;
  const stars = segments.filter(row => row.bookmarked).length;
  const button = "rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-indigo-50 disabled:opacity-50";
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();

  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    function sync() {
      const time = audio?.currentTime ?? 0;
      let lo = 0, hi = segments.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (segments[mid].start <= time) lo = mid + 1;
        else hi = mid;
      }
      setActive(lo && time < segments[lo - 1].end ? lo - 1 : -1);
    }
    sync();
    const events = ["timeupdate", "seeked", "play", "ended"];
    events.forEach(event => audio.addEventListener(event, sync));
    return () => events.forEach(event => audio.removeEventListener(event, sync));
  }, [player, segments]);

  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !row || !follow || needle) return;
    if (row.offsetTop < box.scrollTop ||
        row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, row.offsetTop - box.clientHeight / 3);
    }
  }, [active, follow, needle]);

  async function jump(start: number) {
    const audio = player.current;
    if (!audio) return;
    setError("");
    try {
      audio.currentTime = start;
      await audio.play();
    } catch {
      setError("Use the audio controls to resume playback.");
    }
  }

  function tidyLocally() {
    if (available && !window.confirm("Replace the cleaned version with a basic local edit? The original will stay available.")) return;
    update(segments.map(row => {
      const cleaned = row.text.replace(/\s+/g, " ").trim().replace(/ +([,.!?])/g, "$1");
      return { ...row, cleaned: cleaned || row.text };
    }));
    setClean(true);
    setNotice("");
  }

  async function cleanup() {
    if (!canClean || pending.current) return;
    if (available && !window.confirm("Replace the cleaned version if Groq succeeds?")) return;
    if (!window.confirm("Send the saved original transcript to Groq for punctuation and filler cleanup? Long transcripts may use multiple requests.")) return;
    const controller = new AbortController();
    pending.current = controller;
    setCleaning(true);
    setNotice("Cleaning passages…");
    try {
      const response = await fetch(API_URL + "/api/meetings/" + meetingId + "/transcript/clean", {
        method: "POST", credentials: "include", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordingRevision: revision, segments }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = data.code || `HTTP ${response.status}`;
        throw new Error(`[${code}] ${data.message || "Could not clean this transcript."} Original unchanged.`);
      }
      if (!Array.isArray(data.lines) || data.lines.length !== segments.length ||
          data.lines.some((line: unknown) => typeof line !== "string" || !line.trim())) {
        throw new Error("Incomplete response. Original text preserved.");
      }
      if (controller.signal.aborted) return;
      update(segments.map((row, index) => ({ ...row, cleaned: data.lines[index] })));
      setClean(true);
      setNotice("");
    } catch (err) {
      if (!controller.signal.aborted) setNotice(err instanceof Error ? err.message : "Cleanup failed.");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setCleaning(false);
    }
  }

  async function output(kind: string) {
    try {
      await exportTranscript(selected, title + (showingClean ? " - Cleaned" : " - Original"), kind);
      setNotice(kind === "copy" ? "Full transcript copied." : kind === "pdf" ? "Choose Save as PDF in the print dialog." : "Download requested.");
    } catch {
      setNotice("Could not export. Check your browser permissions.");
    }
  }

  function highlight(text: string) {
    if (!needle) return text;
    const parts = text.split(new RegExp("(" + needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"));
    return parts.map((part, i) => i % 2 ? <mark key={i} className="bg-amber-200">{part}</mark> : part);
  }

  const rows = selected.map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => (!onlyStars || segment.bookmarked) && (!needle || segment.speaker?.toLowerCase().includes(needle) || segment.text.toLowerCase().includes(needle)));
  return (
    <section className="mt-6 rounded-2xl border border-slate-200 p-4">
      <h3 className="font-semibold text-slate-900">{showingClean ? "Cleaned" : "Original"} transcript</h3>
      <p className="my-2 text-sm text-slate-600">
        {words} words · {clock(duration)} through last passage
        {duration > 0 && ` · ~${Math.round(words * 60 / duration)} words/min`}
      </p>
      <div className="flex flex-wrap gap-2">
        {available ? <>
          <button type="button" className={button} aria-pressed={!showingClean} onClick={() => setClean(false)}>Original</button>
          <button type="button" className={button} aria-pressed={showingClean} onClick={() => setClean(true)}>Cleaned</button>
        </> : null}
        <button type="button" className={button} disabled={!canClean} onClick={cleanup}>Clean with Groq</button>
        <button type="button" className={button} disabled={!canClean} onClick={tidyLocally}>Fix spacing locally</button>
        {showingClean && <button type="button" className={button} disabled={disabled} onClick={() => {
          if (window.confirm("Replace the editable text below with this AI draft? Any unsaved edits will be lost.")) {
            applyText(selected.map(row => row.text).join(" "));
          }
        }}>Use in editor</button>}
        <button type="button" className={button} aria-pressed={onlyStars} onClick={() => setOnlyStars(!onlyStars)}>
          {onlyStars ? "Show all" : "★ Bookmarks (" + stars + ")"}
        </button>
      </div>
      <p className="my-2 text-sm text-slate-600">
        {showingClean ? "Check AI edits against the recording. Only the editor text is used for minutes." :
          "Select a passage to play it. Use the star to bookmark a passage."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" onClick={() => output("copy")}>Copy all</button>
        <select aria-label="Export format" className={button} value={format} onChange={e => setFormat(e.target.value)}>
          <option value="txt">Text</option><option value="docx">Word</option>
          <option value="pdf">Print / PDF</option><option value="srt">SRT</option><option value="vtt">WebVTT</option>
        </select>
        <button className={button} type="button" onClick={() => output(format)}>Export all</button>
      </div>
      {notice && <p role="status" className="mt-2 text-sm text-indigo-800">{notice}</p>}
      {saveMessage && <p className="mt-2 text-sm text-slate-700">{saveMessage}</p>}
      <SpeakerTools file={file} attendees={attendees || ""} segments={segments} disabled={disabled}
        update={update} setBusy={setCleaning}/>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Search transcript" placeholder="Find a speaker, word or phrase"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2" value={query}
          onChange={event => setQuery(event.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} />
          Follow playback
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {needle && <p role="status" className="mb-2 text-sm">{rows.length} matching {rows.length === 1 ? "passage" : "passages"}</p>}
      <div ref={list} className="relative max-h-80 overflow-y-auto">
        {rows.map(({segment, index}) => (
          <div key={index} className="flex items-center gap-1">
          <button type="button" aria-pressed={!!segment.bookmarked} disabled={disabled}
            aria-label={"Bookmark at " + clock(segment.start)}
            className={segment.bookmarked ? "p-2 text-amber-600" : "p-2 text-slate-500"}
            onClick={() => update(segments.map((row, i) => i === index ? { ...row, bookmarked: !row.bookmarked } : row))}>
            {segment.bookmarked ? "★" : "☆"}
          </button>
          <input type="text" list="speaker-list" aria-label={"Speaker at "+clock(segment.start)}
            className="w-24 rounded-lg border border-slate-200 p-2 text-sm sm:w-32"
            placeholder="Speaker" maxLength={60} readOnly={disabled}
            value={segment.speaker ?? ""} onChange={e=>update(segments.map((row,i)=>
              i===index?{...row,speaker:e.target.value||undefined}:row))}/>
          <button type="button" onClick={() => void jump(segment.start)}
            aria-current={index === active ? "true" : undefined}
            className="flex min-w-0 flex-1 flex-col gap-1 rounded-lg sm:flex-row sm:gap-3 px-2 py-3 text-left text-sm leading-6 hover:bg-slate-50 aria-current:bg-indigo-50 aria-current:text-indigo-950">
            <span className="font-mono font-medium text-indigo-700">{clock(segment.start)}</span>
            <span>{highlight(segment.text)}</span>
          </button>
          </div>
        ))}
      </div>
    </section>
  );
}
