import {highlights,type Passage} from "../globalSearch";
import RecordingHistory from "./RecordingHistory";
import ActionTracker from "./ActionTracker";
import { processMeeting, stages, type Pending } from "../processMeeting";
import { useAutosave } from "../hooks/useAutosave";
import { API_URL } from "../api";
import RecordingMonitor,{clock} from "./RecordingMonitor";
import TranscriptTimeline, { type Segment } from "./TranscriptTimeline";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import MeetingMinutes from "./MeetingMinutes";
import type { Meeting } from "../types/meeting";
import { useUnsavedChanges } from "../hooks/useUnsavedChanges";

type MeetingAudioProps = {
  meeting: Meeting;
  passage?:Passage;
};

function MeetingAudio({ meeting,passage }: MeetingAudioProps) {
  const meetingId = meeting.id;
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState("");

  const [isLoadingAudio, setIsLoadingAudio] = useState(true);
  const [saveStatus, setSaveStatus] = useState("");

  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [hasSavedAudio, setHasSavedAudio] = useState(false);
  const [audioLoadError, setAudioLoadError] = useState("");
  const audioRequestRef = useRef(false);


  const [transcript, setTranscript] = useState("");
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(true);
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [transcriptLoadError, setTranscriptLoadError] = useState("");
  const transcriptRequestRef = useRef(false);

  const [transcriptStatus, setTranscriptStatus] = useState("");
  const [isTranscribing, setIsTranscribing] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef("");
  const mountedRef = useRef(false);

  const player = useRef<HTMLAudioElement>(null);
  const [revision, setRevision] = useState(0);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [savedPassages, setSavedPassages] = useState<Segment[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [timelineDirty, setTimelineDirty] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [preview, setPreview] = useState("");
  const [freshTranscript, setFreshTranscript] = useState(false);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const [bytes, setBytes] = useState(0);
  const timing = useRef({ accumulated: 0, started: 0 });
  function elapsed() {
    const { accumulated, started } = timing.current;
    return accumulated + (started ? performance.now() - started : 0);
  }
  const [paused, setPaused] = useState(false);
  const [hasUnsavedAudio, setHasUnsavedAudio] = useState(false);
  const [savedTranscript, setSavedTranscript] = useState("");

  const version = useRef(0);
  const target=useRef<HTMLDivElement>(null);
  const jumped=useRef(false);
  const [jumpNotice,setJumpNotice]=useState("");
  const [dismissed,setDismissed]=useState(false);
  const changed=hasUnsavedAudio || freshTranscript || isRecording || isStarting;
  useEffect(()=>{
    if(!passage || dismissed) return;
    if(changed){setDismissed(true);return;}
    const box=target.current;
    box?.focus({preventScroll:true});
    box?.scrollIntoView({block:"center"});
  },[passage,changed,dismissed]);

  useEffect(()=>{
    if(!passage || jumped.current || dismissed || changed || isLoadingTranscript || isLoadingAudio) return;
    const audio=player.current;
    if(!audio || revision!==passage.revision || sourceRevision!==revision ||
       !savedPassages.some(s=>s.start===passage.seconds)){
      setJumpNotice("Audio unavailable or the passage changed. Check the latest recording before trying again.");
      jumped.current=true;
      return;
    }
    const box=target.current;
    const fail=()=>{
      if(jumped.current) return;
      jumped.current=true;
      setJumpNotice("Could not seek to the saved time. Try selecting the timestamp in the transcript.");
    };
    const confirm=()=>{
      if(jumped.current || audio.seeking) return;
      if(Math.abs(audio.currentTime-passage.seconds)>0.15) return fail();
      jumped.current=true;
      setJumpNotice("Search passage selected. Press Play to listen.");
      if(document.activeElement===box) {
        audio.focus({preventScroll:true});
        box?.scrollIntoView({block:"center"});
      }
    };
    const seek=()=>{
      try {
        if(audio.duration<passage.seconds) return fail();
        audio.addEventListener("seeked",confirm);
        audio.currentTime=passage.seconds;
        if(!audio.seeking) confirm();
      } catch {fail();}
    };
    const timer=window.setTimeout(fail,15000);
    audio.addEventListener("error",fail);
    if(audio.error) fail();
    else if(audio.readyState>=1) seek();
    else audio.addEventListener("loadedmetadata",seek,{once:true});
    return ()=>{
      clearTimeout(timer);
      audio.removeEventListener("loadedmetadata",seek);
      audio.removeEventListener("seeked",confirm);
      audio.removeEventListener("error",fail);
    };
  },[passage,isLoadingAudio,isLoadingTranscript,revision,sourceRevision,savedPassages,changed,dismissed,audioUrl]);
  const pending = useRef<Pending>({});
  const run = useRef<AbortController | null>(null);
  const [processing, setProcessing] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [failure, setFailure] = useState("");
  const [finished, setFinished] = useState(false);
  const [draftsBlocked, setDraftsBlocked] = useState(true);
  const [taskSource, setTaskSource] = useState("");
  const [generation, setGeneration] = useState(0);
  const [language, setLanguage] = useState("English");
  useEffect(() => () => run.current?.abort(), []);

  useUnsavedChanges(
    processing ||
    hasUnsavedAudio || !!preview || freshTranscript || timelineDirty || cleaning ||
    transcript !== savedTranscript ||
    isStarting ||
    isRecording ||
    isUploading ||
    isTranscribing ||
    isSavingTranscript,
);

  const isBusy = processing || cleaning ||
  isStarting ||
  isLoadingAudio ||
  isUploading ||
  isTranscribing ||
  isRecording ||
  isLoadingTranscript ||
  isSavingTranscript ||
  transcriptLoadError !== "" ||
  audioLoadError !== "";

  // Clean up the microphone and temporary playback URL.
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      const recorder = recorderRef.current;

      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;

        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);


  // Restore this meeting's recording from the backend.
useEffect(() => {
  const controller = new AbortController();

  async function restoreAudio() {
    try {
      const response = await fetch(
        `${API_URL}/api/audio/${meetingId}`,
        {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Could not load recording information.",
        );
      }

      if (controller.signal.aborted) return;
      setRevision(result.recordingRevision);
      if (result.audio === null) return;

      const audio = result.audio;

      if (
        !audio ||
        typeof audio.originalName !== "string" ||
        typeof audio.mimeType !== "string" ||
        typeof audio.size !== "number"
      ) {
        throw new Error("The server returned invalid recording data.");
      }

      const fileResponse = await fetch(
        `${API_URL}/api/audio/${meetingId}/file?revision=${result.recordingRevision}`,
        {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      if (!fileResponse.ok) {
        throw new Error("Could not download the saved recording.");
      }

      const blob = await fileResponse.blob();

      if (controller.signal.aborted) return;

      const file = new File([blob], audio.originalName, {
        type: audio.mimeType,
      });

      const url = URL.createObjectURL(file);

      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = url;

      setAudioFile(file);
      setHasUnsavedAudio(false);
      setAudioUrl(url);
      setHasSavedAudio(true);
      setAudioLoadError("");
      setSaveStatus("Saved recording restored from your account.");
    } catch (error) {
      if (controller.signal.aborted) return;

      setAudioLoadError(
        error instanceof Error
          ? error.message
          : "Could not load the saved recording.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingAudio(false);
      }
    }
  }

  void restoreAudio();

  return () => controller.abort();
}, [meetingId]);


  // Restore the transcript saved in MongoDB.
useEffect(() => {
  const controller = new AbortController();

  async function restoreTranscript() {
    try {
      const response = await fetch(
        `${API_URL}/api/meetings/${meetingId}/transcript`,
        {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Could not load the transcript.",
        );
      }

      if (typeof result.transcript !== "string") {
        throw new Error("The server returned an invalid transcript.");
      }

      if (controller.signal.aborted) return;

      version.current = result.version ?? 0;
      setSourceRevision(result.transcriptRevision);
      setSegments(result.segments ?? []);
      setSavedPassages(result.segments ?? []);
      setTranscript(result.transcript);
      setSavedTranscript(result.transcript);
      setTranscriptStatus(
        result.transcript ? "Saved transcript restored." : "",
      );
      setTranscriptLoadError("");
    } catch (error) {
      if (controller.signal.aborted) return;

      setTranscriptLoadError(
        error instanceof Error
          ? error.message
          : "Could not load the transcript.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingTranscript(false);
      }
    }
  }

  void restoreTranscript();

  return () => controller.abort();
}, [meetingId]);


  function stopMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

 function selectAudio(file: File) {
  URL.revokeObjectURL(audioUrlRef.current);

  const url = URL.createObjectURL(file);

  audioUrlRef.current = url;
  setAudioFile(file);
  pending.current = {};
  setSteps([]);
  setFailure("");
  setFinished(false);
  setHasUnsavedAudio(true);
  setFreshTranscript(false);
  setTimelineDirty(false);
  setPreview("");
  setSegments([]);
  setSavedPassages([]);
  setAudioUrl(url);
  setError("");
  setUploadStatus("");
  setSaveStatus(
    "This recording has not been saved to your account. Choose Process meeting or Save recording before leaving.",
  );
}


  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("audio/")) {
      setError("Please select an audio file.");
      return;
    }

    if (draftsBlocked || transcript !== savedTranscript) {
      setError("Finish saving editor changes before changing the recording.");
      return;
    }
    if ((hasUnsavedAudio || timelineDirty || !!preview || freshTranscript) && !window.confirm("Discard unsaved audio and timeline changes and select this file?")) return;
    selectAudio(file);
  }

  async function startRecording() {
    if (isBusy) return;

    setError("");

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Audio recording is unavailable in this browser.");
      return;
    }

    if (draftsBlocked || transcript !== savedTranscript) {
      setError("Finish saving editor changes before changing the recording.");
      return;
    }
    if ((hasUnsavedAudio || timelineDirty || !!preview || freshTranscript) && !window.confirm("A new recording will replace unsaved audio and timeline changes. Continue?")) return;
    player.current?.pause();
    setIsStarting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      // Ask for a speech-friendly bitrate. The browser may choose a different rate.
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48000 });
      } catch {
        recorder = new MediaRecorder(stream);
      }
      const chunks: Blob[] = [];
      let failed = false;

      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
          if (mountedRef.current) setBytes(previous => previous + event.data.size);
        }
      };

      recorder.onerror = () => {
        failed = true;
        stopMicrophone();

        if (mountedRef.current) {
          setLiveStream(null);
          setIsRecording(false);
          setError("Recording failed. Please try again.");
        }
      };

      recorder.onstop = () => {
        stopMicrophone();
        recorderRef.current = null;

        if (!mountedRef.current || failed) return;

        setLiveStream(null);
        setIsRecording(false);

        const mimeType =
          recorder.mimeType || chunks[0]?.type || "audio/webm";

        const blob = new Blob(chunks, { type: mimeType });

        if (blob.size === 0) {
          setError("No audio was captured. Please try again.");
          return;
        }

        const extension = mimeType.includes("mp4")
          ? "m4a"
          : mimeType.includes("ogg")
            ? "ogg"
            : "webm";

        const file = new File(
          [blob],
          `meeting-${Date.now()}.${extension}`,
          { type: mimeType },
        );

        selectAudio(file);
      };

      setPaused(false);
      setBytes(0);
      recorder.start(1000);
      timing.current = { accumulated: 0, started: performance.now() };
      setLiveStream(stream);
      setIsRecording(true);
    } catch {
      stopMicrophone();
      recorderRef.current = null;

      if (mountedRef.current) {
        setError(
          "Could not start recording. Check microphone permissions and try again.",
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsStarting(false);
      }
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;

    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }

  async function uploadAudio() {
  if (!audioFile || isBusy || audioRequestRef.current) return;

  if (audioFile.size === 0) {
    setError("Please select a non-empty recording.");
    return;
  }

  if (audioFile.size > 25 * 1024 * 1024) {
    setError("Audio must be 25 MB or smaller to upload.");
    return;
  }

  if (
    hasSavedAudio &&
    !window.confirm(
      "Make this the current recording? The previous audio stays in history. Its timestamps, bookmarks and cleaned timeline will be cleared. Download any text you need before continuing.",
    )
  ) {
    return;
  }

  audioRequestRef.current = true;
  setIsUploading(true);
  setUploadStatus("");
  setError("");

  const formData = new FormData();
  formData.append("audio", audioFile);

  try {
    const response = await fetch(
      `${API_URL}/api/audio/${meetingId}`,
      {
        method: "PUT",
        headers: { "X-Recording-Revision": String(revision) },
        credentials: "include",
        body: formData,
      },
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Audio upload failed.");
    }

    if (mountedRef.current) {
      setRevision(result.recordingRevision);
      setHasSavedAudio(true);
      setHasUnsavedAudio(false);
      setSaveStatus("Recording saved to your account.");
      setUploadStatus("Recording saved successfully.");
    }
  } catch (error) {
    if (mountedRef.current) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save audio. Download it before leaving.",
      );
    }
  } finally {
    audioRequestRef.current = false;

    if (mountedRef.current) {
      setIsUploading(false);
    }
  }
}

  async function transcribeAudio() {
    if (!audioFile || isBusy) return;

    if (audioFile.size > 25 * 1024 * 1024) {
      setError("Audio must be 25 MB or smaller to transcribe.");
      return;
    }

    if (segments.length && !window.confirm("Transcribing again replaces this timeline and its bookmarks and cleanup if you save. Your editor text will be kept for review. Continue?")) return;
    setIsTranscribing(true);
    setError("");

    const formData = new FormData();
    formData.append("audio", audioFile);

    try {
      const response = await fetch(
        `${API_URL}/api/audio/transcribe`,
        {
          method: "POST",
          credentials: "include",
          body: formData,
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Transcription failed.");
      }

      if (typeof result.transcript !== "string") {
        throw new Error("The server returned an invalid transcript.");
      }

      if (mountedRef.current) {
        const nextText = result.transcript.trim();
        if (!nextText) throw new Error("No speech detected. The existing transcript is unchanged.");
        if (!result.segments?.length && segments.length) {
          throw new Error("No timestamps returned. Kept your existing timeline.");
        }
        setSegments(result.segments ?? []);
        setFreshTranscript(true);
        if (transcript.trim() && transcript !== nextText) {
          setPreview(nextText);
          setTranscriptStatus("Choose which text belongs with the current audio before saving.");
          return;
        }
        setPreview("");
        setTranscript(nextText);
        setTranscriptStatus(result.segments?.length
          ? "Timeline ready. Save the transcript to keep the timestamps."
          : "Transcript ready without timestamps. Review and save it.");
      }
    } catch (error) {
      if (mountedRef.current) {
        setError(
          error instanceof Error
            ? error.message
            : "Could not transcribe the audio.",
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsTranscribing(false);
      }
    }
  }


 async function saveTranscript() {
  if (preview || isBusy || transcriptRequestRef.current) return;

  if (revision !== sourceRevision && !freshTranscript &&
      !window.confirm("Have you verified this transcript against the current recording? Saving links them together.")) return;
  transcriptRequestRef.current = true;
  setIsSavingTranscript(true);
  setTranscriptStatus("");
  setError("");

  const textToSave = transcript;

  try {
    const response = await fetch(
      `${API_URL}/api/meetings/${meetingId}/transcript`,
      {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recordingRevision: revision,
          segments,
          transcript: textToSave,
          version: version.current,
        }),
      },
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.message || "Could not save the transcript.",
      );
    }

    if (mountedRef.current) {
      version.current = result.version ?? version.current + 1;
      setSourceRevision(revision);
      setFreshTranscript(false);
      setTimelineDirty(false);
      setSavedTranscript(textToSave);
      setSavedPassages(segments);
      setTranscriptStatus("Transcript saved to your account.");
    }
  } catch (error) {
    if (mountedRef.current) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not save the transcript. Copy the text before leaving.",
      );
      setTranscriptStatus("You have unsaved changes.");
    }
  } finally {
    transcriptRequestRef.current = false;

    if (mountedRef.current) {
      setIsSavingTranscript(false);
    }
  }
}

  const dirty = timelineDirty || transcript !== savedTranscript || freshTranscript;
  useAutosave(JSON.stringify([transcript, segments]), dirty,
    !isBusy && !preview && !hasUnsavedAudio && !!transcript.trim() &&
    (sourceRevision === revision || freshTranscript), saveTranscript);

  const blocked = isBusy || draftsBlocked || !!preview || dirty;
  async function startProcessing() {
    if (blocked || !audioFile || run.current) return;
    const controller = new AbortController();
    run.current = controller;
    setProcessing(true);
    setFinished(false);
    setFailure("");
    setError("");
    setSteps([]);
    let refresh = false;
    try {
      const done = await processMeeting({
        api: API_URL, meeting, file: audioFile, upload: hasUnsavedAudio, replacing: hasSavedAudio, revision,
        pending: pending.current, signal: controller.signal, language,
        progress: (index, message) => setSteps(previous => {
          const next = previous.slice();
          next[index] = message;
          return next;
        }),
        uploaded: next => {
          setRevision(next);
          setHasSavedAudio(true);
          setHasUnsavedAudio(false);
          setSaveStatus("Recording saved to your account.");
          setUploadStatus("");
        },
        restored: data => {
          version.current = data.version;
          setTranscript(data.transcript);
          setSavedTranscript(data.transcript);
          setSegments(data.segments);
          setSavedPassages(data.segments);
          setSourceRevision(data.transcriptRevision);
          setTranscriptStatus("Transcript saved to your account.");
        },
        refreshDrafts: () => { refresh = true; },
      });
      setFinished(done);
      if (!done) setSteps([]);
    } catch (e) {
      if (!controller.signal.aborted) setFailure(e instanceof Error ? e.message : "Processing stopped.");
    } finally {
      run.current = null;
      if (!controller.signal.aborted) {
        if (refresh) {
          setDraftsBlocked(true);
          setGeneration(count => count + 1);
        }
        setProcessing(false);
      }
    }
  }

  function downloadEditor() {
    const url = URL.createObjectURL(new Blob([transcript], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.download = "meeting-editor-backup.txt";
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  const buttonClasses =
    "rounded-lg px-5 py-3 font-medium text-white " +
    "disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold text-slate-900">
        Meeting audio
      </h2>

      <p className="mt-3 text-slate-600">
        Record using your microphone or select an existing recording.
        Inform participants before recording.
      </p>

      <div className="mt-6">
        {isRecording && liveStream && (
          <RecordingMonitor stream={liveStream} paused={paused} bytes={bytes} elapsed={elapsed} />
        )}
        {isRecording && (
          <button type="button" className={`${buttonClasses} mr-3 bg-slate-700`}
            onClick={() => {
              const recorder = recorderRef.current;
              if (recorder?.state === "recording") {
                recorder.pause();
                timing.current = { accumulated: elapsed(), started: 0 };
                setPaused(true);
              } else if (recorder?.state === "paused") {
                recorder.resume();
                timing.current.started = performance.now();
                setPaused(false);
              }
            }}>
            {paused ? "Resume recording" : "Pause recording"}
          </button>
        )}
        {isRecording ? (
          <button
            type="button"
            onClick={stopRecording}
            className={`${buttonClasses} bg-red-600 hover:bg-red-700`}
          >
            Stop recording
          </button>
        ) : (
          <button
            type="button"
            onClick={startRecording}
            disabled={isBusy}
            className={`${buttonClasses} bg-indigo-600 hover:bg-indigo-700 cursor-pointer`}
          >
            {isStarting ? "Opening microphone..." : "Start recording"}
          </button>
        )}

        <p role="status" className="mt-3 text-sm text-slate-600">
          {isRecording
            ? paused ? "Recording paused. Keep this screen open." : "Recording in progress. Keep this screen open."
            : "Recording is stopped."}
        </p>
      </div>

      <div className="mt-8">
        <label
          htmlFor="meeting-audio"
          className="block font-medium text-slate-700"
        >
          Or select an audio recording
        </label>

        <input
          id="meeting-audio"
          type="file"
          accept="audio/*"
          onChange={handleFileChange}
          disabled={isBusy}
          className="mt-3 block w-full text-sm text-slate-600
                     file:mr-4 file:rounded-lg file:border-0
                     file:bg-indigo-50 file:px-4 file:py-3
                     file:font-semibold file:text-indigo-700
                     hover:file:bg-indigo-100 disabled:opacity-50"
        />
      </div>

     <p role="status" className="mt-4 text-sm text-slate-600">
  {isRecording || isStarting ? "New audio has not been saved yet." : isLoadingAudio ? "Loading saved audio..." : saveStatus}
</p>

{isLoadingTranscript && (
  <p role="status" className="mt-4 text-sm text-slate-600">
    Loading saved transcript...
  </p>
)}

{audioLoadError && (
  <div className="mt-4">
    <p role="alert" className="text-sm text-red-600">
      {audioLoadError}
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

{transcriptLoadError && (
  <div className="mt-4">
    <p role="alert" className="text-sm text-red-600">
      {transcriptLoadError}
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
  <p role="alert" className="mt-4 text-sm text-red-600">
    {error}
  </p>
)}

      {!isRecording && !isStarting && audioFile && audioUrl && (
        <section className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-indigo-950">Process meeting</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Output language" value={language} disabled={isBusy}
                onChange={event => setLanguage(event.target.value)}
                className="rounded-lg border border-indigo-200 bg-white p-3">
                {["English","French","Spanish","Portuguese","German"].map(l => <option key={l}>{l}</option>)}
              </select>
              <button type="button" disabled={blocked} onClick={startProcessing}
                className={buttonClasses + " bg-indigo-700 hover:bg-indigo-800"}>
                {processing ? "Processing…" : failure ? "Resume processing" : "Process meeting"}
              </button>
            </div>
          </div>
          <p className="mt-2 text-sm text-slate-700">
            Saves the recording and sends audio or text to Groq as needed for transcription, cleanup,
            minutes and recap. Uses your Groq quota. Keep this tab open. Current saved work is reused.
          </p>
          {!processing && (dirty || draftsBlocked || preview) && (
            <p className="mt-2 text-sm">{preview ? "Choose a transcript version below." :
              "Waiting for editors. Check for unsaved changes or errors below."}</p>
          )}
          {steps.length > 0 && <ol aria-live="polite" className="mt-4 grid gap-2 sm:grid-cols-2">
            {stages.map((name,i) => <li key={name} className="rounded-lg bg-white p-3 text-sm">
              <strong>{name}</strong> · {failure && i === steps.length-1 ? "Stopped" : steps[i] || "Waiting"}
            </li>)}
          </ol>}
          {failure && <p role="alert" className="mt-3 text-red-800">{failure} Saved steps are kept.</p>}
          {finished && !dirty && !draftsBlocked && <p role="status" className="mt-3 font-medium text-emerald-800">
            Processing complete. Review the transcript, minutes and recap below.
          </p>}
        </section>
      )}

      {!isLoadingAudio && (hasSavedAudio || revision > 0) &&
        <RecordingHistory key={meetingId + "-" + revision} meetingId={meetingId} revision={revision} disabled={isBusy}/>}
      {!isRecording && !isStarting && audioFile && audioUrl && (
        <div className="mt-6 rounded-xl bg-slate-50 p-4">
          <h3 className="font-semibold text-slate-900">
            Current audio
          </h3>

          <p className="mt-2 break-all text-sm text-slate-600">
            {audioFile.name}
          </p>

          <p className="mt-1 text-sm text-slate-500">
            Size: {(audioFile.size / (1024 * 1024)).toFixed(2)} MB
          </p>

          <a
            href={audioUrl}
            download={audioFile.name}
            className="mt-4 inline-block font-medium text-indigo-600 hover:underline"
          >
            Download audio
          </a>

          <div className="mt-5">
            <button
              type="button"
              onClick={transcribeAudio}
              disabled={isBusy || !!preview}
              className={`${buttonClasses} bg-emerald-700 hover:bg-emerald-800 cursor-pointer`}
            >
              {isTranscribing ? "Transcribing..." : "Transcribe audio"}
            </button>

            <p role="status" className="mt-3 text-sm text-slate-600">
              {isTranscribing
                ? "Generating your transcript. Keep this screen open."
                : ""}
            </p>
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={uploadAudio}
              disabled={isBusy || !hasUnsavedAudio}
              className={`${buttonClasses} bg-indigo-600 hover:bg-indigo-700 cursor-pointer`}
            >
              {isUploading ? "Saving recording..." : "Save recording"}
            </button>

            <p role="status" className="mt-3 text-sm text-slate-600">
              {uploadStatus}
            </p>
          </div>
        </div>
      )}

      {passage && !dismissed && !changed && <div tabIndex={-1} ref={target}
        className="mt-4 scroll-mt-24 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <strong className="text-indigo-900">Search match · {clock(passage.seconds)}</strong>
          <button type="button" className="cursor-pointer text-indigo-700" onClick={()=>setDismissed(true)}>Dismiss match</button>
        </div>
        <p className="my-2 break-words">{highlights(passage.excerpt??"",passage.words??[]).map((part,i)=>
          i%2?<mark key={i} className="bg-amber-200">{part}</mark>:part)}</p>
        <p role="status" className="font-medium text-indigo-800">{jumpNotice || (isLoadingAudio || isLoadingTranscript
          ? "Loading the recording and transcript…" : "Finding this passage in the recording…")}</p>
      </div>}
      {!isRecording && !isStarting && audioUrl && (
        <div className="sticky top-2 z-10 mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <audio ref={player} key={audioUrl} controls preload="auto" src={audioUrl}
            aria-label="Meeting recording playback" className="min-w-0 basis-64 grow" />
          {[-10, 10].map(delta => (
            <button key={delta} type="button" className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium"
              onClick={() => {
                const audio = player.current;
                if (!audio) return;
                const end = Number.isFinite(audio.duration) ? audio.duration : Infinity;
                audio.currentTime = Math.min(end, Math.max(0, audio.currentTime + delta));
              }}>{delta > 0 ? "+10s" : "−10s"}</button>
          ))}
          <select key={audioUrl + "-rate"} aria-label="Playback speed" defaultValue="1"
            className="rounded-lg border border-slate-200 p-2 text-sm"
            onChange={e => { if (player.current) player.current.playbackRate = Number(e.target.value); }}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
          </select>
        </div>
      )}
      {!isRecording && !isStarting && segments.length > 0 && audioFile && audioUrl && (freshTranscript || revision === sourceRevision) && (
        <TranscriptTimeline initiallyClean={passage?.revision===revision && !hasUnsavedAudio && passage.cleaned} file={audioFile} attendees={meeting.attendees} key={audioUrl} player={player} segments={segments}
          title={meeting.title} meetingId={meetingId} revision={revision}
          saveMessage={isSavingTranscript ? "Saving transcript…" :
            timelineDirty || freshTranscript || transcript !== savedTranscript
              ? "Unsaved changes. Review and save the transcript below."
              : transcriptStatus}
          canClean={!hasUnsavedAudio && !freshTranscript && !isBusy}
          disabled={isBusy || !!preview} setCleaning={setCleaning}
          update={next => {
            setFinished(false);
            setSegments(next);
            setTimelineDirty(true);
            setTranscriptStatus("Save transcript to keep your bookmarks and cleaned passages.");
          }}
          applyText={text => {
            setTranscript(text);
            setTranscriptStatus("Review your edits, then save the transcript.");
          }}
        />
      )}
      {audioUrl && !isRecording && !isStarting && !segments.length && (
        <section className="mt-5 rounded-xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">Transcript tools</h3>
          <p className="my-2 text-sm text-slate-700">
            {hasUnsavedAudio ? "Save this recording first." :
              revision !== sourceRevision && transcript && !freshTranscript
              ? "The editor still contains text from an earlier recording. Download a copy before continuing."
              : "This recording has no timed passages yet."}
            {" "}Transcribe the audio and save the transcript to enable Groq cleanup, bookmarks and timed exports.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={isBusy || hasUnsavedAudio || !!preview} onClick={transcribeAudio}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-white disabled:opacity-50">
              {isTranscribing ? "Transcribing…" : "Generate timestamps"}
            </button>
            <button type="button" disabled className="rounded-lg border px-3 py-2 text-slate-500">Clean with Groq</button>
            <button type="button" disabled={!transcript.trim() || isBusy} onClick={() => {
              setTranscript(transcript.replace(/[ \t]+/g, " ").replace(/ +([,.!?])/g, "$1"));
              setTranscriptStatus("Review the spacing edits before saving.");
            }} className="rounded-lg border px-3 py-2 disabled:opacity-50">Fix editor spacing locally</button>
          </div>
        </section>
      )}
      {!!preview && (
        <section className="mt-4 rounded-xl border border-amber-300 p-4">
          <h3 className="font-semibold">Review the new transcription</h3>
          <p className="my-2 text-sm">Your previous text is still in the editor below. Choose one version before saving.</p>
          <p className="mb-3 max-h-48 overflow-auto whitespace-pre-wrap">{preview}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded-lg border px-3 py-2" onClick={() => {
              if (!window.confirm("Use the new transcription in the editor? Download the existing text first if you need it.")) return;
              setTranscript(preview);
              setPreview("");
              setTranscriptStatus("Review and save the new transcript.");
            }}>Use new transcription</button>
            <button type="button" className="rounded-lg border px-3 py-2" onClick={() => {
              if (!window.confirm("Have you checked that the existing text matches this recording?")) return;
              setPreview("");
              setTranscriptStatus("Save to link this editor text to the new timeline.");
            }}>Keep verified editor text</button>
          </div>
        </section>
      )}
      {!isBusy && !preview && (hasUnsavedAudio || sourceRevision !== revision || freshTranscript) && (
        <p role="status" className="mt-4 rounded-lg bg-amber-50 p-4 text-amber-900">
          {hasUnsavedAudio ? "Save the recording before saving its transcript." :
            freshTranscript ? "Review the new transcript and click Save transcript below." :
            "Check the text against the new recording before saving. Previous minutes and recaps need review."}
        </p>
      )}
      {!!transcript.trim() && !isRecording && !isStarting && (
        <button type="button" className="mt-4 font-medium text-indigo-700 underline"
          onClick={downloadEditor}>Download editor text (.txt)</button>
      )}
      {(transcript !== "" || transcriptStatus !== "") && (
        <div className="mt-8 border-t border-slate-200 pt-6">
          <label
            htmlFor="meeting-transcript"
            className="block text-xl font-semibold text-slate-900"
          >
            Meeting transcript
          </label>

          <p className="mt-2 text-sm text-slate-600">
            Non-empty edits save automatically after a short pause when linked to the current recording.
          </p>

          <textarea
            id="meeting-transcript"
            value={transcript}
            onChange={(event) => {
              setError("");
              setFinished(false);
              setTranscript(event.target.value);
              setTranscriptStatus("You have unsaved changes.");
            }}
            readOnly={isBusy || hasUnsavedAudio || !!preview}
            rows={10}
            className="mt-4 w-full rounded-lg border border-slate-300 p-4 leading-relaxed text-slate-700 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />

          <button
            type="button"
            onClick={saveTranscript}
            disabled={isBusy || hasUnsavedAudio || !!preview}
            className={`${buttonClasses} mt-4 bg-indigo-600 hover:bg-indigo-700 cursor-pointer`}
          >
            {isSavingTranscript ? "Saving transcript..." : "Save transcript"}
          </button>

          <p role="status" className="mt-3 text-sm text-slate-600">
            {transcriptStatus}
          </p>
        </div>
      )}

      
      <MeetingMinutes
        key={meetingId + ":" + generation}
        outputLanguage={language}
        setOutputLanguage={setLanguage}
        reportMinutes={setTaskSource}
        reportBlocked={setDraftsBlocked}
        meeting={meeting}
        transcript={transcript}
        recordingRevision={revision}
        disabled={isBusy || hasUnsavedAudio || sourceRevision !== revision || freshTranscript}
/>
      <ActionTracker meetingDate={meeting.date} passages={savedPassages} meetingId={meetingId} attendees={meeting.attendees} minutes={isBusy || hasUnsavedAudio || draftsBlocked ? "" : taskSource}/>
    </section>
  );
}

export default MeetingAudio;