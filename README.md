# ESPYRO Flight

Game terbang UAV di browser dengan PRIGATEIR sebagai pesawat pemain. Proyek ini berdiri sendiri. Model, livery, dan tema berasal dari ESPYRO Base.

**Status:** tahap 6 dari 6, dengan peta lapangan latihan tim di Raci, Pasuruan. Pesawat dilontarkan ke utara, menjalankan misi secara manual, dibantu (`FBWA`), atau otomatis (`AUTO`) dari Ground Station, lalu didaratkan dari selatan dengan perut di landasan beton. Ada enam misi dengan bintang dan rekor tersimpan, lima kamera, angin, sinyal, RTL, Ground Station, suara, dan musik. Hangar berada di dalam game, di sebelah tenda pit. Pekerjaan berikutnya, mode AUTO dan Ground Station, dijelaskan di [PRD.md](PRD.md).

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

Nama fitur, tombol, dan data memakai istilah penerbangan bahasa Inggris. Penjelasannya bahasa Indonesia.

- **Layar awal:** `Play`, `Hangar`, dan `Settings` tertulis di dinding hangar, di belakang pesawat. Pilih dengan mouse, sentuhan, atau `W` `S` dan `Enter`.
- **Pilihan misi:** satu dock di bawah berisi pilihan misi, peta, tugas, syarat bintang, dan tombol mulai. `Esc` kembali ke layar awal.
- **Saat terbang:** pita kompas tanpa kotak di tengah atas dengan angka heading di atasnya, `AS` (airspeed) di kiri, dan `ALT` (tinggi di atas runway) di kanan. Bintang kuning adalah target dan garis putih adalah runway. Tanda yang menempel di tepi dengan panah berarti Anda perlu berbelok ke sisi itu. Arah mengikuti utara sebenarnya, jadi runway mengarah ke 011°.
- **Kiri atas:** `THR` (throttle) dan `LINK` dengan lima batang sinyal. Batangnya padam satu per satu, lalu tulisannya berubah menjadi LOW LINK dan NO LINK.
- **Dekat target** muncul satu tombol untuk langkah berikutnya: Gimbal Camera dulu, lalu Report dan Drop Payload. Spasi tetap bisa melepas payload kapan saja.
- **Pause** menampilkan peta dengan posisi pesawat. Flight Mode, bantuan, suara, dan daftar tombol ada di Settings.

## Kendali terbang

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Launch | Spasi | Tombol Launch |
| Pitch | S naik, W turun, atau panah bawah, atas | Stik kiri ke bawah, ke atas |
| Roll | A, D atau panah samping | Stik kiri ke samping |
| Yaw | Q, E | Otomatis |
| Throttle | Shift atau X naik, Z turun | Slider kanan |
| Lihat sekitar sebelum launch | Seret, roda mouse | Seret sisi kanan layar |
| Next Camera: Chase, FPV, Gimbal, Free, Pilot | C, V untuk FPV, G untuk Gimbal | Tombol kamera |
| Gimbal Tilt | R, F, seret, atau roda mouse | Seret sisi kanan layar |
| Drop Payload | Spasi | Tombol Drop Payload |
| Report target biru atau pesawat hilang | T | Tombol Report |
| FBWA | 1 | Tombol FBWA |
| Manual | 2 | Tombol Manual |
| AUTO | 3 setelah mengunggah rencana misi | Tombol AUTO |
| RTL | 4 | Tombol RTL |
| Putar dan zoom kamera Free | Seret, roda mouse | Seret sisi kanan layar |
| Ground Station | L | Tombol GCS |
| Pause dan Settings | Esc | Tombol pause |

Kamera FPV terpasang mati di pesawat, jadi gambarnya ikut miring dan mendongak. Kamera Gimbal ditahan rata oleh gimbalnya.

Saat terbang, angka 1 sampai 4 di baris atas keyboard dan numpad memilih mode secara langsung. Menekan angka yang sama lagi mempertahankan mode aktif. Tombol M tetap beralih antara FBWA dan Manual, sedangkan H mengaktifkan atau membatalkan RTL. Di launcher, memilih AUTO dengan rencana yang sudah diunggah juga meluncurkan pesawat.

Mode yang aktif selalu terlihat di kanan atas (`FBWA`, `Manual`, `AUTO`, atau `RTL`) dan bisa diganti di tempat yang sama. `FBWA` meratakan sayap sendiri dan mencegah stall. Saat stik di tengah, `FBWA` di game ini juga menjaga ketinggian, jadi lebih mirip `FBWB` di ArduPilot. `AUTO` menerbangkan rencana misi dari Ground Station; misi yang memakai `AUTO` hanya memberi laporan tanpa bintang dan rekor. Invert Pitch dan Approach Guide ada di Settings. Lampu di kiri runway adalah PAPI: dua putih dan dua merah berarti glide path pas, lebih banyak putih berarti terlalu tinggi.

## Misi

| Misi | Tugas | 3 bintang | 2 bintang |
| :--- | :--- | :--- | :--- |
| Short Range Delivery | 3 target drop atau report, sampai 700 m dari runway | Semua benar | Satu salah |
| Raci Circuit | 5 target, sampai 2,3 km dari runway | Semua benar | Satu salah |
| Gate Race | 12 gate secara berurutan, waktu berjalan sejak gate pertama | Sampai 1:35 | Sampai 2:05 |
| Photo Survey | Potret 12 petak lahan, gimbal menghadap ke bawah, tinggi 40 sampai 140 m | Sampai 1:15 | Sampai 2:00 |
| Search and Rescue | Ikuti kekuatan beacon, report dari jarak paling jauh 250 m | Menurut jarak tempatnya | Menurut jarak tempatnya |
| Engine-Out Landing | Mendarat di runway sedekat mungkin dengan lampu PAPI | Di runway, sampai 25 m | Di runway |

Pilih misi di menu, atau tekan Missions saat Pause. Pada Free Flight, beberapa misi juga dimulai dengan mendekati bintang kuningnya.

- **Gate Race:** rekor terakhir ikut terbang sebagai bayangan pucat, dan selisih waktunya tampil di tiap gate.
- **Search and Rescue:** angka beacon naik saat pesawat mendekat dan saat hidung mengarah ke sana, bunyinya makin rapat. Tempatnya dipilih acak dari 12 lokasi.
- **Engine-Out Landing:** selalu mulai di udara. Throttle dan RTL tidak berfungsi.

Batas waktu bintang diuji dengan pilot simulasi sederhana. Bintang dan rekor disimpan di browser (`localStorage`) dan bisa dihapus dengan Reset Progress di Settings.

### Payload dan report

1. Terbang ke target.
2. Buka Gimbal Camera di dekat target, lalu kenali warna terpal. Warna diacak setiap misi, dan tiap warna punya simbol sendiri.
3. **Oranye (segitiga) atau merah (kotak):** Drop Payload. **Biru (lingkaran):** Report dari jarak paling jauh 450 m, dengan terpal terlihat di gambar.
4. Payload yang jatuh di dalam lingkaran putih (10 m dari pusat) dinilai **ON TARGET**, di luarnya **MISSED**. Payload yang jatuh lebih dari 80 m dari target tidak dihitung dan boleh diulang.
5. Payload terisi lagi otomatis. Hasil per target tampil setelah mendarat. Misi yang belum selesai berlanjut setelah jatuh atau kembali ke launcher.

Lingkaran kuning Impact Point di kamera Gimbal dan FPV menunjukkan tempat payload akan jatuh bila dilepas saat itu, termasuk pengaruh angin dan waktu buka pintu. Tanda ini bisa dimatikan di Settings. Batas 10 m, 80 m, 450 m, dan hambatan udara payload dipilih untuk permainan, bukan aturan KRTI atau hasil pengukuran.

## Suara

Semua suara dan musik dibuat langsung oleh browser, tanpa rekaman atau lagu orang lain. Efek dan musik bisa dimatikan terpisah di Settings.

## Angin, sinyal, dan batas peta

- Kamera Pilot berdiri setinggi mata di samping belakang launcher. Bila pohon pit menutupi pesawat, kamera naik sebentar supaya pesawat tetap terlihat.
- Angin bertiup dari utara sekitar 3 m/dtk dengan hembusan, lebih lemah di dekat tanah. Windsock di kiri landasan menunjukkan arah dan kekuatannya, dan sebelum launch ada panah yang menunjuk ke mana angin bertiup menurut arah kamera. Angin bisa dimatikan di Settings. Kecepatan di layar adalah kecepatan terhadap udara.
- Mulai 3,6 km dari landasan, kabut menebal, hembusan menguat, dan angin mendorong balik.
- Sinyal melemah menurut jarak, dan lebih cepat bila terbang rendah di tempat jauh. Sinyal habis sekitar 4,3 km dari pit.
- Bila sinyal hilang 10 detik, RTL mengambil alih: naik ke 100 m di atas landasan, pulang, lalu berputar. Kendali kembali ke pemain saat sinyal pulih. RTL yang dinyalakan pemain berhenti begitu stik digerakkan.
- Kekuatan angin dan jangkauan sinyal dipilih untuk permainan, bukan hasil pengukuran di lapangan.

## Cahaya

- **Langit dan kabut:** warna langit dihitung dari hamburan Rayleigh dan Mie untuk matahari pagi setinggi 27°. Kabut jarak jauh dan warna cahaya matahari memakai angka yang sama.
- **Cahaya dari lingkungan:** langit itu dan tanah hijau di bawahnya menerangi semua benda (image-based lighting).
- **Berkas sinar matahari** muncul saat kamera menghadap matahari. Di HP, dan saat resolusi diturunkan karena frame lambat, efek ini mati.
- **Isi rumah:** jendela rumah memperlihatkan ruangan, dan pintu gudang yang terbuka memperlihatkan isinya. Semuanya digambar shader (interior mapping), tanpa model tambahan.

## Ground Station dan mode AUTO

Buka lewat tombol `Ground Station` (`GCS` di HP) di kanan atas layar pilihan misi, atau tekan `L` saat terbang.

- **Plan:** klik peta untuk menambah waypoint, seret untuk memindah, gunakan tabel perintah untuk mengubah tipe (`Takeoff`, `Waypoint`, `Loiter`, `Payload Drop`, `Land`), ketinggian, putaran, dan posisi terhadap runway. Tersedia `Survey Grid`, `Load from Mission`, `Clear`, dan `Upload Mission`. Rencana diperiksa sebelum di-upload (urutan perintah, batas jarak, sinyal, ketinggian di atas tanah, dan ruang approach) dan satu rencana disimpan di browser (`localStorage`).
- **Fly Data:** live cam `FPV` atau `Gimbal` dengan horizon buatan garis putih, `AS`, `ALT`, `HDG`, mode, `LINK`, mini-map dengan jejak terbang, serta telemetri. Saat sinyal lemah gambar berbintik, dan saat putus tertulis `NO LINK` dengan data dibekukan.
- **AUTO:** tekan `Auto Takeoff` untuk meluncur otomatis (kamera pindah ke `Chase`). Stik tidak membatalkan `AUTO`; pilih mode lain untuk mengambil alih. Jika sinyal hilang 10 detik, `RTL` mengambil alih lalu mengembalikan ke `AUTO` saat sinyal pulih. Misi yang pernah memakai `AUTO` menampilkan laporan tanpa bintang dan rekor. Engine-Out Landing tidak mendukung `AUTO`.

## Hangar

Buka dari layar awal. Pesawat berdiri di penyangga dengan hidung menghadap landasan.

- Stik, gas, dan tombol keyboard sama dengan saat terbang, jadi hangar juga cocok untuk belajar kendali. Yaw juga punya slider.
- Nama dan sudut tiap aileron dan ruddervator tampil di pesawatnya.
- Seret layar untuk memutar pandangan, atau pilih Side, Nose, Belly, Tail.
- Panel kanan berisi gambar gimbal, Gimbal Tilt, Open Doors, dan uji Drop Payload ke terpal di lantai.
- `Esc` atau tombol Back kembali ke layar awal.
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
- Lapangan ini berada di kawasan TNI AU. Izin dari TNI AU untuk mempublikasikan game sudah ada (dikonfirmasi pemilik, 27 Desember 2026).

## Yang perlu diketahui tentang model

- Kecepatan lepas launcher belum pernah diukur. Game memakai 16 m/dtk. Kelincahan pesawat disetel untuk permainan, sedangkan berat, luas sayap, stall, jelajah, dan kecepatan tertinggi mengikuti angka tim.
- Letak engsel aileron dan ruddervator adalah perkiraan dari bentuk sayap dan ekor. STL tim tidak mencatatnya.
- Gimbal, skid, dan pintu payload dirancang untuk game. Model tim belum memuatnya.
- `public/prigateir.glb` hanya berisi kulit luar. Siapa pun yang membuka situs yang dipublikasikan bisa mengunduh berkas ini.
