# SPEC — KPI Tracker (Berbasis Progres)

| Atribut | Nilai |
|---|---|
| Versi | 0.1 (draft untuk review BM) |
| Tanggal | 2026-12-07 |
| Pemilik | Business Manager (BM) |
| Status | Draft — ada keputusan terbuka, lihat §4 |

---

## 1. Ringkasan

KPI Tracker adalah web app internal untuk Business Manager (BM) dan tim PMO (Project Management Officer). Tujuannya mengotomasi pelaporan KPI.

Prinsip utama:

1. **Event-based, bukan harian.** PMO mengisi entri hanya saat ada progres atau kejadian (survei CSAT masuk, PKS ditandatangani, worker join, dan sebagainya). Tidak ada kewajiban isi harian.
2. **KPI dihitung otomatis** dari kumpulan entri dalam periode berjalan (bulan atau kuartal). Tidak ada input angka KPI manual.
3. **Dua tanggal terpisah untuk audit:**
   - `event_date`: tanggal kejadian sebenarnya, diisi user. Menentukan periode KPI tempat entri dihitung.
   - `created_at`: tanggal dan jam entri diinput, diisi sistem dan tidak bisa diubah. Dipakai untuk audit dan deteksi entri terlambat.
4. **Laporan bulanan (Monthly Business Report)** dikompilasi otomatis dari 8 KPI lainnya dan wajib disubmit paling lambat tanggal 8.

---

## 2. Konvensi & Istilah

| Istilah | Definisi |
|---|---|
| Zona waktu | Semua tanggal dan jam memakai `Asia/Jakarta` (WIB). Batas hari = 00:00–23:59:59 WIB. |
| Periode bulanan | Tanggal 1 s.d. hari terakhir bulan kalender. |
| Periode kuartalan | Q1 = Jan–Mar, Q2 = Apr–Jun, Q3 = Jul–Sep, Q4 = Okt–Des. |
| Periode berjalan | Periode yang berisi tanggal hari ini. Nilainya provisional dan bisa berubah. |
| Periode tertutup | Periode yang sudah lewat. Nilainya final setelah laporan bulan tersebut disubmit (lihat §7.4). |
| Tanggal evaluasi (`eval_date`) | Untuk periode berjalan = hari ini. Untuk periode tertutup = hari terakhir periode. |
| Klien aktif | Klien berstatus `active` pada `eval_date`. |
| Project aktif | Project berstatus `active` atau `ongoing` pada `eval_date`. Dalam spec ini "project ongoing" (KPI-02) = "project aktif" (KPI-07, KPI-08). |
| Worker aktif | Worker yang sedang ditempatkan (deployed) di klien pada `eval_date`. |
| BM (Business Manager) | Pemilik KPI dan penanggung jawab laporan. Di sistem memakai role `bm` (V2). Role `admin` (Admin) punya hak yang sama dengan BM. |
| PMO | Project Management Officer yang memegang klien dan mengisi progres. Di sistem memakai role `member`. |
| PIC / PMO assigned | PMO yang di-assign ke klien. Satu klien bisa punya ≥ 1 PMO. |
| pp | Percentage point (poin persentase). |

### 2.1 Aturan entri (berlaku untuk semua KPI)

| Aturan | Detail |
|---|---|
| Field wajib setiap entri | `id`, `kpi_code`, `client_id`, `event_date`, `created_at`, `created_by`, `status`, `payload` (field khusus per KPI), `evidence` (file atau link, wajib untuk KPI berbasis dokumen). |
| Field opsional | `project_id`, `worker_id`, `notes`. |
| `event_date` | Tidak boleh lebih dari hari ini (tidak boleh tanggal masa depan). |
| Penentuan periode | Entri masuk ke periode tempat `event_date` berada, bukan `created_at`. |
| Entri terlambat (late entry) | Ditandai otomatis jika `created_at − event_date > 7 hari` (default, bisa diatur BM). Entri tetap dihitung, tapi diberi badge "Terlambat" dan tercatat di audit log. |
| Entri pasca-laporan | Jika `event_date` jatuh di bulan yang laporannya sudah disubmit, entri diterima dengan tanda "Revisi pasca-laporan". Laporan yang sudah disubmit tidak berubah. BM bisa memilih menerbitkan revisi laporan. |
| Status entri | `submitted` → `verified` atau `rejected` (oleh BM). PMO bisa mengedit entri miliknya selama masih `submitted`. Setelah `verified`, hanya BM yang bisa mengedit, dan wajib mengisi alasan. |
| Hapus | Tidak ada hard delete. Entri bisa di-`void` (dengan alasan). Entri yang di-void tidak dihitung tapi tetap tersimpan di audit log. |
| Entri yang dihitung | Dashboard (provisional): `submitted` + `verified`. Laporan resmi (MBR): hanya `verified`. Lihat keputusan D-07. |

### 2.2 Aturan KPI berbasis status (state carry-forward)

KPI-02, KPI-03, KPI-07, dan KPI-08 mengukur kondisi sebuah entitas (project atau worker), bukan jumlah kejadian. Untuk KPI ini:

- Setiap entri adalah perubahan status entitas (misalnya "PKS ditandatangani, berlaku 1 Jan 2026 – 31 Des 2026").
- Status entitas pada `eval_date` = **entri valid terakhir** untuk entitas tersebut dengan `event_date ≤ eval_date`, walaupun entri itu dibuat di periode sebelumnya (carry-forward).
- Masa berlaku dokumen (tanggal mulai dan berakhir) dicek terhadap `eval_date`.

KPI berbasis kejadian (KPI-01, KPI-04, KPI-06) hanya menghitung entri dengan `event_date` di dalam periode.

---

## 3. Definisi KPI

Ringkasan:

| Kode | KPI | Periode | Rumus singkat | Target |
|---|---|---|---|---|
| KPI-01 | CSAT Score | Kuartalan | Rata-rata skor per klien per kuartal | Setiap klien ≥ 8,0 |
| KPI-02 | PKS Project Ongoing | Kuartalan | Project ongoing dengan PKS valid ÷ project ongoing | 100% |
| KPI-03 | Contract Compliance Worker | Bulanan | Worker compliant ÷ worker aktif | 100% |
| KPI-04 | Monthly Pulse Check | Bulanan | Klien yang submit ÷ klien aktif | 100% |
| KPI-05 | Capital Multiplier | Bulanan | Aktual ÷ target per klien | **TBD** (usulan ≥ 1,00) |
| KPI-06 | Worker Fulfillment Rate | Bulanan | Posisi terisi ÷ posisi diminta | **TBD** (usulan ≥ 90%) |
| KPI-07 | Project Overview Document | Bulanan | Project dengan dokumen ÷ project aktif | 100% |
| KPI-08 | Project Complexity Assessment | Bulanan | Project ter-assess ÷ project aktif | 100% |
| KPI-09 | Monthly Business Report | Bulanan | Submit ≤ tanggal 8 bulan berikutnya | Tepat waktu setiap bulan |

Pembulatan: persentase dibulatkan 1 desimal (contoh: 87,5%), skor CSAT 2 desimal, rasio 2 desimal. Pembulatan hanya untuk tampilan. Status dihitung dari nilai yang belum dibulatkan.

Jika penyebut = 0 (misalnya tidak ada project aktif), nilai KPI = `N/A` dan status = **Tidak Berlaku** (abu-abu), tidak dihitung sebagai gagal.

---

### KPI-01 — CSAT Score min. 8 untuk semua klien

| Atribut | Definisi |
|---|---|
| Periode | Kuartalan |
| Tipe | Berbasis kejadian |
| Entri | "Skor CSAT diterima": `client_id`, `score` (skala 1–10, angka bulat), `respondent_name`, `respondent_role`, `event_date` (tanggal survei diisi klien), `evidence` (form atau screenshot). |
| Rumus per klien | `CSAT_klien(q) = Σ score ÷ jumlah entri`, untuk semua entri klien tersebut dengan `event_date` di kuartal `q`. |
| Rumus agregat | `KPI-01(q) = jumlah klien aktif dengan CSAT_klien ≥ 8,0 ÷ jumlah klien aktif × 100%`. Klien aktif tanpa skor di kuartal tersebut masuk penyebut dan dihitung **belum tercapai**. |
| Target | Setiap klien aktif ≥ 8,0, sehingga agregat = 100%. |
| Indikator per klien | Hijau: ≥ 8,0. **Merah: < 8,0.** Abu-abu: belum ada skor di kuartal tersebut. |
| Tampilan tambahan | Rata-rata seluruh klien (informasi saja, bukan penentu status). |
| Asumsi | Skala 1–10. Jika skala survei berbeda, perlu konversi (lihat D-08). |

### KPI-02 — PKS untuk project ongoing

| Atribut | Definisi |
|---|---|
| Periode | Kuartalan |
| Tipe | Berbasis status (carry-forward, §2.2) |
| Entri | "Update PKS": `project_id`, `pks_number`, `status` (`draft` / `in_review` / `signed` / `terminated`), `start_date`, `end_date`, `signed_by_client` (ya/tidak), `signed_by_company` (ya/tidak), `evidence` (PDF PKS), `event_date` (tanggal tanda tangan atau perubahan status). |
| PKS valid | Memenuhi semua syarat: (a) `status = signed`; (b) ditandatangani kedua pihak; (c) `start_date ≤ eval_date ≤ end_date`; (d) dokumen terunggah; (e) entri `verified` (untuk laporan resmi). |
| Rumus | `KPI-02 = jumlah project ongoing dengan PKS valid ÷ jumlah project ongoing × 100%`, dievaluasi pada `eval_date`. |
| Target | 100% |
| Peringatan dini | PKS yang berakhir dalam ≤ 30 hari ditandai "Segera Habis" di dashboard dan dikirim ke PIC. |

### KPI-03 — Contract Compliance Worker

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis status (carry-forward, §2.2) |
| Entri | "Update kontrak worker": `worker_id`, `client_id`, `contract_start`, `contract_end`, `signed_by_worker`, `signed_by_company`, `documents[]` (checklist dokumen wajib + file), `event_date`. |
| Worker compliant | Memenuhi semua syarat: (a) kontrak aktif: `contract_start ≤ eval_date ≤ contract_end`; (b) ditandatangani worker **dan** perusahaan; (c) semua dokumen wajib lengkap (**daftar TBD**, lihat D-02). |
| Rumus | `KPI-03 = jumlah worker aktif yang compliant ÷ jumlah worker aktif × 100%`, dievaluasi pada `eval_date`. |
| Target | 100% |
| Rincian | Dashboard menampilkan alasan tidak compliant per worker: "Kontrak habis", "Belum TTD", atau "Dokumen kurang: …". |

### KPI-04 — 100% klien submit monthly pulse check

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis kejadian |
| Entri | "Pulse check diterima": `client_id`, `period_month` (bulan yang dinilai), `event_date` (tanggal klien submit), `evidence` (form/link), ringkasan jawaban (opsional). |
| Submitted | Klien dianggap submit untuk bulan M jika ada ≥ 1 entri dengan `period_month = M`. Beberapa entri untuk klien dan bulan yang sama tetap dihitung 1. |
| Rumus | `KPI-04(M) = jumlah klien aktif yang submit untuk bulan M ÷ jumlah klien aktif bulan M × 100%` |
| Penyebut | Klien aktif pada tanggal 1 bulan M, ditambah klien yang mulai aktif sampai tanggal 15 bulan M. Klien yang mulai aktif setelah tanggal 15 baru dihitung bulan berikutnya (default, lihat D-09). |
| Batas submit | Hari terakhir bulan M. Flag dimulai tanggal 20 (lihat §6.1). |
| Target | 100% |

### KPI-05 — Capital Multiplier

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis kejadian (akumulasi nilai dalam bulan) |
| Entri | "Realisasi capital multiplier": `client_id`, `actual_value`, `event_date`, `evidence`. Target per klien per bulan diatur BM di menu Target, bukan diisi PMO. |
| Rumus per klien | **TBD (D-01).** Usulan sementara: `CM_klien(M) = Σ actual_value (event_date di bulan M) ÷ target_klien(M)`. |
| Rumus agregat | **TBD (D-01).** Usulan sementara: `KPI-05(M) = jumlah klien dengan CM_klien ≥ 1,00 ÷ jumlah klien yang punya target × 100%`. Rata-rata CM ditampilkan sebagai informasi. |
| Target | **TBD.** Usulan: setiap klien CM ≥ 1,00. |
| Catatan | Definisi "aktual" (revenue, GMV, modal yang diputar, atau lainnya) belum ditentukan. KPI ini **tidak ikut dihitung** di status keseluruhan sampai D-01 diputuskan. |

### KPI-06 — Worker Fulfillment Rate

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis kejadian |
| Entri | (a) "Permintaan posisi": `client_id`, `request_id`, `position`, `qty_requested`, `needed_by_date`, `event_date` (tanggal klien meminta). (b) "Posisi terisi": `request_id`, `worker_id`, `event_date` (tanggal worker mulai kerja). (c) "Permintaan dibatalkan": `request_id`, `qty_cancelled`, `event_date`. |
| Posisi diminta (bulan M) | `Σ (qty_requested − qty_cancelled)` untuk permintaan dengan `needed_by_date` di bulan M. |
| Posisi terisi (bulan M) | Jumlah worker yang mulai kerja untuk permintaan tersebut dengan `event_date ≤ hari terakhir bulan M`. Maksimal sebanyak `qty_requested − qty_cancelled` per permintaan (kelebihan tidak dihitung). |
| Rumus | `KPI-06(M) = posisi terisi ÷ posisi diminta × 100%` |
| Target | **TBD.** Usulan: ≥ 90% (lihat D-10). |
| Tampilan tambahan | Rata-rata time-to-fill (hari) = `tanggal mulai kerja − tanggal permintaan`. Informasi saja. |

### KPI-07 — Project Overview Document

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis status (carry-forward, §2.2) |
| Entri | "Upload Project Overview": `project_id`, `version`, `evidence` (file/link dokumen), `event_date` (tanggal dokumen final). |
| Punya dokumen | Project memiliki ≥ 1 entri Project Overview yang valid (verified untuk laporan resmi) dengan `event_date ≤ eval_date`. |
| Rumus | `KPI-07 = jumlah project aktif yang punya dokumen ÷ jumlah project aktif × 100%` |
| Masa tenggang | Project yang mulai ≤ 14 hari sebelum `eval_date` belum dihitung di penyebut (default, lihat D-11). |
| Target | 100% |

### KPI-08 — Project Complexity Assessment

| Atribut | Definisi |
|---|---|
| Periode | Bulanan |
| Tipe | Berbasis status (carry-forward, §2.2) |
| Entri | "Complexity assessment": `project_id`, `complexity_level` (Low / Medium / High), `criteria_scores` (opsional), `assessed_by`, `evidence`, `event_date` (tanggal assessment). |
| Ter-assess | Project memiliki ≥ 1 assessment valid dengan `event_date ≤ eval_date`. |
| Rumus | `KPI-08 = jumlah project aktif yang ter-assess ÷ jumlah project aktif × 100%` |
| Masa tenggang | Sama dengan KPI-07 (14 hari, D-11). |
| Target | 100% |
| Opsional | Wajib re-assessment jika assessment terakhir berumur > 6 bulan (lihat D-12). |

### KPI-09 — Monthly Business Report (MBR)

| Atribut | Definisi |
|---|---|
| Periode | Bulanan. Laporan bulan M disubmit di bulan M+1. |
| Deadline | **Tanggal 8 bulan M+1, pukul 23:59 WIB.** Tidak bergeser walaupun jatuh di akhir pekan atau hari libur (default, lihat D-13). |
| Draft otomatis | Dibuat sistem pada **tanggal 1 bulan M+1 pukul 00:05 WIB**, berisi: KPI-03 s.d. KPI-08 untuk bulan M; KPI-01 dan KPI-02 kuartal berjalan (quarter-to-date, atau final jika M adalah bulan akhir kuartal); daftar item merah/at risk; daftar entri terlambat dan entri yang belum diverifikasi. |
| Pembaruan draft | Draft dihitung ulang otomatis setiap ada entri baru atau verifikasi untuk bulan M, sampai laporan disubmit. |
| Input manual BM | Narasi/komentar per KPI, highlight, kendala, dan rencana bulan berikutnya. Angka KPI tidak bisa diubah manual. |
| Submit | Hanya BM. Saat submit, sistem membuat snapshot (angka + daftar entri yang dipakai) dan mengunci laporan. Ekspor PDF tersedia. |
| Status | **Tepat waktu**: disubmit ≤ deadline. **Terlambat**: disubmit setelah deadline. **Belum submit**: belum disubmit. |
| Rumus | Per bulan: tercapai jika Tepat waktu. Tahunan (informasi): `jumlah bulan tepat waktu ÷ jumlah bulan × 100%`. |
| Target | 100% tepat waktu. |
| Revisi | Setelah dikunci, laporan hanya bisa diubah lewat "Terbitkan revisi" (versi v2, v3, …) dengan alasan wajib. Status ketepatan waktu tetap memakai submit pertama. |

---

## 4. Keputusan Terbuka (TBD)

### 4.1 Keputusan utama — perlu diputuskan BM

| ID | Topik | Pertanyaan | Opsi / Usulan sementara | Dampak jika belum diputuskan | Status |
|---|---|---|---|---|---|
| D-01 | **Rumus Capital Multiplier** (KPI-05) | (a) Apa yang dimaksud "aktual" (revenue, GMV, modal yang diputar, margin, atau lainnya)? (b) Apa satuan target dan siapa yang menetapkannya? (c) Agregatnya % klien yang mencapai target, atau rata-rata rasio? (d) Target ≥ 1,00 atau angka lain? | Usulan: `CM_klien = Σ aktual ÷ target`; agregat = % klien dengan CM ≥ 1,00. | KPI-05 tampil sebagai "Belum dikonfigurasi" dan tidak masuk status keseluruhan maupun MBR. | ⬜ TBD |
| D-02 | **Dokumen wajib compliance** (KPI-03) | Dokumen apa saja yang wajib lengkap agar worker dianggap compliant? Apakah sama untuk semua klien atau berbeda per klien/jenis kontrak? | Contoh kandidat (perlu dikonfirmasi): KTP, NPWP, kontrak kerja bertanda tangan, BPJS Ketenagakerjaan, BPJS Kesehatan, rekening bank, NDA. | Syarat (c) KPI-03 tidak bisa dicek. Sementara KPI-03 hanya mengecek kontrak aktif + tanda tangan, dengan label "parsial". | ⬜ TBD |
| D-03 | **Kanal reminder** | Lewat kanal apa reminder dan flag dikirim? | Opsi: In-app (selalu aktif), Email, WhatsApp, Slack/Google Chat. Usulan: in-app + email di fase 1, WhatsApp di fase 2. | Reminder hanya tampil in-app (notifikasi dan banner). | ⬜ TBD |
| D-04 | **Sumber data existing** | Dari mana data master klien, project, worker, kontrak, dan PKS diambil? Apakah ada data historis yang perlu diimpor? | Opsi: (a) Google Sheets yang ada sekarang; (b) HRIS/ERP internal (sebutkan sistemnya); (c) input manual di app. Perlu juga: format, pemilik data, dan frekuensi sinkronisasi (sekali impor vs berkala). | Data master diinput manual oleh BM. Tidak ada data historis untuk perbandingan periode lalu. | ⬜ TBD |

### 4.2 Keputusan tambahan — sudah ada default, mohon dikonfirmasi

| ID | Topik | Default di spec ini | Status |
|---|---|---|---|
| D-05 | Ambang "entri terlambat" | `created_at − event_date > 7 hari` | ⬜ Konfirmasi |
| D-06 | Margin At Risk untuk KPI persentase | 10 pp di bawah target | ⬜ Konfirmasi |
| D-07 | Entri yang dihitung di laporan resmi | Hanya `verified`. Dashboard memakai `submitted` + `verified`. | ⬜ Konfirmasi |
| D-08 | Skala CSAT | 1–10 | ⬜ Konfirmasi |
| D-09 | Klien baru untuk pulse check | Mulai aktif ≤ tanggal 15 masuk bulan itu; setelahnya masuk bulan berikutnya. | ⬜ Konfirmasi |
| D-10 | Target Worker Fulfillment Rate | ≥ 90% | ⬜ Konfirmasi |
| D-11 | Masa tenggang project baru (KPI-07, KPI-08) | 14 hari sejak project mulai | ⬜ Konfirmasi |
| D-12 | Masa berlaku complexity assessment | Tidak kedaluwarsa (opsi: re-assess tiap 6 bulan) | ⬜ Konfirmasi |
| D-13 | Deadline MBR jatuh di hari libur | Tetap tanggal 8, tidak bergeser | ⬜ Konfirmasi |
| D-14 | Cut-off entri PMO untuk bulan M | Tanggal 5 bulan M+1 pukul 23:59 WIB. Setelahnya entri tetap bisa masuk, ditandai terlambat, dan perlu verifikasi BM sebelum masuk MBR. | ⬜ Konfirmasi |

---

## 5. Aturan Status: On Track / At Risk / Off Track

### 5.1 Label status

| Status | Warna | Arti |
|---|---|---|
| On Track | Hijau | Target tercapai atau sesuai jalur. |
| At Risk | Kuning | Belum tercapai, tapi masih dalam margin atau masih ada waktu untuk diperbaiki. |
| Off Track | Merah | Di bawah target dan di luar margin, atau periode sudah berakhir tanpa tercapai. |
| Tidak Berlaku | Abu-abu | Penyebut = 0 atau KPI belum dikonfigurasi (misalnya KPI-05 sebelum D-01). |

### 5.2 Aturan umum KPI persentase (KPI-02, 03, 06, 07, 08)

Dengan `T` = target dan `m` = margin At Risk (default 10 pp, D-06):

| Kondisi | Periode berjalan | Periode tertutup |
|---|---|---|
| `nilai ≥ T` | On Track | On Track (Tercapai) |
| `T − m ≤ nilai < T` | At Risk | **Off Track** (Tidak tercapai) |
| `nilai < T − m` | Off Track | Off Track (Tidak tercapai) |

Contoh dengan T = 100%: 100% = On Track; 90,0–99,9% = At Risk (selama periode berjalan); < 90% = Off Track.

### 5.3 Aturan khusus per KPI

| KPI | On Track | At Risk | Off Track |
|---|---|---|---|
| **KPI-01 CSAT** (agregat) | Semua klien aktif punya skor dan semuanya ≥ 8,0. | Tidak ada klien < 8,0, tapi masih ada klien tanpa skor dan kuartal belum berakhir. | Ada ≥ 1 klien dengan skor < 8,0, **atau** kuartal berakhir dan masih ada klien tanpa skor. |
| **KPI-01 CSAT** (per klien) | ≥ 8,0 | Belum ada skor, kuartal masih berjalan. | **< 8,0 (merah)**, atau kuartal berakhir tanpa skor. |
| **KPI-04 Pulse check** | 100% submit, **atau** tanggal 1–19 (masih dalam jendela normal). | Tanggal 20 s.d. akhir bulan dan nilai < 100%. | Bulan berakhir dan nilai < 100%. |
| **KPI-05 Capital multiplier** (per klien, usulan) | CM ≥ 1,00 | 0,90 ≤ CM < 1,00 | CM < 0,90 |
| **KPI-09 MBR** | Sudah submit tepat waktu, **atau** tanggal 1–5 dan belum submit. | Tanggal 6–8 dan belum submit. | Lewat tanggal 8 dan belum submit, **atau** disubmit terlambat. |

### 5.4 Status keseluruhan (roll-up)

Berlaku untuk dashboard BM (semua klien) dan dashboard personal PMO (klien yang di-assign saja):

- **Off Track** jika ada ≥ 1 KPI Off Track.
- **At Risk** jika tidak ada yang Off Track dan ada ≥ 1 KPI At Risk.
- **On Track** jika semua KPI yang berlaku On Track.
- KPI dengan status Tidak Berlaku diabaikan.

---

## 6. Aturan Reminder

Semua jadwal memakai WIB. Kanal pengiriman bergantung pada D-03; notifikasi in-app dan banner dashboard selalu aktif. Reminder berhenti otomatis begitu kondisi pemicunya selesai.

### 6.1 Pulse check (KPI-04) — flag mulai tanggal 20

| Kapan | Kondisi | Aksi | Penerima |
|---|---|---|---|
| Tanggal 20, 00:00 | Klien aktif belum submit pulse check bulan berjalan | Klien diberi flag **"Pulse check belum submit"** di dashboard. Status KPI-04 menjadi At Risk. | — |
| Tanggal 20 s.d. akhir bulan, setiap hari kerja 09:00 | Flag masih aktif | Reminder berisi daftar klien yang belum submit | PMO PIC klien tersebut |
| Tanggal 20, 25, dan hari terakhir bulan, 09:00 | Ada flag aktif | Digest: jumlah dan daftar klien belum submit per PMO | BM |
| Tanggal 1 bulan berikutnya | Masih ada klien belum submit | Flag berubah menjadi **"Terlewat"**, KPI-04 bulan lalu Off Track, dan masuk daftar merah di draft MBR. | BM + PMO PIC |

### 6.2 Monthly Business Report (KPI-09) — tanggal 1, 5, 7

| Kapan | Isi reminder | Penerima |
|---|---|---|
| **Tanggal 1, 09:00** | "Draft MBR bulan [M] sudah tersedia. Lengkapi entri progres bulan [M] paling lambat tanggal 5 (cut-off, D-14)." | BM + semua PMO |
| **Tanggal 5, 09:00** | "Hari ini cut-off entri bulan [M]." Daftar entri milik PMO yang masih `submitted` atau ditolak, plus item yang masih kosong (misalnya klien tanpa pulse check, project tanpa dokumen). | PMO (yang punya item terbuka) + BM (rekap jumlah entri menunggu verifikasi) |
| **Tanggal 7, 09:00** | "H-1: MBR wajib disubmit besok (tanggal 8)." Ringkasan: jumlah entri belum diverifikasi dan KPI merah. | BM |
| Tanggal 8, 09:00 *(tambahan)* | "Hari ini batas submit MBR, 23:59 WIB." | BM |
| Tanggal 9 dst., setiap hari kerja 09:00 *(tambahan)* | "MBR bulan [M] terlambat [N] hari." Berhenti setelah submit. | BM |

### 6.3 Countdown ke tanggal 8

- Ditampilkan sebagai banner di dashboard BM dan PMO mulai **tanggal 1 s.d. MBR disubmit**.
- Hitungan: `D = 8 − tanggal hari ini` (WIB).

| Tanggal | Teks banner | Warna |
|---|---|---|
| 1–5 | "MBR [Bulan M]: D-7" … "D-3" | Netral |
| 6–7 | "MBR [Bulan M]: D-2" / "D-1" | Kuning |
| 8 | "MBR [Bulan M]: Hari ini batas submit (23:59 WIB)" | Merah |
| ≥ 9, belum submit | "MBR [Bulan M]: Terlambat [N] hari" | Merah |
| Sudah submit | "MBR [Bulan M] terkirim [tanggal, jam]", lalu banner hilang | Hijau |

- Banner PMO juga menampilkan jumlah entri miliknya yang masih terbuka untuk bulan M.

### 6.4 Reminder lain (dari definisi KPI)

| Pemicu | Aksi | Penerima |
|---|---|---|
| PKS berakhir ≤ 30 hari lagi (KPI-02) | Notifikasi sekali saat masuk jendela 30 hari, lalu sekali lagi pada H-7 | PMO PIC + BM |
| Kontrak worker berakhir ≤ 30 hari lagi (KPI-03) | Sama seperti di atas | PMO PIC + BM |
| Project baru melewati masa tenggang 14 hari tanpa Project Overview atau assessment (KPI-07, KPI-08) | Notifikasi sekali | PMO PIC |

---

## 7. Role & Hak Akses

### 7.1 Matriks akses

| Kemampuan | BM (role `bm`) / Admin (role `admin`) | PMO (role `member`) |
|---|---|---|
| Lihat klien | Semua klien | Hanya klien yang di-assign |
| Tombol "Tambah Progres" (buat entri) | Ya, semua klien | Ya, hanya klien yang di-assign |
| Edit entri | Semua entri (wajib isi alasan jika sudah `verified`) | Hanya entri miliknya yang masih `submitted` |
| Void entri | Ya (alasan wajib) | Hanya entri miliknya yang masih `submitted` (alasan wajib) |
| Verifikasi / tolak entri | Ya | Tidak |
| Dashboard | Agregat semua klien + filter per PMO/klien/project | Personal: hanya klien yang di-assign |
| Lihat data PMO lain | Ya | **Tidak** |
| Atur target dan parameter (margin, masa tenggang, dan sebagainya) | Ya | **Tidak** (hanya bisa melihat target klien yang di-assign) |
| Kelola master data (klien, project, worker, assignment) | Ya | Tidak |
| Generate, edit narasi, submit MBR | Ya | Tidak (bisa melihat status countdown) |
| Audit log | Ya, lengkap | Tidak (hanya riwayat entri miliknya) |

### 7.2 Alur "Tambah Progres" (PMO)

1. Pilih klien (hanya yang di-assign).
2. Pilih jenis progres (daftar jenis entri dari §3).
3. Isi form sesuai jenis entri. `event_date` wajib dan defaultnya hari ini; boleh diubah ke tanggal lampau.
4. Unggah evidence jika wajib.
5. Submit, lalu entri berstatus `submitted`. KPI provisional langsung dihitung ulang.
6. Jika `event_date` memicu aturan terlambat atau pasca-laporan, tampilkan peringatan sebelum submit.

### 7.3 Audit log

Setiap kejadian berikut dicatat dan tidak bisa diubah atau dihapus:

- Buat, edit, void, verifikasi, dan tolak entri. Edit mencatat nilai sebelum dan sesudah.
- Perubahan target dan parameter.
- Perubahan master data dan assignment klien–PMO.
- Generate, submit, dan revisi MBR.
- Login BM.

Field log: `timestamp` (WIB), `actor`, `action`, `object_type`, `object_id`, `before`, `after`, `reason`.

### 7.4 Penguncian periode

- Saat MBR bulan M disubmit, angka bulan M (dan angka kuartal-to-date saat itu) dibekukan sebagai snapshot.
- Entri baru atau perubahan dengan `event_date` di bulan M setelah snapshot tetap disimpan, tapi tidak mengubah laporan yang sudah terkirim (lihat Revisi di KPI-09).

---

## 8. Di Luar Lingkup (v0.1)

- Integrasi otomatis dengan sistem eksternal (bergantung pada D-04).
- Form survei CSAT atau pulse check yang diisi langsung oleh klien. Di v0.1, PMO menginput hasilnya.
- Aplikasi mobile native. Web app dibuat responsif.
- Approval berjenjang di atas BM.

---

## 9. Kriteria Penerimaan (ringkas)

1. Entri dengan `event_date` di bulan M tapi `created_at` di bulan M+1 dihitung ke bulan M dan ditandai terlambat jika > 7 hari.
2. PMO tidak bisa melihat klien, entri, atau dashboard milik PMO lain, baik lewat UI maupun API.
3. PMO tidak bisa mengubah target (UI tidak menampilkan opsi tersebut dan API menolak dengan 403).
4. Pada tanggal 20, klien aktif tanpa pulse check otomatis ter-flag dan PIC menerima reminder.
5. Pada tanggal 1 pukul 00:05 WIB, draft MBR bulan sebelumnya otomatis tersedia dengan angka sesuai rumus §3.
6. Reminder MBR terkirim tanggal 1, 5, dan 7, dan countdown tampil sesuai §6.3.
7. Setelah MBR disubmit, angka laporan tidak berubah walaupun ada entri baru untuk bulan tersebut.
8. Setiap perubahan entri dan target tercatat di audit log dengan nilai sebelum dan sesudah.
9. Klien dengan rata-rata CSAT kuartal < 8,0 tampil merah.

---

## 10. V2 — Sistem Kerja Real PMO

V2 meng-upgrade V1 (semua fitur V1 tetap ada). Data V2 disimpan di tabel baru (`supabase/schema_v2.sql`) dan KPI dihitung dari `progress_entries` + tabel V2, bukan angka hardcode.

### 10.1 Ritme mingguan

| Hari | Kegiatan |
|---|---|
| Jumat | PMO update **Invoice Tracker**, **Fulfillment AMS**, dan **Control Tower** (problem, action plan, PIC, RAG). |
| Senin | **Control Tower** dipresentasikan di Weekly Meeting memakai **Presentation mode**. |

- "Jumat ini" = Jumat minggu berjalan (Selasa–Jumat) atau Jumat kemarin (Sabtu–Senin). Meeting = Jumat + 3 hari.
- Update dihitung "Sudah Update Jumat Ini" jika terjadi antara Selasa sebelum Jumat s.d. Senin meeting.
- Checklist Jumat per klien: Invoice Tracker sudah update? Fulfillment AMS sudah update? POD & PCA sudah di-drop? Jika ada yang belum, Control Tower menampilkan banner **"Belum Siap Presentasi Senin"**.

### 10.2 Role

| Role | Hak |
|---|---|
| PMO (`member`) | Update data klien yang di-assign, drop file, update status Jumat. Hanya bisa menghapus data miliknya. |
| BM (`bm`) | Melihat agregat semua PMO, verifikasi, mempresentasikan Control Tower Senin, mengatur parameter klien. |
| Admin (`admin`) | Sama dengan BM. |

### 10.3 Halaman

| Halaman | Isi |
|---|---|
| `/control-tower` | Header periode minggu, tanggal meeting Senin, PMO sudah/belum update. Card per klien: RAG (otomatis dari red flag, bisa ditimpa), problem / action plan / PIC, checklist Jumat, red flag, KPI Project klien (jika ada) atau 9 KPI PMO. Presentation mode: fullscreen, font besar, tanpa tombol edit, tombol Next Klien (← → / Esc). |
| `/invoice-tracker` | Tabel invoice per klien: periode, tanggal gajian, tanggal invoice dikirim (selisih hari), PO turun, due date (past due), status pembayaran, nominal, estimasi vs aktual disbursement, evidence BAST/GR/Invoice. Last Updated + "Sudah/Belum Update Jumat Ini". Filter klien tricky (wajib BAST/GR). Tombol Drop File Invoice Tracker (Excel/PDF sebagai lampiran; data tetap diinput di dashboard). Capital Multiplier per klien. |
| `/fulfillment` | Board HR Shortlist → Scheduling → Interview → Offer → Join → Injected to AMS. Sumber AMS / eksternal (LinkedIn, Job Post, …). Tombol Inject ke AMS. Fulfillment Rate per klien per bulan otomatis. |
| `/pmo-kpi` | CSAT & Pulse Check, PKS (baru & perpanjangan), Kontrak Worker, POD & PCA. |
| `/mbr` | Daftar MBR wajib per klien, generator draft, edit Kendala & Action Plan, tanggal kirim, metode. |
| `/first-closing` | Gross Revenue, Gross Margin, %GPM, breakdown cost, forecast tahunan; perbandingan otomatis vs bulan lalu; penjelasan wajib jika naik/turun. |

### 10.4 Status pembayaran invoice & Capital Multiplier (KPI-05)

- Status: Belum Kirim · Menunggu BAST/GR · Menunggu Pembayaran · Sudah Dibayar · Overdue. Invoice yang belum dibayar dan lewat due date tampil sebagai Overdue.
- Klien tricky (`clients.requires_bast_gr`, mis. Danone): jika status Menunggu BAST/GR lebih dari `bast_gr_warning_days` hari (default 14) → warning kuning **"Pending klien, capital multiplier akan mundur"**.
- Invoice **on time** = dikirim ≤ `invoice_max_send_days` (default 3) hari setelah tanggal gajian **dan** dibayar ≤ due date. Terlambat jika salah satunya gagal. Selain itu "berjalan" (belum bisa dinilai).
- Capital Multiplier per klien = invoice on time ÷ (on time + terlambat) untuk periode invoice bulan tersebut. KPI-05 = agregat semua klien, target 100%. Rumus ini mengisi keputusan D-01.
- Estimasi disbursement vs aktual ditampilkan per tanggal beserta selisihnya.

### 10.5 Fulfillment (KPI-06)

- Posisi (`ams_positions`) punya jumlah diminta/dibatalkan dan tanggal dibutuhkan. Kandidat (`ams_candidates`) bergerak antar stage.
- Red flag: kandidat tidak pindah stage ≥ 7 hari ("tidak bergerak sejak Jumat lalu"); kandidat Join tapi belum di-inject ke AMS.
- Fulfillment Rate per klien per bulan = kandidat Join/Injected ÷ (diminta − dibatalkan), untuk posisi dengan tanggal dibutuhkan di bulan itu. Target ≥ 90%. Tidak ada input manual.

### 10.6 KPI lain

| KPI | V2 |
|---|---|
| KPI-01 CSAT | `client_surveys` tipe `csat` (Decision Maker, per kuartal `YYYY-Qn`): tanggal link, reminder 1–3, status Belum/Sudah Isi, skor. Tip: "CSAT baik = service memuaskan. Achieved dengan daily activity & deliver keinginan klien dengan baik." Red flag "Perlu Reminder ke Klien" jika 7 hari setelah link belum diisi. |
| KPI-04 Pulse Check | `client_surveys` tipe `pulse` (User, per bulan `YYYY-MM`), aturan reminder sama. Berbeda dari CSAT. |
| KPI-02 PKS | `pks_records`. Baru: Di BD → Feedback Legal → Draft ke Klien → Tektokan → Fully Signed, bola di BD/Legal/Klien. Perpanjangan: H-90 Follow Up → Request Addendum → Draft Kirim → Tektokan → Fully Signed, catatan perubahan addendum. Link thread Slack & history. Reminder H-90 sebelum PKS berakhir. Valid = PKS terakhir project Fully Signed dan masih berlaku. |
| KPI-03 Contract Compliance | `worker_contracts` per worker: jenis kontrak, status tanda tangan Belum / Di Privy / Sudah, kendala (Di Privy / Isi Kontrak / Lainnya + catatan), label New Joiner / Perpanjangan. Red flag besar **"WORKER BEKERJA TANPA KONTRAK"**. Compliance = worker bekerja yang sudah tanda tangan ÷ worker bekerja. |
| KPI-07 POD | `project_documents` tipe `pod`: status Ada / Belum Ada / Perlu Update, file, checklist (Awal project join, Info Klien, Stakeholders Management, Cut Off Period, Cara Payroll, Cara Invoicing, Syarat & Ketentuan Klien) supaya PMO sekunder bisa take over. |
| KPI-08 PCA | `project_documents` tipe `pca`: saat join project, 3 bulan setelahnya, lalu tiap 6 bulan (atau jadwal manual). Status Sudah Assess / Belum Assess / Jatuh Tempo. |
| KPI-09 MBR | `mbr_reports`: dikirim paling lambat tanggal 8 bulan berikutnya. Klien dengan 2 MBR (mis. Sony): PS tanggal 5, Proman tanggal 8, offline. KPI = MBR terkirim tepat waktu ÷ MBR wajib. |

Entri V1 (`progress_entries`) tetap dihitung sebagai data lama jika belum ada data V2 untuk entitas yang sama.

### 10.7 MBR generator

Draft disusun otomatis dari Control Tower (RAG, problem, action plan terakhir) + Invoice + Fulfillment + KPI (KPI Project klien dan 9 KPI PMO). PMO mengedit Kendala & Action Plan, mengisi tanggal kirim, metode, dan status (Draft / Siap Kirim / Terkirim).

### 10.8 First Closing

Per klien per bulan: Gross Revenue, Gross Margin, %GPM (= margin ÷ revenue), breakdown cost, forecast tahunan. Perbandingan otomatis dengan bulan lalu (revenue, %GPM, cost, forecast). Saat submit, penjelasan wajib diisi jika revenue, margin, atau %GPM berubah dibanding bulan lalu.

### 10.9 Tabel V2 (`supabase/schema_v2.sql`)

`invoices`, `invoice_tracker_updates`, `ams_positions`, `ams_candidates`, `client_project_kpis`, `control_tower_items`, `mbr_reports`, `first_closings`, `client_surveys`, `pks_records`, `worker_contracts`, `project_documents`, plus kolom pengaturan di `clients` (`requires_bast_gr`, `bast_gr_warning_days`, `invoice_max_send_days`, `mbr_types`, `mbr_offline`) dan bucket Storage privat `pmo-files` (path `<client_id>/<folder>/<file>`). Semua tabel memakai RLS: PMO hanya klien yang di-assign, BM/Admin semua.

## 11. Hak Akses (main / backup PMO)

Ditegakkan di database lewat Row Level Security (`supabase/schema_v3_access.sql`) dan
dicerminkan di frontend (`canEditClient`, `isBackupClient`, `editableClients` di
`lib/supabase.ts`). Menyembunyikan tombol hanya kenyamanan; tulisan yang tidak berhak
tetap ditolak database.

`client_assignments.role_assignment`: `main` (PMO utama) atau `secondary` (PMO backup).
Assignment lama otomatis `main`.

| Area | BM / Admin | PMO main | PMO secondary (backup) | PMO lain |
|---|---|---|---|---|
| Dashboard, Klien, Invoice Tracker, Fulfillment AMS, MBR, First Closing, Survey/PKS/Dokumen | Lihat + edit semua | Lihat + edit | Lihat saja (label "Backup · read-only") | Tidak muncul, tidak terbaca |
| File (POD, PCA, invoice, kontrak) | Download + upload | Download + upload | Download saja | Tidak bisa |
| Tambah progres KPI | Semua klien | Ya | Tidak | Tidak |
| Control Tower | Lihat + edit semua, Mode Presentasi | Lihat semua klien; edit klien miliknya | Lihat semua klien; tidak edit klien backup | Lihat semua klien (read-only) |
| Checklist Jumat, red flag, KPI PMO di Control Tower | Semua | Klien main/backup | Klien main/backup | Disembunyikan (data tidak terbaca) |
| Verifikasi progres | Ya | Tidak | Tidak | Tidak |
| Mode Presentasi | Ya | Tidak | Tidak | Tidak |
| Setting Target KPI, Assignment Klien, Audit Log, Manajemen User | Ya | Tidak | Tidak | Tidak |

Catatan:
- Yang terbaca semua user aktif hanya: `clients`, `control_tower_items`, `client_project_kpis`.
  Tabel lain hanya untuk BM dan PMO main/secondary klien tsb.
- Tabel `users` dan `client_assignments` hanya bisa ditulis BM/Admin; PMO hanya melihat
  dirinya sendiri dan assignment miliknya.
- Halaman khusus BM memakai `<AppShell managerOnly>`: PMO melihat "Akses ditolak".
  Item navigasi dengan `managerOnly: true` tidak tampil untuk PMO.
- PMO backup tidak dihitung dalam status "PMO sudah update" di Control Tower.


## 12. Tampilan Responsif

| Lebar layar | Perangkat | Perilaku |
|---|---|---|
| > 1024px | Laptop, iPad lanskap | Sidebar tetap di kiri; tabel penuh |
| ≤ 1024px | iPad potret, tablet | Top bar + tombol menu; sidebar jadi panel geser (tutup dengan ✕, ketuk area gelap, atau Esc). Tabel lebar bisa digeser dengan kolom pertama menempel. Kanban digeser per kolom |
| ≤ 640px | HP | Menu bawah ala aplikasi (lihat di bawah) menggantikan tombol menu. Tabel tampil sebagai kartu per baris (label kolom otomatis dari judul tabel). Toolbar & filter bertumpuk selebar layar. Form satu kolom |

- Layar sentuh: tombol & input minimal 44px; input 16px agar iPhone tidak zoom otomatis.
- Mode Presentasi: iPad lanskap memuat 9 KPI dalam satu layar; tablet potret & HP satu kolom dengan tombol navigasi tetap terlihat di bawah.
- Area aman iPhone (notch/home bar) dihormati lewat `viewport-fit=cover` + `env(safe-area-inset-*)`.
- **Menu bawah (HP):** Dashboard · Tower (Control Tower) · Invoice · Fulfillment · Lainnya. "Lainnya" membuka lembar dari bawah berisi Survey/PKS & Dokumen, MBR, First Closing, tanggal siklus (Update Jumat / Meeting Senin), nama & peran, serta tombol Keluar. Tutup dengan ketuk area gelap, Esc, atau memilih halaman. Menu bawah disembunyikan saat mengetik (keyboard terbuka) dan tertutup oleh Mode Presentasi. Urutan menu diatur di `BOTTOM_NAV` pada `components/AppShell.tsx`.
- Label kartu tabel diisi oleh `AppShell` (atribut `data-label` pada `<td>`), jadi tabel baru otomatis ikut asalkan dibungkus `<div className="table-wrap">`.

## 13. Brand Irva Stream

| Warna | Hex | Dipakai untuk |
|---|---|---|
| Deep Navy | `#0B1B3D` | Sidebar, top bar, layar login, Mode Presentasi, teks utama |
| Emerald Green | `#10B981` | Isi tombol utama (teks navy, kontras 6.7:1) |
| Emerald gelap | `#047857` | Link, fokus, menu aktif, teks aksen di atas putih (kontras 5.5:1) |
| Mint Aqua | `#00C897` | Penanda menu aktif di sidebar (di atas navy) |
| Slate Gray | `#64748B` | Teks sekunder |
| Base White / Light Background | `#FFFFFF` / `#F8FAFC` | Kartu / latar area kerja |

- Token warna ada di `:root` pada `app/globals.css` (`--brand-*`, `--primary*`). Warna status (On Track/At Risk/Off Track) tetap terpisah dari warna brand dan selalu disertai label.
- Emerald terang tidak dipakai sebagai warna teks di atas putih karena kontrasnya hanya 2.5:1.
- Aset: `public/brand/irva-logo.png` (logo lengkap, di halaman login), `public/brand/irva-mark.png` (ikon, di sidebar & top bar dalam kotak putih), `app/icon.png` (favicon), `app/apple-icon.png` (ikon layar utama iPhone).
