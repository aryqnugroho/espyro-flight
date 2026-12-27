# ESPYRO Flight

Game terbang UAV di browser dengan PRIGATEIR sebagai pesawat pemain. Proyek ini berdiri sendiri. Model, livery, dan tema berasal dari ESPYRO Base.

**Status:** tahap 0 dari 4. Yang sudah ada adalah hangar: semua bidang kendali, gimbal, pintu payload, dan propeller bisa digerakkan. Pesawat belum bisa diterbangkan.

## Menjalankan

```powershell
pnpm install
pnpm dev        # http://localhost:5173, alamat untuk HP di jaringan yang sama ikut tampil
```

| Perintah | Kegunaan |
| :--- | :--- |
| `pnpm build` | Periksa tipe, lalu buat `dist/` yang siap diunggah sebagai situs statis |
| `pnpm test` | Uji campuran kendali, pintu payload, dan model pesawat |
| `pnpm test:page` | Uji halaman di browser sungguhan, jalankan `pnpm build` dulu |
| `pnpm bake` | Buat ulang model dan livery dari ESPYRO Base di `../ESPYRO-BASE` |

## Kendali di hangar

| Aksi | Keyboard | Sentuh |
| :--- | :--- | :--- |
| Hidung naik, turun | S, W | Stik ke bawah, ke atas |
| Miring kiri, kanan | A, D | Stik ke samping |
| Yaw kiri, kanan | Q, E | Slider Yaw |

## Yang perlu diketahui tentang model

- Letak engsel aileron dan ruddervator adalah perkiraan dari bentuk sayap dan ekor. STL tim tidak mencatatnya.
- Gimbal, skid, dan pintu payload dirancang untuk game. Model tim belum memuatnya.
- `public/prigateir.glb` hanya berisi kulit luar. Siapa pun yang membuka situs yang dipublikasikan bisa mengunduh berkas ini.
