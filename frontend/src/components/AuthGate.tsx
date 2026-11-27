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

const API_URL = "http://localhost:5001";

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
  const [user, setUser] = useState<User | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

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

    if (submittingRef.current || checkFailed) return;

    setError("");
    setStatus("");

    const cleanEmail = email.trim().toLowerCase();

    if (isRegistering) {
      if (!name.trim() || name.trim().length > 100) {
        setError("Enter a name containing between 1 and 100 characters.");
        return;
      }

      if (password.length < 15 || password.length > 128) {
        setError("Password must contain between 15 and 128 characters.");
        return;
      }

      if (password !== confirmPassword) {
        setError("The passwords do not match.");
        return;
      }
    }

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
                  password,
                },
          ),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message ||
            (isRegistering
              ? "Could not create your account."
              : "Could not sign in."),
        );
      }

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
          key={mode}
          onSubmit={handleSubmit}
          className="mt-6 space-y-5"
        >
          <fieldset
            disabled={isSubmitting || checkFailed}
            className="space-y-5"
          >
            {isRegistering && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block font-medium text-slate-700"
                >
                  Name
                </label>

                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={inputClasses}
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block font-medium text-slate-700"
              >
                Email
              </label>

              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={inputClasses}
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block font-medium text-slate-700"
              >
                Password
              </label>

              <input
                id="auth-password"
                name="password"
                type="password"
                autoComplete={
                  isRegistering ? "new-password" : "current-password"
                }
                required
                minLength={isRegistering ? 15 : undefined}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-describedby={
                  isRegistering ? "password-help" : undefined
                }
                className={inputClasses}
              />

              {isRegistering && (
                <p
                  id="password-help"
                  className="mt-2 text-sm text-slate-500"
                >
                  Use 15–128 characters. A long, memorable passphrase
                  works well.
                </p>
              )}
            </div>

            {isRegistering && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block font-medium text-slate-700"
                >
                  Confirm password
                </label>

                <input
                  id="auth-confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(event) =>
                    setConfirmPassword(event.target.value)
                  }
                  className={inputClasses}
                />
              </div>
            )}

            <button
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