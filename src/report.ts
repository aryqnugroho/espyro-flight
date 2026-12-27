/** Tells the player why a page could not start. */
export function report(what: string) {
  return (error: unknown) => {
    console.error(error);
    const status = document.getElementById('status')!;
    document.getElementById('loading')!.hidden = false; status.classList.add('failed');
    status.textContent = document.createElement('canvas').getContext('webgl2')
      ? `${what} gagal dimuat. Periksa koneksi, lalu muat ulang halaman.`
      : 'Browser ini tidak bisa menampilkan 3D (WebGL 2). Coba Chrome, Edge, Firefox, atau Safari versi terbaru.';
  };
}
