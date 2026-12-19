import { useEffect, useRef, useState, type RefObject } from "react";
import { clock } from "./RecordingMonitor";

export type Segment = { start: number; end: number; text: string };

export default function TranscriptTimeline({ player, segments }: {
  player: RefObject<HTMLAudioElement | null>;
  segments: Segment[];
}) {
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

  const rows = segments.map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => !needle || segment.text.toLowerCase().includes(needle));
  return (
    <section className="mt-6 rounded-2xl border border-slate-200 p-4">
      <h3 className="font-semibold text-slate-900">Original transcript</h3>
      <p className="mt-1 text-sm text-slate-600">Select a passage to play it. Edit the text separately below.</p>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Search original transcript" placeholder="Find a word or phrase"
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
          <button type="button" key={index} onClick={() => void jump(segment.start)}
            aria-current={index === active ? "true" : undefined}
            className="flex w-full gap-3 rounded-lg px-2 py-3 text-left text-sm leading-6 hover:bg-slate-50 aria-current:bg-indigo-50 aria-current:text-indigo-950">
            <span className="font-mono font-medium text-indigo-700">{clock(segment.start)}</span>
            <span>{segment.text}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
