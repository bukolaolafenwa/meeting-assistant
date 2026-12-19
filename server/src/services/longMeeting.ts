export function splitTranscript(text: string) {
  const parts: string[] = [];
  while (text.length > 12000) {
    const window = text.slice(0, 12000);
    let end = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(". ")) + 1;
    if (end < 8000) end = window.lastIndexOf(" ") + 1;
    if (end < 8000) end = /[\uD800-\uDBFF]/.test(window.at(-1)!) ? 11999 : 12000;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  return [...parts, text];
}

export async function prepareTranscript(text: string, extract: (part: string) => Promise<string>) {
  const parts = splitTranscript(text);
  if (parts.length === 1) return text;
  const sections = [];
  for (const [index, part] of parts.entries()) {
    const notes = (await extract(part)).trim();
    if (!notes) throw new Error("Missing section notes");
    sections.push({ section: index + 1, notes });
  }
  return JSON.stringify(sections);
}
