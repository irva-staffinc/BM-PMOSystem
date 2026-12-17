-- =====================================================================
-- KPI Tracker V2 — Sistem Kerja Real PMO
-- Acuan: SPEC.md §10 (V2)
--
-- Prasyarat: supabase/schema_v1.sql sudah dijalankan.
-- Cara pakai: jalankan SELURUH file ini di Supabase SQL Editor.
-- Aman di-run berkali-kali: tabel/kolom/index yang sudah ada dilewati,
-- fungsi/trigger/policy dibuat ulang. Tidak ada data yang dihapus.
--
-- Isi:
--   0. Role BM + pengaturan klien
--   1. Tabel baru (Invoice Tracker, Fulfillment AMS, Control Tower,
--      MBR, First Closing, detail KPI)
--   2. Trigger (audit, stempel status invoice, stage kandidat)
--   3. Row Level Security + izin tabel
--   4. Penyimpanan file (Supabase Storage bucket "pmo-files")
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. ROLE + PENGATURAN KLIEN
-- ---------------------------------------------------------------------

-- Role: admin (Admin), bm (Business Manager), member (PMO).
-- Admin dan BM punya hak yang sama.
alter table public.users drop constraint if exists users_role_check;
alter table public.users
  add constraint users_role_check check (role in ('admin', 'bm', 'member'));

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

-- Pengaturan per klien (diubah oleh BM/Admin)
alter table public.clients add column if not exists requires_bast_gr boolean not null default false;
alter table public.clients add column if not exists bast_gr_warning_days integer not null default 14;
alter table public.clients add column if not exists invoice_max_send_days integer not null default 3;
alter table public.clients add column if not exists mbr_types text[] not null default '{reguler}';
alter table public.clients add column if not exists mbr_offline boolean not null default false;

alter table public.clients drop constraint if exists clients_v2_settings_chk;
alter table public.clients add constraint clients_v2_settings_chk check (
      bast_gr_warning_days > 0
  and invoice_max_send_days >= 0
  and cardinality(mbr_types) > 0
  and mbr_types <@ array['reguler', 'ps', 'proman']
);

-- ---------------------------------------------------------------------
-- 1. TABEL BARU
--    Semua tabel punya client_id (untuk RLS), created_by, created_at,
--    updated_at. created_by/created_at diisi server (trigger audit).
-- ---------------------------------------------------------------------

-- 1.1 Invoice Tracker — satu baris per invoice
create table if not exists public.invoices (
  id                       uuid primary key default gen_random_uuid(),
  client_id                uuid not null references public.clients (id) on delete restrict,
  project_id               uuid,
  invoice_number           text,
  invoice_period           text not null check (invoice_period ~ '^\d{4}-\d{2}$'),
  payroll_date             date,
  po_received              boolean not null default false,
  po_date                  date,
  invoice_sent_date        date,
  due_date                 date,
  payment_status           text not null default 'belum_kirim'
                             check (payment_status in ('belum_kirim', 'menunggu_bast_gr',
                                                       'menunggu_pembayaran', 'sudah_dibayar', 'overdue')),
  status_changed_on        date not null default ((now() at time zone 'Asia/Jakarta')::date),
  amount                   numeric(18, 2),
  est_disbursement_date    date,
  est_disbursement_amount  numeric(18, 2),
  paid_date                date,
  paid_amount              numeric(18, 2),
  bast_file                text,
  gr_file                  text,
  invoice_file             text,
  notes                    text,
  created_by               uuid not null references public.users (id) on delete restrict,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint invoices_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists invoices_client_period_idx on public.invoices (client_id, invoice_period);

-- 1.2 Log update Invoice Tracker (update Jumat, update estimasi harian, drop file).
--     Perubahan pada invoices otomatis dicatat di sini oleh trigger.
create table if not exists public.invoice_tracker_updates (
  id                       uuid primary key default gen_random_uuid(),
  client_id                uuid not null references public.clients (id) on delete restrict,
  invoice_id               uuid references public.invoices (id) on delete cascade,
  update_date              date not null default ((now() at time zone 'Asia/Jakarta')::date),
  kind                     text not null default 'weekly'
                             check (kind in ('weekly', 'invoice_change', 'file_drop')),
  payment_status           text,
  est_disbursement_date    date,
  est_disbursement_amount  numeric(18, 2),
  note                     text,
  file_path                text,
  created_by               uuid not null references public.users (id) on delete restrict,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index if not exists invoice_tracker_updates_client_idx on public.invoice_tracker_updates (client_id, update_date);

-- 1.3 Fulfillment AMS — permintaan posisi dari klien
create table if not exists public.ams_positions (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.clients (id) on delete restrict,
  project_id       uuid,
  position_title   text not null check (length(trim(position_title)) > 0),
  qty_requested    integer not null check (qty_requested > 0),
  qty_cancelled    integer not null default 0,
  request_date     date not null default ((now() at time zone 'Asia/Jakarta')::date),
  needed_by_date   date not null,
  status           text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  ams_job_ref      text,
  notes            text,
  created_by       uuid not null references public.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint ams_positions_qty_chk check (qty_cancelled >= 0 and qty_cancelled <= qty_requested),
  constraint ams_positions_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists ams_positions_client_idx on public.ams_positions (client_id, needed_by_date);

-- 1.4 Fulfillment AMS — kandidat di board
--     Stage: hr_shortlist -> scheduling -> interview -> offer -> join -> injected (+ dropped)
create table if not exists public.ams_candidates (
  id                 uuid primary key default gen_random_uuid(),
  client_id          uuid not null references public.clients (id) on delete restrict,
  project_id         uuid,
  position_id        uuid references public.ams_positions (id) on delete set null,
  candidate_name     text not null check (length(trim(candidate_name)) > 0),
  source             text not null default 'ams' check (source in ('ams', 'external')),
  external_channel   text check (external_channel is null
                                 or external_channel in ('linkedin', 'job_post', 'referral', 'lainnya')),
  stage              text not null default 'hr_shortlist'
                       check (stage in ('hr_shortlist', 'scheduling', 'interview', 'offer',
                                        'join', 'injected', 'dropped')),
  stage_changed_at   timestamptz not null default now(),
  join_date          date,
  injected_to_ams    boolean not null default false,
  injected_at        timestamptz,
  ams_candidate_ref  text,
  drop_reason        text,
  notes              text,
  created_by         uuid not null references public.users (id) on delete restrict,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ams_candidates_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists ams_candidates_client_idx on public.ams_candidates (client_id, stage);

-- 1.5 KPI Project milik klien (jika ada, Control Tower menampilkan ini
--     menggantikan 9 KPI PMO)
create table if not exists public.client_project_kpis (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete restrict,
  project_id        uuid,
  name              text not null check (length(trim(name)) > 0),
  period            text not null check (period ~ '^\d{4}-\d{2}$'),
  target_value      numeric(18, 4),
  actual_value      numeric(18, 4),
  unit              text,
  higher_is_better  boolean not null default true,
  rag               text check (rag is null or rag in ('green', 'amber', 'red')),
  notes             text,
  created_by        uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint client_project_kpis_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists client_project_kpis_client_idx on public.client_project_kpis (client_id, period);

-- 1.6 Control Tower — satu kartu per klien per Weekly Meeting (Senin)
create table if not exists public.control_tower_items (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients (id) on delete restrict,
  meeting_date  date not null,
  rag           text not null check (rag in ('green', 'amber', 'red')),
  issue         text,
  action_plan   text,
  pic           text,
  notes         text,
  created_by    uuid not null references public.users (id) on delete restrict,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint control_tower_items_unique unique (client_id, meeting_date)
);

-- 1.7 Monthly Business Report
--     mbr_type: reguler (tgl 8), ps (tgl 5), proman (tgl 8). Klien seperti Sony: ps + proman.
create table if not exists public.mbr_reports (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients (id) on delete restrict,
  period_month  text not null check (period_month ~ '^\d{4}-\d{2}$'),
  mbr_type      text not null default 'reguler' check (mbr_type in ('reguler', 'ps', 'proman')),
  due_date      date not null,
  sent_date     date,
  method        text not null default 'online' check (method in ('online', 'offline')),
  status        text not null default 'draft' check (status in ('draft', 'siap_kirim', 'terkirim')),
  summary       text,
  kendala       text,
  action_plan   text,
  file_path     text,
  created_by    uuid not null references public.users (id) on delete restrict,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint mbr_reports_unique unique (client_id, period_month, mbr_type),
  constraint mbr_reports_sent_chk check (status <> 'terkirim' or sent_date is not null)
);

-- 1.8 First Closing — angka keuangan bulanan per klien
create table if not exists public.first_closings (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete restrict,
  period_month      text not null check (period_month ~ '^\d{4}-\d{2}$'),
  gross_revenue     numeric(18, 2),
  gross_margin      numeric(18, 2),
  cost_breakdown    jsonb not null default '[]'::jsonb check (jsonb_typeof(cost_breakdown) = 'array'),
  annual_forecast   numeric(18, 2),
  explain_revenue   text,
  explain_margin    text,
  explain_gpm       text,
  notes             text,
  status            text not null default 'draft' check (status in ('draft', 'submitted')),
  created_by        uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint first_closings_unique unique (client_id, period_month)
);

-- 1.9 Survei klien: CSAT (Decision Maker, kuartalan) & Pulse Check (User, bulanan)
create table if not exists public.client_surveys (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete restrict,
  survey_type       text not null check (survey_type in ('csat', 'pulse')),
  period            text not null,
  respondent_name   text,
  respondent_role   text,
  link_sent_date    date,
  reminder_1_date   date,
  reminder_2_date   date,
  reminder_3_date   date,
  reminder_count    integer not null default 0 check (reminder_count >= 0),
  status            text not null default 'belum_isi' check (status in ('belum_isi', 'sudah_isi')),
  filled_date       date,
  score             numeric(4, 2) check (score is null or (score >= 1 and score <= 10)),
  notes             text,
  created_by        uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint client_surveys_period_chk check (
       (survey_type = 'csat'  and period ~ '^\d{4}-Q[1-4]$')
    or (survey_type = 'pulse' and period ~ '^\d{4}-\d{2}$')
  )
);
create index if not exists client_surveys_client_idx on public.client_surveys (client_id, survey_type, period);

-- 1.10 PKS: Baru & Perpanjangan
create table if not exists public.pks_records (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete restrict,
  project_id        uuid,
  pks_type          text not null check (pks_type in ('baru', 'perpanjangan')),
  pks_number        text,
  status            text not null,
  ball_holder       text check (ball_holder is null or ball_holder in ('bd', 'legal', 'klien', 'pmo', 'bm')),
  start_date        date,
  end_date          date,
  extend_decision   text not null default 'belum' check (extend_decision in ('belum', 'ya', 'tidak')),
  addendum_changes  text,
  slack_link        text,
  history           text,
  file_path         text,
  notes             text,
  created_by        uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint pks_records_status_chk check (
       (pks_type = 'baru' and status in ('di_bd', 'feedback_legal', 'draft_ke_klien', 'tektokan', 'fully_signed'))
    or (pks_type = 'perpanjangan' and status in ('h90_follow_up', 'request_addendum', 'draft_kirim',
                                                 'tektokan', 'fully_signed', 'tidak_diperpanjang'))
  ),
  constraint pks_records_dates_chk check (end_date is null or start_date is null or end_date >= start_date),
  constraint pks_records_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists pks_records_client_idx on public.pks_records (client_id, project_id);

-- 1.11 Kontrak worker (Contract Compliance)
create table if not exists public.worker_contracts (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.clients (id) on delete restrict,
  project_id       uuid,
  worker_name      text not null check (length(trim(worker_name)) > 0),
  worker_ref       text,
  contract_kind    text not null default 'new_joiner' check (contract_kind in ('new_joiner', 'perpanjangan')),
  contract_type    text not null default 'PKWT' check (contract_type in ('PKWT', 'PKWTT', 'Harian', 'Kemitraan', 'Lainnya')),
  sign_status      text not null default 'belum' check (sign_status in ('belum', 'di_privy', 'sudah')),
  obstacle         text check (obstacle is null or obstacle in ('di_privy', 'isi_kontrak', 'lainnya')),
  obstacle_note    text,
  work_status      text not null default 'belum_mulai' check (work_status in ('belum_mulai', 'bekerja', 'selesai')),
  start_date       date,
  end_date         date,
  file_path        text,
  notes            text,
  created_by       uuid not null references public.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint worker_contracts_dates_chk check (end_date is null or start_date is null or end_date >= start_date),
  constraint worker_contracts_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists worker_contracts_client_idx on public.worker_contracts (client_id, work_status);

-- 1.12 Dokumen project: POD (handbook PMO) & PCA (complexity assessment)
create table if not exists public.project_documents (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete restrict,
  project_id        uuid not null,
  doc_type          text not null check (doc_type in ('pod', 'pca')),
  file_path         text,
  version           text,
  checklist         jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object'),
  needs_update      boolean not null default false,
  assessed_date     date,
  complexity_level  text check (complexity_level is null or complexity_level in ('low', 'medium', 'high')),
  next_due_date     date,
  notes             text,
  created_by        uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint project_documents_pca_chk check (doc_type <> 'pca' or assessed_date is not null),
  constraint project_documents_project_client_fk
    foreign key (project_id, client_id) references public.projects (id, client_id) on delete restrict
);
create index if not exists project_documents_project_idx on public.project_documents (project_id, doc_type);

-- ---------------------------------------------------------------------
-- 2. TRIGGER
-- ---------------------------------------------------------------------

-- 2.1 Audit: created_by & created_at diisi server dan tidak bisa diubah,
--     updated_at selalu diperbarui. SQL Editor/service_role boleh mengisi
--     created_by sendiri (untuk impor data).
create or replace function private.set_audit_fields()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(auth.role(), '') = 'authenticated' then
      new.created_by := private.current_user_id();
      new.created_at := now();
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- 2.2 Invoice: stempel tanggal perubahan status (untuk hitung lama "Menunggu BAST/GR")
create or replace function private.invoices_stamp_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.payment_status is distinct from old.payment_status then
    new.status_changed_on := private.today_wib();
  end if;
  return new;
end;
$$;

-- 2.3 Invoice: setiap perubahan dicatat ke invoice_tracker_updates
--     (dipakai untuk status "Sudah Update Jumat Ini")
create or replace function private.invoices_log_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.invoice_tracker_updates
    (client_id, invoice_id, kind, payment_status, est_disbursement_date, est_disbursement_amount, created_by)
  values
    (new.client_id, new.id, 'invoice_change', new.payment_status, new.est_disbursement_date,
     new.est_disbursement_amount, coalesce(private.current_user_id(), new.created_by));
  return null;
end;
$$;

-- 2.4 Kandidat AMS: stempel waktu geser stage, tanggal join, status inject
create or replace function private.ams_candidates_stage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.stage_changed_at := now();
    if new.source = 'ams' then
      new.injected_to_ams := true;
    end if;
  elsif new.stage is distinct from old.stage then
    new.stage_changed_at := now();
  else
    new.stage_changed_at := old.stage_changed_at;
  end if;

  if new.stage = 'injected' then
    new.injected_to_ams := true;
  end if;
  if new.injected_to_ams and new.injected_at is null then
    new.injected_at := now();
  end if;
  if new.stage in ('join', 'injected') and new.join_date is null then
    new.join_date := private.today_wib();
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_stamp_status on public.invoices;
create trigger invoices_stamp_status
before insert or update on public.invoices
for each row execute function private.invoices_stamp_status();

drop trigger if exists invoices_log_update on public.invoices;
create trigger invoices_log_update
after insert or update on public.invoices
for each row execute function private.invoices_log_update();

drop trigger if exists ams_candidates_stage on public.ams_candidates;
create trigger ams_candidates_stage
before insert or update on public.ams_candidates
for each row execute function private.ams_candidates_stage();

-- ---------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY + IZIN TABEL (sama untuk semua tabel V2)
--    BM/Admin : akses penuh.
--    PMO      : lihat, tambah, ubah data klien yang di-assign ke dia;
--               hapus hanya baris yang dia buat sendiri.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'invoices', 'invoice_tracker_updates', 'ams_positions', 'ams_candidates',
    'client_project_kpis', 'control_tower_items', 'mbr_reports', 'first_closings',
    'client_surveys', 'pks_records', 'worker_contracts', 'project_documents'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);

    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I before insert or update on public.%I
                    for each row execute function private.set_audit_fields()', t || '_audit', t);

    execute format('drop policy if exists %I on public.%I', t || '_manager_all', t);
    execute format('create policy %I on public.%I for all to authenticated
                    using ((select private.is_admin())) with check ((select private.is_admin()))',
                   t || '_manager_all', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_select', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (private.is_assigned_to_client(client_id))', t || '_pmo_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated
                    with check (private.is_assigned_to_client(client_id)
                                and created_by = (select private.current_user_id()))', t || '_pmo_insert', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_update', t);
    execute format('create policy %I on public.%I for update to authenticated
                    using (private.is_assigned_to_client(client_id))
                    with check (private.is_assigned_to_client(client_id))', t || '_pmo_update', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated
                    using (private.is_assigned_to_client(client_id)
                           and created_by = (select private.current_user_id()))', t || '_pmo_delete', t);
  end loop;
end;
$$;

-- Izin tabel V1 ditegaskan ulang (project yang tidak memberi izin otomatis)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete
  on public.users, public.clients, public.client_assignments,
     public.projects, public.progress_entries
  to authenticated;
grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------
-- 4. PENYIMPANAN FILE (Drop File: invoice tracker, POD, PCA, kontrak, dll.)
--    Bucket privat "pmo-files". Path file: <client_id>/<folder>/<nama file>.
--    PMO hanya bisa membaca/mengunggah file klien yang di-assign ke dia.
-- ---------------------------------------------------------------------
create or replace function private.can_access_storage_path(p_name text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_client uuid;
begin
  if private.is_admin() then
    return true;
  end if;
  begin
    v_client := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return private.is_assigned_to_client(v_client);
end;
$$;
grant execute on function private.can_access_storage_path(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('pmo-files', 'pmo-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists pmo_files_select on storage.objects;
create policy pmo_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'pmo-files' and private.can_access_storage_path(name));

drop policy if exists pmo_files_insert on storage.objects;
create policy pmo_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pmo-files' and private.can_access_storage_path(name));

drop policy if exists pmo_files_delete on storage.objects;
create policy pmo_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'pmo-files' and (select private.is_admin()));

-- Jika aturan akses main/backup (schema_v3_access.sql) sudah pernah
-- dijalankan, policy di atas baru saja menimpanya: jalankan ulang v3.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'client_assignments' and column_name = 'role_assignment'
  ) then
    raise warning 'Jalankan ulang supabase/schema_v3_access.sql: aturan akses PMO main/backup tertimpa oleh file ini.';
  end if;
end;
$$;

commit;

-- ---------------------------------------------------------------------
-- Contoh pengaturan klien (jalankan terpisah, sesuaikan nama klien):
--
--   -- Klien yang invoice-nya menunggu approval BAST & GR (contoh: Danone)
--   update public.clients set requires_bast_gr = true, bast_gr_warning_days = 14
--   where name ilike '%danone%';
--
--   -- Sony: MBR 2x (PS tgl 5, Proman tgl 8), wajib offline
--   update public.clients set mbr_types = '{ps,proman}', mbr_offline = true
--   where name ilike '%sony%';
--
--   -- Menjadikan user sebagai BM (role 'bm') atau Admin (role 'admin')
--   update public.users set role = 'bm' where email = 'email.bm@staffinc.co';
-- ---------------------------------------------------------------------
