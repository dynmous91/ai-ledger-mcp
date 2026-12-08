# ai-ledger-mcp

Akuntasi mencatat transfer yang sudah terjadi di Cloudflare D1 dan menyimpan satu bukti per transfer di bucket R2 privat. Semua catatan dan bukti diakses melalui identitas pengguna Clerk yang mengizinkan koneksi.

## Cara Claude masuk

1. Claude mengakses endpoint `/mcp`. Respons `401` berisi `WWW-Authenticate` yang menunjuk ke metadata OAuth server.
2. Claude menemukan Clerk dari metadata tersebut, lalu membuka halaman sign-in dan persetujuan di browser. Claude menggunakan identitas OAuth publiknya (CIMD) dan menukar authorization code dengan access token melalui PKCE.
3. Claude mengirim access token sebagai `Authorization: Bearer …`. Worker memvalidasi token OAuth Clerk, audience yang sama dengan URL `/mcp`, dan izin `transfers:manage`. ID pengguna dari token menentukan transfer yang dapat diakses.

Clerk menyimpan kredensial pengguna di alur sign-in. Claude memegang token yang didelegasikan, sementara kunci rahasia Clerk berada di Worker. [Panduan autentikasi Clerk untuk MCP](https://clerk.com/docs/expressjs/guides/ai/mcp/build-mcp-server)

## Siapkan Cloudflare

Gunakan Node.js 22 terbaru atau Node.js 24+. Dari direktori proyek, jalankan:

```sh
npm ci
npx wrangler login
npx wrangler d1 create akuntasi
npx wrangler r2 bucket create akuntasi-transfer-proofs
```

Salin UUID D1 hasil pembuatan ke `d1_databases[0].database_id` di `wrangler.jsonc` dan pertahankan nama binding `DB` serta `TRANSFER_PROOFS`. Jika Wrangler menawarkan untuk menambahkan binding secara otomatis, pilih untuk memperbarui binding yang sudah ada secara manual. Biarkan akses publik R2 tetap nonaktif. Jika R2 meminta aktivasi akun, selesaikan aktivasi R2 di Cloudflare Dashboard sebelum membuat bucket. [Dokumentasi D1](https://developers.cloudflare.com/d1/wrangler-commands/) · [Dokumentasi R2](https://developers.cloudflare.com/r2/buckets/create-buckets/)

Untuk `MCP_RESOURCE_URL`, gunakan URL penuh yang akan dibuka Claude, misalnya `https://akuntasi.<subdomain>.workers.dev/mcp`. Gunakan URL yang sama di Clerk, Worker, dan Claude, tanpa trailing slash. Subdomain akun dapat dilihat di **Workers & Pages**. [Hosting TanStack Start di Cloudflare](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/)

## Siapkan Clerk

Gunakan satu instance Clerk untuk satu lingkungan. Ambil publishable key dan secret key dari instance yang sama.

1. Di **Agents → MCP servers**, tambahkan URL lengkap `/mcp`. Di **OAuth applications → Settings**, pastikan **Include Audience** dan **Publish CIMD support** aktif serta Clerk Account Portal tersedia untuk sign-in dan consent.
2. Di **OAuth applications → Scopes**, buat scope `transfers:manage` dengan deskripsi yang jelas, misalnya “Read and record bank transfers and manage proof of transfer.” Tambahkan scope ini ke **Allowed scopes for dynamic clients** dan **Default scopes for dynamic clients**. Pengaturan default dipakai saat Claude tidak mengirim parameter `scope`.
3. Di **OAuth applications → Applications**, pre-register CIMD client Claude dari `https://claude.ai/oauth/mcp-oauth-client-metadata`, beri akses ke scope `transfers:manage`, dan pastikan statusnya **Explicitly allowed**. Gunakan **Pre-registered clients only** jika instance ini khusus untuk Akuntasi dan hanya klien terdaftar yang boleh masuk. Untuk Claude Code versi terbaru, daftarkan juga `https://claude.ai/oauth/claude-code-client-metadata` dengan scope yang sama.

[Pendaftaran MCP di Clerk](https://clerk.com/docs/expressjs/guides/ai/mcp/build-mcp-server) · [Pengaturan CIMD](https://clerk.com/docs/guides/configure/auth-strategies/oauth/client-id-metadata-documents) · [Pengaturan scope](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth)

Simpan URL publik dan kedua key di file lokal `.dev.vars.production` yang diabaikan Git. Gunakan [.dev.vars.example](.dev.vars.example) sebagai contoh format, lalu jalankan:

```sh
npm run db:migrate:remote
npm run deploy -- --secrets-file .dev.vars.production
```

Jika Clerk meminta verifikasi ulang URL, pilih **Re-test connection** setelah deployment selesai. URL metadata yang dipakai adalah `/.well-known/oauth-protected-resource/mcp` pada domain Worker. [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Hubungkan Claude

Di **Claude.ai** atau **Claude Desktop**, buka **Customize → Connectors → Add custom connector**. Masukkan URL publik `https://…/mcp`, pilih **OAuth** dan **Use Claude’s published identity** (CIMD), lalu masuk melalui Clerk dan setujui akses. Aktifkan connector dalam chat, lalu minta Claude menjalankan `whoami`. Untuk Team atau Enterprise, owner menambahkan connector melalui **Organization settings → Connectors** dan setiap anggota masuk dengan akun Clerk mereka sendiri. [Panduan Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

Jika memakai OAuth client yang didaftarkan manual, gunakan callback `https://claude.ai/api/mcp/auth_callback` di Clerk, beri client izin `transfers:manage`, lalu pilih **Your own OAuth client** di Claude dan isi Client ID serta Client Secret jika client tersebut menerbitkan secret. [Konfigurasi OAuth client di Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

Dari **Claude Code** gunakan:

```sh
claude mcp add --transport http akuntasi https://your-worker.workers.dev/mcp
```

Jalankan Claude Code, buka `/mcp`, pilih **akuntasi**, lalu pilih **Authenticate**. [Panduan Claude Code dari Clerk](https://clerk.com/docs/expressjs/guides/ai/mcp/connect-mcp-client)

## Gunakan Akuntasi

- `whoami` menampilkan ID pengguna Clerk yang mengizinkan koneksi.
- `record_transfer` mencatat transfer dalam rupiah. Gunakan `request_id` yang sama saat mengulang percobaan untuk transfer yang sama.
- `list_transfers` dan `get_transfer` menampilkan catatan milik pengguna tersebut. `get_transfer` juga menampilkan status bukti.
- `create_proof_upload_link` memberikan tautan unggah 10 menit. Buka tautan di browser dan pilih PNG, JPEG, atau PDF hingga 5 MiB. Unggahan pertama yang berhasil mengunci bukti untuk transfer tersebut.
- `get_transfer_proof` mengembalikan gambar atau PDF melalui MCP. Tampilan PDF bergantung pada dukungan client terhadap embedded resource MCP.

## Pengembangan lokal

Salin `.dev.vars.example` ke `.dev.vars` dan isi key dari instance development Clerk. Tambahkan `http://localhost:3000/mcp` sebagai URL MCP di instance tersebut, lalu jalankan:

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Gunakan URL localhost itu saat mendaftarkan server di Claude Code. Claude.ai dan connector jarak jauh Claude Desktop memerlukan URL HTTPS yang dapat dijangkau dari server Claude. [Panduan client MCP Clerk](https://clerk.com/docs/expressjs/guides/ai/mcp/connect-mcp-client)

`npm run check` menghasilkan tipe binding Worker dan menjalankan TypeScript. `npm run build` menghasilkan build Worker dan client.
