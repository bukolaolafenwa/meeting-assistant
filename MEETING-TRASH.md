# Phase 8C.1 • Meeting Trash and recovery

Apply to Phase 8C. Restart the server and refresh the frontend. No dependency changes, environment variables or manual migration are required. Timed restores use the same MongoDB transactions as timed meeting creation.

## How it works

- In All meetings, choose Move to Trash on an owned meeting card. Close the create form first. A repeated meeting is moved one occurrence at a time.
- Open Trash near the top of Your meetings. Restore returns the same record to All meetings. A time conflict leaves it in Trash until the conflicting slot is freed.
- This is reversible deletion. There is no expiry or permanent erase. Notes, tasks, recordings, invitations, direct permissions and workspace links are retained. Storage is not reclaimed. Hidden workspace links still occupy link capacity.
- While trashed, meetings are excluded from normal meeting queries, personal meeting exports and linked chat history. Prior downloads, sent mail, cached pages and work already in progress cannot be recalled. Refresh other tabs.
- Restoring resumes sharing, including access for people who joined a linked workspace while the meeting was in Trash. Existing RSVP answers are retained. No cancellation or restoration email is sent.
- Google Calendar removes managed copies on the next successful sync for each connected account. Previously linked manual copies and eligible automatic copies resume on restoration. Disconnected accounts and independent calendar imports are unaffected. Wait for a successful sync before restoring to observe removal.
- The server checks ownership on GET /api/trash, PUT /api/trash/:id and PUT /api/trash/:id/restore. Active queries match null or absent trashedAt. Future raw database and aggregation queries must enforce this filter explicitly.

## Checks from the project root

    (cd server && npm run build && node --test tests/*.test.cjs)
    (cd frontend && npm run build && node --experimental-strip-types --test tests/*.test.mjs)

## Manual checks with two accounts

1. A creates a disposable timed meeting tomorrow with an agenda. Share with B, invite B and accept from B. Enable owned sync on A and accepted sync on B. Check both calendars.
2. Cancel Move to Trash once. Confirm the meeting remains. Then confirm the move. Check All meetings, search, tasks and the workspace after refreshing.
3. Refresh B. Check the shared meeting and RSVP disappear and B cannot see A's Trash. Try an old link.
4. Use Sync now on both accounts or wait for a successful background pass. Confirm only this meeting's managed events disappear. This covers the outstanding Phase 8C deletion check.
5. In A, restore from Trash. Verify notes, recordings if present, sharing, RSVP and workspace membership. Sync twice on both accounts and check for one event per eligible calendar.
6. Trash again, schedule another meeting in the freed slot and try restoring. Confirm a conflict. Move the replacement to another slot and retry.
7. With automatic owned sync off, add a separate meeting manually to Google Calendar. Repeat the move, sync, restore and sync cycle. Check for a single restored event.
