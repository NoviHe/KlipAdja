# KlipAdja — Rancangan Pricing, Lisensi & Arsitektur Bisnis (Future Plan)

> **Status Dokumen:** Blueprint masa depan (*Pre-Commercial / Draft*).  
> **Prinsip:** Jangan diimplementasikan sebelum core app KlipAdja (ingest, Whisper GPU, smart facecam/speaker tracking, viral highlight, subtitle & render NVENC/x264) stabil dan teruji di berbagai mesin pengguna.

---

## 1. Model Bisnis & Filosofi Monetisasi

KlipAdja cocok memakai model **Hybrid Desktop SaaS + Lifetime License + AI Credits/BYOK**:

1. **Nilai jual utama (Core Edge):** pemrosesan video (FFmpeg, Whisper CUDA/Vulkan, face tracking ONNX, render NVENC) berjalan **100% lokal di PC user** → biaya server video/GPU di sisi kita **Rp 0**.
2. **Akuisisi rendah hambatan:** user bisa coba gratis (*Free Trial*) dengan kuota terbatas per perangkat agar merasakan hasil klip sebelum bayar.
3. **Dua opsi monetisasi utama:**
   - **Pro Bulanan (Subscription):** masuk akal bagi kreator musiman / yang mau coba murah.
   - **Pro Lifetime (Sekali Bayar / License Key):** sangat laku di pasar Indonesia, mempercepat cashflow awal, tetap bisa menghasilkan *recurring revenue* lewat top-up **AI Credits** untuk user yang tidak mau ribet mengurus API key sendiri.
4. **Fair-Use Principle:** jika masa aktif bulanan atau kuota trial habis, **proyek dan draft lokal user tidak disandera** — user tetap boleh edit dan render klip yang sudah dibuat; yang dikunci hanya fitur *AI Generate / Export Pro* baru sampai diperpanjang atau redeem lisensi.

---

## 2. Struktur Tier & Draft Harga (IDR)

> Angka harga di bawah adalah draft awal untuk validasi pasar dan bisa diubah sebelum rilis komersial.

| Fitur / Batas | Free Trial | Starter / Plus (Opsional) | Pro Bulanan | Pro Lifetime (`desktop_pro`) |
|---|---|---|---|---|
| **Target User** | Uji coba app | Kreator pemula | Kreator rutin | Power user / agency |
| **Draft Harga (IDR)** | Rp 0 | Rp 49.000 / bln | Rp 79.000 / bln | Rp 299.000 – 499.000 (1x bayar) |
| **Batas Perangkat** | 1x trial per hardware | 1 perangkat aktif | 1 perangkat aktif | 1 perangkat aktif (bisa pindah device via login) |
| **Transkripsi Whisper GPU Lokal** | Terbatas / trial | Unlimited lokal | Unlimited lokal | Unlimited lokal |
| **Maks. Klip per Find Highlights** | 5 klip | 10 klip | Unlimited | Unlimited |
| **Preset Subtitle & Hook Banner** | Basic saja | Semua preset | Semua preset + custom | Semua preset + custom |
| **Auto Facecam & Active Speaker Track** | Terbatas / watermark | Penuh | Penuh | Penuh |
| **BYOK (OpenAI / Gemini / DeepSeek / Ollama)** | Tidak | Tidak | **Ya (Unlimited)** | **Ya (Unlimited)** |
| **Managed AI Credits (Tanpa API Key)** | Bonus trial (mis. 2–3 video) | Termasuk kuota bulanan | Bonus awal + bisa top-up | Bonus awal + bisa top-up |
| **Watermark** | Opsional badge kecil di trial | Tanpa watermark paksa | Bebas custom / off | Bebas custom / off |

**Paket Top-Up AI Credits (untuk user yang tidak pakai BYOK):**
- **Starter Pack:** 20 AI Credits (~20 video analisis highlight) — Rp 25.000
- **Creator Pack:** 60 AI Credits — Rp 59.000
- **Agency Pack:** 150 AI Credits — Rp 119.000

---

## 3. Alur Bisnis End-to-End

```mermaid
flowchart TD
    A["User Download Installer KlipAdja"] --> B["Daftar / Login Akun Web"]
    B --> C{"Cek Status Plan & Device Trial"}
    C -- "Trial Valid (Device Belum Pernah Klaim)" --> D["Masuk App Mode Free Trial"]
    C -- "Plan Aktif (Pro Bulanan / Lifetime)" --> E["Masuk App Mode Full Pro"]
    C -- "Trial Habis / Expired" --> F["Gate: Perpanjang / Beli Lifetime / Redeem Key"]

    F --> G["Checkout Web (Mayar / Midtrans / Xendit)"]
    G --> H["Webhook Payment Sukses -> Update Plan / Terbitkan KLIP-XXXX Key"]
    H --> E
    F -- "Punya Voucher / Reseller Key" --> I["POST /licenses/redeem -> Bind ke Akun"]
    I --> E

    E --> J{"Pilih Mode Find Highlights"}
    J -- "BYOK Aktif" --> K["Opsi A: Grace Lokal / Opsi B: prepare -> LLM Lokal -> complete"]
    J -- "Managed AI" --> L["Cek & Potong Saldo AI Credits di Server"]
    J -- "Offline Heuristic" --> M["Jalan Penuh Lokal Tanpa Kuota"]
```

---

## 4. Arsitektur Teknis Lisensi & Anti-Abuse

### 4.1 Auth, Session & 1 Akun = 1 Perangkat Aktif
- Auth memakai **JWT Access Token** (umur pendek, mis. 15–30 menit) + **Refresh Token** (disimpan aman di OS credential store / token storage).
- Setiap `login` dan `refresh` mengirim `device_id` unik.
- Backend hanya menyimpan **1 active session / `device_id`** per user (atau `max_devices` sesuai tier):
  - Jika user login di PC B, sesi PC A otomatis dicabut.
  - Saat PC A melakukan refresh/API call berikutnya, server mengembalikan `401/403` dengan `code: "session_superseded"`, lalu app desktop otomatis logout dan menampilkan pesan: *"Akun sedang aktif di perangkat lain"*.
- Mencegah akun patungan (*account sharing*) tanpa menyusahkan user yang ganti laptop (cukup login ulang di laptop baru).

### 4.2 Hardware Attestation (`device_proof`)
Setiap request sensitif (`/auth/*`, `/licenses/redeem`, `/me/trial/status`, `/highlights*`) disertai header tanda tangan dari backend Rust (`klipadja-server` / Tauri), bukan dari JS frontend:
- **Sumber Hardware ID (Windows):** baca `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid`, tolak nilai dummy/VM generik (`00000000-...`, `FFFFFFFF-...`, `03000200-0400-0500-0006-000700080009`), lalu hash dengan salt aplikasi (`sha256("klipadja-device-v1:" + machine_guid)`).
- **Request Signing:** Rust menandatangani `(HTTP_METHOD, PATH, TIMESTAMP, USER_ID, DEVICE_HASH)` dengan kunci/skema terrotasi (`kid`), mengirim header:
  - `X-Klipadja-Client: desktop/<semver>`
  - `X-Klipadja-Device`
  - `X-Klipadja-Device-Ts`
  - `X-Klipadja-Device-Sig`
  - `X-Klipadja-Device-Kid`
- Tujuan: mencegah script curl/bot memalsukan request trial atau spam endpoint tanpa lewat binary resmi.

### 4.3 Anti-Tuyul Free Trial
Endpoint `GET /v1/me/trial/status` mengecek 3 lapis sebelum memberi kuota trial gratis:
1. **1 Device = 1 Trial:** `device_trials` mencatat hash `MachineGuid` yang sudah pernah klaim trial. Jika user membuat email baru di PC yang sama, server mengembalikan `trial_device_claimed`.
2. **IP Rate-Limit:** batas akun baru/trial per subnet IP per hari (`trial_device_ip_limit`).
3. **Client Version Verification:** jika versi app terlalu tua atau attestation tidak valid, kembalikan `trial_device_unverified` atau HTTP `426 Upgrade Required` (`client_outdated`).

### 4.4 Offline Grace Period (Keunggulan Dibanding Online-Only)
Berbeda dengan sistem yang langsung mengunci app saat koneksi putus, KlipAdja disarankan memakai **Signed Offline License Token (Ed25519)**:
- Saat login/refresh sukses, server mengirim `entitlement_blob` bertanda tangan **Ed25519** berisi `{user_id, plan, pro_expires_at, device_hash, issued_at, offline_valid_until}`.
- Public key Ed25519 tertanam di binary Rust `klipadja-server`.
- Jika internet mati sementara, user Pro/Lifetime tetap bisa memakai semua fitur lokal + Ollama lokal selama masa *grace period* (mis. **7 hari** untuk Lifetime, atau sampai `min(now + 3 hari, pro_expires_at)` untuk Bulanan).
- Begitu online kembali, app sinkronisasi ulang di background (`refresh`).

### 4.5 Strategi BYOK: Opsi Lokal vs 3-Step Server Relay
Ada dua pilihan arsitektur untuk fitur **BYOK Find Highlights**:

1. **Opsi A — Full Lokal (Disarankan untuk v1.0 Awal):**
   - Cukup verifikasi entitlement Pro/Lifetime (online atau dalam masa grace period Ed25519), lalu `klipadja-server` memanggil endpoint BYOK user langsung.
   - **Plus:** nol latency ekstra, tetap jalan dengan Ollama offline, server lisensi sangat ringan.
   - **Minus:** prompt viral tersimpan di binary client.

2. **Opsi B — 3-Step Server Relay (`prepare → LLM lokal → complete`):**
   - Step 1: Client kirim transkrip ke `POST /v1/highlights/byok/prepare` → server cek lisensi aktif dan kirim prompt + schema terbaru.
   - Step 2: Client tembak API key/endpoint LLM milik user langsung dari PC user (biaya token Rp 0 untuk server kita).
   - Step 3: Client kirim raw output LLM ke `POST /v1/highlights/byok/complete` → server parse, validasi, dan kembalikan JSON klip.
   - **Plus:** prompt viral tetap rahasia di server dan bisa di-update A/B test kapan saja tanpa update binary; wajib login & lisensi aktif setiap generate.
   - **Minus:** BYOK butuh koneksi ke server kita di awal & akhir analisis (tidak jalan murni air-gapped).

---

## 5. Draft Skema Database Backend

Target database: PostgreSQL (production backend web + license server).

```sql
-- 1. Akun pengguna
CREATE TABLE users (
    id              UUID PRIMARY KEY,
    email           TEXT UNIQUE NOT NULL,
    password_hash   TEXT NOT NULL,
    display_name    TEXT NOT NULL,
    email_verified_at TIMESTAMPTZ,
    plan            TEXT NOT NULL DEFAULT 'free', -- free | plus | pro | lifetime
    pro_expires_at  TIMESTAMPTZ,                  -- NULL untuk free/lifetime
    credits_balance INTEGER NOT NULL DEFAULT 0,
    disabled_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Sesi aktif (enforce 1 perangkat aktif per user)
CREATE TABLE user_sessions (
    id              UUID PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id       TEXT NOT NULL,
    device_hash     TEXT NOT NULL,
    refresh_token_hash TEXT NOT NULL,
    client_version  TEXT NOT NULL,
    revoked_reason  TEXT,                         -- session_superseded | logout | admin
    revoked_at      TIMESTAMPTZ,
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. License key (penjualan web, bundle, reseller, manual transfer)
CREATE TABLE licenses (
    id              UUID PRIMARY KEY,
    code_hash       TEXT UNIQUE NOT NULL,         -- hash dari KLIP-XXXX-XXXX-XXXX
    code_prefix     TEXT NOT NULL,                -- mis. KLIP-8F2A (untuk tampilan admin)
    plan            TEXT NOT NULL,                -- pro | lifetime
    duration_days   INTEGER,                      -- 30 untuk bulanan, NULL untuk lifetime
    bonus_credits   INTEGER NOT NULL DEFAULT 0,
    redeemed_by     UUID REFERENCES users(id),
    redeemed_at     TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Anti-tuyul free trial per hardware
CREATE TABLE device_trials (
    device_hash     TEXT PRIMARY KEY,
    first_user_id   UUID NOT NULL REFERENCES users(id),
    first_ip_hash   TEXT NOT NULL,
    trial_credits_granted INTEGER NOT NULL DEFAULT 3,
    blocked_reason  TEXT,                         -- trial_device_blocked | NULL
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Ledger transaksi AI Credits (audit-friendly)
CREATE TABLE credit_ledger (
    id              UUID PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta           INTEGER NOT NULL,             -- +topup / -pemakaian
    reason          TEXT NOT NULL,                -- trial_grant | topup | highlight_job | refund
    idempotency_key TEXT UNIQUE,
    ref_id          TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Riwayat pembayaran (Mayar / Midtrans / Xendit / LemonSqueezy)
CREATE TABLE payments (
    id              UUID PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id),
    provider        TEXT NOT NULL,                -- mayar | midtrans | xendit | stripe
    external_id     TEXT UNIQUE NOT NULL,
    product_type    TEXT NOT NULL,                -- plan_monthly | plan_lifetime | credits_pack
    amount_idr      INTEGER NOT NULL,
    status          TEXT NOT NULL,                -- pending | paid | failed | refunded
    issued_license_id UUID REFERENCES licenses(id),
    paid_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 6. Kontrak REST API Minimum (`/v1`)

| Method & Endpoint | Fungsi | Catatan Penting |
|---|---|---|
| `POST /v1/auth/login` | Login email + password + `device_id` | Revoke sesi device lama (`session_superseded`), kembalikan JWT + `refresh_token` + `entitlement_blob` Ed25519. |
| `POST /v1/auth/refresh` | Perbarui JWT & cek status plan terbaru | Wajib cek `revoked_at` & `disabled_at`; dipakai tombol *"Sudah bayar? Cek akses"*. |
| `POST /v1/auth/logout` | Cabut refresh token saat ini | Bersihkan sesi di DB & client. |
| `GET /v1/auth/me` | Ambil profil, `plan`, `pro_expires_at`, `credits_balance` | Sinkronisasi status akun di header UI. |
| `POST /v1/licenses/redeem` | Aktivasi key `KLIP-XXXX-XXXX-XXXX` | Transaksi atomik: tandai key terpakai, upgrade `users.plan`, tambah `bonus_credits`, kirim user object terbaru. |
| `GET /v1/me/trial/status` | Cek kelayakan trial di device ini | Validasi `device_proof` + IP rate-limit; kembalikan status atau alasan blokir. |
| `GET /v1/me/quota` | Ambil saldo `credits_balance` & status `enforcing` | Ditampilkan sebelum user menjalankan Managed AI Highlight. |
| `POST /v1/highlights/byok/prepare` | *(Opsional jika pakai Opsi B)* Ambil prompt server | Cek entitlement Pro/Lifetime aktif sebelum memberi prompt. |
| `POST /v1/highlights/byok/complete` | *(Opsional jika pakai Opsi B)* Parse output LLM | Pakai `Idempotency-Key` agar retry tidak dobel. |
| `POST /v1/webhooks/payment` | Terima callback payment gateway | Verifikasi HMAC signature gateway, update `payments`, aktifkan plan atau terbitkan `licenses` key otomatis. |
| `GET /v1/client/requirements` | Versi minimum app & status maintenance | Bisa memicu HTTP `426` (`client_outdated`) jika versi lama punya bug/celah. |

---

## 7. Roadmap Implementasi Bertahap

1. **Phase 0 — Matangkan Core App (Kondisi Sekarang):**
   - Fokus stabilitas ingest YouTube/lokal, Whisper GPU, facecam/active-speaker tracking, viral highlight BYOK/heuristic, subtitle ASS, dan render NVENC.
   - Rilis versi beta gratis dulu ke early users untuk kumpulkan feedback crash, bug codec, dan kualitas klip.
2. **Phase 1 — Soft Launch Licensing (MVP Commercial):**
   - Bangun web landing + checkout (Mayar/Midtrans/Xendit) + backend auth sederhana (`users`, `user_sessions`, `licenses`, `payments`).
   - Tambahkan gate lisensi di KlipAdja dengan **Ed25519 Offline Grace Period (7 hari)** dan **BYOK Opsi A** agar cepat rilis dan minim titik gagal server.
3. **Phase 2 — Anti-Abuse & Free Trial Terukur:**
   - Aktifkan `MachineGuid` hardware attestation (`device_proof`), tabel `device_trials`, pembatasan 1 device aktif, dan force-update check (`426`).
4. **Phase 3 — Managed AI Credits & Reseller System:**
   - Tambahkan `credit_ledger` + top-up AI Credits bagi user non-BYOK (opsional jika margin API LLM masuk), generator batch key untuk reseller, dan pertimbangkan migrasi ke BYOK Opsi B jika ingin proteksi prompt server-side.
