import type { Segment } from "./TranscriptTimeline";

function labelled(row:Segment) {
  return (row.speaker?.trim() ? row.speaker.trim()+": " : "") + row.text.trim();
}

export function timestamp(ms: number) {
  return new Date(ms).toISOString().slice(11, 23);
}

export function subtitles(rows: Segment[], format: "srt" | "vtt") {
  const stamp = (ms: number) => format === "vtt" ? timestamp(ms) : timestamp(ms).replace(".", ",");
  return (format === "vtt" ? "WEBVTT\n\n" : "") + rows.map((row, index) => {
    const start = Math.round(row.start * 1000);
    const end = Math.max(start + 1, Math.round(row.end * 1000));
    const text = labelled(row).replace(/\s+/g, " ").trim().replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `${index + 1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`;
  }).join("\n");
}

export async function exportTranscript(rows: Segment[], title: string, format: string) {
  const lines = rows.map(row => timestamp(Math.floor(row.start) * 1000).slice(0, 8) + "  " + labelled(row));
  const text = lines.join("\n\n");
  if (format === "copy") return navigator.clipboard.writeText(text);
  if (format === "pdf") {
    const page = window.open("", "_blank");
    if (!page) throw new Error("Allow pop-ups to print");
    page.opener = null;
    const doc = page.document;
    doc.title = title;
    doc.body.style.cssText = "font: 12pt/1.6 system-ui; margin: 8%; white-space: pre-wrap;";
    const heading = doc.createElement("h1");
    heading.textContent = title;
    doc.body.append(heading);
    for (const line of lines) {
      const p = doc.createElement("p");
      p.style.breakInside = "avoid";
      p.textContent = line;
      doc.body.append(p);
    }
    page.focus();
    page.print();
    return;
  }
  let blob: Blob;
  if (format === "docx") {
    const { Document, Packer, Paragraph, HeadingLevel } = await import("docx");
    const children = [new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
      ...lines.map(line => new Paragraph({ text: line, spacing: { after: 160 } }))];
    blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
  } else {
    const content = format === "srt" || format === "vtt" ? subtitles(rows, format) : text;
    blob = new Blob([content], { type: format === "vtt" ? "text/vtt;charset=utf-8" : "text/plain;charset=utf-8" });
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = title.replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 100) + "." + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
