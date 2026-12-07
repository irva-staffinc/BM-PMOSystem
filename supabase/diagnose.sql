-- =====================================================================
-- KPI Tracker — cek login BM (hanya membaca, tidak mengubah apa pun)
-- Jalankan di Supabase SQL Editor. Setiap baris harus bernilai OK.
-- Ganti email di baris "params" jika BM memakai email lain.
-- =====================================================================
with params as (select 'irva@staffinc.co'::text as bm_email),
au as (select a.* from auth.users a, params p where lower(a.email) = lower(p.bm_email)),
pu as (select u.* from public.users u, params p where lower(u.email) = lower(p.bm_email))
select no, cek, case when ok then 'OK' else 'MASALAH' end as hasil, keterangan
from (
  values
  (1, 'Tabel aplikasi sudah dibuat',
      to_regclass('public.progress_entries') is not null,
      'Jika MASALAH: jalankan supabase/schema_v1.sql'),
  (2, 'Izin tabel untuk user login',
      has_table_privilege('authenticated', 'public.users', 'SELECT')
      and has_table_privilege('authenticated', 'public.progress_entries', 'INSERT'),
      'Jika MASALAH: jalankan ulang supabase/schema_v1.sql (bagian GRANT)'),
  (3, 'Izin fungsi RLS (schema private)',
      has_schema_privilege('authenticated', 'private', 'USAGE'),
      'Jika MASALAH: jalankan ulang supabase/schema_v1.sql'),
  (4, 'Trigger penaut akun login ada',
      exists (select 1 from pg_trigger where tgname = 'on_auth_user_confirmed'),
      'Jika MASALAH: jalankan ulang supabase/schema_v1.sql'),
  (5, 'Akun login BM ada di Authentication > Users',
      exists (select 1 from au),
      'Jika MASALAH: Authentication > Users > Add user > Create new user (centang Auto Confirm)'),
  (6, 'Akun login BM sudah dikonfirmasi',
      exists (select 1 from au where email_confirmed_at is not null),
      'Jika MASALAH: hapus akun lalu buat ulang dengan Auto Confirm User'),
  (7, 'Email BM ada di tabel users',
      exists (select 1 from pu),
      'Jika MASALAH: jalankan perbaikan di bawah'),
  (8, 'Baris BM ber-role admin dan aktif',
      exists (select 1 from pu where role = 'admin' and active),
      'Jika MASALAH: jalankan perbaikan di bawah'),
  (9, 'Baris BM tertaut ke akun login',
      exists (select 1 from pu join au on au.id = pu.auth_user_id),
      'Jika MASALAH: jalankan perbaikan di bawah'),
  (10, 'Hanya ada 1 BM',
      (select count(*) from public.users where role = 'admin' and active) = 1,
      'Info: jumlah BM aktif harus 1')
) as t(no, cek, ok, keterangan)
order by no;

-- ---------------------------------------------------------------------
-- PERBAIKAN untuk cek 7–9 (jalankan terpisah, setelah cek 5 & 6 OK).
-- Menautkan baris BM ke akun login; membuat barisnya jika belum ada.
--
-- insert into public.users (id, name, email, role, active, auth_user_id)
-- select '11111111-0000-0000-0000-000000000001', 'Business Manager (BM)', 'irva@staffinc.co', 'admin', true, a.id
-- from auth.users a
-- where lower(a.email) = 'irva@staffinc.co'
-- on conflict (id) do update
-- set email = excluded.email, role = 'admin', active = true, auth_user_id = excluded.auth_user_id;
-- ---------------------------------------------------------------------
