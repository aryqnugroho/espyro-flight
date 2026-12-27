import '@fontsource/sora/latin-600.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './style.css';
import { startHangar } from './hangar/hangar';

startHangar().catch((error: unknown) => {
  console.error(error);
  const status = document.getElementById('status')!;
  status.hidden = false; status.classList.add('failed');
  status.textContent = document.createElement('canvas').getContext('webgl2')
    ? 'Pesawat gagal dimuat. Periksa koneksi, lalu muat ulang halaman.'
    : 'Browser ini tidak bisa menampilkan 3D (WebGL 2). Coba Chrome, Edge, Firefox, atau Safari versi terbaru.';
});
