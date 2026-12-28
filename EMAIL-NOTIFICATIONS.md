# Optional email reminders

Add the following settings to server/.env or the server host's secret settings. Keep secrets out of Git and the frontend.

```dotenv
EMAIL_NOTIFICATIONS_ENABLED=false
BREVO_API_KEY=
EMAIL_FROM=
BREVO_SENDER_NAME="Meeting Assistant"
```

Use a Brevo transactional API key and a verified sender address. Set EMAIL_NOTIFICATIONS_ENABLED=true and restart the backend to enable delivery. Keep a server process running for scheduled emails. There is no separate cron job. Set the flag to false and restart all instances to stop delivery. Stored preferences survive a restart.

## Recipient setup

Open Notifications → Preferences → Email notifications in the recipient account. Send the verification code to the address on that account. The code lasts ten minutes and allows five attempts. Wait two minutes before requesting another. Verification leaves all switches off. The verification email and alerts use Brevo quota.

- Assignments cover unfinished tasks explicitly linked to this account, including current matches on activation.
- Deadline reminders cover those tasks with confirmed dates. The stages are tomorrow, today and overdue in Lagos time. Overdue stays one stage.
- Meeting reminders follow the configured lead time on meetings owned by the account. Meetings without a start time or reminder are excluded.

The server checks about once per minute, independent of the browser. A single message combines new counts and links for up to 20 updated items. Set CLIENT_ORIGIN to the frontend origin, without a trailing slash. The default http://localhost:5173 works on the development computer only. Links open current data after sign-in and grant no access. No task names, meeting titles or recordings are sent. In-app settings and email settings operate independently. Turning off email cannot recall a message already submitted. Verification only controls email delivery and does not change workspace or sharing permissions.

## Check delivery

After verifying a test recipient, enable assignments. Link an open task to that account and wait for a scan. Refresh email settings to see the latest reminder attempt. Check the inbox and Brevo transactional logs for delivery. A provider acceptance is not a delivery receipt. Confirm there is no duplicate on the next scan. Disable emails and assign another task to confirm in-app updates continue.

MongoDB records active reminder keys before each submission. An unconfirmed or failed attempt is not automatically retried, to avoid duplicates. A task that leaves the active set and returns can trigger another alert. Downtime can cause a short meeting reminder window to be missed. Use the in-app dashboard for the current list.

Run the backend build and node --test tests/emailAlerts.test.cjs from server to test with simulated delivery and database calls.
