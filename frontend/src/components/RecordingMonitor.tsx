import { useEffect, useRef, useState } from "react";

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
}

type Props = {
  stream: MediaStream;
  paused: boolean;
  bytes: number;
  elapsed: () => number;
};

export default function RecordingMonitor({ stream, paused, bytes, elapsed }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seconds, setSeconds] = useState(0);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const tick = () => setSeconds(Math.floor(elapsed() / 1000));
    tick();
    if (paused) return;
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [elapsed, paused]);

  useEffect(() => {
    if (paused) return;
    const node = canvas.current;
    if (!node) return;
    let context: AudioContext | undefined;
    let frame = 0;
    let closed = false;
    try {
      const brush = node.getContext("2d");
      if (!brush) throw new Error("Missing canvas");
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      // No connection to speakers, so the microphone cannot feed back.
      context.createMediaStreamSource(stream).connect(analyser);
      void context.resume().catch(() => { if (!closed) setUnavailable(true); });
      const samples = new Float32Array(analyser.fftSize);
      const draw = () => {
        analyser.getFloatTimeDomainData(samples);
        brush.clearRect(0, 0, node.width, node.height);
        brush.fillStyle = "#5eead4";
        for (let bar = 0; bar < 128; bar++) {
          let peak = 0;
          for (let i = bar * 16; i < (bar + 1) * 16; i++) {
            peak = Math.max(peak, Math.abs(samples[i]));
          }
          const height = Math.min(92, 3 + Math.sqrt(peak) * 120);
          brush.fillRect(bar * 6, (96 - height) / 2, 4, height);
        }
        frame = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      setUnavailable(true);
    }
    return () => {
      closed = true;
      cancelAnimationFrame(frame);
      void context?.close().catch(() => {});
    };
  }, [stream, paused]);

  const size = bytes / 1048576;
  return (
    <div className="mb-4 rounded-2xl bg-slate-950 p-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 font-medium">
          <span className={`size-2.5 rounded-full ${paused ? "bg-amber-400" : "bg-rose-400"}`} />
          {paused ? "Paused" : "Recording"}
        </span>
        <span role="timer" className="font-mono text-2xl">{clock(seconds)}</span>
      </div>
      {unavailable ? <p className="my-3">Waveform unavailable. Recording can continue.</p> :
        <canvas ref={canvas} width={768} height={96} aria-label="Live microphone waveform"
          className={`my-3 h-16 w-full ${paused ? "opacity-30" : ""}`} />}
      <p className="text-sm text-slate-300">About {size.toFixed(1)} MB recorded · 25 MB upload limit</p>
      {size >= 22 && <p role="alert" className="mt-2 text-amber-300">
        {size >= 25 ? "Download this recording. It may be too large to upload." :
          "Near the upload limit. Stop soon and save this recording."}
      </p>}
    </div>
  );
}
