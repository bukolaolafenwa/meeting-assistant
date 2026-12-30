# Phase 7E · Account privacy and data management

Open Account settings → Privacy and data. Existing accounts continue to accept direct meeting shares and workspace additions until they change these preferences. The two settings apply independently to new additions. They do not revoke existing access, prevent assignments for current members or hide your name from current collaborators.

Downloading, clearing chat history and forgetting browsers require your current password and, when enabled, a fresh authenticator code or unused recovery code. Each operation consumes its own code. Use a new code for each action. The same account-level code cooldown applies. Actions are recorded under Security activity.

The JSON export includes profile values, the optional 96×96 RGB avatar encoded in base64, sharing and email preferences, recorded security activity, retained AI usage events, owned meeting text, tasks, workspace names and saved conversations linked to meetings you still own. Keep this file private. Your meeting text may include names and comments from other people. This is a personal export, not a complete database backup. It omits audio files, raw database records, account credentials, contact lists of collaborators and meetings owned by others. The server sends rows incrementally. The browser assembles the download in memory.

Clearing chats permanently removes eligible saved conversations for this account, including chats no longer linked to available meetings. Busy or newer records may remain. Refresh other open tabs. Previously downloaded copies, meetings, analytics, AI usage and other users' chats are unchanged. Forgetting browsers resets recognition for new-browser alerts. Use Active sessions to sign out remotely.

## Manual checks

Use test accounts A and B. Create disposable chats before checking deletion. Use an account whose entire saved chat history you can afford to erase.

1. Verify the counts against A's own meetings, workspaces and conversations.
2. Disable direct shares on A, save and refresh. B should be unable to add A to a new meeting but can still add A to a workspace.
3. Reverse these settings and repeat with a different meeting and workspace. Check existing memberships remain.
4. Change preferences in two tabs. A stale save should prompt a refresh.
5. Test a wrong password. No file should download. With 2FA enabled, verify that an invalid code also prevents the download.
6. Export with valid credentials. Open the JSON locally. Check for A's saved text and the absence of B's private meeting, login secrets and audio storage paths.
7. Forget browsers. Confirm the session remains active. Sign out and back in. Check the new-browser alert with verified email and Brevo enabled.
8. On the disposable account, cancel clearing first. Then type CLEAR and confirm with fresh credentials. Check chat history, other meetings, account B and Security activity.
