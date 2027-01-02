# Phase 8C · Google Calendar

This patch builds on the invitations branch. No new packages or database migration are required. The existing calendar and .ics download continue to work without Google credentials.

## Set up local development

1. Open [Google Cloud](https://console.cloud.google.com/) and create or select a project dedicated to Meeting Assistant. Enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) in this project.
2. In Google Auth Platform, use Branding to configure the app name, support email and developer contact. For personal Gmail accounts choose External, keep the app in Testing and add the Google addresses for A and B under Audience → Test users.
3. Under Data Access add openid, https://www.googleapis.com/auth/userinfo.email and https://www.googleapis.com/auth/calendar.app.created. The last scope permits managing secondary calendars created by the app. The account email identifies the connection. No access to the primary calendar is requested.
4. Go to Clients → Create client → Web application. Add the following exact **Authorised redirect URI** (the backend, with no trailing slash).

   `http://localhost:5001/api/google-calendar/callback`

5. Save the client ID and secret privately. In a local terminal generate a separate encryption key once using `openssl rand -hex 32`. Keep a private backup. Do not reuse TWO_FACTOR_KEY. Losing this key requires reconnection.
6. Edit server/.env. Replace the placeholders below. Update an existing CLIENT_ORIGIN rather than duplicating it.

```dotenv
CLIENT_ORIGIN=http://localhost:5173
GOOGLE_CLIENT_ID=replace-with-web-client-id
GOOGLE_CLIENT_SECRET=replace-with-web-client-secret
GOOGLE_REDIRECT_URI=http://localhost:5001/api/google-calendar/callback
GOOGLE_TOKEN_KEY=replace-with-64-hex-characters
```

7. Keep these values out of Git and frontend variables. Restart the backend and frontend. Use localhost consistently. Sign in at http://localhost:5173 and expand Google Calendar on the dashboard. Click Connect Google Calendar. Use your own test account and approve access in the same browser. Google returns you to the app. Confirm the email before selecting sync settings. Google may take a moment to display the new calendar.
8. For deployment use a registered HTTPS backend callback, the actual HTTPS frontend origin and same-site frontend and backend. Keep all server instances on the same key. Avoid logging callback query strings. Review Google's publishing and consent requirements before production.

## Behaviour

- The first connection creates a separate **Meeting Assistant** calendar. Both automatic options start off. Choose Meetings I own and/or Invitations I accepted and click Save and sync. Sync now uses the last saved choices. Refresh status reads the server without requesting changes.
- New automatic copies start with today's Lagos date. The server checks approximately every two minutes while running. Changes are one-way from Meeting Assistant. The app stores the connection, encrypted refresh token, settings and event mappings. Google receives the title, date or times and a private source marker. Avoid sensitive titles. No contact list, recording, transcript, minutes, agenda or guest list is copied. Google does not send additional guest invitations.
- Timed events use Lagos time. Date-only events are all-day and free. Deleting a meeting, withdrawing an invitation or moving away from Accepted removes the corresponding automatic copy on the next successful pass. A changed invitation schedule requires a new acceptance. Turning off a category removes its automatic copies, including previously synced past entries.
- To sync a single owned meeting, open its details → Add to Google Calendar. This pins it for continued updates even when automatic categories are off. Manually added meetings stay linked until the meeting is deleted or the account disconnects. Repeated adds reuse the same ID. Existing .ics imports are independent.
- Edit meetings in Meeting Assistant. Changes made directly in Google are not imported. Unchanged local records are skipped. An event deleted manually in Google may remain missing until the meeting changes. Avoid manually moving app events or adding Google guests.
- Disconnect removes the local credential, attempts Google revocation and leaves copies in Google. Settings, Google account identity and event references remain for same-account reconnection. If revocation fails, remove access in [Google Account connections](https://myaccount.google.com/connections). Disconnect before choosing a different account. A different Google account starts with a new calendar and no automatic selections.
- An expired grant prompts reconnection on the next Google request. External OAuth apps in Testing with Calendar access typically need reconnection after seven days. If the Google calendar itself was deleted, click Sync now then reconnect and choose settings again.

## Verification

```bash
(cd server && npm run build && node --test tests/*.test.cjs)
(cd frontend && npm run build && node --experimental-strip-types --test tests/*.test.mjs)
```

Automated tests use simulated Google responses and database fixtures. For the live test use two disposable future meetings and separate browsers or browser profiles.

1. Cancel consent once. No new connection should appear. Retry and connect A. Confirm the Google email and the new calendar in Google Calendar.
2. With both categories off, add one owned meeting twice from its details. Check that only one entry appears and .ics export still works.
3. Enable owned meetings and check a date-only meeting plus a timed one. Set Google's display timezone to Lagos for a direct comparison.
4. Change a title and time. Wait for the next pass or use Sync now. Check the original entry changed without a duplicate.
5. Connect B to a second Google account. Enable accepted invitations only. Invite B from A. Pending and tentative invitations should be absent.
6. Accept on B and sync. Check that only B's copy appears on B's connected calendar. Decline and sync again. Check that A's original remains.
7. Reaccept, sync, withdraw from A and sync on B. B's copy should disappear.
8. Disable automatic owned sync on A. The individual copy from step 2 should remain. Confirm deletion of a disposable linked meeting removes its copy.
9. Revoke Google access through Google Account connections. Use Sync now. Reconnect and check for duplicates.
10. Disconnect in Meeting Assistant. Existing Google events remain and further local edits stop syncing.

## Troubleshooting

- Setup required indicates missing or invalid server environment settings. Restart the server after changes.
- redirect_uri_mismatch means the callback in the Web application client and GOOGLE_REDIRECT_URI must match exactly.
- Access blocked can indicate a missing test user, an organisation restriction or a declined permission.
- For an expired app session, sign in to Meeting Assistant again and restart Connect. The flow is tied to a single session and expires in ten minutes.
- Google Calendar permission and quota errors may require enabling the API in the OAuth client's project or waiting before retrying.

[Google OAuth web flow](https://developers.google.com/identity/protocols/oauth2/web-server) · [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth) · [Create credentials](https://developers.google.com/workspace/guides/create-credentials)
