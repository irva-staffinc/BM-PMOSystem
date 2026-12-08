"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";

/** Terjemahkan error Supabase Auth ke pesan yang jelas, tanpa menyembunyikan penyebab aslinya. */
function loginErrorMessage(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("invalid login credentials"))
    return "Login gagal: email atau password salah, atau akun login untuk email ini belum dibuat di Supabase (Authentication > Users).";
  if (m.includes("email not confirmed"))
    return "Login gagal: email belum dikonfirmasi. Di Supabase > Authentication > Users, buat ulang akun dengan opsi Auto Confirm User.";
  if (m.includes("invalid api key") || m.includes("no api key"))
    return "Login gagal: SUPABASE_ANON_KEY di Vercel salah atau bukan milik project Supabase ini. Perbaiki lalu redeploy.";
  if (m.includes("failed to fetch") || m.includes("network"))
    return "Login gagal: tidak bisa menghubungi Supabase. Cek SUPABASE_URL di Vercel, lalu redeploy.";
  return `Login gagal: ${raw}`;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) router.replace("/");
      });
  }, [router]);

  async function loginWithPassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(loginErrorMessage(error.message));
    else router.replace("/");
  }

  async function sendMagicLink() {
    if (!email.trim()) {
      setError("Isi email dulu.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const { error } = await getSupabase().auth.signInWithOtp({
      email: email.trim(),
      // Hanya user yang sudah diundang Admin; tidak membuat akun baru.
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) setError(`Gagal mengirim link: ${error.message}`);
    else setMessage("Link login sudah dikirim. Cek email Anda.");
  }

  return (
    <main className="container narrow">
      <form className="card form login-card" onSubmit={loginWithPassword}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">K</span>
          <div>
            <strong>KPI Tracker</strong>
            <span>Business Manager &amp; PMO</span>
          </div>
        </div>
        <h1>Masuk</h1>
        <p className="muted small">Masuk dengan akun yang sudah diundang Business Manager (BM).</p>

        {!supabaseConfigured && (
          <p className="error">SUPABASE_URL dan SUPABASE_ANON_KEY belum diisi di environment variables.</p>
        )}

        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}

        <div className="actions">
          <button type="submit" disabled={busy || !supabaseConfigured || !password}>
            Masuk
          </button>
          <button type="button" className="secondary" disabled={busy || !supabaseConfigured} onClick={sendMagicLink}>
            Kirim magic link
          </button>
        </div>
      </form>
    </main>
  );
}
