# ESPYRO Flight

Game terbang UAV di browser dengan PRIGATEIR sebagai pesawat pemain. Proyek ini berdiri sendiri. Model, livery, dan tema berasal dari ESPYRO Base.

**Status:** tahap 4 dari 4, dengan peta lapangan latihan tim di Raci, Pasuruan. Pesawat dilontarkan ke utara, menjalankan misi, lalu didaratkan dari selatan dengan perut di landasan beton. Ada enam misi dengan bintang dan rekor tersimpan, lima kamera, angin, sinyal, RTL, suara, dan musik. Hangar berada di dalam game, di sebelah tenda pit.

## Menjalankan

```powershell
pnpm install
pnpm dev        # game di http://localhost:5173, alamat untuk HP ikut tampil
```

| Perintah | Kegunaan |
| :--- | :--- |
| `pnpm build` | Periksa tipe, lalu buat `dist/` yang siap diunggah sebagai situs statis |
| `pnpm test` | Uji model terbang, paket jatuh, aturan misi, kemajuan tersimpan, cahaya langit, angin, sinyal, RTL, pendaratan, petunjuk, campuran kendali, dan model pesawat |
| `pnpm test:page` | Uji game dan hangarnya di browser sungguhan, jalankan `pnpm build` dulu. `node tests/game-page.mjs mission` hanya menjalankan uji misi |
| `pnpm bake` | Buat ulang model dan livery dari ESPYRO Base di `../ESPYRO-BASE` |
| `python scripts/bake-map.py map-data` | Buat ulang peta. Bahannya ada di `map-data/`, tidak ikut Git, dan dijelaskan di awal skrip |

## Layar

- **Menu:** daftar misi di kiri dan rencana terbang di kanan, berisi peta, tugas, syarat bintang, dan hasil terbaik. Tombol Hangar dan Pengaturan ada di kanan atas.
- **Saat terbang:** kompas di tengah atas. Bintang kuning adalah tujuan misi dan garis putih adalah landasan. Tanda yang menempel di tepi dengan panah berarti Anda perlu berbelok ke sisi itu. Huruf arah mengikuti utara sebenarnya, jadi landasan mengarah 11° ke kanan dari U.
- **Dekat titik misi** muncul satu tombol untuk langkah berikutnya: Kamera Gimbal dulu, lalu Lapor dan Lepas paket. Spasi tetap bisa melepas paket kapan saja.
- **Jeda** menampilkan peta dengan posisi pesawat. Mode terbang, bantuan, suara, dan daftar tombol ada di Pengaturan, yang bisa dibuka dari menu dan dari jeda.

## Kendali terbang

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Lontar | Spasi | Tombol Lontar |
| Naik, turun | S, W atau panah bawah, atas | Stik kiri ke bawah, ke atas |
| Belok | A, D atau panah samping | Stik kiri ke samping |
| Yaw | Q, E | Otomatis |
| Gas naik, turun | Shift atau X, Z | Slider kanan |
| Lihat sekitar sebelum dilontar | Seret, roda mouse | Seret sisi kanan layar |
| Ganti kamera: Kejar, FPV, Gimbal, Bebas, Pilot | C, V untuk FPV, G untuk Gimbal | Tombol kamera |
| Tilt gimbal | R, F, seret, atau roda mouse | Seret sisi kanan layar |
| Lepas paket | Spasi | Tombol Lepas paket |
| Lapor titik biru atau pesawat hilang | T | Tombol Lapor |
| Mode FBWA atau Manual | M | Tombol FBWA, Manual |
| Putar dan zoom kamera Bebas | Seret, roda mouse | Seret sisi kanan layar |
| Pulang sendiri (RTL) | H | Tombol RTL |
| Jeda dan pengaturan | Esc | Tombol jeda |

Kamera FPV terpasang mati di pesawat, jadi gambarnya ikut miring dan mendongak. Kamera Gimbal ditahan rata oleh gimbalnya.

Mode yang aktif selalu terlihat di kanan atas (FBWA, Manual, atau RTL) dan bisa diganti di tempat yang sama. FBWA meratakan sayap sendiri dan mencegah stall. Saat stik di tengah, FBWA di game ini juga menjaga ketinggian, jadi lebih mirip FBWB di ArduPilot. Arah pitch terbalik, dan bingkai jalur turun ada di Pengaturan. Lampu di kiri landasan adalah PAPI: dua putih dan dua merah berarti jalur turunnya pas, lebih banyak putih berarti terlalu tinggi.

## Misi

| Misi | Tugas | 3 bintang | 2 bintang |
| :--- | :--- | :--- | :--- |
| Latihan dekat | 3 titik paket atau lapor, sampai 700 m dari landasan | Semua benar | Satu salah |
| Keliling Raci | 5 titik, sampai 2,3 km dari landasan | Semua benar | Satu salah |
| Lintasan gerbang | 12 gerbang secara berurutan, waktu berjalan sejak gerbang pertama | Sampai 1:35 | Sampai 2:05 |
| Survei foto | Potret 12 petak lahan, gimbal menghadap ke bawah, tinggi 40 sampai 140 m | Sampai 1:15 | Sampai 2:00 |
| Cari pesawat hilang | Ikuti kekuatan suar, lapor dari jarak paling jauh 250 m | Menurut jarak tempatnya | Menurut jarak tempatnya |
| Pulang tanpa motor | Mendarat di landasan sedekat mungkin dengan lampu PAPI | Di landasan, sampai 25 m | Di landasan |

Pilih misi di menu, atau tekan Pilih misi saat jeda. Saat terbang bebas, beberapa misi juga dimulai dengan mendekati bintang kuningnya.

- **Lintasan gerbang:** rekor terakhir ikut terbang sebagai bayangan pucat, dan selisih waktunya tampil di tiap gerbang.
- **Cari pesawat hilang:** angka suar naik saat pesawat mendekat dan saat hidung mengarah ke sana, bunyinya makin rapat. Tempatnya dipilih acak dari 12 lokasi.
- **Pulang tanpa motor:** selalu mulai di udara. Gas dan RTL tidak berfungsi.

Batas waktu bintang diuji dengan pilot simulasi sederhana. Bintang dan rekor disimpan di browser (`localStorage`) dan bisa dihapus dengan Hapus kemajuan di Pengaturan.

### Paket dan laporan

1. Terbang ke titik misi.
2. Buka Kamera Gimbal di dekat titik, lalu kenali warna terpal. Warna diacak setiap misi, dan tiap warna punya simbol sendiri.
3. **Oranye (segitiga) atau merah (kotak):** lepas paket. **Biru (lingkaran):** lapor dari jarak paling jauh 450 m, dengan terpal terlihat di gambar.
4. Paket yang jatuh di dalam lingkaran putih (10 m dari pusat) dinilai **TEPAT**, di luarnya **MELESET**. Paket yang jatuh lebih dari 80 m dari titik tidak dihitung dan boleh diulang.
5. Paket terisi lagi otomatis. Hasil per titik tampil setelah mendarat. Misi yang belum selesai berlanjut setelah jatuh atau kembali ke launcher.

Lingkaran kuning di Kamera Gimbal dan FPV menunjukkan tempat paket akan jatuh bila dilepas saat itu, termasuk pengaruh angin dan waktu buka pintu. Tanda ini bisa dimatikan di Pengaturan. Batas 10 m, 80 m, 450 m, dan hambatan udara paket dipilih untuk permainan, bukan aturan KRTI atau hasil pengukuran.

## Suara

Semua suara dan musik dibuat langsung oleh browser, tanpa rekaman atau lagu orang lain. Efek dan musik bisa dimatikan terpisah di Pengaturan.

## Angin, sinyal, dan batas peta

- Kamera Pilot berdiri setinggi mata di samping belakang launcher. Bila pohon pit menutupi pesawat, kamera naik sebentar supaya pesawat tetap terlihat.
- Angin bertiup dari utara sekitar 3 m/dtk dengan hembusan, lebih lemah di dekat tanah. Windsock di kiri landasan menunjukkan arah dan kekuatannya, dan sebelum lontar ada panah yang menunjuk ke mana angin bertiup menurut arah kamera. Angin bisa dimatikan di Pengaturan. Kecepatan di layar adalah kecepatan terhadap udara.
- Mulai 3,6 km dari landasan, kabut menebal, hembusan menguat, dan angin mendorong balik.
- Sinyal melemah menurut jarak, dan lebih cepat bila terbang rendah di tempat jauh. Sinyal habis sekitar 4,3 km dari pit.
- Bila sinyal hilang 10 detik, RTL mengambil alih: naik ke 100 m di atas landasan, pulang, lalu berputar. Kendali kembali ke pemain saat sinyal pulih. RTL yang dinyalakan pemain berhenti begitu stik digerakkan.
- Kekuatan angin dan jangkauan sinyal dipilih untuk permainan, bukan hasil pengukuran di lapangan.

## Cahaya

- **Langit dan kabut:** warna langit dihitung dari hamburan Rayleigh dan Mie untuk matahari pagi setinggi 27°. Kabut jarak jauh dan warna cahaya matahari memakai angka yang sama.
- **Cahaya dari lingkungan:** langit itu dan tanah hijau di bawahnya menerangi semua benda (image-based lighting).
- **Berkas sinar matahari** muncul saat kamera menghadap matahari. Di HP, dan saat resolusi diturunkan karena frame lambat, efek ini mati.
- **Isi rumah:** jendela rumah memperlihatkan ruangan, dan pintu gudang yang terbuka memperlihatkan isinya. Semuanya digambar shader (interior mapping), tanpa model tambahan.

## Hangar

Buka dari menu. Pesawat berdiri di penyangga dengan hidung menghadap landasan.

- Stik, gas, dan tombol keyboard sama dengan saat terbang, jadi hangar juga cocok untuk belajar kendali. Yaw juga punya slider.
- Nama dan sudut tiap aileron dan ruddervator tampil di pesawatnya.
- Seret layar untuk memutar pandangan, atau pilih Samping, Hidung, Perut, Ekor.
- Panel kanan berisi gambar gimbal, tilt, pintu payload, dan uji jatuhkan paket ke terpal di lantai.
- Esc atau tombol kembali membawa kamera ke launcher.
- Bentuk dan isi hangar adalah rancangan untuk game.

## Peta

Peta mencakup 9,6 x 9,6 km di sekitar landasan dan dibuat dari data terbuka:

| Data | Sumber |
| :--- | :--- |
| Warna tanah, pohon, tambak | Copernicus Sentinel-2, 24 April 2026 dan tiga citra musim kemarau 2026 |
| Jalan dan rel | © OpenStreetMap contributors, ODbL |
| Denah bangunan | Overture Maps (OpenStreetMap, Microsoft, Google), ODbL |
| Ketinggian dan siluet gunung | SRTM lewat Terrain Tiles |

- Landasan diukur dari citra: sekitar 148 x 10 m, arah 11° dari utara. Seluruh peta diputar supaya landasan sejajar dengan sumbu z.
- Letak 12 pohon pit, tanah terbuka, dan jalan setapak dijiplak dari gambar pemilik.
- Tinggi bangunan, bentuk atap, jendela, marka jalan, petak ladang, pematang tambak, dan isi tenda adalah perkiraan. Beberapa atap besar yang tidak ada di data dibaca dari citra.
- Lapangan ini berada di kawasan TNI AU. Mintalah izin pengelola sebelum game dipublikasikan.

## Yang perlu diketahui tentang model

- Kecepatan lepas launcher belum pernah diukur. Game memakai 16 m/dtk. Kelincahan pesawat disetel untuk permainan, sedangkan berat, luas sayap, stall, jelajah, dan kecepatan tertinggi mengikuti angka tim.
- Letak engsel aileron dan ruddervator adalah perkiraan dari bentuk sayap dan ekor. STL tim tidak mencatatnya.
- Gimbal, skid, dan pintu payload dirancang untuk game. Model tim belum memuatnya.
- `public/prigateir.glb` hanya berisi kulit luar. Siapa pun yang membuka situs yang dipublikasikan bisa mengunduh berkas ini.
