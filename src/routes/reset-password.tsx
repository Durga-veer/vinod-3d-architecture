import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset Password | Vinod Constructions" },
      { name: "description", content: "Set a new password for your Vinod Constructions account." },
      { property: "og:title", content: "Reset Password | Vinod Constructions" },
      {
        property: "og:description",
        content: "Set a new password for your Vinod Constructions account.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) {
      setReady(true);
    }
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) throw err;
      setDone(true);
      setTimeout(() => navigate({ to: "/portal", replace: true }), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-foreground">
      <Link to="/" className="mb-8 font-display text-2xl tracking-wide">
        Vinod <span className="text-primary">Constructions</span>
      </Link>
      <div className="glass w-full max-w-md rounded-2xl p-6 shadow-rim md:p-8">
        <h1 className="font-display text-3xl">Set a new password</h1>
        {!ready && !done ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Open this page from the password reset link in your email.{" "}
            <Link to="/auth" className="text-primary underline">
              Back to sign in
            </Link>
          </p>
        ) : done ? (
          <p className="mt-3 text-sm text-primary">Password updated. Redirecting to your portal…</p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 grid gap-3">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm"
              >
                {error}
              </p>
            )}
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (min 6 characters)"
              autoComplete="new-password"
              className="field"
            />
            <button
              type="submit"
              disabled={busy}
              className="btn-shine rounded-md bg-gradient-bronze px-5 py-3 font-semibold text-primary-foreground transition hover:shadow-rim disabled:opacity-60"
            >
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
