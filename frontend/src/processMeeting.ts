import type { Meeting } from "./types/meeting";
import type { Segment } from "./components/TranscriptTimeline";

export const stages = ["Recording", "Transcript", "Cleanup", "Draft minutes", "Recap"];
export type Pending = { key?: string; value?: unknown };
type Transcript = {
  recordingRevision: number; transcriptRevision: number; version: number;
  transcript: string; segments: Segment[]; cleanupPending: boolean;
};
type Minutes = {
  minutesRevision: number; version: number; minutes: string;
  sourceTranscript: string; minutesLanguage: string;
};
type Recap = {
  recapRevision: number; version: number;
  recap: { text: string; sourceMinutes: string; language: string };
};
class RequestFailure extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function processMeeting(options: {
  api: string; meeting: Meeting; file: File; upload: boolean; replacing: boolean; revision: number;
  language: string; pending: Pending; signal: AbortSignal;
  progress: (index: number, message: string) => void;
  uploaded: (revision: number) => void; restored: (data: Transcript) => void;
  refreshDrafts: () => void;
}) {
  const { api, meeting, file, progress, signal, pending } = options;
  const base = "/api/meetings/" + meeting.id + "/";
  let revision = options.revision;
  async function request<T>(path: string, method = "GET", data?: object): Promise<T> {
    const form = data instanceof FormData;
    const response = await fetch(api + path, {
      method, signal: AbortSignal.any([signal, AbortSignal.timeout(240000)]),
      credentials: "include", cache: "no-store",
      headers: form ? (method === "PUT" ? { "X-Recording-Revision": String(revision) } : {})
        : { "Content-Type": "application/json" },
      body: form ? data : JSON.stringify(data),
    });
    const result = await response.json().catch(() => null);
    signal.throwIfAborted();
    if (!response.ok || !result) throw new RequestFailure(response.status,
      result?.message || "Could not complete the request. Check your connection and retry.");
    return result;
  }
  // Keep one generated response in memory until its write is acknowledged.
  async function generate<T>(path: string, body: object, inputVersion: number): Promise<T> {
    const key = JSON.stringify([meeting.id, revision, path, inputVersion, body]);
    if (pending.key === key) return pending.value as T;
    const value = await request<T>(path, "POST", body);
    pending.key = key;
    pending.value = value;
    return value;
  }
  function forget() { delete pending.key; delete pending.value; }
  async function save(name: string, version: number, data: object) {
    const result = await request<{version:number}>(base + name, "PUT", {
      ...data, version, recordingRevision: revision, automatic: true,
    });
    forget();
    if (result.version !== version + 1) throw Error("Reload to check the saved version.");
    return result.version;
  }
  progress(0, "Checking saved work");
  const [t, m, r] = await Promise.all([
    request<Transcript>(base+"transcript"), request<Minutes>(base+"minutes"), request<Recap>(base+"recap")
  ]);
  if (t.recordingRevision !== revision || ![t,m,r].every(x => Number.isSafeInteger(x.version)))
    throw Error("Reload this meeting and check that the updated server is running.");
  const transcribe = options.upload || t.transcriptRevision !== revision || !t.transcript.trim();
  const clean = transcribe || t.cleanupPending;
  const writeMinutes = clean || !m.minutes.trim() || m.minutesRevision !== revision ||
    m.sourceTranscript !== t.transcript || m.minutesLanguage !== options.language;
  const writeRecap = writeMinutes || !r.recap.text.trim() || r.recapRevision !== revision ||
    r.recap.sourceMinutes !== m.minutes || r.recap.language !== options.language;
  const replace = [
    options.upload && options.replacing && "current recording, timeline and bookmarks (previous audio stays in history)",
    transcribe && (t.transcript || t.segments.length) && "transcript",
    writeMinutes && m.minutes && "minutes and review status", writeRecap && r.recap.text && "recap",
  ].filter(Boolean);
  if (replace.length && !window.confirm("Replace saved " + replace.join(", ") +
    "? Cancel to back up your work or create a separate meeting. This cannot be undone.")) return false;
  if (options.upload && (!file.size || file.size > 25 * 1024 * 1024))
    throw Error("Choose a non-empty recording up to 25 MB.");
  const audio = new FormData();
  audio.append("audio", file);
  if (options.upload) {
    progress(0, "Saving recording");
    const result = await request<{recordingRevision:number}>("/api/audio/"+meeting.id,"PUT",audio);
    revision = result.recordingRevision;
    options.uploaded(revision);
  }
  progress(0, options.upload ? "Saved" : "Already saved");
  async function storeTranscript(transcript: string, segments: Segment[], cleanupPending: boolean) {
    const version = await save("transcript", t.version, { transcript, segments, cleanupPending });
    Object.assign(t, { transcript, segments, version, cleanupPending,
      transcriptRevision: revision, recordingRevision: revision });
    options.restored({...t});
  }
  if (transcribe) {
    progress(1,"Transcribing audio");
    const raw = await generate<{transcript:string;segments:Segment[]}>("/api/audio/transcribe",audio,t.version);
    if (!raw.transcript?.trim()) { forget(); throw Error("No speech detected. Check the recording."); }
    progress(1,"Saving original");
    await storeTranscript(raw.transcript.trim(),raw.segments ?? [],!!raw.segments?.length);
  } else options.restored(t);
  progress(1,transcribe ? "Saved" : "Using saved text");
  if (t.cleanupPending && t.segments.length) {
    progress(2,"Cleaning passages");
    let lines: string[];
    let fallback = false;
    try {
      const data = await generate<{lines:string[]}>(base+"transcript/clean",
        {recordingRevision:revision,segments:t.segments},t.version);
      if (!Array.isArray(data.lines) || data.lines.length !== t.segments.length ||
          data.lines.some(line => typeof line !== "string" || !line.trim()) ||
          data.lines.join(" ").length > 100000) throw new RequestFailure(502,"Invalid cleanup");
      lines = data.lines;
    } catch (error) {
      if (!(error instanceof RequestFailure) || (error.status !== 429 && error.status < 500)) throw error;
      fallback = true;
      lines = t.segments.map(s => s.text.replace(/\s+/g," ").trim().replace(/ +([,.!?])/g,"$1"));
    }
    if (lines.every(Boolean) && lines.join(" ").length <= 100000) {
      const rows = t.segments.map((s,i) => ({...s, cleaned:lines[i]}));
      await storeTranscript(lines.join(" "),rows,false);
      progress(2,fallback ? "Local spacing only" : "Saved with originals");
    } else {
      await storeTranscript(t.transcript,t.segments,false);
      progress(2,"Kept original text");
    }
  } else progress(2, t.segments.length ? "Kept saved edits" : "Skipped · no timestamps");
  const outputLanguage = options.language;
  let minutes = m.minutes;
  if (writeMinutes) {
    progress(3,"Generating minutes");
    const data = await generate<{minutes:string}>("/api/minutes/generate",
      {meeting,transcript:t.transcript,outputLanguage},t.version);
    if (!data.minutes?.trim()) { forget(); throw Error("Empty minutes. Please retry."); }
    minutes = data.minutes;
    progress(3,"Saving draft");
    await save("minutes",m.version,{minutes,sourceTranscript:t.transcript,minutesLanguage:outputLanguage,markReviewed:false});
    options.refreshDrafts();
  }
  progress(3,writeMinutes ? "Draft saved" : "Already current");
  if (writeRecap) {
    progress(4,"Generating recap");
    const data = await generate<{recap:string}>("/api/minutes/recap",{minutes,outputLanguage},r.version);
    if (!data.recap?.trim()) { forget(); throw Error("Empty recap. Please retry."); }
    progress(4,"Saving recap");
    await save("recap",r.version,{text:data.recap.trim(),sourceMinutes:minutes,language:outputLanguage});
    options.refreshDrafts();
  }
  progress(4,writeRecap ? "Saved" : "Already current");
  forget();
  return true;
}
