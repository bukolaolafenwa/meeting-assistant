# Two-factor authentication and security activity

Run both npm installs from the project root with Node 24 or newer. Stop the dev servers before updating.

```sh
(cd server && npm ci && npm run build && node --test tests/*.test.cjs)
(cd frontend && npm ci && npm run build && node --experimental-strip-types --test tests/*.test.mjs)
```

## Server configuration

Generate a key once with this command. It appends to the local server/.env only when no key is defined.

```sh
node -e 'const fs=require("node:fs"),p="server/.env";if(process.env.TWO_FACTOR_KEY||(fs.existsSync(p)&&/^\s*(?:export\s+)?TWO_FACTOR_KEY\s*=/m.test(fs.readFileSync(p,"utf8"))))throw Error("Existing key detected. Keep it.");fs.appendFileSync(p,"\nTWO_FACTOR_KEY="+require("node:crypto").randomBytes(32).toString("hex")+"\n",{mode:0o600})'
```

Keep this 64-character hexadecimal key private. Back it up separately from the database in a password manager. Never commit it or put it in Vite. Use the same key on all replicas for a given database. Replacing it prevents existing app codes from working. Recovery codes can still be used. With no key, existing password-only accounts still work and setup is unavailable. Never deploy an older password-only server against a database with enrolled users.

Restart both dev servers. Keep the existing Brevo configuration and verify the test account email. Browser and factor alerts run independently of optional reminder preferences. Email delivery is best effort. Production requires HTTPS, NODE_ENV=production and a correctly configured client origin. Leave LOGIN_FIELD_ERRORS off in production.

## Acceptance checks

Use a test account A with verified email and a separate account B. Keep the clock automatic on the phone and computer. Save other work first.

1. Sign in as A. Under Account settings, open Two-factor authentication. Confirm setup rejects a wrong account password.
2. Enter the correct password. Scan the QR in an authenticator app. In Microsoft Authenticator select Other account. Alternatively enter the setup key manually. Save all ten recovery codes securely. Do not send screenshots of this screen.
3. A wrong code must leave 2FA off. The setup expires in ten minutes. Cancel and start again if necessary. Confirm with a current code and check all A sessions end.
4. Sign in again. A password alone must stop at Verify your sign-in. Wait for a fresh six-digit code. A used code must fail. A fresh code should let you in.
5. Sign out and try one recovery code. Check that nine remain. Reusing that code must fail. A password reset still requires the authenticator or an unused recovery code at the next login.
6. Use a private window to sign in. Check A's verified inbox for the new browser alert. Signing in again in the same window with an app code should avoid a repeat alert. Recovery use sends its own alert.
7. Sign in as B in a separate profile. B must see only B's history. A wrong password for A should appear only in A's activity. Refresh activity to see recent changes.
8. In A's Active sessions, end another session. The affected browser should lose access on its next authenticated request. Refresh activity. Check the approximate browser and WAT time.
9. Try disabling 2FA with a wrong password or invalid code. Then use the correct password and a fresh app code or unused recovery code. Expect sign-out everywhere and a security email. The next sign-in needs only the password.
10. Check password change alerts and sign-out everywhere. If testing lockout, do it last. Five failed factor attempts in a five-minute window block further checks for the rest of that window. The password limit is ten failed credential checks per IP per 15-minute window. Unknown accounts count. Successful sign-ins, second-factor prompts and wrong codes do not use the password allowance. In-flight requests temporarily reserve slots. The password counter is local to the server process, while the code counter is stored per account in MongoDB.

## Sign-in countdown

The server returns HTTP 429 with Retry-After seconds and the affected stage. The form shows the remaining time and re-enables submission automatically. Reloading the tab restores the password deadline if session storage is available. Leaving the code screen clears the password and code locally. Signing in again with valid credentials rechecks the account cooldown on the server. Registration and password recovery keep their own limits.

For a manual check, use a test account. Enter a wrong code five times and confirm that only verification pauses. Use Back to sign in to try another account. After expiry, use a fresh code. Separately try ten incorrect passwords and check that Sign in pauses even after a refresh. Do this last because accounts on the same network share the IP limit.

## Operational notes

The QR is rendered in the browser. A ten-minute encrypted setup ticket binds enrolment to the account, session and session version. An active secret uses AES-256-GCM. The server accepts a 30-second TOTP within one time step either way and atomically rejects used or older steps. Only hashes of the random recovery codes are saved. To replace the codes, disable 2FA and set it up again. Losing both the authenticator and every backup code prevents self-service access.

The last 50 events are stored per account. Events contain approximate device labels, masked network information and a timestamp. Browser recognition uses a separate 90-day HttpOnly cookie and up to 12 stored token hashes. It never bypasses 2FA. Clearing cookies, private windows and switching browser profiles may trigger an alert. Password changes, password resets and sign-out everywhere clear recognition. No new database migration or scheduled worker is needed.
