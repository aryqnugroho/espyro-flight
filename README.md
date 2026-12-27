# ESPYRO Flight

Game terbang UAV di browser dengan PRIGATEIR sebagai pesawat pemain. Proyek ini berdiri sendiri. Model, livery, dan tema berasal dari ESPYRO Base.

**Status:** tahap 2 dari 4, dengan peta lapangan latihan tim di Raci, Pasuruan. Pesawat bisa dilontarkan ke utara, diterbangkan, dan didaratkan dari selatan dengan perut di landasan beton. Angin, batas peta, sinyal, RTL, dan tiga kamera sudah ada. Misi dan suara menyusul di tahap 3.

## Menjalankan

```powershell
pnpm install
pnpm dev        # game di http://localhost:5173, hangar di /hangar.html, alamat untuk HP ikut tampil
```

| Perintah | Kegunaan |
| :--- | :--- |
| `pnpm build` | Periksa tipe, lalu buat `dist/` yang siap diunggah sebagai situs statis |
| `pnpm test` | Uji model terbang, angin, sinyal, RTL, pendaratan, petunjuk, campuran kendali, dan model pesawat |
| `pnpm test:page` | Terbangkan game dan uji hangar di browser sungguhan, jalankan `pnpm build` dulu |
| `pnpm bake` | Buat ulang model dan livery dari ESPYRO Base di `../ESPYRO-BASE` |
| `python scripts/bake-map.py map-data` | Buat ulang peta. Bahannya ada di `map-data/`, tidak ikut Git, dan dijelaskan di awal skrip |

## Kendali terbang

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Lontar | Spasi | Tombol Lontar |
| Naik, turun | S, W atau panah bawah, atas | Stik kiri ke bawah, ke atas |
| Belok | A, D atau panah samping | Stik kiri ke samping |
| Yaw | Q, E | Otomatis |
| Gas naik, turun | Shift atau X, Z | Slider kanan |
| Lihat sekitar sebelum dilontar | Seret, roda mouse | Seret sisi kanan layar |
| Ganti kamera: Kejar, Bebas, Pilot | C | Tombol kamera |
| Putar dan zoom kamera Bebas | Seret, roda mouse | Seret sisi kanan layar |
| Pulang sendiri (RTL) | H | Tombol RTL |
| Jeda dan pengaturan | Esc | Tombol jeda |

Mode Bantu meratakan sayap sendiri dan mencegah stall. Mode Manual, arah pitch terbalik, dan bingkai jalur turun ada di layar jeda. Lampu di kiri landasan adalah PAPI: dua putih dan dua merah berarti jalur turunnya pas, lebih banyak putih berarti terlalu tinggi.

## Angin, sinyal, dan batas peta

- Kamera Pilot berdiri setinggi mata di samping belakang launcher. Bila pohon pit menutupi pesawat, kamera naik sebentar supaya pesawat tetap terlihat.
- Angin bertiup dari utara sekitar 3 m/dtk dengan hembusan, lebih lemah di dekat tanah. Windsock di kiri landasan menunjukkan arah dan kekuatannya, dan sebelum lontar ada panah yang menunjuk ke mana angin bertiup menurut arah kamera. Angin bisa dimatikan di layar jeda. Kecepatan di layar adalah kecepatan terhadap udara.
- Mulai 3,6 km dari landasan, kabut menebal, hembusan menguat, dan angin mendorong balik.
- Sinyal melemah menurut jarak, dan lebih cepat bila terbang rendah di tempat jauh. Sinyal habis sekitar 4,3 km dari pit.
- Bila sinyal hilang 10 detik, RTL mengambil alih: naik ke 100 m di atas landasan, pulang, lalu berputar. Kendali kembali ke pemain saat sinyal pulih. RTL yang dinyalakan pemain berhenti begitu stik digerakkan.
- Kekuatan angin dan jangkauan sinyal dipilih untuk permainan, bukan hasil pengukuran di lapangan.

## Kendali di hangar

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Hidung naik, turun | S, W | Stik ke bawah, ke atas |
| Miring kiri, kanan | A, D | Stik ke samping |
| Yaw kiri, kanan | Q, E | Slider Yaw |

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
