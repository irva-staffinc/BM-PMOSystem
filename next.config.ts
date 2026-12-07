import type { NextConfig } from "next";

// Vercel cukup diisi SUPABASE_URL dan SUPABASE_ANON_KEY.
// Nilai di bawah ditanam ke bundle browser saat build. Keduanya aman untuk
// publik karena data dilindungi RLS. JANGAN tambahkan service role key di sini.
const nextConfig: NextConfig = {
  env: {
    SUPABASE_URL: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    SUPABASE_ANON_KEY:
      process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  },
};

export default nextConfig;
