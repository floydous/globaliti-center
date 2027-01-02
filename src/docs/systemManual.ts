// Panduan Operasional Sistem Toko Globaliti Creative Center
export const SYSTEM_MANUAL_MD = `
# Panduan Lengkap Operasional Web Toko Globaliti Creative Center
Unit Usaha SMKS TI Bali Global Denpasar

## 1. Kasir POS (Point of Sale)
- Pindai barcode produk via USB Barcode Scanner (mode keyboard) atau klik kartu es krim.
- Atur kuantitas produk dengan tombol (+) atau (-).
- Pilih metode pembayaran: Tunai atau QRIS.
- Klik tombol Bayar (atau tekan tombol Enter) untuk mencetak nota transaksi kasir.
- Klik nota pada panel Nota di bawah daftar produk untuk melihat rincian item atau membatalkan/retur barang yang sudah dibayar.

## 2. Katalog & Pengelolaan Stok
- Tambah Produk Baru: Klik "Tambah Produk", masukkan barcode, nama, harga jual, dan stok awal.
- Penyesuaian Stok: Klik ikon penyesuaian pada kartu produk untuk mencatat stok masuk (kulakan), barang rusak, atau koreksi opname.

## 3. Laporan Keuangan
- Laba Rugi (satu langkah): Total Pendapatan dikurangi Total Beban Usaha (HPP ditambah beban operasional) langsung menghasilkan Laba atau Rugi Bersih, tanpa subtotal Laba Bruto.
- Posisi Keuangan (Neraca): Menyajikan keseimbangan Aset Lancar (Kas, Nilai Persediaan Stok) terhadap Liabilitas dan Ekuitas Modal.
- Penjualan Harian: rekap per hari (nota, item, pendapatan, laba kotor estimasi) dengan pemilih rentang tanggal; seret dari satu tanggal ke tanggal lain, atau klik satu tanggal untuk laporan satu hari. Tiap hari menampilkan produk terjual dengan perubahan stok awal → akhir hari.
- Beban: pencatatan beban operasional toko (seperti kertas HVS, tinta printer).
- Cetak Laporan: Tombol "Cetak Laporan Keuangan" menghasilkan format cetak/PDF standar pertanggungjawaban sekolah, sedangkan "Cetak Laporan Penjualan" di Penjualan Harian mencetak rekap penjualan per rentang tanggal.

## 4. Asisten AI Toko & Kendali Groq
- Diaktifkan lewat tombol "Asisten AI" di bilah atas. Tombol mati bila kunci API Groq belum diatur.
- Kunci API Groq diatur di Pengaturan dan disimpan sebagai file lokal di perangkat ini, bukan di browser. Gunakan "Uji Koneksi Groq API" sebelum menyimpan.
- Dapat membaca seluruh data toko secara langsung (riwayat semua nota, penjualan harian beserta stok awal → akhir hari, beban, katalog & barcode, Laba Rugi, Neraca, pengaturan, cadangan SQLite, dan status Tailscale).
- Memandu pengelola langkah demi langkah cara mengoperasikan setiap fitur web.
- Seluruh tindakan penulisan atau perubahan data (catat/koreksi/batalkan nota, penyesuaian stok, tambah/edit/nonaktifkan/hapus produk, catat/edit/hapus beban, ubah profil/hotkey, cadangan manual, atau reset data) selalu memunculkan Kartu Konfirmasi dan tidak diterapkan sebelum disetujui pengelola.
`
