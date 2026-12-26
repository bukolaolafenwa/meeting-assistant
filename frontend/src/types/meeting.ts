export type Meeting = {
  id: string;
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  remindMinutes?: number;
  scheduleVersion?: number;
  attendees: string;
  agenda: string;
};
export type MeetingDraft = Omit<Meeting,"id"> & {
  repeat?: "none"|"daily"|"weekly"|"fortnightly"|"monthly";
  count?: number;
};
