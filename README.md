# RuneGesture

**Game sandbox 3D first-person dengan jurus yang dipicu gestur tangan dari webcam.** Tangan karakter mengikuti pose pemain. Jurus bisa membuka dinding, menjatuhkan penyangga bangunan, menumbangkan pohon, dan mengubah permukaan medan yang diinjak.

RuneGesture menggabungkan computer vision real-time, animasi karakter, dan fisika game dalam aplikasi TypeScript yang berjalan di browser.

![Tebasan Rune membuka dinding sasaran dalam Ujian Rune](docs/playtest-preview.png)

## Mulai bermain

Siapkan **Node.js 22.12+** pada jalur 22.x atau versi LTS yang lebih baru, npm, serta Chrome atau Edge dengan WebGL 2. Webcam digunakan untuk kontrol gestur. Semua jurus juga bisa dipicu lewat keyboard.

```sh
git clone https://github.com/Ikhsanfadlie17/runegesture.git
cd runegesture
npm ci
npm run dev
```

Buka alamat yang ditampilkan Vite, biasanya `http://localhost:5173`. Di Windows PowerShell, gunakan `npm.cmd` jika perintah `npm` diblokir oleh kebijakan eksekusi skrip. Akses webcam membutuhkan localhost atau HTTPS.

1. Klik **Aktifkan kamera**, lalu izinkan browser membaca webcam.
2. Pilih **Kalibrasi tebasan**. Tahan kepalan secara tegak, miringkan ke samping, lalu buka telapak. Ambang kemiringan disimpan di browser yang sama.
3. Pilih **Masuk arena** untuk bermain bebas atau **Mulai Ujian Rune** untuk mengejar tiga sasaran dalam 75 detik.
4. Bidik dengan mouse dan tekan **F** untuk mengunci bidikan sebelum mengangkat tangan. Tekan **Esc** untuk jeda dan mengakses **Reset arena**.

### Kontrol

**WASD** untuk bergerak, **mouse** untuk membidik, **Spasi** untuk melompat, dan **Shift** untuk berlari. Jika pointer lock tidak tersedia, tombol panah menggerakkan kamera.

| Tombol | Gestur | Jurus |
|---|---|---|
| `1` | Kepal, lalu buka telapak | Bola Bara |
| `2` | Tahan telunjuk ke atas | Gelombang Rune |
| `3` | Tahan tanda V | Perisai Rune |
| `4` | Tahan kepalan sampai petunjuk muncul, lalu miringkan ke samping | Tebasan Rune |
| `5` | Tahan jempol ke atas | Hentakan Batu |
| `6` | Tahan jempol ke bawah | Hujan Bara |
| `7` | Tahan jempol, telunjuk, dan kelingking terbuka | Pecah Es |

Jurus memiliki ancang-ancang dan biaya mana. Tabrakan dan kerusakan diterapkan setelah pelepasan. Suara sintetis memberi umpan balik saat ancang-ancang, pelepasan, dan benturan. Tombol **Suara aktif** bisa dipakai untuk mematikannya.

### Ujian Rune

Tiga sasaran bertanda bisa diselesaikan dalam urutan bebas. **Buka dinding di balik pintu bangunan tengah, jatuhkan atap menara di kiri, dan buat kawah di lingkaran biru.** Setiap sasaran bernilai 1.000 poin. Jika ketiganya selesai tepat waktu, skor mendapat bonus 10 poin per detik utuh yang tersisa dan bonus mana sebesar 250 dikurangi mana yang terpakai, dengan minimum nol.

## Cara sistem bekerja

| Komponen | Implementasi |
|---|---|
| Pembacaan tangan | MediaPipe Gesture Recognizer menghasilkan kelas pose dan 21 titik tangan. |
| Pemetaan jurus | TypeScript menggabungkan urutan pose dan sudut relatif pergelangan. Mesin status menerapkan ancang-ancang, biaya mana, dan cooldown. |
| Tampilan dan animasi | Three.js merender arena serta model tangan beruas. Tangan mengikuti hasil pelacakan, lalu memakai animasi jurus saat ancang-ancang dan pelepasan. |
| Fisika | Rapier menghitung tabrakan dan gerak pecahan. Graf penyangga menentukan bagian bangunan yang jatuh. Bentuk medan dan tabrakannya diperbarui bersama setelah erosi. |
| Suara dan proses build | Web Audio membuat efek suara. Vite menjalankan server pengembangan dan membuat bundle produksi. |

**Webcam → pose dan koordinat tangan → aturan gestur → pelepasan jurus → efek dan perubahan arena.** Model dan WebAssembly disajikan bersama aplikasi. Frame webcam diproses pada perangkat pemain.

## Playtest dan evaluasi Data Science

1. Aktifkan kamera dan buka **Data uji gestur**. Pilih jurus yang ingin diuji, lalu tekan **Rekam**.
2. Gunakan **Tandai uji** atau tekan **T** saat bermain tepat sebelum melakukan setiap gestur. Beri jeda 2,5 detik antarpercobaan. Rekam segmen **Gerakan biasa** untuk mengukur pemicu yang tidak disengaja.
3. Hentikan rekaman, lalu pilih **Unduh JSON**. Pisahkan berkas tiap pemain ketika menguji kemampuan sistem pada orang yang berbeda.

Skema JSON versi 3 memuat `frames` dengan label, sudut, dan koordinat ternormalisasi, `events` untuk penanda uji, deteksi, ancang-ancang, pelepasan, dan benturan, serta `summary` dengan metrik berikut.

| Metrik | Definisi |
|---|---|
| Keberhasilan per jurus | Deteksi pertama dalam jendela maksimum 2,5 detik cocok dengan jurus pada penanda. Percobaan tanpa deteksi tetap dihitung. |
| Deteksi tidak disengaja per menit | Jumlah jurus yang terdeteksi saat labelnya **Gerakan biasa**, dibagi durasi segmen tersebut dalam menit. |
| P95 ancang-ancang webcam | Persentil ke-95 durasi dari diterimanya gestur oleh game hingga pelepasan. Durasi ini mencakup animasi ancang-ancang dan cocok untuk mengevaluasi respons gameplay. |

Ekspor berisi koordinat dan kejadian permainan. Rekaman mentah webcam tetap di luar berkas. Angka evaluasi pemain diperoleh dari sesi yang benar-benar direkam.

## Pengujian dan batas prototipe

```sh
npm test
npm run build
npm run preview
```

Tes otomatis mencakup pengenalan urutan gestur, kalibrasi tebasan, mana dan cooldown, tabrakan setelah kerusakan, sasaran dan skor Ujian Rune, serta ringkasan playtest. Medan berbasis ketinggian mendukung kawah dan erosi. Pengenalan kamera melacak satu tangan pada satu waktu.

### Atribusi

Model [MediaPipe Gesture Recognizer](https://huggingface.co/litert-community/MediaPipe-GestureRecognizer) berasal dari Google dan didistribusikan dengan [lisensi Apache 2.0](public/models/LICENSE.txt).
