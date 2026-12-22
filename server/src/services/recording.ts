// Documents created before recording revisions were introduced count as revision zero.
export function revisionFilter(revision: unknown) {
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    return null;
  }
  return revision === 0
    ? { $or: [{ recordingRevision: 0 }, { recordingRevision: { $exists: false } }] }
    : { recordingRevision: revision };
}

export type Segment = { start: number; end: number; text: string; cleaned?: string; speaker?: string; bookmarked?: boolean };

export function parseSegments(value: unknown): Segment[] | null {
  if (!Array.isArray(value) || value.length > 5000) return null;
  const segments: Segment[] = [];
  let size = 0, cleanedSize = 0;
  for (const item of value) {
    if (!item || typeof item.text !== "string" ||
        !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
        item.start < (segments.at(-1)?.start ?? 0) || item.end < item.start) return null;
    size += item.text.length;
    if (size > 100000) return null;
    const segment: Segment = { start: item.start, end: item.end, text: item.text };
    if (item.speaker !== undefined) {
      if (typeof item.speaker !== "string" || item.speaker.length > 60 || /[\r\n]/.test(item.speaker)) return null;
      if (item.speaker.trim()) segment.speaker = item.speaker.trim();
    }
    if (item.bookmarked === true) segment.bookmarked = true;
    if (item.cleaned !== undefined) {
      if (typeof item.cleaned !== "string" || !item.cleaned.trim()) return null;
      cleanedSize += item.cleaned.length;
      if (cleanedSize > 100000) return null;
      segment.cleaned = item.cleaned;
    }
    segments.push(segment);
  }
  return segments;
}

// Each editor has a separate counter because edits don't change recordingRevision.
export function editFilter(field: string, version: unknown) {
  if (version === undefined) return {}; // older clients
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return null;
  return { [field]: version === 0 ? { $in: [0, null] } : version };
}
