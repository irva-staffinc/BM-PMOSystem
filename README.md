# BM-PMOSystem — KPI Tracker

staffinc BM PMO System

Web app internal untuk Business Manager (BM) dan tim PMO: pelaporan KPI berbasis progres.
Spesifikasi lengkap ada di [SPEC.md](SPEC.md).

## Stack

- Next.js (App Router) + React + TypeScript
- Supabase (Auth + PostgreSQL dengan Row Level Security)

## Setup

1. Jalankan `supabase/schema_v1.sql`, `supabase/schema_v2.sql`, lalu `supabase/schema_v3_access.sql` di Supabase SQL Editor (semuanya aman dijalankan ulang). File ketiga mengaktifkan hak akses PMO main/backup (SPEC §11).
2. Isi environment variables (Vercel: Settings > Environment Variables; lokal: `.env.local`, lihat `.env.example`):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. Undang user di Supabase > Authentication > Users dengan email yang sama seperti di tabel `users`.

## Halaman

| URL | Isi |
|---|---|
| `/` | Dashboard 9 KPI, daftar klien, tambah progres |
| `/control-tower` | Weekly Control Tower + Presentation mode (Senin) |
| `/invoice-tracker` | Invoice Tracker & Capital Multiplier (update Jumat) |
| `/fulfillment` | Board Fulfillment AMS & Fulfillment Rate (update Jumat) |
| `/pmo-kpi` | CSAT & Pulse, PKS, Kontrak Worker, POD & PCA |
| `/mbr` | Monthly Business Report + generator draft |
| `/first-closing` | First Closing bulanan |

Data asli (nama worker, nominal invoice, file) disimpan di Supabase, bukan di GitHub.

## Development

```bash
npm install
npm run dev
```

Build produksi: `npm run build`.
