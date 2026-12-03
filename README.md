# RuneGesture

Arena latihan sihir first-person. Pemain mulai di tengah lapangan dengan bangunan, pepohonan, batu, bukit, dan gunung yang bisa dirusak. Tangan karakter tampil di layar, mengikuti pose yang dikenali kamera, dan memainkan animasi ancang-ancang serta pelepasan jurus.

## Menjalankan di Windows

Dari folder proyek, jalankan perintah berikut lalu buka alamat lokal yang ditampilkan Vite.

```powershell
npm.cmd ci
npm.cmd run dev
```

Gunakan Chrome atau Edge dan izinkan kamera ketika memilih **Aktifkan kamera**. Model dan WebAssembly MediaPipe disajikan oleh proyek. Pada versi web, penggunaan kamera memerlukan localhost atau HTTPS.

| Kontrol | Aksi |
|---|---|
| WASD, mouse | Bergerak dan membidik |
| Spasi, Shift | Lompat dan berlari |
| F | Kunci atau lepaskan arah bidikan sebelum mengangkat tangan |
| 1 atau kepal lalu buka telapak | Bola Bara |
| 2 atau tahan telunjuk ke atas | Gelombang Rune |
| 3 atau tahan dua jari V | Perisai Rune |
| 4 atau kepalkan tangan, lalu miringkan kepalan ke samping | Tebasan Rune |
| 5 atau tahan jempol mengarah ke atas | Hentakan Batu |
| 6 atau tahan jempol mengarah ke bawah | Hujan Bara |
| 7 atau tahan jempol, telunjuk, dan kelingking terbuka | Pecah Es |
| Esc | Jeda untuk mengakses kamera atau reset |

Untuk **Tebasan Rune**, bidik dinding terlebih dahulu. Kepalkan tangan di depan kamera hingga petunjuk miring muncul, lalu miringkan kepalan ke kiri atau kanan. Jurus mengunci sasaran saat ancang-ancang dimulai dan merusak bagian yang dilewati jalur tebasan.

## Data uji gestur

Aktifkan kamera dan buka **Data uji gestur**. Pilih gestur yang akan dicoba atau **Gerakan biasa**, lalu rekam satu sesi. Ekspor JSON memuat cap waktu relatif, label percobaan, pose, skor model, koordinat 21 titik tangan, dan kemiringan telapak ketika terdeteksi. Frame pemicu tebasan juga merekam arah ayunan. Video tidak disimpan. Simpan sesi tiap pemain secara terpisah supaya pengalaman pemain baru bisa dievaluasi.

Untuk evaluasi portofolio, uji sesi berlabel jurus dan sesi gerakan biasa secara terpisah. Laporkan keberhasilan per jurus dan aktivasi tak disengaja per menit. Untuk mengukur jeda dari gerakan hingga efek muncul, tandai saat gestur selesai dan saat efek terlihat pada rekaman demo.

## Verifikasi

```powershell
npm.cmd test
npm.cmd run build
```

Arena dibuat dengan Three.js dan fisika tabrakan dengan Rapier. Model [MediaPipe Gesture Recognizer](https://huggingface.co/litert-community/MediaPipe-GestureRecognizer) berasal dari Google dan didistribusikan dengan [lisensi Apache 2.0](public/models/LICENSE.txt).
