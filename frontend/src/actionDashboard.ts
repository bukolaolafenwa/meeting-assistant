export const statuses = ["Open", "In progress", "Done"] as const;
export type Status = typeof statuses[number];
export type Row = {
  meetingId: string; title: string; date: string; version: number;
  id: string; task: string; owner: string; deadline: string; due: string; status: Status;
};
export const views = ["All", "Overdue", "Due today", "Next 7 days", "No date", "Done"] as const;
export type View = typeof views[number];

export function group(row: Row, today: string) {
  if (row.status === "Done") return "Done";
  if (!row.due) return "No date";
  if (row.due < today) return "Overdue";
  if (row.due === today) return "Due today";
  return Date.parse(row.due) - Date.parse(today) <= 7 * 86400000 ? "Next 7 days" : "Later";
}

// The cards describe the selected owner across meetings, independent of list filters.
export function ownerSummary(rows: Row[], today: string, owner: string) {
  const totals: Record<View, number> = {
    All: 0, Overdue: 0, "Due today": 0, "Next 7 days": 0, "No date": 0, Done: 0,
  };
  for (const row of rows) {
    if (owner && row.owner.trim() !== owner) continue;
    totals.All++;
    const bucket = group(row, today);
    if (bucket !== "Later") totals[bucket]++;
  }
  return totals;
}

export function filterTasks(rows: Row[], today: string, view: View, query: string, owner: string, status: string) {
  const term = query.trim().toLowerCase();
  return rows.filter(row =>
    (view === "All" || group(row, today) === view) &&
    (!owner || row.owner.trim() === owner) &&
    (!status || row.status === status) &&
    [row.task, row.owner, row.title].some(field => field.toLowerCase().includes(term))
  ).sort((a,b) => Number(a.status === "Done") - Number(b.status === "Done")
    || Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due)
    || a.title.localeCompare(b.title));
}

// The version belongs to the entire meeting, even when a sibling task is hidden by filters.
export function afterSave(rows: Row[], target: Row, status: Status, version: number) {
  return rows.map(row => row.meetingId === target.meetingId
    ? {...row, version, status: row.id === target.id ? status : row.status}
    : row);
}
