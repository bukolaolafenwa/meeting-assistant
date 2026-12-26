// Treat meeting dates as calendar days. UTC arithmetic avoids local timezone and DST shifts.
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const months = "january february march april may june july august september october november december".split(" ");
const counts = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const display = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function calendarDay(iso: string) {
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(iso)) return null;
  const date = new Date(iso + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? date : null;
}

export function formatDay(iso: string) {
  const date = calendarDay(iso);
  return date ? display.format(date) : "";
}

type Advice = { suggestion?: string; warning?: string };

export function localDay(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Only new manual tasks have a creation day. Older tasks keep their meeting-based behaviour.
export function checkDeadline(raw: string, meetingDate: string, due = "", manualCreatedOn?: string): Advice {
  const reference = manualCreatedOn ?? meetingDate;
  const origin = manualCreatedOn === undefined ? "the meeting" : "task creation";
  const text = raw.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!]$/, "")
    .replace(/^(?:due (?:by |on )?|by |on )/, "");
  const base = calendarDay(reference);
  const early = base && due && due < reference ? `The confirmed date is before ${origin}.` : undefined;
  if (/^(?:|not specified|none|n\/a|tbd|no deadline|unspecified)$/.test(text)) {
    return early ? { warning: early } : {};
  }

  const invalid = { warning: "That calendar date is invalid. Check the day, month and year." };
  const unknown = { warning: "Couldn’t determine one date. Check the wording or choose a date manually." };
  const iso = text.match(/^\d{4}-\d{2}-\d{2}$/);
  const numeric = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const named = text.match(/^(?:([a-z]+),? )?(\d{1,2}) ([a-z]+) (\d{4})$/);
  const weekday = text.match(/^(?:next )?([a-z]+)$/);
  const interval = text.match(/^in (\d{1,3}|[a-z]+) (day|week)s?$/);
  let suggestion: string;
  if (iso || numeric || named) {
    if (iso) suggestion = text;
    else {
      const day = numeric?.[1] ?? named![2];
      const year = numeric?.[3] ?? named![4];
      const month = numeric ? Number(numeric[2]) : months.findIndex(name =>
        name === named![3] || name.slice(0, 3) === named![3]) + 1;
      suggestion = [year, String(month).padStart(2, "0"), day.padStart(2, "0")].join("-");
    }
    const parsed = calendarDay(suggestion);
    if (!parsed) return invalid;
    if (named?.[1] && weekdays[parsed.getUTCDay()] !== named[1]) {
      return { warning: "Check the stated weekday. The calendar date falls on " + formatDay(suggestion) + "." };
    }
  } else {
    if (!base) return { warning: "A valid reference date is needed for relative deadlines." };
    const target = weekday ? weekdays.indexOf(weekday[1]) : -1;
    if (text === "tomorrow" || text === "today") {
      if (text === "tomorrow") base.setUTCDate(base.getUTCDate() + 1);
    } else if (/^(?:the )?end of (?:the |this )?month$/.test(text)) {
      base.setUTCMonth(base.getUTCMonth() + 1, 0);
    } else if (target !== -1) {
      const days = (target - base.getUTCDay() + 7) % 7;
      if (!days && !text.startsWith("next ")) return unknown;
      base.setUTCDate(base.getUTCDate() + (days || 7));
    } else if (interval) {
      const count = /^\d+$/.test(interval[1]) ? Number(interval[1]) : counts.indexOf(interval[1]);
      if (count < 1) return unknown;
      base.setUTCDate(base.getUTCDate() + count * (interval[2] === "week" ? 7 : 1));
    } else return unknown;
    if (base.getUTCFullYear() > 9999) return invalid;
    suggestion = base.toISOString().slice(0, 10);
  }

  if (due === suggestion) return early ? { warning: early } : {};
  if (due) return { suggestion, warning: "The stated deadline differs from the confirmed date (" + formatDay(due) + ")." };
  if (base && suggestion < reference) return { suggestion, warning: `The stated deadline is before ${origin}.` };
  return { suggestion };
}
