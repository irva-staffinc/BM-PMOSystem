# BM-PMOSystem — KPI Tracker

staffinc BM PMO System

Web app internal untuk Business Manager (BM) dan tim PMO: pelaporan KPI berbasis progres.
Spesifikasi lengkap ada di [SPEC.md](SPEC.md).

## Stack

- Next.js (App Router) + React + TypeScript
- Supabase (Auth + PostgreSQL dengan Row Level Security)

## Setup

1. Jalankan `supabase/schema_v1.sql` di Supabase SQL Editor (aman dijalankan ulang).
2. Isi environment variables (Vercel: Settings > Environment Variables; lokal: `.env.local`, lihat `.env.example`):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. Undang user di Supabase > Authentication > Users dengan email yang sama seperti di tabel `users`.

## Development

```bash
npm install
npm run dev
```

Build produksi: `npm run build`.
