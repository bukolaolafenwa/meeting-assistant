function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseActions(input: unknown) {
  if (!Array.isArray(input) || input.length > 150) return null;
  const ids = new Set<string>();
  const result = [];
  for (const row of input) {
    if (!row || typeof row.id !== "string" || !/^[\w-]{1,64}$/.test(row.id) || ids.has(row.id) ||
        typeof row.task !== "string" || !row.task.trim() || row.task.length > 500 ||
        typeof row.owner !== "string" || row.owner.length > 100 ||
        typeof row.deadline !== "string" || row.deadline.length > 100 ||
        !["Open", "In progress", "Done"].includes(row.status) || typeof row.due !== "string") return null;
    if (row.due && !validDay(row.due)) return null;
    const created: unknown = row.manualCreatedOn;
    if (created !== undefined && (!validDay(created) || created.startsWith("0"))) return null;
    ids.add(row.id);
    result.push({ id: row.id, task: row.task, owner: row.owner, deadline: row.deadline,
      due: row.due, status: row.status,
      ...(created === undefined ? {} : { manualCreatedOn: created }) });
  }
  return result;
}
