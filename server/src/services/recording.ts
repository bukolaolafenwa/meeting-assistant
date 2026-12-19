// Documents created before recording revisions were introduced count as revision zero.
export function revisionFilter(revision: unknown) {
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    return null;
  }
  return revision === 0
    ? { $or: [{ recordingRevision: 0 }, { recordingRevision: { $exists: false } }] }
    : { recordingRevision: revision };
}

export type Segment = { start: number; end: number; text: string };

export function parseSegments(value: unknown): Segment[] | null {
  if (!Array.isArray(value) || value.length > 5000) return null;
  const segments: Segment[] = [];
  let size = 0;
  for (const item of value) {
    if (!item || typeof item.text !== "string" ||
        !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
        item.start < (segments.at(-1)?.start ?? 0) || item.end < item.start) return null;
    size += item.text.length;
    if (size > 100000) return null;
    segments.push({ start: item.start, end: item.end, text: item.text });
  }
  return segments;
}
