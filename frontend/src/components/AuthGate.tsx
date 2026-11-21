import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";

type User = {
  id: string;
  name: string;
  email: string;
};

type AuthGateProps = {
  children: ReactNode;
};

const API_URL = "http://localhost:5001";

function AuthGate({ children }: AuthGateProps) {
  const [user, setUser] = useState<User | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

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

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Could not sign in.");
      }

      setUser(result.user);
      setPassword("");
      setCheckFailed(false);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not sign in.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOut() {
    setIsSubmitting(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Could not sign out. Please try again.");
      }

      setUser(null);
      setPassword("");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not sign out.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isChecking) {
    return (
      <p role="status" className="p-8 text-slate-600">
        Checking your session...
      </p>
    );
  }

  if (user) {
    return (
      <>
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <p className="text-slate-700">
            Signed in as <strong>{user.name}</strong>
          </p>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSubmitting}
            className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 disabled:opacity-50"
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
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <section className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          Sign in to Meeting Assistant
        </h1>

        <p className="mt-3 text-slate-600">
          Use the account you registered.
        </p>

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-700">
            {error}
          </p>
        )}

        {checkFailed && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 font-medium text-indigo-600"
          >
            Retry connection
          </button>
        )}

        <form onSubmit={handleSignIn} className="mt-6 space-y-5">
          <div>
            <label htmlFor="login-email" className="block font-medium">
              Email
            </label>

            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block font-medium"
            >
              Password
            </label>

            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default AuthGate;