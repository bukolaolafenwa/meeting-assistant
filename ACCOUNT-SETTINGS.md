# Account settings and recovery

Apply meeting-account-security.patch to the email-enabled main branch. This patch adds no dependencies. Restart both processes after rebuilding. Existing accounts and session cookies use revision zero until credentials change. A new sign-in records an approximate browser and platform label. The email address remains read-only.

Open Account settings in the signed-in header. The browser centre-crops the picture and stores only 96 × 96 RGB pixels, without the original file or metadata. The name is used for future activity. Earlier minutes, transcripts and text-only task owner names remain unchanged. The other profile fields are private. The live photo option is off by default and requires the separate live integration patch after both features are present.

Use Email verification and preferences to verify the sign-in email before testing recovery. The existing Brevo configuration in server/.env must include EMAIL_NOTIFICATIONS_ENABLED=true, BREVO_API_KEY and EMAIL_FROM. No new secrets are required. Turning reminder categories off does not disable recovery. The eight-digit verification code and 32-character password reset code are different. Only accounts with a previously verified email can use automated recovery. A signed-out user who never verified the address cannot use this recovery path.

## Acceptance checks

1. Sign in as A. Open Account settings, enter a new name, title, organisation and bio. Save, reload and verify all four fields.
2. Choose a JPEG, PNG or WebP up to 5 MB. Save, reload and verify the header picture. Remove it, save and verify initials return.
3. Open settings in two tabs before editing. Save different changes in each. The second save should ask you to reload.
4. Sign in as B in a separate browser profile. Check that A’s private fields and sessions are absent.
5. Under A’s email preferences verify the address or check that it shows Verified. Confirm the existing reminder choices still work.
6. Sign in as A in a private window too. Reopen settings in the normal window. End only the other session. Refresh the private window and verify it asks for sign-in.
7. Try the wrong current password and mismatched new passwords. Then use the right current password and a new passphrase of 15–128 characters. Both sessions should require a fresh login on the next authenticated request. Check the old password fails.
8. Sign out, choose Forgot password? and enter A’s verified email. Check Brevo delivery. Paste the emailed code within 15 minutes, set a new password and sign in. Reusing the code should fail.
9. Try recovery with a nonexistent email. Expect the same generic acknowledgement. No message should be delivered. Allow at least two minutes between code requests for the same address.
10. Sign in on two browsers as A. Select Sign out everywhere. Refresh both windows. Confirm B is still signed in.

Session revocation takes effect at the next authenticated server check. It cannot erase content already displayed or immediately disconnect an independently issued live media token. Save work before ending sessions. The reset email is sent in the running backend process. A restart during delivery can require another request. Check the backend and Brevo delivery logs if a verified address gets no mail. Do not post codes or secrets in screenshots.
