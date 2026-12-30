import { useState, useEffect } from "react"
import { QRCodeSVG } from "qrcode.react"
import { ShieldCheck, History } from "lucide-react"
import PasswordInput from "./PasswordInput"
import { API_URL } from "../api"

const panel = "space-y-4 rounded-xl border border-slate-200 bg-white p-5"
const field =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal text-slate-900"
const action = "rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
const link = "font-semibold text-indigo-700 hover:underline disabled:opacity-50"
const label = "block text-sm font-semibold text-slate-700"
type Security = {
  enabled: boolean
  available: boolean
  remaining: number
  alerts: boolean
  events: { at: string; event: string; device: string; network: string }[]
}
type Setup = { secret: string; ticket: string; uri: string; codes: string[] }
async function request(path = "", body?: object, signal?: AbortSignal) {
  const response = await fetch(API_URL + "/api/auth/account/security" + path, {
    credentials: "include",
    cache: "no-store",
    signal,
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result)
    throw Error(result?.message || "Could not load security settings. Sign in again.")
  return result
}
export default function AccountSecurity({ email, signOut }: { email: string; signOut: () => void }) {
  const [data, set] = useState<Security>()
  const [setup, show] = useState<Setup>()
  const [editing, edit] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState("")
  const [refresh, reload] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    request("", undefined, ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) set(result)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail("Could not load security settings.")
      })
    return () => ctrl.abort()
  }, [refresh, email])
  const operation = data?.enabled ? "disable" : setup ? "enable" : "setup"
  return (
    <>
      <section className={panel}>
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <ShieldCheck size={21} />
          Two-factor authentication
        </h3>
        {!editing && error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {!data ? (
          <button
            type="button"
            className={link}
            onClick={() => {
              fail("")
              reload(refresh + 1)
            }}
          >
            {error ? "Retry" : "Loading…"}
          </button>
        ) : (
          <>
            <p className="text-sm">
              {data.enabled ? (
                <>
                  <strong className="text-emerald-700">On</strong> · {data.remaining} recovery codes left
                </>
              ) : (
                <>Off · Add an authenticator app to protect your sign-in.</>
              )}
            </p>
            {!data.available && (
              <p className="text-amber-800">
                Authenticator key unavailable. Use a recovery code if enabled, and contact the
                administrator.
              </p>
            )}
            {(data.available || data.enabled) && !editing && (
              <button
                type="button"
                className={link}
                onClick={() => {
                  edit(true)
                  fail("")
                }}
              >
                {data.enabled ? "Turn off two-factor authentication" : "Set up authenticator"}
              </button>
            )}
            {editing && (
              <form
                key={operation}
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (busy) return
                  const values = new FormData(e.currentTarget)
                  if (
                    operation !== "setup" &&
                    !confirm("This will end all sessions. Save any other work before continuing.")
                  )
                    return
                  wait(true)
                  fail("")
                  try {
                    const result = await request("/" + operation, {
                      accountEmail: email,
                      password: values.get("password"),
                      code: values.get("code"),
                      ticket: setup?.ticket,
                    })
                    if (operation === "setup") show(result)
                    else signOut()
                  } catch (err) {
                    fail(err instanceof Error ? err.message : "Please retry.")
                  } finally {
                    wait(false)
                  }
                }}
              >
                <fieldset disabled={busy} className="min-w-0 space-y-4">
                  {!setup && (
                    <PasswordInput
                      name="password"
                      autoComplete="current-password"
                      required
                      maxLength={128}
                      label="Account password"
                      labelClassName={label}
                      className={field}
                    />
                  )}
                  {setup && (
                    <>
                      <p>
                        1. Scan within 10 minutes using Google Authenticator or Microsoft Authenticator.
                        Choose an account that uses a time-based code.
                      </p>
                      <QRCodeSVG
                        className="mx-auto max-w-full"
                        value={setup.uri}
                        size={208}
                        marginSize={4}
                        title="Authenticator setup QR code"
                      />
                      <details>
                        <summary className={link}>Enter a setup key manually</summary>
                        <code className="break-all">{setup.secret}</code>
                      </details>
                      <p>
                        2. Store these single-use recovery codes in a safe place. They appear only during
                        setup. You need one if you lose access to your authenticator.
                      </p>
                      <textarea
                        aria-label="Recovery codes"
                        readOnly
                        rows={10}
                        wrap="off"
                        value={setup.codes.join("\n")}
                        className="w-full rounded-lg bg-slate-100 p-3 font-mono text-sm"
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <label className="block">
                        <input type="checkbox" required /> I saved my recovery codes.
                      </label>
                      <p>
                        3. Enter the six-digit code. After activation, wait for a new code before signing
                        in.
                      </p>
                    </>
                  )}
                  {(setup || data.enabled) && (
                    <label className={label}>
                      {setup ? "Authenticator code" : "Authenticator or recovery code"}
                      <input
                        className={field}
                        name="code"
                        autoComplete="one-time-code"
                        inputMode={setup ? "numeric" : "text"}
                        pattern={setup ? "[0-9]{6}" : undefined}
                        required
                        maxLength={setup ? 6 : 64}
                      />
                    </label>
                  )}
                  {error && (
                    <p role="alert" className="text-sm text-red-700">
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-4">
                    <button className={action}>
                      {busy
                        ? "Working…"
                        : setup
                          ? "Enable and sign out"
                          : data.enabled
                            ? "Disable and sign out"
                            : "Show QR code"}
                    </button>
                    <button
                      type="button"
                      className={link}
                      onClick={() => {
                        edit(false)
                        show(undefined)
                        fail("")
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
          </>
        )}
      </section>
      {data && (
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <History size={21} />
              Security activity
            </h3>
            <button
              className={link}
              type="button"
              disabled={busy || editing}
              onClick={() => {
                fail("")
                reload(refresh + 1)
              }}
            >
              Refresh activity
            </button>
          </div>
          <p className="text-sm text-slate-600">
            {data.alerts
              ? "New browser alerts go to your verified email, even when reminders are off."
              : "New browser alerts need verified email and an enabled mail service."}{" "}
            Clearing cookies or using a private window can trigger another alert.
          </p>
          <p className="text-sm">Latest 50 events · Lagos time (WAT) · Device labels are approximate.</p>
          {!data.events.length && <p>No activity recorded yet.</p>}
          <ul className="max-h-72 overflow-auto">
            {data.events.map((row, i) => (
              <li key={i} className="border-t border-slate-100 py-3 text-sm">
                <strong className={/Failed|rejected/.test(row.event) ? "text-red-700" : ""}>
                  {row.event}
                </strong>
                <p>
                  {row.device} · {new Date(row.at).toLocaleString("en-GB", { timeZone: "Africa/Lagos" })}{" "}
                  {row.network && " · " + row.network}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
