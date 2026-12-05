import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const GOOGLE_SIGNIN = import.meta.env["VITE_GOOGLE_SIGNIN"] === "on";

const authSearchSchema = z.object({
  redirect: z.string().optional(),
});

const ADMIN_RECORD_PATH =
  /^\/admin\/(quotes|projects)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Only known in-app destinations are allowed (no open redirects via ?redirect=). */
function safeRedirect(path?: string) {
  const m = path?.match(ADMIN_RECORD_PATH);
  if (m?.[1] === "quotes") return { to: "/admin/quotes/$id", params: { id: m[2]! } } as const;
  if (m?.[1] === "projects") return { to: "/admin/projects/$id", params: { id: m[2]! } } as const;
  if (path === "/admin") return { to: "/admin" } as const;
  return { to: "/portal" } as const;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (search) => authSearchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Sign In | Vinod Constructions" },
      {
        name: "description",
        content: "Sign in to the Vinod Constructions client portal or admin dashboard.",
      },
      { property: "og:title", content: "Sign In | Vinod Constructions" },
      {
        property: "og:description",
        content: "Access your project stage, documents, or enquiry leads.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { redirect: nextPath } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active && data.user) {
        navigate({ ...safeRedirect(nextPath), replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [navigate, nextPath]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (err) throw err;
        setNotice("Password reset link sent. Check your email inbox.");
      } else if (mode === "signup") {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth`,
            data: { full_name: fullName.trim(), phone: phone.trim() },
          },
        });
        if (err) throw err;
        if (data.session) {
          navigate({ ...safeRedirect(nextPath), replace: true });
        } else {
          setNotice("Account created. Check your email to confirm before signing in.");
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        navigate({ ...safeRedirect(nextPath), replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  // Google sign-in through Supabase; shown only once Google is set up there (VITE_GOOGLE_SIGNIN=on).
  async function handleOAuth(provider: "google") {
    setError(null);
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth` },
      });
      if (err) throw err;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Social sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-foreground">
      <Link to="/" className="mb-8 font-display text-2xl tracking-wide">
        Vinod <span className="text-primary">Constructions</span>
      </Link>

      <div className="glass w-full max-w-md rounded-2xl p-6 shadow-rim md:p-8">
        <h1 className="font-display text-3xl">
          {mode === "signin"
            ? "Client & Admin Sign In"
            : mode === "signup"
              ? "Create Client Account"
              : "Reset Password"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === "signin"
            ? "Track your project stage and documents, or manage enquiries."
            : mode === "signup"
              ? "Register with your name, phone, and email to access your project portal."
              : "Enter your email to receive a password reset link."}
        </p>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mt-4 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground"
          >
            {notice}
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-5 grid gap-3">
          {mode === "signup" && (
            <>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                autoComplete="name"
                className="field"
              />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                type="tel"
                placeholder="Phone number"
                autoComplete="tel"
                className="field"
              />
            </>
          )}
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            autoComplete="email"
            className="field"
          />
          {mode !== "forgot" && (
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              className="field"
            />
          )}
          <button
            type="submit"
            disabled={busy}
            className="btn-shine mt-1 rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition hover:shadow-rim disabled:opacity-60"
          >
            {busy
              ? "Please wait…"
              : mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create account"
                  : "Send reset link"}
          </button>
        </form>

        {mode !== "forgot" && GOOGLE_SIGNIN && (
          <div className="mt-5 grid gap-2 border-t border-border pt-5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleOAuth("google")}
              className="rounded-md border border-border px-4 py-2.5 text-sm font-medium transition hover:border-primary disabled:opacity-60"
            >
              Continue with Google
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          {mode === "signin" ? (
            <>
              <button
                type="button"
                onClick={() => setMode("signup")}
                className="underline hover:text-foreground"
              >
                Need an account? Sign up
              </button>
              <button
                type="button"
                onClick={() => setMode("forgot")}
                className="underline hover:text-foreground"
              >
                Forgot password?
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setMode("signin")}
              className="underline hover:text-foreground"
            >
              Back to sign in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
