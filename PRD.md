# PRD: Tahap 6, mode AUTO dan Ground Station

Dokumen ini untuk AI agent yang melanjutkan ESPYRO Flight, dan untuk owner yang menilai hasilnya. Titik awalnya commit `3214d39`. Tahap 0 sampai 5 sudah selesai, Tahap 6 belum dimulai.

**Urutan membaca:** `AGENTS.md`, lalu dokumen ini, lalu `README.md` untuk cara bermain. Bila ada yang bertentangan, urutan yang berlaku adalah pesan terbaru owner, `AGENTS.md`, lalu dokumen ini.

**Tanda di dokumen ini**

- **[Owner]** sudah diputuskan owner. Jangan diubah tanpa bertanya.
- **[Usulan]** pilihan awal yang belum dinilai owner. Boleh disesuaikan bila ada alasan teknis, lalu sebutkan di laporan.

## 1. Tujuan

Pemain bisa menyusun misi waypoint di laptop pit, menerbangkannya secara otomatis, lalu memantau pesawat dari laptop seperti memakai Mission Planner.

Alur utamanya:

1. Buka Ground Station dan susun waypoint di peta.
2. Tekan `Upload Mission`. Rencana diperiksa dulu.
3. Tekan `Auto Takeoff`. Pesawat meluncur dan kamera pindah ke pesawat.
4. Tekan `L` untuk kembali ke laptop. Penerbangan terus berjalan, data dan live cam tampil di sana.
5. Pesawat menyelesaikan misi dan mendarat sendiri, lalu laporannya muncul.

### Di luar lingkup

- Mengubah tampilan layar yang sudah ada, model terbang, peta, pesawat, atau syarat bintang.
- MAVLink, koneksi ke pesawat sungguhan, server, akun, dan penyimpanan online.
- Publikasi, push, atau menambah remote.
- Impor dan ekspor berkas misi, lebih dari satu rencana tersimpan, dan perintah AUTO di luar bagian 3.

## 2. Aturan tema: tambah, jangan rombak

Owner sudah menilai dan menerima gaya sekarang. Fitur baru harus terlihat seperti bagian dari game yang sama. **Mengerjakan sebuah fitur bukan izin untuk mendesain ulang layar lain.**

### 2.1 Sumber gaya

- Gaya game adalah yang ada di `src/style.css` dan `src/game/game.css` sekarang.
- `D:\ESPYRO-BASE\DESIGN.md` hanya sumber identitas: warna, font, logo, dan bintang empat sudut. Aturannya tentang panel putih, bento, dan larangan kaca dibuat untuk aplikasi web ESPYRO Base. Jangan "memperbaiki" game agar mengikuti aturan itu.
- Skill, plugin, atau panduan desain umum boleh dipakai untuk memeriksa kontras, fokus keyboard, dan ukuran sentuh. Sarannya untuk mengganti palet, font, bentuk, atau tata letak tidak berlaku di sini.

### 2.2 Yang terkunci

Perubahan pada bagian ini butuh persetujuan owner lebih dulu, termasuk perubahan kecil yang terasa lebih bagus. Tombol dan mode baru yang disebut di bagian 3 dan 4 boleh ditambahkan dengan gaya yang sudah ada.

| Bagian | Bentuk yang sudah disetujui | Tempat |
| :--- | :--- | :--- |
| Warna | Navy `#16497b`, hangar `#0a1e33`, kuning `#f2c900`, putih, dan token lain di `:root` | `src/style.css` |
| Font | Sora untuk judul dan angka, Inter untuk teks. Tidak ada font ketiga | `src/style.css`, `src/game/main.ts` |
| Logo | Berkas asli tim. Tidak diwarnai ulang, digambar ulang, diberi efek, atau ditempeli tulisan | `public/brand/` |
| Main menu | Pilihan ditulis di dinding hangar mengikuti perspektif, logo lengkap di kirinya, pesawat di depan, bar kuning miring untuk pilihan aktif | `src/game/title.ts`, `#sign` |
| Hangar | Judul besar di bar navy, pilihan pandangan di bar miring, panel gimbal di kanan | `.wall`, `#views`, `#bench` |
| Pilihan misi | Satu dock rendah, pesawat tetap terlihat | `#menu`, `#dock` |
| HUD | Kompas pita tanpa kotak ala War Thunder, `AS`, `ALT`, `THR`, `LINK` langsung di atas gambar | `src/game/compass.ts`, `#bar`, `#gauges` |
| Perpindahan tempat | Sapuan navy bertepi kuning, bukan kamera berjalan | `sweep()` dan `settle()` di `src/game/game.ts`, `#sweep` |

### 2.3 Aturan untuk layar baru

1. **Panel:** kaca navy `--glass`, atau `--glass-dense` bila isinya banyak dibaca. Teks putih, teks kedua `--dim`. Tidak ada panel putih, kecuali alas logo.
2. **Bentuk:** radius `--panel` untuk panel dan `--field` untuk blok di dalamnya. Tombol berbentuk pil setinggi minimal 44 px.
3. **Bar miring dan Sora 800 huruf besar** hanya untuk nama tempat dan pilihan tempat atau tab. Tabel, data, dan tombol aksi tetap polos.
4. **Kuning** hanya untuk tujuan atau waypoint aktif, mode aktif, dan satu tombol langkah berikutnya. Peringatan sinyal yang sudah ada tetap seperti sekarang.
5. **Warna baru tidak ditambahkan.** Kesalahan ditandai dengan ikon dan kalimat, bukan merah. Horizon buatan memakai garis putih bertepi gelap, bukan bidang biru dan cokelat.
6. **Tidak ada** `backdrop-filter`, gradien hias, glow, emoji, atau bayangan hitam.
7. **Bahasa:** nama fitur, tombol, judul, dan label data memakai istilah penerbangan bahasa Inggris. Kalimat penjelas, petunjuk, dan pesan kesalahan memakai bahasa Indonesia. Tanpa em dash.
8. **Gerak:** pakai `sweep()` dan `--ease`. Semua gerak hias berhenti pada `prefers-reduced-motion`.
9. **Keterbacaan:** kontras minimal 4,5:1 di depan awan dan tanah, fokus keyboard terlihat, dan tidak ada gulir ke samping pada lebar 390 px.

### 2.4 Cara menjaga tema saat bekerja

- Tulis gaya baru di bagian tersendiri di akhir bagian desktop `src/game/game.css`, dengan pemilih yang diawali `#gcs`. Jangan mengubah gaya elemen umum seperti `button`, `dialog`, atau `:root` demi satu layar.
- Pakai ulang yang sudah ada: `.big`, `.primary`, `.pair`, `.sheet`, `kbd`, `keyed()` untuk nama tombol, dan pola `#eye` untuk jendela kamera.
- Sebelum mulai, jalankan `pnpm build` dan `pnpm test:page`, lalu salin `tests/out/` ke folder sementara. Setelah selesai, bandingkan gambar main menu, pilihan misi, hangar, HUD, Pause, dan hasil. Selain tambahan yang diminta di bagian 3 sampai 5, gambar itu harus tetap sama.
- Bila sebuah kebutuhan memang bertabrakan dengan aturan ini, berhenti dan tanyakan ke owner dengan gambar sebelum dan sesudah. Jangan memutuskan sendiri.

## 3. Mode AUTO

### Perintah [Owner]

| Perintah | Isi | Perilaku |
| :--- | :--- | :--- |
| `Takeoff` | Ketinggian | Selalu pertama. Launch dari launcher ke utara, menanjak lurus, lalu lanjut |
| `Waypoint` | Posisi, ketinggian | Mengikuti garis dari titik sebelumnya, bukan sekadar mengarah ke titik |
| `Loiter` | Posisi, ketinggian, jumlah putaran | Berputar mengelilingi titik, lalu lanjut |
| `Payload Drop` | Posisi, ketinggian | Payload dilepas saat perkiraan titik jatuh mencapai target |
| `Land` | Tidak ada | Selalu terakhir. Masuk dari selatan, throttle ditutup, belly landing di runway |
| `Survey Grid` | Area, arah, jarak jalur, ketinggian | Alat di editor yang membuat rangkaian `Waypoint` bolak-balik |

### Kebutuhan

- **A1.** Autopilot berada di `src/flight/auto.ts`, tidak menggambar apa pun, dan bisa diuji tanpa browser. Hasilnya `Controls`, sama seperti `homeward()` di `src/flight/link.ts`, sehingga pesawat terbang dengan model fisika yang sama. Tidak ada pesawat yang dipindahkan paksa.
- **A2.** Pemilih mode menjadi `FBWA`, `Manual`, `AUTO`, `RTL`. `AUTO` tidak bisa ditekan sebelum ada rencana yang di-upload. Bila ditekan saat pesawat sudah terbang, `Takeoff` dilewati.
- **A3.** Stik tidak membatalkan AUTO. Pemain keluar dengan memilih mode lain. Gimbal, Report, dan Drop Payload tetap bisa dipakai pemain.
- **A4.** Sinyal hilang 10 detik tetap memicu RTL. Setelah sinyal pulih, AUTO dilanjutkan dari perintah yang sedang berjalan.
- **A5.** Misi tanpa `Land` berakhir dengan RTL dan berputar di atas lapangan.
- **A6.** `Land` membatalkan pendaratan dan mencoba lagi bila pesawat belum lurus atau terlalu tinggi. [Usulan] Setelah tiga kali gagal, pesawat RTL dan pemain diberi tahu.
- **A7.** `Payload Drop` memakai `Fall` lewat cara yang sama dengan `sortie.aim()`, supaya angin dan waktu buka pintu ikut dihitung. Target berikutnya menunggu payload baru siap.
- **A8.** Pada Engine-Out Landing, `AUTO` tidak tersedia.
- **A9. Hasil hanya laporan [Owner].** Sekali AUTO dipakai dalam sebuah misi, percobaan itu tidak memberi bintang, rekor, atau ghost, walau pemain mengambil alih setelahnya. Layar hasil menulis `Diterbangkan dengan AUTO, tanpa bintang dan rekor.` Tanda ini hilang saat misi dimulai lagi.

### Nilai awal [Usulan]

Angka ini titik mulai untuk disetel dengan pilot simulasi di unit test, bukan data tim.

| Hal | Nilai |
| :--- | :--- |
| Kecepatan jelajah | 26 m/dtk, sama dengan RTL |
| Ketinggian bawaan dan batasnya | 100 m di atas runway, 30 sampai 200 m |
| Waypoint dianggap tercapai | Dalam 40 m, atau setelah melewati garis tegak lurus di titik itu |
| Radius Loiter | 120 m |
| Banyak perintah | Paling banyak 60, termasuk hasil Survey Grid |

## 4. Ground Station

### Membuka dan menutup

- **G1.** Laptop yang dimaksud adalah laptop di **tenda pit** (`buildPit()` di `src/world/airfield.ts`), bukan laptop di meja hangar.
- **G2.** [Usulan] Tombol `Ground Station` berada di kanan atas layar pilihan misi, di sebelah `Settings`. Main menu di dinding hangar tidak ditambah pilihan karena tempatnya sudah pas. Di HP ditulis `GCS`.
- **G3.** Saat terbang, `L` atau tombol di sebelah tombol kamera membuka dan menutup Ground Station. Perpindahan memakai `sweep()`. Ini menggantikan gagasan lama tentang kamera yang berjalan ke laptop.
- **G4.** Membuka Ground Station **tidak menjeda** penerbangan. `Esc` saat terbang kembali ke pesawat, dan di darat kembali ke pilihan misi. Bila tab browser disembunyikan, game tetap dijeda seperti sekarang.
- **G5.** Bila dibuka dari mode Manual, pesawat pindah ke FBWA agar tidak jatuh tanpa pilot. Pilihan mode yang tersimpan di Settings tidak ikut berubah.

### Tab Plan

- **G6.** Peta memakai gambar tanah yang sudah dimuat. Klik menambah waypoint, seret memindahkannya, dan tombol `Delete` menghapus yang dipilih. Peta bisa digeser dan diperbesar.
- **G7.** Tabel perintah menampilkan nomor, perintah, ketinggian, dan jumlah putaran. Semua yang bisa dilakukan dengan menyeret di peta juga bisa dilakukan dari tabel dengan keyboard.
- **G8.** Total jarak dan perkiraan waktu selalu terlihat. Ada `Survey Grid`, `Clear`, dan `Upload Mission`.
- **G9.** `Load from Mission` mengisi rencana dari misi terpilih: titik target, gate, atau area survey. Warna terpal belum diketahui pemain, jadi `Payload Drop` tidak dipasang otomatis.
- **G10.** Pemeriksaan sebelum Upload mencakup urutan perintah, batas peta, perkiraan sinyal, tinggi di atas tanah sepanjang garis, dan ruang untuk approach. Kesalahan ditulis di baris perintahnya, dengan cara memperbaikinya.
- **G11.** Rencana yang sedang diterbangkan AUTO tidak bisa diganti sampai pemain memilih mode lain.
- **G12.** Satu rencana disimpan di `localStorage` dan diperiksa saat dibaca, mengikuti pola `src/game/progress.ts`. Data yang rusak menghasilkan rencana kosong, bukan game yang gagal dibuka.

### Tab Fly Data

- **G13.** Live cam dari pesawat, dengan pilihan `FPV` dan `Gimbal`. Di atasnya ada horizon, pitch ladder, `AS`, `ALT`, `HDG`, mode, dan link.
- **G14.** Peta menampilkan posisi pesawat, jejak terbang, rute, dan waypoint aktif.
- **G15.** Data: perintah aktif dan jarak ke sana, `GS`, `VS`, `THR`, `LINK`, jarak ke runway, waktu terbang, dan status payload.
- **G16.** Tombol: `Auto Takeoff` di darat. Saat terbang ada `AUTO`, `RTL`, `Report`, `Drop Payload`, dan `Aircraft View`.
- **G17.** `Auto Takeoff` meluncurkan pesawat, lalu kamera otomatis pindah ke Chase [Owner].
- **G18.** Saat link lemah, live cam berbintik seperti kamera gimbal sekarang. Saat link putus, tertulis `NO LINK` dan data terakhir dibekukan.

### Tata letak [Usulan]

```
Desktop                                      HP tegak
+-----------+---------------------------+    +----------------+
| GROUND STATION   [PLAN] [FLY DATA]    |    | GCS  tab  Back |
+---------------------------+-----------+    +----------------+
|                           | tabel     |    | peta atau      |
| peta (Plan)               | atau data |    | live cam       |
| live cam (Fly Data)       |           |    +----------------+
|                           | tombol    |    | tabel, data,   |
+---------------------------+-----------+    | tombol         |
```

Tulisan `GROUND STATION` dan tab memakai gaya bar miring seperti di hangar. Kredit peta (OpenStreetMap, Overture Maps, Copernicus, SRTM) wajib terlihat di dekat setiap peta di layar ini.

## 5. Hal yang mudah salah

Ini hasil membaca kode pada commit awal. Periksa lagi bila kodenya sudah berubah.

- `open()` di `game.ts` mengatur `playing = false`, jadi Ground Station tidak boleh dibuka sebagai dialog seperti menu. Buat sebagai `<section>` seperti `#hangar`.
- Pendengar keyboard di `window` membaca huruf dan Spasi selama `playing`. Mengetik angka di tabel tidak boleh melepas payload, mengganti kamera, atau mengubah throttle lewat `Input`.
- `Link.toggle()` dan `Link.update()` hanya mengenal kembali ke `player`. AUTO perlu diingat supaya bisa dilanjutkan setelah sinyal pulih.
- `sortie.onDone` langsung memanggil `progress.add()`, dan itu juga menyimpan ghost. Semua jalan ini harus melewati pemeriksaan A9.
- Di Free Flight, terbang dalam 250 m dari bintang memulai misi sendiri. AUTO tidak boleh memicunya.
- `sortie.sighted()` dan `views.onboard` bergantung pada kamera aktif. Report dari Ground Station harus memakai kamera live cam.
- `drawPlan()` menghitung skala dan pusat peta di dalam fungsinya. Pisahkan menjadi perhitungan bersama yang juga bisa mengubah klik menjadi meter, tanpa mengubah hasil gambar peta yang ada.
- Atas peta adalah arah runway, 11° di timur utara sebenarnya. Heading di layar harus ditambah `NORTH`.
- Tenda dan isinya digabung menjadi satu mesh. Layar laptop yang bergambar butuh mesh sendiri, berarti satu draw call lagi.
- Aturan `AGENTS.md` tentang pangkalan di sekitar lapangan juga berlaku di peta Ground Station: tidak ada keterangan apa pun tentangnya. [Usulan] Posisi ditulis sebagai jarak dan arah dari runway, bukan lintang dan bujur.

## 6. Batas teknis

- Tanpa dependensi baru, tanpa server, dan tanpa permintaan ke host lain.
- 120 draw call dan 9 ms per frame pada 1920x1080 di MX230. Pengukuran terakhir: 60 fps dengan paling banyak 107 draw call. Batas waktunya sudah terpakai habis.
- Saat Ground Station terbuka hanya live cam yang dirender dalam 3D, tidak ditambah pemandangan penuh. Pada tab Plan di darat, 3D cukup digambar sekali atau tidak sama sekali.
- `src/flight/` hanya memakai kelas matematika dari Three.js.
- `id` misi, format bintang tersimpan, dan syarat bintang tidak berubah.

## 7. Urutan kerja

Satu commit lokal untuk tiap paket. Jangan mulai paket berikutnya sebelum ujinya lolos. Setelah paket 4, berhenti supaya owner bisa menilai.

1. **Autopilot:** `src/flight/auto.ts`, pemeriksaan rencana, dan `tests/auto.test.ts`.
2. **Mode AUTO di game:** `Link`, pemilih mode, petunjuk, dan aturan tanpa bintang.
3. **Plan:** layar Ground Station, peta, tabel, Upload, dan penyimpanan.
4. **Fly Data:** live cam, HUD, jejak, laporan, layar laptop di tenda, lalu `README.md` dan `AGENTS.md`.

## 8. Selesai bila

**Unit test**

- Auto Takeoff sampai berhenti di runway berhasil dengan angin pada sedikitnya empat waktu mulai yang berbeda, tanpa crash.
- Semua waypoint dilewati, putaran Loiter sesuai, dan Survey Grid menutup seluruh area.
- `Payload Drop` jatuh paling jauh 10 m dari target, sama dengan batas `ON TARGET`.
- Sinyal hilang lalu pulih melanjutkan perintah yang benar.
- Rencana yang salah dan data tersimpan yang rusak ditolak.

**Uji halaman**, skenario baru `gcs` di `tests/game-page.mjs`

- Susun waypoint, Upload, Auto Takeoff, kamera pindah ke pesawat, `L` kembali ke laptop, lalu ambil alih dengan FBWA.
- Pesawat tetap bergerak selama Ground Station terbuka.
- Mengetik di tabel tidak menggerakkan pesawat.
- Bintang dan rekor tidak bertambah setelah AUTO.
- `fits()` lolos di desktop, HP tegak, dan HP mendatar.

**Pemeriksaan akhir**

- `pnpm build`, `pnpm test`, dan seluruh `pnpm test:page` lolos. Unit test dan uji halaman tidak dijalankan bersamaan, karena browser membebani komputer dan uji angin pernah melewati batas waktunya.
- Gambar di `tests/out/` dilihat satu per satu dan dibandingkan dengan gambar awal menurut bagian 2.4.
- Draw call dan waktu frame diukur saat terbang dan saat Ground Station terbuka.
- Laporan ke owner berbahasa Indonesia dan menyebut apa yang berubah, apa yang belum, serta setiap [Usulan] yang diganti.

## 9. Pertanyaan untuk owner

Pekerjaan bisa dimulai dengan usulan di atas, karena kedua hal ini mudah diubah belakangan.

1. Apakah tombol `Ground Station` cukup di layar pilihan misi, atau harus ada juga di main menu dinding hangar?
2. Apakah batas ketinggian 30 sampai 200 m sesuai dengan kebiasaan terbang tim?
