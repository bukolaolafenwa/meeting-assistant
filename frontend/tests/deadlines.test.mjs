import test from "node:test";
import assert from "node:assert/strict";
import { checkDeadline, formatDay, localDay } from "../src/deadlines.ts";
import { suggestions } from "../src/actionSuggestions.ts";

test("saved minutes suggest dates without changing extracted wording", () => {
  const [task] = suggestions("Task: Send report\nOwner: David\nDeadline: By next Monday.");
  assert.deepEqual(checkDeadline(task.deadline, "2026-12-26"), {suggestion:"2026-12-28"});
  assert.equal(task.deadline, "By next Monday.");
  assert.equal(checkDeadline("next Monday", "2026-12-28").suggestion, "2027-01-04");
  assert.equal(checkDeadline("Monday", "2026-12-28").suggestion, undefined);
});

test("relative dates use the meeting day across year and daylight saving boundaries", () => {
  assert.equal(checkDeadline("Tomorrow", "2026-12-31").suggestion, "2027-01-01");
  assert.equal(checkDeadline("in two weeks", "2026-12-26").suggestion, "2027-01-09");
  assert.equal(checkDeadline("In 3 days", "2026-03-07").suggestion, "2026-03-10");
  assert.equal(checkDeadline("Today", "2026-03-07").suggestion, "2026-03-07");
  assert.equal(checkDeadline("by the end of the month", "2028-02-01").suggestion, "2028-02-29");
});

test("day-first, ISO and English month dates agree", () => {
  for (const phrase of ["03/01/2027","2027-01-03","3 Jan 2027","Sunday, 3 January 2027"]) {
    assert.deepEqual(checkDeadline(phrase,"2026-12-26"), {suggestion:"2027-01-03"});
  }
  assert.match(formatDay("2027-01-03"), /Sun.*3 Jan 2027/);
});

test("invalid dates, conflicting weekdays and unclear phrases never suggest guesses", () => {
  for (const phrase of ["31/04/2027","2027-02-29","Saturday 24 December 2026","next week","Monday or Friday","in two business days"]) {
    const advice = checkDeadline(phrase,"2026-12-26");
    assert.ok(advice.warning);
    assert.equal(advice.suggestion, undefined);
  }
  assert.equal(checkDeadline("Tomorrow","2026-02-30").suggestion, undefined);
  assert.deepEqual(checkDeadline("Not specified.", "2026-12-26"), {});
});

test("flag a conflicting confirmed date and clear the suggestion when the dates match", () => {
  const advice = checkDeadline("Next Saturday","2026-12-20","2026-12-24");
  assert.match(advice.warning, /Thu.*24 Dec 2026/);
  assert.equal(advice.suggestion, "2026-12-26");
  assert.deepEqual(checkDeadline("Next Saturday","2026-12-20","2026-12-26"), {});
  assert.match(checkDeadline("", "2026-12-20", "2026-12-19").warning, /before/);
});

test("manual creation uses the local calendar even close to midnight", () => {
  assert.equal(localDay(new Date(2026, 11, 26, 0, 5)), "2026-12-26");
  assert.equal(localDay(new Date(2026, 11, 26, 23, 55)), "2026-12-26");
});

test("manual dates stay fixed while extracted and legacy tasks use the meeting day", () => {
  const manual = JSON.parse(JSON.stringify({manualCreatedOn:"2026-12-26"}));
  assert.equal(checkDeadline("Tomorrow", "2026-12-22").suggestion, "2026-12-23");
  for (const meeting of ["2026-12-22","2027-01-01"]) {
    assert.equal(checkDeadline("Tomorrow", meeting, "", manual.manualCreatedOn).suggestion, "2026-12-27");
    assert.deepEqual(checkDeadline("Tomorrow", meeting, "2026-12-27", manual.manualCreatedOn), {});
  }
  assert.match(checkDeadline("Tomorrow","2026-12-22","2026-12-23",manual.manualCreatedOn).warning,/differs/);
  assert.match(checkDeadline("", "2026-12-22","2026-12-23",manual.manualCreatedOn).warning,/task creation/);
});
