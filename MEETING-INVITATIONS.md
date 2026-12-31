# Meeting invitations and RSVP · 8A and 8B

Apply on top of Phase 7E. Restart the server. No new dependencies, database migration or scheduled worker are required. Invitations live on individual meeting records. Deleting the meeting removes its invitations. Existing meetings start with an empty guest list.

## Setup

Use the existing Brevo settings in server/.env. Set EMAIL_NOTIFICATIONS_ENABLED=true, BREVO_API_KEY, EMAIL_FROM (verified sender) and optionally BREVO_SENDER_NAME. CLIENT_ORIGIN must point to the frontend, for example http://localhost:5173 on the development Mac. Use a reachable HTTPS origin for other devices. Restart the server after changing settings. Never put the API key in the frontend.

Account B must allow direct shares in Account settings → Privacy and data. For email delivery, verify B's address and turn on **New meeting invitations and resends** under Notifications → Preferences. This new setting defaults to off. Turning off all emails includes invitation emails. Changing preferences does not send past invitations.

Account A opens an owned future meeting → Invite guests & track RSVPs. Enter B's registered address and confirm. The email contains a link to sign in and respond. Opening it makes no RSVP change. The link is specific to the invited account. It does not open a live room. For local testing, copy the email link into the browser profile where B is signed in.

## How it works

- The inbox shows the host's display name, meeting title, date and times in WAT. Other guests, addresses, notes, agenda and audio stay out of the inbox. Use Share meeting separately to grant content access.
- Each invitation is for one occurrence. Up to 100 guests per meeting. The organiser sees RSVP counts, not proof of attendance. Use Refresh guest list or Refresh invitations to see changes.
- In app means the invitation is saved without an email attempt. Submitted to Brevo means the provider accepted the request. Email unconfirmed means the app could not confirm submission. Check configuration and delivery logs before resending. A resend is available after one minute and preserves the current answer. It is unavailable after a decline for that schedule.
- Replies close at the start time, or at the end of the date for untimed meetings. Changing the date or time makes a previous response pending for the new slot. Automatic schedule change emails are outside this release.
- Withdrawing removes the invitation and its response. It leaves independent meeting and workspace permissions in place. Blocking new invitations leaves existing invitations intact.

## Two-account checks

Use disposable future meetings and separate browser profiles. Avoid sending email to other people during testing.

1. With invitation emails off, invite B. Check In app, one Pending guest and B's dashboard inbox.
2. Try the same address again. Expect an inline error, one guest and no second send.
3. Enable invitation emails on verified B. Use another meeting. Confirm submission and check B's actual inbox or spam folder.
4. Open the email link as A. The invited response form should be unavailable. Open as B and check the highlighted meeting.
5. Choose Accept, Tentative and Decline in turn. Refresh A's guest list after each. Check counts and that Decline disables resend.
6. Accept again. Verify that no new direct meeting share appeared. Check unrelated existing shares still work.
7. After one minute, resend. Confirm the response remains Accepted. Check a second immediate resend is blocked.
8. Disable B's direct sharing preference. Try a new invitation from A. Check for a message below Registered email. Restore the preference afterwards.
9. Withdraw from A. Refresh B's inbox and reopen the old link. Check the invitation is gone.
10. Test a past meeting and a date-only future meeting. Check the closed state and date-only label.

## Automated verification

From the repository root run

```sh
(cd server && npm run build && node --test tests/*.test.cjs)
(cd frontend && npm run build && node --experimental-strip-types --test tests/*.test.mjs)
```

The invitation route tests use fixture collections and simulated email delivery. Verify inbox delivery separately with your own two accounts.
