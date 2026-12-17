-- =====================================================================
-- KPI Tracker V2 — Aturan akses PMO main / secondary (backup)
-- Acuan: SPEC.md §11 (Hak akses)
--
-- Prasyarat: schema_v1.sql dan schema_v2.sql sudah dijalankan.
-- Cara pakai: jalankan SELURUH file ini di Supabase SQL Editor.
-- Aman di-run berkali-kali. Tidak ada data yang dihapus: assignment yang
-- sudah ada otomatis menjadi 'main' (perilaku lama tetap sama).
--
-- Ringkasan aturan (ditegakkan di database, bukan hanya di tampilan):
--   BM/Admin (role admin/bm) : lihat, edit, verifikasi semua.
--   PMO main      (role_assignment = 'main')      : lihat + edit klien tsb.
--   PMO secondary (role_assignment = 'secondary') : hanya LIHAT klien backup
--                  tsb, termasuk download file POD/PCA. Tidak bisa menulis.
--   Control Tower : semua PMO aktif bisa LIHAT daftar klien, item Control
--                  Tower, dan KPI klien semua klien (read-only). Edit hanya
--                  PMO main klien tsb.
--   Data lain (invoice, fulfillment, MBR, first closing, survey, PKS,
--   kontrak, dokumen, progres) TIDAK terbaca oleh PMO yang tidak di-assign.
--   Manajemen user & assignment klien: hanya BM/Admin.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Cek prasyarat: schema_v1.sql dan schema_v2.sql harus sudah jalan
-- ---------------------------------------------------------------------
do $$
declare
  v_missing text;
begin
  select string_agg(t, ', ') into v_missing
  from unnest(array[
    'client_assignments', 'invoices', 'invoice_tracker_updates', 'ams_positions', 'ams_candidates',
    'client_project_kpis', 'control_tower_items', 'mbr_reports', 'first_closings',
    'client_surveys', 'pks_records', 'worker_contracts', 'project_documents'
  ]) as t
  where to_regclass('public.' || t) is null;

  if v_missing is not null then
    raise exception 'Tabel belum ada: %. Jalankan supabase/schema_v1.sql lalu supabase/schema_v2.sql dulu, baru file ini. Tidak ada perubahan yang disimpan.', v_missing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Kolom role_assignment di client_assignments
-- ---------------------------------------------------------------------
alter table public.client_assignments
  add column if not exists role_assignment text not null default 'main';

alter table public.client_assignments drop constraint if exists client_assignments_role_chk;
alter table public.client_assignments
  add constraint client_assignments_role_chk check (role_assignment in ('main', 'secondary'));

create index if not exists client_assignments_user_role_idx
  on public.client_assignments (user_id, role_assignment);

-- ---------------------------------------------------------------------
-- 2. Fungsi helper (security definer: tidak rekursif terhadap RLS)
-- ---------------------------------------------------------------------

-- Lihat: assignment aktif apa pun (main ATAU secondary). Fungsi lama,
-- ditulis ulang agar jelas maksudnya.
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

-- Edit: hanya assignment aktif dengan role_assignment = 'main'.
create or replace function private.is_main_pmo(p_client_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.client_assignments ca
    join public.users u on u.id = ca.user_id
    where ca.client_id = p_client_id
      and ca.role_assignment = 'main'
      and u.auth_user_id = auth.uid()
      and u.active
      and ca.start_date <= private.today_wib()
      and (ca.end_date is null or ca.end_date >= private.today_wib())
  )
$$;

-- User login terdaftar & aktif (BM maupun PMO). Dipakai untuk akses baca
-- Control Tower (Weekly Meeting Senin).
create or replace function private.is_active_user()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users u where u.auth_user_id = auth.uid() and u.active
  )
$$;

-- File storage: path "<client_id>/<folder>/<file>".
--   baca  : BM atau PMO main/secondary klien tsb
--   tulis : BM atau PMO main klien tsb
create or replace function private.storage_client_id(p_name text)
returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

create or replace function private.can_access_storage_path(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin()
      or coalesce(private.is_assigned_to_client(private.storage_client_id(p_name)), false)
$$;

create or replace function private.can_write_storage_path(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin()
      or coalesce(private.is_main_pmo(private.storage_client_id(p_name)), false)
$$;

grant usage on schema private to authenticated;
grant execute on function
  private.is_assigned_to_client(uuid),
  private.is_main_pmo(uuid),
  private.is_active_user(),
  private.storage_client_id(text),
  private.can_access_storage_path(text),
  private.can_write_storage_path(text)
to authenticated;

-- ---------------------------------------------------------------------
-- 3. RLS tabel V1
-- ---------------------------------------------------------------------

-- 3.1 clients: semua user aktif boleh MEMBACA daftar klien (dibutuhkan
--     Control Tower). Tulis tetap hanya BM/Admin (policy clients_admin_all).
drop policy if exists clients_member_select on public.clients;
drop policy if exists clients_active_select on public.clients;
create policy clients_active_select on public.clients
  for select to authenticated
  using ((select private.is_active_user()));

-- 3.2 users & client_assignments: tidak berubah — PMO hanya melihat dirinya
--     sendiri dan assignment miliknya; tambah/ubah/hapus hanya BM/Admin.

-- 3.3 projects: lihat main + secondary (tidak berubah), tulis hanya BM.

-- 3.4 progress_entries: lihat main + secondary; tulis hanya PMO main.
drop policy if exists progress_entries_member_insert on public.progress_entries;
create policy progress_entries_member_insert on public.progress_entries
  for insert to authenticated
  with check (
    private.is_main_pmo(client_id)
    and created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
  );

drop policy if exists progress_entries_member_update on public.progress_entries;
create policy progress_entries_member_update on public.progress_entries
  for update to authenticated
  using (
    created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
    and private.is_main_pmo(client_id)
  )
  with check (
    created_by = (select private.current_user_id())
    and status in ('draft', 'submitted')
    and private.is_main_pmo(client_id)
  );

drop policy if exists progress_entries_member_delete on public.progress_entries;
create policy progress_entries_member_delete on public.progress_entries
  for delete to authenticated
  using (
    created_by = (select private.current_user_id())
    and status = 'draft'
    and private.is_main_pmo(client_id)
  );

-- ---------------------------------------------------------------------
-- 4. RLS tabel V2
--    BM/Admin : semua (policy <tabel>_manager_all dari schema_v2.sql).
--    PMO      : lihat main + secondary; tambah/ubah/hapus hanya main.
--    Pengecualian baca: control_tower_items & client_project_kpis terbaca
--    semua user aktif (Control Tower read-only untuk Weekly Meeting).
-- ---------------------------------------------------------------------
do $$
declare
  t text;
  v_select text;
begin
  foreach t in array array[
    'invoices', 'invoice_tracker_updates', 'ams_positions', 'ams_candidates',
    'client_project_kpis', 'control_tower_items', 'mbr_reports', 'first_closings',
    'client_surveys', 'pks_records', 'worker_contracts', 'project_documents'
  ]
  loop
    if t in ('control_tower_items', 'client_project_kpis') then
      v_select := '(select private.is_active_user())';
    else
      v_select := 'private.is_assigned_to_client(client_id)';
    end if;

    execute format('drop policy if exists %I on public.%I', t || '_pmo_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)',
                   t || '_pmo_select', t, v_select);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated
                    with check (private.is_main_pmo(client_id)
                                and created_by = (select private.current_user_id()))', t || '_pmo_insert', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_update', t);
    execute format('create policy %I on public.%I for update to authenticated
                    using (private.is_main_pmo(client_id))
                    with check (private.is_main_pmo(client_id))', t || '_pmo_update', t);

    execute format('drop policy if exists %I on public.%I', t || '_pmo_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated
                    using (private.is_main_pmo(client_id)
                           and created_by = (select private.current_user_id()))', t || '_pmo_delete', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Storage "pmo-files": secondary boleh download, upload hanya main/BM
-- ---------------------------------------------------------------------
drop policy if exists pmo_files_select on storage.objects;
create policy pmo_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'pmo-files' and private.can_access_storage_path(name));

drop policy if exists pmo_files_insert on storage.objects;
create policy pmo_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pmo-files' and private.can_write_storage_path(name));

drop policy if exists pmo_files_update on storage.objects;
create policy pmo_files_update on storage.objects
  for update to authenticated
  using (bucket_id = 'pmo-files' and private.can_write_storage_path(name))
  with check (bucket_id = 'pmo-files' and private.can_write_storage_path(name));

-- pmo_files_delete (hanya BM/Admin) dari schema_v2.sql tetap berlaku.

commit;

-- ---------------------------------------------------------------------
-- Contoh (jalankan terpisah, sesuaikan email & nama klien):
--
--   -- Jadikan PMO sebagai backup (secondary) sebuah klien
--   insert into public.client_assignments (client_id, user_id, role_assignment)
--   select c.id, u.id, 'secondary'
--   from public.clients c, public.users u
--   where c.name = 'PT Contoh Klien' and lower(u.email) = 'pmo.backup@staffinc.co';
--
--   -- Ubah assignment yang ada menjadi main / secondary
--   update public.client_assignments ca set role_assignment = 'secondary'
--   from public.users u
--   where u.id = ca.user_id and lower(u.email) = 'pmo.backup@staffinc.co';
-- ---------------------------------------------------------------------
