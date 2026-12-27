# ESPYRO Flight

Game terbang UAV di browser dengan PRIGATEIR sebagai pesawat pemain. Proyek ini berdiri sendiri. Model, livery, dan tema berasal dari ESPYRO Base.

**Status:** tahap 1 dari 4. Pesawat bisa dilontarkan, diterbangkan di atas pulau, dan didaratkan dengan perut. Halaman hangar dari tahap 0 tetap ada. Angin, batas alami, RSSI, dan RTL menyusul di tahap 2, misi dan suara di tahap 3.

## Menjalankan

```powershell
pnpm install
pnpm dev        # game di http://localhost:5173, hangar di /hangar.html, alamat untuk HP ikut tampil
```

| Perintah | Kegunaan |
| :--- | :--- |
| `pnpm build` | Periksa tipe, lalu buat `dist/` yang siap diunggah sebagai situs statis |
| `pnpm test` | Uji model terbang, pendaratan, petunjuk, campuran kendali, dan model pesawat |
| `pnpm test:page` | Terbangkan game dan uji hangar di browser sungguhan, jalankan `pnpm build` dulu |
| `pnpm bake` | Buat ulang model dan livery dari ESPYRO Base di `../ESPYRO-BASE` |

## Kendali terbang

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Lontar | Spasi | Tombol Lontar |
| Naik, turun | S, W atau panah bawah, atas | Stik kiri ke bawah, ke atas |
| Belok | A, D atau panah samping | Stik kiri ke samping |
| Yaw | Q, E | Otomatis |
| Gas naik, turun | Shift atau X, Z | Slider kanan |
| Jeda dan pengaturan | Esc | Tombol jeda |

Mode Bantu meratakan sayap sendiri dan mencegah stall. Mode Manual, arah pitch terbalik, dan bingkai jalur turun ada di layar jeda. Lampu di kanan landasan adalah PAPI: dua putih dan dua merah berarti jalur turunnya pas, lebih banyak putih berarti terlalu tinggi.

## Kendali di hangar

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Hidung naik, turun | S, W | Stik ke bawah, ke atas |
| Miring kiri, kanan | A, D | Stik ke samping |
| Yaw kiri, kanan | Q, E | Slider Yaw |

## Yang perlu diketahui tentang model

- Kecepatan lepas launcher belum pernah diukur. Game memakai 16 m/dtk. Kelincahan pesawat disetel untuk permainan, sedangkan berat, luas sayap, stall, jelajah, dan kecepatan tertinggi mengikuti angka tim.
- Letak engsel aileron dan ruddervator adalah perkiraan dari bentuk sayap dan ekor. STL tim tidak mencatatnya.
- Gimbal, skid, dan pintu payload dirancang untuk game. Model tim belum memuatnya.
- `public/prigateir.glb` hanya berisi kulit luar. Siapa pun yang membuka situs yang dipublikasikan bisa mengunduh berkas ini.
