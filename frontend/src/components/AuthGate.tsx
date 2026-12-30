import {useSignInWait} from "./SignInWait"
import {useValidation,TextField,PasswordGuide} from "./Validation"
import PasswordInput from "./PasswordInput"
import {AccountMenu,Recovery} from "./AccountSettings"
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { UnsavedChangesContext } from "../hooks/useUnsavedChanges";

type User = {
  id: string;
  name: string;
  email: string;
};

type AuthGateProps = {
  children: ReactNode;
};

import {API_URL} from "../api";

function isUser(value: unknown): value is User {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const user = value as Record<string, unknown>;

  return (
    typeof user.id === "string" &&
    typeof user.name === "string" &&
    typeof user.email === "string"
  );
}

function AuthGate({ children }: AuthGateProps) {
  const [challenge,askCode]=useState(false)
  const validation=useValidation()
  const [user, setUser] = useState<User | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  const [recover,setRecover] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const submittingRef = useRef(false);
  const [unsavedChanges] = useState(
  () => new Map<string, boolean>(),
);

  const isRegistering = mode === "register";
  const wait = useSignInWait(challenge, isRegistering)

  useEffect(() => {
    const controller = new AbortController();

    async function checkSession() {
      try {
        const response = await fetch(`${API_URL}/api/auth/me`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401) return;

        if (!response.ok) {
          throw new Error("Could not check your session.");
        }

        const result = await response.json();

        if (!isUser(result.user)) {
          throw new Error("The server returned invalid account data.");
        }

        if (!controller.signal.aborted) {
          setUser(result.user);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCheckFailed(true);
          setError(
            "Could not connect to the server. Check that the backend is running.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsChecking(false);
        }
      }
    }

    void checkSession();

    return () => controller.abort();
  }, []);

  function switchMode() {
    if (submittingRef.current) return;

    validation.reset()
    setMode((previous) =>
      previous === "login" ? "register" : "login",
    );

    setPassword("");
    setConfirmPassword("");
    setError("");
    setStatus("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submittingRef.current || checkFailed || wait.blocked) return;

    setError("");
    setStatus("");

    const cleanEmail = email.trim().toLowerCase();

    const form=event.currentTarget
    if(!challenge&&!validation.check(form))return
    const code=challenge?String(new FormData(form).get("factor")??"").trim():undefined

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await fetch(
        `${API_URL}/api/auth/${isRegistering ? "register" : "login"}`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            isRegistering
              ? {
                  name: name.trim(),
                  email: cleanEmail,
                  password,
                }
              : {
                  email: cleanEmail,
                  password,code,
                },
          ),
        },
      );

      const result = await response.json();

      if (!isRegistering && response.status === 429 &&
          (result.stage === "password" || result.stage === "factor") &&
          Number.isSafeInteger(result.retryAfter) && result.retryAfter > 0) {
        validation.reset()
        if (result.stage === "password") {
          askCode(false)
          setPassword("")
        } else {
          if (challenge) form.reset()
          askCode(true)
        }
        wait.start(result.stage, result.retryAfter)
        return
      }
      if(!isRegistering&&response.status===202&&result.requiresFactor){
        wait.clearFactor()
        askCode(true)
        return
      }
      if (!response.ok) {
        if(challenge&&response.status===401){
          askCode(false);setPassword("");setError("Sign in again with your email and password.");return
        }
        if(isRegistering&&response.status===409){validation.reject(form,"email",result.message);return}
        if(!isRegistering&&response.status===401){
          if(result.field==="password")validation.rejectSignIn(form,"login","Incorrect password. Try again.")
          else if(result.field==="email")validation.rejectSignIn(form,"email","No account found with this email address.")
          else setError("Incorrect email or password. Please try again.")
          return
        }
        throw new Error(
          result.message ||
            (isRegistering
              ? "Could not create your account."
              : "Could not sign in."),
        );
      }

      validation.reset()
      if (isRegistering) {
        setMode("login");
        setName("");
        setEmail(cleanEmail);
        setPassword("");
        setConfirmPassword("");
        setStatus("Account created successfully. Sign in to continue.");
      } else {
        if (!isUser(result.user)) {
          throw new Error("The server returned invalid account data.");
        }

        askCode(false)
        setUser(result.user);
        setPassword("");
        setConfirmPassword("");
        setStatus("");
        setCheckFailed(false);
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not complete the request. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleSignOut() {
  if (submittingRef.current) return;

  const needsWarning = Array.from(
    unsavedChanges.values(),
  ).some(Boolean);

  if (
    needsWarning &&
    !window.confirm(
      "You have unsaved changes or work in progress. Sign out anyway? Unsaved work will be lost.",
    )
  ) {
    return;
  }

  submittingRef.current = true;

    setIsSubmitting(true);
    setError("");
    setStatus("");

    try {
      const response = await fetch(`${API_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Could not sign out. Please try again.");
      }

      setUser(null);
      setMode("login");
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not sign out.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  const inputClasses =
    "mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 " +
    "focus:border-indigo-600 focus:outline-none focus:ring-2 " +
    "focus:ring-indigo-200 disabled:opacity-50";

  if (isChecking) {
    return (
      <p role="status" className="p-8 text-slate-600">
        Checking your session...
      </p>
    );
  }

  if (user) {
  return (
    <UnsavedChangesContext.Provider value={unsavedChanges}>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <p className="text-slate-700">
          Signed in as <strong>{user.name}</strong>
        </p>

        <AccountMenu key={user.id} name={user.name} email={user.email}
          rename={name=>setUser({...user,name})} signOut={()=>{
            setUser(null);setMode("login");setPassword("");setConfirmPassword("");setError("")
            setStatus("All sessions ended. Sign in again.")
          }}/>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSubmitting}
          className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? "Signing out..." : "Sign out"}
        </button>
      </header>

      {error && (
        <p role="alert" className="px-6 py-3 text-red-700">
          {error}
        </p>
      )}

      <div key={user.id}>{children}</div>
    </UnsavedChangesContext.Provider>
  );
}

  if(challenge)return <main className="grid min-h-screen place-items-center bg-slate-100 p-5">
    <form onSubmit={handleSubmit} className="w-full max-w-md space-y-5 rounded-2xl bg-white p-7 text-slate-900 shadow-sm">
      <h1 className="text-2xl font-bold">Verify your sign-in</h1>
      <p>Enter the six-digit code from your authenticator app or one unused recovery code.</p>
      <label className="block font-semibold">Authenticator or recovery code
        <input autoFocus name="factor" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} required
          maxLength={64} className={inputClasses} disabled={isSubmitting || wait.blocked} onChange={()=>setError("")}/>
      </label>
      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {wait.notice}
      <button disabled={isSubmitting || wait.blocked} className="w-full rounded-lg bg-indigo-600 p-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{isSubmitting?"Checking…":"Verify and sign in"}</button>
      <button disabled={isSubmitting} type="button" className="font-semibold text-indigo-700"
        onClick={()=>{wait.clearFactor();askCode(false);setPassword("");setError("");validation.reset()}}>Back to sign in</button>
    </form>
  </main>

  if(recover)return <Recovery initial={email} close={notice=>{
    setRecover(false);setError("");setPassword("");setStatus(notice)
  }}/>

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <section className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          {isRegistering
            ? "Create your account"
            : "Sign in to Meeting Assistant"}
        </h1>

        <p className="mt-3 text-slate-600">
          {isRegistering
            ? "Create an account to organise your meetings and minutes."
            : "Sign in to access your saved meetings."}
        </p>

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-700">
            {error}
          </p>
        )}

        {status && (
          <p role="status" className="mt-4 text-sm text-emerald-700">
            {status}
          </p>
        )}

        {checkFailed && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 cursor-pointer font-medium text-indigo-600 hover:underline"
          >
            Retry connection
          </button>
        )}

        <form
          {...validation.events}
          onChange={()=>{if(!isRegistering&&!checkFailed)setError("")}}
          key={mode}
          onSubmit={handleSubmit}
          className="mt-6 space-y-5"
        >
          <fieldset
            disabled={isSubmitting || checkFailed}
            className="space-y-5"
          >
            {isRegistering&&<TextField id="auth-name" name="name" label="Name" placeholder="Full name"
              autoComplete="name" required maxLength={100} value={name} onChange={e=>setName(e.target.value)}
              error={validation.feedback.name} className={inputClasses}/>}
            <TextField id="auth-email" name="email" type="email" label="Email" placeholder="name@example.com"
              autoComplete="username" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}
              error={validation.feedback.email} className={inputClasses}/>
            <PasswordInput label="Password" labelClassName="block text-sm font-semibold text-slate-700"
              id="auth-password" name={isRegistering?"password":"login"} autoComplete={isRegistering?"new-password":"current-password"}
              required minLength={isRegistering?15:undefined} maxLength={128} value={password}
              onChange={e=>setPassword(e.target.value)} className={inputClasses}
              error={validation.feedback[isRegistering?"password":"login"]}/>
            {isRegistering&&<>
              <PasswordInput label="Confirm password" labelClassName="block text-sm font-semibold text-slate-700"
                id="auth-confirm-password" name="confirm" autoComplete="new-password" required maxLength={128}
                value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}
                error={validation.feedback.confirm} className={inputClasses}/>
              <PasswordGuide values={validation.values}/>
            </>}

            {wait.notice}
            <button
              disabled={wait.blocked}
              type="submit"
              className="w-full cursor-pointer rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting
                ? isRegistering
                  ? "Creating account..."
                  : "Signing in..."
                : isRegistering
                  ? "Create account"
                  : "Sign in"}
            </button>
          </fieldset>
        </form>
        {!isRegistering&&<button type="button" disabled={isSubmitting} onClick={()=>{validation.reset();setRecover(true)}}
          className="mt-4 text-sm font-semibold text-indigo-700 hover:underline">Forgot password?</button>}

        <div className="mt-6 flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1 text-sm">
          <p className="text-slate-600">
            {isRegistering
              ? "Already have an account?"
              : "Don't have an account?"}
          </p>

          <button
            type="button"
            onClick={switchMode}
            disabled={isSubmitting}
            className="cursor-pointer font-semibold text-indigo-600 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRegistering ? "Sign in" : "Create account"}
          </button>
        </div>
      </section>
    </main>
  );
}

export default AuthGate;