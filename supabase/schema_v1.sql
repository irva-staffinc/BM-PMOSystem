-- =====================================================================
-- KPI Tracker V1 — Skema inti Supabase (PostgreSQL)
-- Acuan: SPEC.md v0.1
--
-- Cara pakai: jalankan SELURUH file ini di Supabase SQL Editor.
-- Aman di-run berkali-kali (idempotent): tabel/index yang sudah ada
-- dilewati, fungsi/trigger/policy dibuat ulang, dan data dummy yang
-- sudah ada tidak diduplikasi (ON CONFLICT DO NOTHING).
-- Catatan: re-run TIDAK mengubah struktur tabel yang sudah ada
-- (CREATE TABLE IF NOT EXISTS tidak menambah kolom baru).
--
-- Isi:
--   0. Schema helper
--   1. Tabel: users, clients, client_assignments, projects, progress_entries
--   2. Fungsi helper RLS
--   3. Trigger (penjaga audit + penautan akun login)
--   4. Row Level Security
--   5. Data dummy Desember 2026
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Schema helper (tidak diekspos ke API Supabase)
-- ---------------------------------------------------------------------
create schema if not exists private;

-- ---------------------------------------------------------------------
-- 1. TABEL
-- ---------------------------------------------------------------------

-- 1.1 users — profil aplikasi. Login tetap lewat Supabase Auth (auth.users).
--     role: admin = Admin, bm = Business Manager (BM), member = PMO. Admin & BM setara.
--     auth_user_id terisi otomatis saat user dengan email yang sama
--     mengonfirmasi akun (lihat trigger di bagian 3).
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users (id) on delete set null,
  name          text not null check (length(trim(name)) > 0),
  email         text not null check (position('@' in email) > 1),
  role          text not null default 'member' check (role in ('admin', 'bm', 'member')),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create unique index if not exists users_email_lower_key on public.users (lower(email));

-- 1.2 clients
create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  industry    text,
  status      text not null default 'active' check (status in ('active', 'inactive')),
  created_at  timestamptz not null default now()
);

-- 1.3 client_assignments — PMO mana memegang klien mana.
--     end_date NULL = masih aktif.
create table if not exists public.client_assignments (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  start_date  date not null default current_date,
  end_date    date,
  created_at  timestamptz not null default now(),
  constraint client_assignments_dates_chk check (end_date is null or end_date >= start_date),
  constraint client_assignments_unique unique (client_id, user_id, start_date)
);
create index if not exists client_assignments_user_idx   on public.client_assignments (user_id);
create index if not exists client_assignments_client_idx on public.client_assignments (client_id);

-- 1.4 projects
create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete restrict,
  name        text not null check (length(trim(name)) > 0),
  status      text not null default 'ongoing' check (status in ('ongoing', 'closed')),
  start_date  date not null,
  end_date    date,
  created_at  timestamptz not null default now(),
  constraint projects_dates_chk check (end_date is null or end_date >= start_date),
  -- dipakai FK komposit di progress_entries (project harus milik client yang sama)
  constraint projects_id_client_key unique (id, client_id)
);
create index if not exists projects_client_idx on public.projects (client_id);

-- 1.5 progress_entries — satu baris = satu kejadian/progres (event-based).
--     kpi_definition_id: 1..9 sesuai KPI-01..KPI-09 di SPEC.md
--       (V2: jadikan FK ke tabel kpi_definitions).
--     worker_id: belum ada tabel workers di V1, sementara UUID bebas.
--     event_date = tanggal kejadian (menentukan periode KPI).
--     created_at = tanggal input (diisi server, tidak bisa diubah).
--     verified_by / verified_at juga diisi saat entri DITOLAK (rejected).
create table if not exists public.progress_entries (
  id                 uuid primary key default gen_random_uuid(),
  kpi_definition_id  smallint not null check (kpi_definition_id between 1 and 9),
  client_id          uuid not null references public.clients (id) on delete restrict,
  project_id         uuid,
  worker_id          uuid,
  event_type         text not null check (event_type ~ '^[a-z0-9_]+$'),
  event_date         date not null,
  value_numeric      numeric(14, 2),
  value_text         text,
  notes              text,
  evidence_url       text check (evidence_url is null or evidence_url ~* '^https?://'),
  created_by         uuid not null references public.users (id) on delete restrict,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  status             text not null default 'submitted'
                       check (status in ('draft', 'submitted', 'verified', 'rejected')),
  verified_by        uuid references public.users (id) on delete restrict,
  verified_at        timestamptz,
  constraint progress_entries_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict,
  constraint progress_entries_verification_chk check (
       (status in ('verified', 'rejected') and verified_by is not null and verified_at is not null)
    or (status in ('draft', 'submitted')   and verified_by is null     and verified_at is null)
  )
);
create index if not exists progress_entries_client_date_idx on public.progress_entries (client_id, event_date);
create index if not exists progress_entries_kpi_date_idx    on public.progress_entries (kpi_definition_id, event_date);
create index if not exists progress_entries_project_idx     on public.progress_entries (project_id) where project_id is not null;
create index if not exists progress_entries_created_by_idx  on public.progress_entries (created_by);
create index if not exists progress_entries_status_idx      on public.progress_entries (status);

-- ---------------------------------------------------------------------
-- 2. FUNGSI HELPER RLS (security definer agar tidak rekursif terhadap RLS)
-- ---------------------------------------------------------------------

-- Tanggal hari ini menurut WIB
create or replace function private.today_wib()
returns date
language sql stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Jakarta')::date
$$;

-- id public.users milik user yang sedang login (NULL jika tidak terdaftar/nonaktif)
create or replace function private.current_user_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.active
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    where u.auth_user_id = auth.uid()
      and u.active
      and u.role in ('admin', 'bm')
  )
$$;

-- TRUE jika user login punya assignment AKTIF (hari ini, WIB) ke client tsb
create or replace function private.is_assigned_to_client(p_client_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.client_assignments ca
    join public.users u on u.id = ca.user_id
    where ca.client_id = p_client_id
      and u.auth_user_id = auth.uid()
      and u.active
      and ca.start_date <= private.today_wib()
      and (ca.end_date is null or ca.end_date >= private.today_wib())
  )
$$;

grant usage on schema private to authenticated;
grant execute on function
  private.today_wib(),
  private.current_user_id(),
  private.is_admin(),
  private.is_assigned_to_client(uuid)
to authenticated;

-- ---------------------------------------------------------------------
-- 3. TRIGGER
-- ---------------------------------------------------------------------

-- 3.1 Penjaga progress_entries:
--   - event_date tidak boleh di masa depan (WIB)
--   - created_by & created_at diisi server dan tidak bisa diubah
--   - hanya BM (role admin) yang bisa set status verified/rejected;
--     verified_by & verified_at diisi otomatis
--   Request dari aplikasi (role JWT 'authenticated') selalu dikenai aturan ini.
--   SQL Editor / service_role dikecualikan untuk created_by/verified_* (seed & migrasi).
create or replace function private.progress_entries_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_from_app boolean := coalesce(auth.role(), '') = 'authenticated';
  v_uid      uuid    := private.current_user_id();
  v_is_admin boolean := private.is_admin();
begin
  if new.event_date > private.today_wib() then
    raise exception 'event_date (%) tidak boleh melewati hari ini (WIB: %)',
      new.event_date, private.today_wib();
  end if;

  if tg_op = 'INSERT' then
    if v_from_app then
      new.created_by := v_uid;
      new.created_at := now();
    end if;
    new.updated_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  if v_from_app then
    if new.status in ('verified', 'rejected') then
      if not v_is_admin then
        raise exception 'Hanya Business Manager (BM) yang bisa memverifikasi atau menolak entri';
      end if;
      if tg_op = 'INSERT' or old.status is distinct from new.status then
        new.verified_by := v_uid;
        new.verified_at := now();
      else
        new.verified_by := old.verified_by;
        new.verified_at := old.verified_at;
      end if;
    else
      new.verified_by := null;
      new.verified_at := null;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists progress_entries_guard on public.progress_entries;
create trigger progress_entries_guard
before insert or update on public.progress_entries
for each row execute function private.progress_entries_guard();

-- 3.2 Tautkan akun login (auth.users) ke public.users berdasarkan email.
--     Hanya email yang SUDAH dikonfirmasi yang ditautkan.
--     Model whitelist: user yang emailnya tidak ada di public.users
--     bisa login tapi tidak melihat data apa pun.
create or replace function private.link_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null then
    update public.users u
       set auth_user_id = new.id
     where lower(u.email) = lower(new.email)
       and u.auth_user_id is null;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
after insert or update of email_confirmed_at on auth.users
for each row execute function private.link_auth_user();

-- Kebalikannya: admin menambah public.users untuk email yang sudah punya akun
create or replace function private.link_existing_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.auth_user_id is null then
    select a.id
      into new.auth_user_id
      from auth.users a
     where lower(a.email) = lower(new.email)
       and a.email_confirmed_at is not null
     limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists users_link_existing_auth_user on public.users;
create trigger users_link_existing_auth_user
before insert or update of email on public.users
for each row execute function private.link_existing_auth_user();

-- ---------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY
--    BM  (role admin)  : akses penuh semua tabel.
--    PMO (role member) : hanya klien dengan assignment aktif; tidak bisa lihat PMO lain.
--    anon   : tidak ada akses sama sekali.
-- ---------------------------------------------------------------------
revoke all on public.users, public.clients, public.client_assignments,
              public.projects, public.progress_entries
  from anon;

-- Izin tabel eksplisit untuk user login. Jangan andalkan izin bawaan Supabase:
-- di sebagian project tabel baru tidak otomatis diberi izin
-- (error "permission denied for table ..."). Baris mana yang boleh
-- dilihat/diubah tetap dibatasi oleh policy RLS di bawah.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete
  on public.users, public.clients, public.client_assignments,
     public.projects, public.progress_entries
  to authenticated;
grant all
  on public.users, public.clients, public.client_assignments,
     public.projects, public.progress_entries
  to service_role;

alter table public.users              enable row level security;
alter table public.clients            enable row level security;
alter table public.client_assignments enable row level security;
alter table public.projects           enable row level security;
alter table public.progress_entries   enable row level security;

-- 4.1 users
drop policy if exists users_admin_all on public.users;
create policy users_admin_all on public.users
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists users_select_self on public.users;
create policy users_select_self on public.users
  for select to authenticated
  using (auth_user_id = (select auth.uid()) and active);

-- 4.2 clients
drop policy if exists clients_admin_all on public.clients;
create policy clients_admin_all on public.clients
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists clients_member_select on public.clients;
create policy clients_member_select on public.clients
  for select to authenticated
  using (private.is_assigned_to_client(id));

-- 4.3 client_assignments
drop policy if exists client_assignments_admin_all on public.client_assignments;
create policy client_assignments_admin_all on public.client_assignments
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists client_assignments_member_select_own on public.client_assignments;
create policy client_assignments_member_select_own on public.client_assignments
  for select to authenticated
  using (user_id = (select private.current_user_id()));

-- 4.4 projects
drop policy if exists projects_admin_all on public.projects;
create policy projects_admin_all on public.projects
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists projects_member_select on public.projects;
create policy projects_member_select on public.projects
  for select to authenticated
  using (private.is_assigned_to_client(client_id));

-- 4.5 progress_entries
drop policy if exists progress_entries_admin_all on public.progress_entries;
create policy progress_entries_admin_all on public.progress_entries
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- PMO melihat semua entri klien yang di-assign ke dia
-- (perlu untuk menghitung KPI klien tsb di dashboard personal)
drop policy if exists progress_entries_member_select on public.progress_entries;
create policy progress_entries_member_select on public.progress_entries
  for select to authenticated
  using (private.is_assigned_to_client(client_id));

-- PMO menambah entri (draft/submitted) hanya untuk klien yang di-assign
drop policy if exists progress_entries_member_insert on public.progress_entries;
create policy progress_entries_member_insert on public.progress_entries
  for insert to authenticated
  with check (
    private.is_assigned_to_client(client_id)
    and created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
  );

-- PMO mengedit entri miliknya selama masih draft/submitted
drop policy if exists progress_entries_member_update on public.progress_entries;
create policy progress_entries_member_update on public.progress_entries
  for update to authenticated
  using (
    created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
    and private.is_assigned_to_client(client_id)
  )
  with check (
    created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
    and private.is_assigned_to_client(client_id)
  );

-- PMO hanya bisa menghapus DRAFT miliknya (entri submitted tidak dihapus — audit)
drop policy if exists progress_entries_member_delete on public.progress_entries;
create policy progress_entries_member_delete on public.progress_entries
  for delete to authenticated
  using (
    created_by = (select private.current_user_id())
    and status = 'draft'
  );

-- ---------------------------------------------------------------------
-- 5. DATA DUMMY (Desember 2026)
--    GANTI email di bawah dengan email asli sebelum membuat akun login
--    di Authentication > Users, supaya akun tertaut otomatis.
-- ---------------------------------------------------------------------

-- 5.1 Users: 1 BM (role admin) + 2 PMO (role member)
insert into public.users (id, name, email, role, active) values
  ('11111111-0000-0000-0000-000000000001', 'Business Manager (BM)', 'irva@staffinc.co', 'admin',  true),
  ('11111111-0000-0000-0000-000000000002', 'Sari Wijaya',       'member1@example.com', 'member', true),
  ('11111111-0000-0000-0000-000000000003', 'Andi Pratama',      'member2@example.com', 'member', true)
on conflict do nothing;

-- 5.2 Clients
insert into public.clients (id, name, industry, status) values
  ('22222222-0000-0000-0000-000000000001', 'PT Nusantara Logistik', 'Logistik',   'active'),
  ('22222222-0000-0000-0000-000000000002', 'PT Sentosa Retail',     'Retail',     'active'),
  ('22222222-0000-0000-0000-000000000003', 'PT Agro Lestari',       'Agrikultur', 'active')
on conflict do nothing;

-- 5.3 Assignments: Sari -> Nusantara + Sentosa, Andi -> Agro
insert into public.client_assignments (client_id, user_id, start_date, end_date) values
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', '2026-01-01', null),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', '2026-01-01', null),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000003', '2026-01-01', null)
on conflict do nothing;

-- 5.4 Projects (4 ongoing, 1 closed)
insert into public.projects (id, client_id, name, status, start_date, end_date) values
  ('33333333-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Staffing Picker Gudang Cikarang', 'ongoing', '2026-03-01', null),
  ('33333333-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000001', 'Driver Last-Mile Jakarta',        'ongoing', '2026-11-25', null),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'SPG Toko Akhir Tahun 2026',       'ongoing', '2026-10-01', null),
  ('33333333-0000-0000-0000-000000000004', '22222222-0000-0000-0000-000000000002', 'Stock Opname Tengah Tahun 2026',  'closed',  '2026-06-01', '2026-06-30'),
  ('33333333-0000-0000-0000-000000000005', '22222222-0000-0000-0000-000000000003', 'Panen & Sortir Kebun Lampung',    'ongoing', '2026-07-15', null)
on conflict do nothing;

-- 5.5 Progress entries (10 contoh, event_date 1–6 Des 2026)
insert into public.progress_entries
  (id, kpi_definition_id, client_id, project_id, worker_id, event_type, event_date,
   value_numeric, value_text, notes, evidence_url,
   created_by, created_at, status, verified_by, verified_at)
values
  -- 1. KPI-01 CSAT Nusantara = 9 (hijau), verified
  ('44444444-0000-0000-0000-000000000001', 1, '22222222-0000-0000-0000-000000000001', null, null,
   'csat_score_received', '2026-12-01', 9, null, 'Survei Q4 diisi Ops Manager klien',
   'https://drive.example.com/csat-nusantara-q4',
   '11111111-0000-0000-0000-000000000002', '2026-12-01 10:15+07', 'verified',
   '11111111-0000-0000-0000-000000000001', '2026-12-02 09:00+07'),

  -- 2. KPI-01 CSAT Agro = 7 (merah, < 8), submitted
  ('44444444-0000-0000-0000-000000000002', 1, '22222222-0000-0000-0000-000000000003', null, null,
   'csat_score_received', '2026-12-02', 7, null, 'Keluhan keterlambatan pengganti worker',
   'https://drive.example.com/csat-agro-q4',
   '11111111-0000-0000-0000-000000000003', '2026-12-02 14:30+07', 'submitted', null, null),

  -- 3. KPI-04 Pulse check Nusantara bulan 2026-12, verified
  ('44444444-0000-0000-0000-000000000003', 4, '22222222-0000-0000-0000-000000000001', null, null,
   'pulse_check_received', '2026-12-03', null, '2026-12', 'Semua skor puas',
   'https://forms.example.com/pulse/nusantara-2026-12',
   '11111111-0000-0000-0000-000000000002', '2026-12-03 16:00+07', 'verified',
   '11111111-0000-0000-0000-000000000001', '2026-12-04 08:45+07'),

  -- 4. KPI-04 Pulse check Sentosa bulan 2026-12, submitted
  ('44444444-0000-0000-0000-000000000004', 4, '22222222-0000-0000-0000-000000000002', null, null,
   'pulse_check_received', '2026-12-04', null, '2026-12', null,
   'https://forms.example.com/pulse/sentosa-2026-12',
   '11111111-0000-0000-0000-000000000002', '2026-12-04 11:20+07', 'submitted', null, null),

  -- 5. KPI-02 PKS ditandatangani untuk project Picker Cikarang, verified
  ('44444444-0000-0000-0000-000000000005', 2, '22222222-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', null,
   'pks_update', '2026-12-01', null, 'signed',
   'PKS No. 012/PKS/XII/2026, berlaku 2026-12-01 s.d. 2027-11-30, TTD kedua pihak',
   'https://drive.example.com/pks-012-2026.pdf',
   '11111111-0000-0000-0000-000000000002', '2026-12-01 13:00+07', 'verified',
   '11111111-0000-0000-0000-000000000001', '2026-12-02 09:05+07'),

  -- 6. KPI-03 Kontrak worker SPG, rejected (dokumen kurang)
  ('44444444-0000-0000-0000-000000000006', 3, '22222222-0000-0000-0000-000000000002', '33333333-0000-0000-0000-000000000003', '55555555-0000-0000-0000-000000000001',
   'worker_contract_update', '2026-12-02', null, 'signed',
   'Ditolak admin: BPJS Kesehatan belum diunggah',
   'https://drive.example.com/kontrak-spg-001.pdf',
   '11111111-0000-0000-0000-000000000002', '2026-12-02 15:10+07', 'rejected',
   '11111111-0000-0000-0000-000000000001', '2026-12-03 10:00+07'),

  -- 7. KPI-06 Permintaan 5 posisi pemanen (needed_by 2026-12-15), submitted
  ('44444444-0000-0000-0000-000000000007', 6, '22222222-0000-0000-0000-000000000003', '33333333-0000-0000-0000-000000000005', null,
   'position_requested', '2026-12-01', 5, 'Pemanen', 'needed_by: 2026-12-15',
   null,
   '11111111-0000-0000-0000-000000000003', '2026-12-01 09:30+07', 'submitted', null, null),

  -- 8. KPI-06 1 posisi pemanen terisi, submitted
  ('44444444-0000-0000-0000-000000000008', 6, '22222222-0000-0000-0000-000000000003', '33333333-0000-0000-0000-000000000005', '55555555-0000-0000-0000-000000000002',
   'position_filled', '2026-12-05', 1, 'Pemanen', 'Worker mulai kerja 5 Des',
   null,
   '11111111-0000-0000-0000-000000000003', '2026-12-05 17:45+07', 'submitted', null, null),

  -- 9. KPI-07 Project Overview Document untuk Driver Last-Mile, verified
  ('44444444-0000-0000-0000-000000000009', 7, '22222222-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000002', null,
   'project_overview_uploaded', '2026-12-04', null, 'v1', null,
   'https://drive.example.com/pod-driver-lastmile-v1',
   '11111111-0000-0000-0000-000000000002', '2026-12-04 10:00+07', 'verified',
   '11111111-0000-0000-0000-000000000001', '2026-12-05 08:30+07'),

  -- 10. KPI-08 Complexity assessment SPG = Medium, masih draft
  ('44444444-0000-0000-0000-000000000010', 8, '22222222-0000-0000-0000-000000000002', '33333333-0000-0000-0000-000000000003', null,
   'complexity_assessed', '2026-12-06', null, 'Medium', 'Draft, menunggu input tim ops',
   null,
   '11111111-0000-0000-0000-000000000002', '2026-12-06 16:20+07', 'draft', null, null)
on conflict do nothing;

commit;

-- ---------------------------------------------------------------------
-- Cek cepat (opsional, jalankan terpisah):
--   select kpi_definition_id, event_type, status, count(*)
--   from public.progress_entries group by 1, 2, 3 order by 1;
-- ---------------------------------------------------------------------
