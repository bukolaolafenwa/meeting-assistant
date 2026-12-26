import { connection, mongo, Types } from "mongoose";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { stat } from "node:fs/promises";
import path from "node:path";

export type AudioRef = {
  filename: string; originalName: string; mimeType: string; size: number;
  gridId?: string | null; savedAt?: Date | null;
};

export function mode() {
  const value = process.env.AUDIO_STORAGE?.trim() || "local";
  if (value !== "local" && value !== "gridfs") throw Error("Invalid AUDIO_STORAGE");
  return value;
}

function bucket() {
  if (!connection.db) throw Error("Storage unavailable");
  return new mongo.GridFSBucket(connection.db, {bucketName:"meetingAudio"});
}

export function localPath(filename:string) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename) || filename === "." || filename === "..")
    throw Error("Invalid recording path");
  return path.resolve("uploads",filename);
}

export async function discardGrid(id:string) {
  await bucket().delete(new Types.ObjectId(id));
}

// Verify the remote bytes before the meeting is allowed to point at them.
export async function copyToGrid(audio: AudioRef) {
  const file = localPath(audio.filename);
  if ((await stat(file)).size !== audio.size || audio.size > 25*1024*1024)
    throw Error("Unexpected file size");
  const store = bucket();
  const upload = store.openUploadStream(audio.filename);
  try {
    await pipeline(createReadStream(file), upload);
    const source = createReadStream(file);
    try {
      const iterator = source[Symbol.asyncIterator]();
      let remaining: Buffer = Buffer.alloc(0);
      let total = 0;
      for await (const chunk of store.openDownloadStream(upload.id)) {
        while (remaining.length < chunk.length) {
          const part = await iterator.next();
          if (part.done) throw Error("Incomplete local audio");
          remaining = Buffer.concat([remaining,part.value]);
        }
        if (!remaining.subarray(0,chunk.length).equals(chunk)) throw Error("Audio verification failed");
        remaining = remaining.subarray(chunk.length);
        total += chunk.length;
      }
      if (total !== audio.size || remaining.length || !(await iterator.next()).done) throw Error("Length mismatch");
    } finally { source.destroy(); }
    return upload.id.toString();
  } catch (error) {
    await store.delete(upload.id).catch(()=>{});
    throw error;
  }
}

export function gridStream(id:string, start:number, end:number) {
  return bucket().openDownloadStream(new Types.ObjectId(id), {start,end});
}

export function publicInfo(audio:AudioRef) {
  return { originalName:audio.originalName, size:audio.size, mimeType:audio.mimeType,
    savedAt:audio.savedAt ?? null, storage:audio.gridId ? "gridfs" : "local" };
}
