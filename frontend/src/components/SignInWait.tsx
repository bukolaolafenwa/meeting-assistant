import {useState} from "react"
import {Clock3} from "lucide-react"
import {clock} from "../validation"
import {useTimer} from "./Validation"

const key = "meeting.passwordRetryUntil"

function restore() {
  try {
    const end = Number(sessionStorage.getItem(key))
    return end > Date.now() && end <= Date.now() + 900000 ? end : 0
  } catch {
    return 0
  }
}

export function useSignInWait(challenge: boolean, registering: boolean) {
  const [passwordEnd, setPasswordEnd] = useState(restore)
  const [factorEnd, setFactorEnd] = useState(0)
  const seconds = useTimer(registering ? 0 : challenge ? factorEnd : passwordEnd)

  function start(stage: "factor" | "password", delay: number) {
    const end = Date.now() + delay * 1000
    if (stage === "factor") {
      setFactorEnd(end)
    } else {
      setPasswordEnd(end)
      // Only the password deadline survives a reload. Never persist login details.
      try { sessionStorage.setItem(key, String(end)) } catch { /* Storage is optional. */ }
    }
  }

  const notice = seconds > 0 && (
    <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <Clock3 size={19} aria-hidden className="mt-0.5 shrink-0"/>
      <div>
        <p role="alert" className="font-semibold">{challenge
          ? "Too many incorrect verification codes."
          : "Too many unsuccessful sign-in attempts."}</p>
        <p className="mt-1">Try again in <strong role="timer" className="tabular-nums">{clock(seconds)}</strong>.</p>
        {challenge && <p className="mt-1">Use a fresh authenticator code when the timer ends.</p>}
      </div>
    </div>
  )
  return {notice, blocked: seconds > 0, start, clearFactor: () => setFactorEnd(0)}
}
