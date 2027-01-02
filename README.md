# Lismatrix

An Indonesian retail app for a family shop. Track shelf and warehouse stock, sell by unit or pack, reconcile cash and compare sales forecasts before planning a supplier order. Built with React, FastAPI, PostgreSQL and scikit-learn. The app runs locally with practice data.

Sign in as Pemilik after [account setup](#local-accounts). The [local dashboard](http://127.0.0.1:5173/) reads the training database. The [practice dashboard](http://127.0.0.1:5173/#simulasi) uses separate synthetic scenarios and a December 31 stock snapshot.

## H36 · Registrasi produk dengan kamera Android

Masuk sebagai **Pemilik → Katalog → Daftar lewat scan**. Uji dahulu di mode latihan. Untuk kamera HP, sambungkan satu Android melalui kabel data ke laptop tepercaya dengan ADB dan izinkan USB debugging. Dari folder proyek di PowerShell jalankan dua perintah ini.

```powershell
.\tools\start-store.ps1 -Practice -NoBrowser
.\tools\android-usb.ps1 -Practice
```

Buka [Katalog latihan di Chrome Android](http://localhost:5122/#katalog), izinkan kamera, lalu ikuti langkah berikut.

1. Aktifkan pencarian online jika diinginkan. Pindai **barcode satuan dasar**. Aplikasi memeriksa katalog lokal lebih dahulu. Jika barcode baru, cocokkan nama, merek, kategori dan foto dengan kemasan. Produk nonpangan dan barcode lokal mungkin perlu diisi manual.
2. Isi harga jual per satuan. Bila ada, buka **Kemasan renteng dan dus**. Pindai barcode masing-masing dan masukkan jumlah satuan dasar per kemasan. Bila barcode kemasan sama dengan satuan, kosongkan barcode tambahan dan gunakan hitungan manual.
3. Pemindaian pertama menambah satu kemasan di rak pada formulir. Pilih tujuan rak atau gudang, lalu **Hitung lagi**. Setiap pemindaian berhenti sampai **Pindai berikutnya** ditekan. Jangan menghitung isi dus dua kali. Koreksi angka dengan mengetik. Contoh 3 saset, 1 renteng isi 10 dan 1 dus isi 120 berjumlah 133 saset.
4. Isi satu tanggal kedaluwarsa bila perlu. Pilih satuan harga pada nota. Ketik harga atau gunakan **Baca harga dari nota**, cocokkan baris dan pilih nominal yang benar. Modal stok awal dibulatkan ke rupiah per satuan. Tinjau jumlah dan total modal sebelum **Simpan stok awal**.
5. Untuk barang yang sudah tercatat gunakan **Barang masuk** untuk pembelian baru, atau **Rak dan gudang** untuk koreksi. Barcode tambahan bisa diatur di **Ubah harga**. Pencarian barcode kemasan di kasir menambah isi satu kemasan ketika produk dipilih. Di Barang masuk, pilih barang hasil pencarian dan cek kemasan sebelum mengisi harga.
6. Selesai latihan, jalankan `.\tools\android-usb.ps1 -Practice -Disconnect` lalu matikan USB debugging. Port latihan hanya untuk data fiktif. Untuk mode utama gunakan kedua skrip tanpa `-Practice` dan port 5173 setelah memastikan data awal dan backup siap.

Registrasi hanya untuk stok awal positif satu kali per produk dengan satu biaya dan tanggal kedaluwarsa. Jika stok masih kosong, tambahkan barang biasa di Katalog. Stok awal tidak membuat pembelian atau mengubah saldo kas. Produk, saldo, lot dan mutasi disimpan dalam satu transaksi. Jika koneksi terputus saat menyimpan, cek katalog sebelum mengulangi.

Pencarian opsional mengirim barcode numerik baru melalui server ke [Open Food Facts](https://openfoodfacts.github.io/documentation/docs/Product-Opener/v2/products/get-product-by-code/). Sumber data [Open Food Facts](https://world.openfoodfacts.org/data) (ODbL), foto kontributor (CC BY-SA). Tautan foto tersimpan akan memuat gambar dari server mereka saat ditampilkan. OCR memakai [Tesseract.js](https://github.com/naptha/tesseract.js) dan model Indonesia lokal. Foto nota tidak diunggah. OCR hanya membantu memilih harga, tidak mencatat seluruh nota secara otomatis.

Untuk instalasi lama, cadangkan tiap database termasuk latihan. Terapkan Alembic `0017_scan` dan [grant_scan.sql](backend/grant_scan.sql) sebagai pemilik skema setelah grant sebelumnya. Jalankan `npm ci` di frontend dan mulai ulang API serta frontend. Downgrade menghapus barcode kemasan, merek, dan tautan foto.

## H35 · Lismatrix Intelligence

Masuk sebagai pemilik dan buka **Dashboard → Lismatrix Intelligence**. Gunakan tombol muat ulang setelah transaksi atau penerimaan barang. Ringkasan hanya membaca data. Saran tidak membuat pesanan, mengubah harga, atau memindahkan stok.

- **Segera isi stok** menampilkan hingga lima prioritas dengan cakupan di bawah tiga hari. Rencana tujuh hari memakai laju penjualan historis hingga hari ini, tanpa batas anggaran. Periksa kemasan dan harga terbaru sebelum memesan.
- **Tunda pembelian** mengurutkan hingga lima produk menurut modal tertahan pada stok layak jual tanpa penjualan bersih selama 30 hari. Jumlah dan nilai ringkasan mencakup seluruh produk yang lolos.
- **Uji penempatan rak** memilih hingga tiga pasangan Apriori dari 90 hari termasuk hari ini, minimal sepuluh struk bersama dan lift di atas satu. Periksa laba dan stok sebelum menguji promosi. Hubungan pembelian tidak menjamin efek diskon.
- **Perputaran stok** membagi HPP bersih 30 hari penuh sampai kemarin WIB dengan rata-rata nilai saldo fisik akhir hari pada biaya rata-rata saat ini. Ini estimasi, termasuk stok kedaluwarsa yang masih tercatat. Laba kotor memperhitungkan retur dan pembatalan pada tanggal pencatatan. Perbandingan membutuhkan 60 hari sejak mutasi pertama, dengan asumsi pencatatan berkelanjutan.

## H34 · Cetak otomatis dan salinan struk

Di [Kasir latihan](http://127.0.0.1:5122/#kasir), pilih **Aktifkan cetak otomatis** dan pilih IWARE ZJ-5809. Periksa indikator koneksi. Fitur ini mati secara bawaan dan hanya aktif di tab yang terhubung. Matikan dari Kasir, keluar dari akun atau muat ulang halaman untuk memutuskan koneksi.

Setelah pembayaran baru berhasil disimpan (HTTP 201), tunggu sampai teks selesai dikirim sebelum melanjutkan. Pemulihan pembayaran, respons duplikat, riwayat transaksi dan retur tidak memicu cetak otomatis. Jika koneksi putus atau profil toko gagal dimuat, periksa struk dan kertas sebelum mencetak manual. Aplikasi tidak dapat mendeteksi apakah kertas benar-benar keluar.

**Cetak ulang struk terakhir** memuat penjualan terakhir akun yang masuk, termasuk perubahan retur. Periksa nomor dan nominal, lalu pilih cara cetak. Salinan dari tombol ini bertanda SALINAN. Penjualan yang dibatalkan atau diretur penuh tidak dapat dicetak dari tombol ini. Pengambilan struk tidak mengubah stok, keranjang atau kas.

Nama toko dan pesan penutup rata tengah. Di **Status sistem → Uji printer thermal → Pratinjau dan ukuran kertas**, pilih jarak antarproduk dan ruang sobek 3, 5 atau 7 baris. Nilai awal untuk iWare adalah 32 karakter dan 5 baris akhir. Pengaturan tersimpan pada browser ini. Ketebalan cetak tidak diubah.

## H33 · Cetak Bluetooth iWare ZJ-5809

Buka [Status sistem latihan](http://127.0.0.1:5122/#status) di laptop. Nyalakan printer dan buka **Uji printer thermal**. Pilih **Pratinjau dan ukuran kertas**, mulai dengan 32 karakter untuk kertas 58 mm. Tekan **Cetak iWare** dan pilih **IWARE ZJ-5809** pada dialog browser. Pastikan kedua tanda | berada di satu baris, lalu periksa total Rp7.000 dan kembalian Rp3.000. Jika terpotong, ulangi dengan 28 atau 24 karakter. Uji ini tidak membuat transaksi kasir.

Cetak iWare menggunakan [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth) dengan layanan BLE 18F0 dan karakteristik tulis 2AF1 yang terdeteksi pada unit ini. Tombol mengirim teks ASCII dalam potongan maksimum 20 byte, dengan batas 32 karakter per baris untuk mode langsung. Huruf beraksen disederhanakan dan simbol yang tidak didukung bisa menjadi tanda tanya. Periksa hasil fisik setelah pengiriman, terutama jika koneksi terputus. Aplikasi tidak mengulang pengiriman otomatis.

Jika printer tidak muncul, periksa daya, izin Bluetooth dan sambungan ke aplikasi atau HP lain. Muat ulang halaman untuk memilih ulang. **Cetak** tetap membuka dialog cetak biasa. **Bagikan struk** dan **Salin** tetap tersedia untuk aplikasi printer Android.

## H32 · Menyiapkan toko di Windows

Pada laptop yang sudah dikonfigurasi, klik dua kali **Lismatrix-Latihan.cmd** untuk data contoh atau **Lismatrix-Toko.cmd** untuk database utama. Peluncur memakai PostgreSQL lokal di port 15432, Python backend dan Vite yang sudah terpasang. Layanan yang sudah aktif dipakai kembali. Menutup browser tidak menghentikan server. Gunakan hanya pada laptop lokal ini. Untuk memeriksa layanan tanpa membuka browser, gunakan `.\tools\start-store.ps1 -NoBrowser` dan tambahkan `-Practice` untuk latihan.

Buka **Status sistem**. Pemilik dapat melihat jumlah produk siap jual di rak, status buka atau tutup kas, jumlah akun dan status konfirmasi profil. Periksa stok fisik, uang, backup dan perangkat secara terpisah. Di **Identitas toko dan struk**, periksa nama awal Lisma Jaya SRC, isi alamat dan kontak jika perlu lalu simpan. Semua perangkat pada database tersebut memakai profil terkini untuk teks struk, termasuk cetak ulang. Struk latihan ditandai sebagai data fiktif.

Di **Uji printer thermal**, buka **Pratinjau dan ukuran kertas**. Mulai dari 32 karakter dan gunakan font lebar tetap di aplikasi printer Android. Bagikan atau salin teks uji. Periksa kedua tanda `|` pada satu baris, lalu coba 28 atau 24 karakter jika terpotong. Tersedia juga 42 dan 48 karakter. Lebar tersimpan per browser dan alamat aplikasi. Uji tidak membuat penjualan. Model printer, ukuran kertas dan kecocokan Bluetooth harus diperiksa langsung.

Di **Ganti kata sandi**, tiap peran hanya dapat memperbarui sandinya sendiri. Gunakan sandi saat ini dan sandi baru 12–128 karakter. Sesi peran tersebut di semua perangkat berakhir setelah perubahan. Selesaikan transaksi terlebih dahulu. Bila sandi terlupa gunakan prosedur pemulihan akun lokal.

For existing installations, back up each database. Apply Alembic revision `0016_store` and [grant_store.sql](backend/grant_store.sql) as migration owner to each database before serving it, including H22 if reactivated. Restart APIs. The application role needs column updates on staff salt and password hash for self-service rotation. Profile updates and password changes record the acting role. Keep runtime credentials private. Downgrading removes profile data.

## H31 operational readiness

See [the Indonesian audit and device checklist](docs/H31.md). Run `python readiness.py` from the backend for read-only checks. Use `python recovery.py drill practice` or `python recovery.py drill main` for an encrypted backup and temporary restore check. For Android trials use `.\tools\android-usb.ps1 -Practice` and port 5122.

## H30 practice scenarios and reserved forecast tests

Open [Pola belanja](http://127.0.0.1:5122/#keranjang) and [Evaluasi ML](http://127.0.0.1:5122/#ml) as the practice owner. See [the H30 experiment](simulation/H30.md) for the assumptions, results and limitations. The practice database is separate from the static simulation and main database.

From `backend`, use the existing local cluster and virtual environment described under H22. Stop the practice API before switching. Run `python practice.py create` once and enter the two practice passwords. This creates only a new `lismatrix_practice_h30` database and refuses an existing database. After verification, the ignored `.local/h30-active` marker selects H30 for the next practice API launch, practice backups and scheduled reports. Start `python practice.py serve` and sign in again. H30 snapshots go to `.local/evaluations/practice-h30`. To return to an existing H22 instance, stop the practice server, rename the marker to `h30-inactive` and restart. Restore its original filename to switch back. Neither database is dropped.

Run `python benchmark_practice.py` for the seeded H30 forecasts or add `--compare` if H22 also exists. The benchmark reads only seeded synthetic sales through the last completed day with generated receipts. It excludes manually entered transactions and subsequent adjustments. Live dashboard results can differ as the calendar advances or transactions are corrected.

## H29 market basket analysis

Open [Pola belanja in practice](http://127.0.0.1:5122/#keranjang) from Dashboard or Laba produk as owner. The read-only endpoint `GET /api/v1/baskets` takes `days` (7, 30, 90 or 180 including today in Jakarta), `minimum` (joint receipt count, default 5), `order` (count, lift or forward), `q` and `page`.

Two-item Apriori first removes products below the minimum receipt count, then counts unordered pairs of distinct products per receipt. Voids, full reversals and fully returned lines are removed retrospectively. Any remaining quantity counts once. All nonempty receipts, including single-product receipts, form the denominator. Search filters the pairs after counting and puts a matching product first. Otherwise the higher-confidence direction comes first.

Support is the joint count divided by all receipts. Confidence A to B is the joint count divided by the number containing A. Lift divides that confidence by B's receipt share. Sparse pairs can have high lift by chance. Check the sample size, margin and availability before testing shelf changes or promotions. No prices or inventory are changed.

## H28 product profitability

Open [Laba produk in practice](http://127.0.0.1:5122/#laba) from Dashboard or Keuangan as the owner. The read-only endpoint `GET /api/v1/profit` accepts `days` (1, 7, 30 or 90 including today in Jakarta), `threshold` (0–100, default 10), `group`, `q` and `page`. Filtering affects the list only.

- Gross profit uses historical line revenue and rounded COGS. Full reversals and partial returns reduce both on the correction date. Expenses and inventory losses stay in the operating report. Negative profit can reflect returns from earlier periods. Margin requires positive net revenue and the low-margin filter uses the unrounded ratio.
- ABC ranks positive gross profit descending with product code breaking ties. Cumulative contribution before the product determines its class, A below 80%, B from 80% to below 95%, C otherwise. Products with zero or negative profit remain unclassified.
- Idle capital uses current non-expired units multiplied by current average cost, rounded per SKU. Products need a first receipt or opening stock at least 30 calendar days old counting today, and no remaining sales after corrections in the last 30 days. The window is independent of the profit period. This measures capital tied up, not a realized loss.

## H27 budget allocation

Open [Rencana belanja in practice](http://127.0.0.1:5122/#restock) as owner. Set a budget and choose *Otomatis per produk* to use the selected forecast on eligible products for 7 or 30 days. The initial sales rate stays available for comparison. No purchases are created.

- The UI starts with *Bertahap per hari* (`strategy=daily`). For each day in the target horizon, fund cumulative demand across products in priority order, crediting usable effective stock and previously allocated packs. Fund any remaining minimum-stock shortfall last. Unaffordable packs are skipped. The algorithm uses whole packs from the previously selected supplier.
- *Penuhi satu per satu* (`strategy=priority`, API default) funds the full target of each product before moving on. Both use shortest starting coverage, more active sales days and product code as tie breakers. Neither guarantees an optimal allocation.
- `group=urgent` shows products with less than three days of projected coverage before purchases, capped at the target horizon. `group=exposed` applies the same threshold after suggested purchases. These estimates assume immediate delivery and exclude products without recent sales. Filters never redistribute funds.

## H26 sales forecast evaluation

Open [Evaluasi ML in practice mode](http://127.0.0.1:5122/#ml) as the owner. The [main dashboard](http://127.0.0.1:5173/#ml) reads its own database. The read-only endpoint `GET /api/v1/evaluation?horizon=7` also accepts 30. Switching models here leaves orders and inventory unchanged.

- Each product needs 180 completed Jakarta days since opening stock or first receipt and sales on seven distinct days in the first 90. Three consecutive validation windows compare predicted and actual net units. Returns and reversals revise the original sale retrospectively. These are reconstructed forecasts, with possible hindsight from corrections.
- MAE and RMSE use units per window. WAPE divides total absolute error by total actual units and is undefined at zero. Automatic selection uses these same windows and falls back to Moving Average for zero totals. Use future observations to assess generalization.
- A separate experiment predicts each of the last 28 days from the previous 56 using all days, matching weekdays or matching payday phases (25th through 5th vs remaining dates). Compare daily MAE within each product. These assumptions do not establish causality.
- Declines require 56 completed days, at least 10 units in the earlier 28 days and a drop of at least 20% in the latest 28. Check availability before interpreting demand.

From `backend`, run `.venv/Scripts/python.exe evaluate_daily.py` with both databases online. Reports stay in ignored `.local/evaluations/{main,practice}` folders. Repeating a run replaces that date and horizon. Keep the files private. The dashboard computes live results independently. From the repository root, run `.\tools\schedule-evaluation.ps1` once to register the daily Windows task at 07:05 local time. The user must be signed in and PostgreSQL running. Missed runs may start later, with three retries at 15-minute intervals. Disable with `Disable-ScheduledTask -TaskName Lismatrix-Daily-Evaluation`.

## H25 mobile checkout and partial returns

Back up both databases, upgrade each to Alembic revision `0015_partial`, apply [grant_partial.sql](backend/grant_partial.sql) as the table owner after all earlier grants, and restart the APIs. API workers reuse a bounded pool of connections for session checks and product searches. Permissions and stock are read again on every request.

* On small screens, add a product and use **Lihat keranjang** when the basket is below the screen. Choose a common amount or enter the actual cash received. The scanner reuses its image buffer and offers a light switch when the camera supports it.
* In **Status sistem / Uji printer thermal**, choose 58 or 80 mm in the preview. Check the printed edges using the Android printer app. The example never records a sale. Browser tests simulate a barcode camera and print handoff. A physical Bluetooth printer still needs a device test.
* For a paid receipt without credit, select **Keuangan / Penjualan**, open the receipt and select **Retur sebagian**. Return one product per submission at the recorded price. Money is returned manually, cash first up to the original net cash amount, then transfer. Inspect the original lots in the warehouse before restocking. Subsequent returns can only cover remaining units. Full voids and whole-receipt returns are blocked after a partial return. The owner-only reversals endpoint accepts kind `partial`, sale_id, product_id, quantity, reason and previous (number of partial returns already on that receipt). Reuse the same idempotency key for a retry.
* Open **Rencana belanja**, select 7 or 30 days and a forecast method, then calculate and filter by **Ada prediksi ML**. Expand a product to compare validation errors. History starts at the earlier of opening stock and first purchase. Recorded demand excludes returned units. The forecast requires 180 complete days with at least seven distinct selling days in the first 90. Products without sufficient history use the sales-rate rule. Synthetic evaluation is not evidence of accuracy at the shop.

## H24 full receipt corrections, account history and daily backups

Install the updated backend requirements. For an existing H23 shop, initialize the encryption key once, take a backup of each database, then upgrade both databases to `0014_reversals`. Apply [grant_reversals.sql](backend/grant_reversals.sql) after all earlier grants and restart both API processes.

### Correct a sale

As owner, open **Keuangan**, select the original sale date, choose the receipt, then expand **Retur atau batalkan struk**. Check the entire receipt, enter the reason and confirm once. A return puts all units in their original lots in the warehouse for inspection. Move sound items to the shelf or record damaged units through stock counts. A void restores the shelf when goods never left. Full corrections require complete lot allocations, no prior partial return and no credit repayments.

The original receipt stays in sales. The correction reduces revenue and historical cost of goods sold on the correction date in Jakarta. The cash component counts as a drawer outflow. Check any previous closing count again. Return the cash and transfer portions manually once. No bank transfer is initiated. Any unpaid credit is released. Restock demand excludes reversed sales. Receipt counts include original receipts.

Owner-only POST /api/v1/reversals accepts sale_id, kind (return or void), reason and an Idempotency-Key header. After a connection failure reopen the original receipt. If it already shows the correction, do not pay again. Otherwise retry in the same tab with **Kirim ulang**. A repeated key and payload returns the existing result. A second correction with another key is rejected.

**Keuangan / Aktivitas akun** shows successful sign-ins, explicit sign-outs, catalog changes, imports and committed operations by account from H24 onward. The two roles identify accounts. They cannot distinguish people sharing one login.

### Schedule the main database backup on Windows

With the backend environment active, run `python recovery.py init` once from backend. Keep the generated backend/.local/keys/backup.key outside Git and copy it separately to secure offline storage. Do not replace it. Loss of the key prevents recovery. Keep another copy of the encrypted archives off this computer. The local key and archives can both be accessed by someone with access to this Windows account.

Run `./tools/schedule-backup.ps1` once from the project root. Task Lismatrix-Daily-Backup runs at 22:15 local time with the current Windows account signed in. Missed runs start when available. PostgreSQL needs to be running. Check LastTaskResult and NextRunTime with `Get-ScheduledTaskInfo -TaskName Lismatrix-Daily-Backup`. Review disk usage regularly. No automatic deletion or remote upload is configured. Practice backups remain manual.

## H23 opening stock and local recovery

Back up each database first. Upgrade each through Alembic revision `0013_opening` and run [grant_opening.sql](backend/grant_opening.sql) as the table owner after the earlier grants. Restart both API processes and Vite servers. At migration the dedicated lismatrix_practice_h22 database is marked as practice. This marker survives subsequent backups. The application login can only read it. Authentication checks the marker against the server mode and Vite sends the matching mode header. Keep separate database URLs, sessions and ports. Pre-H23 backups lack the marker. Never promote an old practice restore to main.

### Enter existing inventory

1. Count before selling. Import or create products first. In **Katalog / Impor Excel** download the new template. Select **Stok awal** for the second import, even if both tabs are in one file.
2. Fill **Stok awal** from row 7 with one text code per SKU, shelf and warehouse counts in base units, positive whole rupiah cost per base unit and an optional Excel expiry date. Use zero for an empty location. Omit products with no stock. Separate expired goods. This version supports one opening batch per code. Do not combine different expiry dates.
3. Review all pages and verify the total against physical stock and cost records. A cost at or above retail is flagged for review. Saving records a lot, a positive opening movement and the initial average cost. Four units on the shelf plus six in storage at Rp2,500 give Rp25,000 of inventory. Selling three gives Rp7,500 of cost of goods sold.
4. The import rejects the entire file on invalid data, duplicate codes or existing inventory history. A repeat upload cannot add the same stock twice. Opening stock creates no cash event, expense, supplier debt or purchase. Future deliveries use **Barang masuk**. Opening costs cannot be edited by reimporting. Check before confirming.

### Operator backup and restore

From backend with the virtual environment active, configure local admin and migration URLs as described below. Install matching PostgreSQL client binaries on PATH or in backend/.local/pgsql/bin. Keep the application stopped during an actual recovery.

```powershell
python recovery.py backup main
python recovery.py backup practice
python recovery.py restore <trusted-dump-filename>
```

Replace the placeholder with the exact filename printed by backup. Dumps in backend/.local/backups omit session rows, but contain sensitive business records and account hashes. New .dump.enc archives use Fernet authenticated encryption. Earlier .dump files remain unencrypted and readable by the recovery tool. Restrict access and keep an encrypted offline copy separately. Only restore trusted local archives on the same cluster with the original roles available. Restore creates a fresh lismatrix_restore_* database and checks stock against movements and lots. It never replaces the active database. Check revision, store mode, totals, permissions and login before manually pointing the application and migration URLs at a verified replacement. Keep the original database until recovery is confirmed. Failed restores may leave an isolated database for investigation.

## H22 practice shop and Excel catalog import

The [practice shop](http://127.0.0.1:5122/) runs separately from the [main catalog](http://127.0.0.1:5173/#katalog). Look for **LATIHAN** before experimenting. The practice server uses a dedicated PostgreSQL database and a separate session cookie. Practice data persists after restart. Use fictional records only.

After normal local setup, use the same loopback PostgreSQL cluster for the admin, migration and application URLs. Put the database creator URL in backend/.local/admin.env as ADMIN_DATABASE_URL. Use the backend virtual environment with the current requirements. From backend run `python practice.py create` once and enter two practice passwords. The original H22 database used 30 sales per day. New installations create H30 with 5,000 synthetic products, six suppliers, purchase lots with varying prices, daily expenses and an average of 30 sales per day for the previous 365 complete Jakarta days. It checks product balances against lots and movements, and receipts against line totals. Today starts empty. Transactions are fictional, including brand examples.

Start `python practice.py serve` from backend and `npm run dev -- --mode practice` from frontend in separate terminals. Keep the API on 8022 and Vite on 5122. The original app still uses 8000 and 5173. No new migration is needed.

### Add new products from Excel

1. Sign in as owner. Open **Katalog / Impor Excel** and download a copy of the [blank template](frontend/public/Produk-Lismatrix.xlsx). Keep filled copies outside the repository and public folder.
2. Use **Produk** rows 7 to 5006. **Contoh** is ignored. Enter a unique text code, product name, base unit and positive whole rupiah retail price. Preserve leading zeros by entering codes and barcodes as text. Optional package and case sizes count base units. Set both wholesale fields together. Use literal values without formulas.
3. Select the .xlsx file (up to 4 MiB). Check the row count and sample of up to five products. Fix any indicated row and select the file again. Click **Simpan** only after checking the target shop. The owner-only POST /api/v1/catalog/import accepts raw XLSX bytes and defaults to preview. With save=true it validates again and inserts all rows in one transaction. A duplicate code or barcode blocks the whole batch. Existing items are never overwritten.
4. Initial stock and average cost are zero. Minimum stock is a reminder threshold. Use the separate **Stok awal** import for existing stock and **Barang masuk** for subsequent deliveries.

## H21 supplier comparison

As owner, open [Rencana belanja](http://127.0.0.1:5173/#restock) and expand a product to compare the last five receipts per supplier in base units. The percentage compares the two newest unit prices from the same supplier. A zero latest price excludes that supplier even if older prices exist.

The recommendation minimizes the cost of whole packages covering the full shortage, using one supplier per product. Ties favor the most recent receipt. Potential savings compare that full cost to covering the same shortage at the last recorded package and price across suppliers, only where both are valid. Budget limits reduce pack counts after supplier selection. The plan does not switch to smaller packs elsewhere or optimize across products. Historical estimates exclude freight and may be stale.

Open **Belanja per pemasok** to review funded lines across all pages. Copy the draft or open WhatsApp for short lists. Only the selected supplier name, shop name, product names, codes and quantities are shared when opening the link. Check the recipient and send manually. No order is recorded. No migration is needed.

## H20 sales forecasting

![Comparison of 30-day forecasts on synthetic sales from the high-volume scenario](docs/forecast-demo.png)

Open **Dashboard / Buka simulasi** to compare 7-day and 30-day errors with synthetic records. The example above uses the 100,000-receipt scenario. [Reproduce the experiment and review the full results](docs/forecasting.md).

To use recorded sales, sign in as owner and open [Rencana belanja](http://127.0.0.1:5173/#restock). Choose 7 or 30 days and a method, calculate the plan, then expand a product. The table shows projected units, validation MAE and WAPE. The initial method is still the H19 sales rate. The optional automatic selector did worse than the 28-day moving average on all four synthetic holdouts.

Refresh the backend dependencies using the setup below. H20 needs no new database migration. The API accepts an optional `method` of `rate`, `moving`, `linear`, `forest` or `auto`. Other horizons, insufficient history and zero estimates use the original planning rule. No purchase is created.

## H19 shopping plan

As owner open **Dashboard / Rencana belanja** or [the local plan](http://127.0.0.1:5173/#restock). Enter 1 to 90 days of target supply (default 7) and an optional whole-rupiah budget. Blank allows the full plan. Zero funds no purchases. Expand a product for the calculation. **Daftar belanja** filters to affordable suggestions. No order, inventory movement or cash event is created.

* Average daily sales use base units and up to 30 Jakarta calendar days including today, starting at the first receipt if newer. A product selling on at least seven distinct days is fast, one to six is slow. No sales plus usable stock and a full window since first receipt indicates dead stock. Other products without sales have insufficient data. Neither group gets an automatic order.
* The estimate includes shelf and warehouse stock, excludes expired units and limits each dated batch to the remaining demand through the day before expiry, earliest expiry first. It assumes timely shelf refills. Target quantity is the greater of minimum stock and rounded-up demand over the selected horizon.
* Round the shortage up to whole packages using the supplier comparison above. Missing or zero costs and quantities outside system limits require review. Allocate the budget first to the shortest projected cover, then more active sales days, then product code. In priority mode, allocate as many whole packs as fit before considering the next item. The search and category filters apply after allocation.
* This is a sales-rate estimate. It includes out-of-stock days and ignores incoming orders, lead times, seasonality and promotions. Verify prices, package sizes and supplier availability before buying. Short sales histories can be misleading.

Owner-only `GET /api/v1/restock` accepts `horizon`, `budget`, `page`, `q` and `group` (all, needed, buy, fast, slow, dead, unknown). Each page contains up to 20 items. Totals cover the entire plan. H19 needs no database migration.

## H18 owner dashboard

Choose a date and daily, weekly or monthly grouping. The selected calendar period is compared with the previous period in Jakarta time. Weeks start on Monday. The current period runs through today and the preceding period is complete. Tap any of the seven chart groups for exact amounts. Reload after entering transactions. The owner endpoint is `GET /api/v1/dashboard?period=day&anchor=2026-12-01` with optional anchor and period (day, week, month). No migration beyond H17 is needed.

Operating result deducts historical line costs, operating expenses and inventory losses from revenue. Products are ranked by receipt count, then revenue. The slow list includes currently stocked products with no sales in the period. Each list shows up to five products.

Debt, receivables, shelf and warehouse stock reflect the current snapshot regardless of the period. The minimum stock indicator excludes expired units. The expiry list includes expired stock and batches expiring within 30 days.

[Mobile retail roadmap](docs/lismatrix.md) · [Simulation generator](simulation/generate.py)

## Rebuild the practice data

From the repository root with Python 3.12, run

```powershell
python simulation/generate.py
python -m unittest discover -s simulation
```

This replaces the generated CSVs under ignored `simulation/output/` and the tracked `frontend/src/simulation.json`. Keep personal files elsewhere. The generator uses no database connection. Tests reconcile receipt lines, prices, totals, monthly costs and balances.

Both scenarios use 5,000 synthetic SKUs and a full 2026 calendar year from 07:00 to 22:00 WIB. Regular averages 30 receipts per day (10,950 total). Volume contains 100,000 separate receipts for planned performance testing. No database load test has been performed. Most labels are fictional. Familiar brand names are illustrative and sizes and prices are invented.

Assumptions include six packs for wholesale pricing, 80% cash probability, transfer otherwise, automatic replenishment in lots of 24 and up to eight packs on the shelf. Stock of five or less triggers a reminder. These are demonstration rules only. Credit, loose goods and withdrawals are deferred.

A learning project for small neighborhood shops in Indonesia. It explores how a cash sale changes inventory, daily profit estimates and the sales history used for forecasting.

**Local demo · H36** — The React app manages a searchable catalog, cash and deferred purchases, stock history, cash, transfer and credit checkout, operating expenses and daily reports with receipt links. Use fictional records on loopback only. Use separate owner and helper accounts. Keep this demo on loopback.

[Three-minute walkthrough and verification results](docs/demo.md) · [Synthetic forecasting experiment](ml/README.md)

## Run the backend locally

Use Python 3.12, [uv](https://docs.astral.sh/uv/) and a running PostgreSQL database. From the repository root in PowerShell, run the following commands.

```powershell
cd backend
uv venv --python 3.12 .venv
uv pip install -r requirements-dev.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `DATABASE_URL` in `backend/.env` to your local PostgreSQL connection URI. Replace the example password and port with your local values. Use a dedicated login such as `warung_app` with only `CONNECT` on the application database for this health check. Keep administrator credentials separate. The application does not need superuser access, schema creation privileges or tables to run `SELECT 1`.

Keep PostgreSQL on a supported, patched version and bind local services to loopback. Keep secrets out of Git and out of frontend code. Only placeholder values belong in `backend/.env.example`.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Open [the health endpoint](http://127.0.0.1:8000/api/v1/health) or [Swagger UI](http://127.0.0.1:8000/docs). Each health request runs `SELECT 1` against PostgreSQL.

| Result | Meaning |
|---|---|
| HTTP 200 | The API and database both responded. |
| HTTP 503 with `DATABASE_UNAVAILABLE` | The API responded but the database check failed. Check the connection URI and PostgreSQL service. |
| Connection refused | Check that Uvicorn is listening on port 8000. |

## Create the catalog and inventory tables

Open another terminal in `backend`. Set `MIGRATION_DATABASE_URL` in the shell or in the ignored file `.local/migration.env`. Use a PostgreSQL URI for the same database as the API, with a separate migration role granted `CONNECT` on the database and `USAGE, CREATE` on the public schema. Use that same role for future migrations.

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
```

Revision `0001_catalog` creates products, stock balances and suppliers. Revision `0002_purchases` adds request keys, purchases, purchase items and stock movements. Upgrading from the catalog preserves existing products and balances. The migrations insert no sample data.

Revision `0003_sales` adds sales and receipt lines, and extends stock movements to include outgoing quantities. It preserves existing purchase history. Downgrading this revision is blocked if sales exist to avoid losing their inventory history.

Revision `0004_expenses` adds operating expenses. Downgrading this revision is blocked when expense records exist.

After upgrading, run [grant_catalog.sql](backend/grant_catalog.sql), [grant_purchases.sql](backend/grant_purchases.sql), [grant_sales.sql](backend/grant_sales.sql) and [grant_finance.sql](backend/grant_finance.sql) in order as the table owner on the same database. Replace `warung_app` in the scripts if your application login has a different name. Repeat this step if you drop and recreate the tables.

For integration tests, set `TEST_POSTGRES_URL` in the test shell to a local PostgreSQL URI with permission to create databases. Run `.\.venv\Scripts\python.exe -m pytest -q`. Each integration test creates and removes its own randomly named database. Without this variable, pytest skips the database tests. Downgrading the catalog in a real database drops its tables and data.

## Local accounts

Upgrade to revision `0005_auth` and run [grant_auth.sql](backend/grant_auth.sql) as the migration owner after the four earlier grants. In `backend`, use the same migration configuration to create or rotate each account. The commands prompt privately for 12–128 characters and revoke existing sessions for that role.

```powershell
.\.venv\Scripts\python.exe -m app.accounts owner
.\.venv\Scripts\python.exe -m app.accounts helper
```

- **Pemilik** has access to all six screens.
- **Pendamping** can view selling prices and availability in Kasir, submit sales and check Status sistem. Financial reports, receiving, catalog administration, historical receipts and costs are restricted to the owner.
- Sessions use an HttpOnly SameSite Strict cookie lasting eight hours. Five consecutive failed passwords lock that role for five minutes. Use Keluar on shared devices and close the browser after resolving pending transactions.
- API clients must retain cookies and send `X-Lismatrix: 1` with writes, including POST to `/api/v1/auth/login` (JSON fields `role` and `password`) and `/api/v1/auth/logout`. GET `/api/v1/auth/session` returns the role. Health is public. The examples below assume an authenticated owner.
- This is a two-account local demo. Only the separate simulation uses bundled synthetic data. Browser storage can retain pending operations. Use separate browser profiles on shared machines. No individual employee audit trail or remote deployment is provided.

## Catalog API

### Android scanning and thermal receipts

Run Alembic through `0008_barcode` and apply [grant_barcode.sql](backend/grant_barcode.sql) as migration owner after prior grants. Run `npm ci` in frontend. Existing products start with a blank barcode. In Katalog use **Tambah barang** or **Ubah harga** to scan or enter one unique retail barcode per SKU. Clear the field to unlink a barcode. Internal product codes are unchanged.

For a local Android test, keep the laptop servers running on loopback. Use a trusted laptop and a USB data cable. Enable USB debugging on the phone, approve the laptop and use [Android platform tools](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server). Run the following command from the repository root in PowerShell.

```powershell
.\tools\android-usb.ps1
```

Open `http://localhost:5173` in Chrome on the phone. Sign in, tap **Pindai** and grant camera access. The camera reads EAN-13, EAN-8 and supported Code 128 text locally. Use the same printed barcode at registration and checkout. Scanned searches match the barcode exactly. Confirm the product before adding it. Manual entry works without the camera. After testing, sign out and run `.\tools\android-usb.ps1 -Disconnect`, then turn off USB debugging.

Pair the printer with Android and verify a test print in [Thermer by Mate Technologies](https://play.google.com/store/apps/details?id=mate.bluetoothprint). On a saved receipt choose **Pratinjau dan ukuran kertas**. Start with 32 characters (58 mm) or choose 48 (80 mm). These are text presets, not guaranteed printer measurements. Use **Bagikan struk** and select the printer app if available. Otherwise use **Salin** and paste the text into the app in a fixed-width font. **Cetak** opens the browser print dialog. Reprinting never resubmits a sale. Only share sample data during testing. Bluetooth pairing, paper width and physical print quality require device verification.

Kasir and Barang masuk request 20 products at a time. Search waits for 250 ms of typing inactivity and cancels obsolete requests. An exact code comes first. For selected products use repeated IDs, e.g. `GET /api/v1/products?ids=1&ids=5000&limit=100` with up to 100 IDs per request. The checkout API still checks prices and quantities inside the transaction.

With the disposable database setup above, run `python -m pytest tests/test_volume.py -q -s` in backend with its virtual environment active. The check loads 5,000 fictional products and compares the first page with a full walk of 50 pages using the helper account. One local run measured 3,365 versus 815,440 bytes of JSON, excluding headers. The corresponding 0.062 and 3.390 seconds include FastAPI TestClient and PostgreSQL. These numbers measure different amounts of work and do not predict phone or network latency.

| Endpoint | Behavior |
|---|---|
| `POST /api/v1/products` | Register a product and its zero balance in one transaction. |
| `GET /api/v1/products?q=mi&status=habis` | Search by code or name and optionally filter by stock status. |
| `PATCH /api/v1/products/{id}` | Update the sale price or stock threshold. Existing sale lines keep their original prices and costs. |
| `POST /api/v1/suppliers` | Save a supplier with a required `name` and an optional `note`. |
| `GET /api/v1/suppliers?q=jaya` | Search suppliers by name. |

Both lists return `items`, `total`, `page` and `limit`, newest first. Searches ignore case. Pagination starts at page 1 with 20 items by default and up to 100 per page. Stock status is `habis` at zero, `menipis` above zero through the minimum, and `aman` above the minimum.

Send a JSON request to `POST /api/v1/products` using an authenticated HTTP client.

```json
{
  "code": " mi01 ",
  "name": "Mi instan",
  "unit": "bungkus",
  "sale_price": 3500,
  "minimum_stock": 7
}
```

The API trims surrounding whitespace and uppercases the code. A successful registration returns HTTP 201 with code `MI01`, quantity 0 and average cost 0. Both rows are written in one transaction. Reusing the code returns 409. Invalid fields, including an opening quantity or cost, return 422.

## Packaging and loose goods

Upgrade to `0006_units` with Alembic and apply [grant_units.sql](backend/grant_units.sql) as the migration owner after the earlier grants. Existing stock and receipt quantities retain their original units. The migration does not reinterpret products previously registered in kilograms.

In **Katalog**, choose the smallest unit at registration. The selling price, minimum stock and balance all use that unit. Use **Ubah harga** to configure optional pack and case sizes. Both sizes count base units directly. Leave a field empty to disable that package, or send zero in a PATCH request.

| Base unit | Receiving | Checkout |
|---|---|---|
| bungkus | Set **Isi 1 pak** to 5 and **Isi 1 dus** to 40. Receive one dus at 100000. | Selling three at 3500 leaves 37 and recognizes 7500 COGS. |
| gram or g | Receive two kg at 12500 each. This adds 2000 grams. | Enter 250 for a quarter kilo. At 15 per gram the sale totals 3750 and COGS is 3125. |

Select **Kemasan** before entering the purchase price. Enter the price per selected package. The API accepts an optional `package` on each purchase line, e.g. `{"product_id":1,"quantity":2,"unit_cost":100000,"package":{"unit":"dus","factor":40}}`. An outdated conversion returns 409 and rolls back the entire purchase. Reopen the form and check the current package size. Saved purchase lines retain the original conversion.

Cashier shortcuts set the base quantity to one package or add another package. Sales receipts use base units. Prices use the configured retail or wholesale rate per base unit. Selling prices must be whole rupiah per base unit. A price such as 14500 per kg cannot be represented exactly per gram yet. Do not round it silently. For fractional kg purchases, enter the equivalent grams only when the purchase cost per gram is also exact.

## Shelf, warehouse and expiration

Upgrade to `0007_locations` and apply [grant_locations.sql](backend/grant_locations.sql) as migration owner. Each positive pre-upgrade balance becomes one undated shelf lot. Reconcile these opening quantities against physical stock before relying on availability. Dates cannot be inferred from old purchases.

1. In **Barang masuk**, choose **Rak** (default) or **Gudang** on each line. Enter an optional expiry date. Each receipt line creates one lot. Use separate receipts for different dates of the same SKU.
2. In **Katalog**, use **Rak dan gudang** to move base units of a specific lot. The owner can review the last 20 transfers per product. A transfer updates both locations atomically and leaves total stock and average cost unchanged. If confirmation is lost, reopen the same item in the same tab and use **Kirim ulang**.
3. Filter for expired items or the next 30 days. Stock status uses total physical quantity. **Siap jual** counts only unexpired shelf stock. A dated lot is blocked starting at midnight on its printed date in Asia/Jakarta. Expired goods can move off the shelf into the warehouse. Disposal and inventory write-offs are outside this release.
4. Checkout consumes the earliest dated eligible shelf lot first, then undated stock. The cashier must physically pick the matching goods. There is no batch scanner. Accounting still uses the product moving average.

Purchase lines accept optional `location` (`shelf` or `warehouse`) and `expires_on` (YYYY-MM-DD). Owners can fetch `GET /api/v1/products/{id}/locations` and send `POST /api/v1/transfers` with a fresh `Idempotency-Key` and a body such as `{"lot_id":1,"destination":"shelf","quantity":5}`. Reuse the same key and body only for retries.

## Receive stock

On [Barang masuk](http://127.0.0.1:5173/#barang-masuk), select a supplier and one or more distinct products. Enter quantities and unit costs in whole rupiah. Save once, then open **Katalog → Riwayat stok** and select a receipt number to see the original details.

| Endpoint | Behavior |
|---|---|
| `POST /api/v1/purchases` | Requires an `Idempotency-Key` header. Creates a receipt, updates balances and records each movement in one transaction. |
| `GET /api/v1/purchases/{id}` | Returns the original supplier, timestamp, line items and total. |
| `GET /api/v1/products/{id}/movements` | Returns the current balance, average unit cost and paginated movement history, newest first. |

Example request using existing supplier and product IDs

```json
{
  "supplier_id": 1,
  "items": [{"product_id": 1, "quantity": 10, "unit_cost": 2500}]
}
```

Use a new key for each new purchase. The first request returns 201. Repeating the same payload and key returns the original receipt with 200. Reusing the key with different data returns 409. If the response is lost, use **Kirim ulang** in the same tab. The pending request survives a reload in session storage. If the tab was closed, check stock history before starting another purchase.

Starting from zero, ten units at IDR 2,500 add IDR 25,000 in inventory. Five more at IDR 2,800 bring the balance to 15 units at an average of IDR 2,600. The server locks balances in product ID order and rounds the moving average to six decimal places.

## H17 physical counts and inventory losses

Upgrade the H16 training database through `0012_counts` and apply [grant_counts.sql](backend/grant_counts.sql) as migration owner after the earlier grants. Downgrade refuses to remove count history.

1. As owner open **Katalog / Rak dan gudang** and find the original receipt batch. Use **Tampilkan batch kosong untuk opname** to reveal depleted batches. A product without a batch needs its first receipt in **Barang masuk**.
2. Choose **Opname dan koreksi**. Count one location in base units. Enter the physical quantity remaining after separating the affected goods, select a reason and add a note. For ten packs with two damaged, enter eight. Use a transfer for items simply moved between shelf and warehouse.
3. **Opname** accepts a match, shortage or surplus. Damage, expiry, loss and family use only allow decreases. Verify undated expiry against the package. Expired stock cannot be added to a shelf. A changed location balance requires a fresh count. Retry a lost response from the same tab.
4. **Riwayat stok** shows the location, original and final quantities, note and value. Each count snapshots the moving average cost and rounds its absolute value to whole rupiah. The daily report deducts shortages, damage, expiry and loss from the operating result. Family use and surplus are reported separately. Counts do not affect revenue, sales COGS or cash.

The owner endpoint `POST /api/v1/stock-counts` requires an `Idempotency-Key` and fields `product_id`, `lot_id`, `location` (shelf or warehouse), `expected`, `counted`, `reason` (count, damaged, expired, missing or family) and `note`. Use `GET /api/v1/products/{id}/locations?include_empty=true` to include zero balances.

## H16 daily cash drawer

Upgrade the H15 database to `0011_cash` and apply [grant_cash.sql](backend/grant_cash.sql) as migration owner. There is no generated opening cash. The migration refuses to downgrade while cash history exists.

Open **Keuangan / Kas laci** as owner. One drawer covers all cash activity for a Jakarta calendar day, including transactions recorded before the opening amount was entered. Enter the original float once with **Buka kas**. Count it afresh each morning. The previous day's balance is never assumed.

* Cash received includes sales after change, cash collections on customer credit and other deposits. Transfers and unpaid balances stay outside the drawer.
* Cash paid includes purchases and advances, supplier installments paid in cash, operating expenses, other cash out and personal withdrawals. Use manual entries only for movements outside the automatic totals. Give each a reason. These entries leave operating profit unchanged.
* At 22:00 WIB the current day's open report shows a reminder. Refresh the daily report before counting. Use **Tutup kas** to enter the physical amount and review the difference (physical minus expected). Confirm manually. A positive difference is a surplus. A negative difference is a shortage.
* A count saves an immutable snapshot. A cash transaction arriving later flags the day for another count and preserves the earlier one. A previously opened day can also be closed from its dated report. If a response is lost, use **Kirim ulang** in the same browser tab before making another entry.

The owner-only `POST /api/v1/cash-events` accepts a new `Idempotency-Key` and fields `business_day`, `kind`, `amount` and optional `note`. The kinds are `open`, `in`, `out`, `withdraw` and `close`. For a close, send the `expected` and `movements` values from the daily report's `drawer`. A stale count returns 409. Refresh and recount.

## H15 supplier payables

After H14, upgrade to `0010_payables` and apply [grant_payables.sql](backend/grant_payables.sql) as the migration owner. Earlier purchases stay fully paid. Downgrade stops if supplier debt or payment records exist.

1. As owner, open **Barang masuk**. Keep **Tunai lunas** for immediate cash purchases. Choose **Tempo** to enter a due date from today onward in Jakarta time and an optional cash advance smaller than the total. Inventory receives the entire purchase value immediately.
2. Open **Keuangan / Utang pemasok**. The current reminder counts overdue bills, bills due today and bills due in the next seven days, even when viewing an older daily report. Reload to refresh. Reminders appear in the app only.
3. Search by supplier or receipt number. Open a bill to review payments, enter an installment or choose **Isi sisa penuh**. Record cash or transfer only after paying the supplier elsewhere. The app never moves money. Use **Kirim ulang** after a lost response in the same tab.
4. Daily reports separate initial cash, newly incurred debt and later payments. Settling a bill leaves inventory, cost of goods sold and operating expenses unchanged.

For deferred purchases, add `due_on` (YYYY-MM-DD) and optionally `advance` (whole rupiah) to the purchase request. List invoices via `GET /api/v1/payables`. Send `purchase_id`, `amount` and `method` (`cash` or `transfer`) to `POST /api/v1/supplier-payments` with an independent `Idempotency-Key` per payment. Reuse that key only to replay the same request.

## H14 payments and customer credit

Upgrade through `0009_payments` and apply [grant_payments.sql](backend/grant_payments.sql) as migration owner after the earlier grants. Existing sales remain cash sales. Downgrade is blocked while wholesale settings, transfer or credit records exist.

* In **Katalog / Ubah harga**, set both wholesale fields or leave both blank. The minimum must be at least two base units. Once reached, the lower unit price applies to the entire quantity of that SKU. For example, five units at IDR 3,000 each cost IDR 15,000. The server checks the effective price again.
* In **Kasir**, either role may record cash, transfer or both. Verify bank deposits manually. There is no bank or QRIS integration. The API field `paid` includes cash plus `transfer`. Change is paid in cash.
* Only the owner may choose **Catat sisa sebagai bon** and enter a fictional customer label. A sale can be wholly or partly unpaid. Use distinct codes for people with similar names. The receipt keeps the original debt and each sale has its own balance.
* In **Keuangan / Bon pelanggan**, search across dates and open a receipt to record an installment or use **Isi sisa penuh**. Check the method before saving. After an interrupted request use **Kirim ulang** in the same tab. The API uses `GET /api/v1/receivables` and `POST /api/v1/repayments` with a unique `Idempotency-Key` and fields `sale_id`, `amount` and `method` (`cash` or `transfer`).
* Revenue and stock are recorded once at checkout. Collections appear separately on their payment date in Jakarta time. The simulation dashboard still uses separate demonstration data.

## Cash checkout

Receive stock first. Open [Kasir](http://127.0.0.1:5173/#kasir), choose a product, adjust the quantity, enter cash and press **Bayar**. Use **Uang pas** for exact payment. Open **Katalog → Riwayat stok** and select a sale number to view the saved receipt.

Send a new `Idempotency-Key` header with `POST /api/v1/sales`. Example for a product priced at IDR 3,500 with ten units available

```json
{
  "paid": 15000,
  "items": [{"product_id": 1, "quantity": 3, "expected_price": 3500}]
}
```

The receipt shows IDR 10,500 in sales and IDR 4,500 in change. Seven units remain. The server locks balances in product order, verifies prices and saves every line, stock movement and balance change in one transaction. It stores the unit cost and rounds cost of goods sold per line to whole rupiah. Customer receipts omit cost data.

| Result | Action |
|---|---|
| 201 or 200 | Save the receipt ID. Retrieve it with `GET /api/v1/sales/{id}`. An identical retry returns the original receipt. |
| 409 | Review changed prices, insufficient stock or conflicting request keys before retrying. |
| 422 | Correct input or payment. An underpayment without a customer returns the shortfall. |
| Lost response or 503 | Use **Kirim ulang** in the same tab, including after reload. Check movement history before starting over if the tab was closed. |

## Operating expenses and daily results

Open [Keuangan](http://127.0.0.1:5173/#keuangan) and choose a date in Jakarta time. Select a sale to view the original receipt. Empty dates show zero and empty lists. A failed request displays a retry action.

Use **Catat pengeluaran** to record a positive amount in whole rupiah. The server timestamps each expense at creation, regardless of the report date on screen. After a lost response, use **Kirim ulang** in the same browser tab to recover the original entry. If the tab was closed, check the expense list before submitting again.

| Endpoint | Behavior |
|---|---|
| `POST /api/v1/expenses` | Send a unique `Idempotency-Key` header and a body such as `{"category":"Transportasi","amount":1000}`. The optional `note` accepts up to 500 characters. Identical retries return 200 and conflicting keys return 409. |
| `GET /api/v1/reports/daily?date=2026-12-27` | Returns sales, expenses and daily totals from midnight inclusive to the next midnight exclusive in Asia/Jakarta. |

Revenue uses each sale total once. Gross profit subtracts the historical cost of goods sold (COGS) from revenue. The operating result subtracts operating expenses from gross profit. Inventory purchases enter the calculation through the cost of units sold. The result is a local operating estimate and excludes taxes and other accounting adjustments.

## Run the frontend

Keep the backend running. Open a second PowerShell terminal at the repository root with Node.js 22.12+ and npm installed.

```powershell
cd frontend
npm ci
npm run dev
```

Open [the local status page](http://127.0.0.1:5173/#status). Vite forwards requests under `/api` to FastAPI on port 8000. The page checks every 15 seconds and on demand. Each request has a 10-second timeout. If FastAPI cannot be reached, the database status remains unknown.

Open [the catalog](http://127.0.0.1:5173/#katalog) to register products and suppliers. Search by product name or code, filter by stock status, or search suppliers by name. If upgrading from the product registration API, rerun `backend/grant_catalog.sql` as the catalog owner to grant the new permissions.

Run these checks from `frontend`. The browser tests simulate API responses.

```powershell
npm run build
npx playwright install chromium
npx playwright test
```

## How the pieces fit together

1. The cashier enters a sale in **frontend**. The screen sends the cart and payment details to the API.
2. **backend** checks stock, records the receipt and updates inventory in one database transaction. The daily report reads the saved sale.
3. **ml** generates its own synthetic daily sales. Checkout runs independently of model training.

## The first demo

A shop owner receives ten packs of instant noodles at IDR 2,500 each and sells three at IDR 3,500 each. The catalog shows seven packs left. The daily report shows IDR 10,500 in revenue, IDR 7,500 in COGS and IDR 3,000 in gross profit. An operating expense of IDR 1,000 brings the estimated operating result to IDR 2,000. Changing the catalog price to IDR 4,000 leaves the receipt and report unchanged.

The API rejects an attempt to sell eight more packs without changing the receipt history or remaining stock.

## Forecasting question

The [H6 synthetic experiment](ml/README.md) compares weekly sales, linear regression and a decision tree across three simulated products and 90 days. The weekly baseline had lower test MAE on one product and linear regression improved on the baseline for two. The experiment runs separately from the application and uses no store records.

## Availability and limits

The demo supports two local roles, split payments and customer credit. Individual staff accounts, formal accounting, supplier ordering and model monitoring are later milestones.
