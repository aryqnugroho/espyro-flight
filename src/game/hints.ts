import { Vector3 } from 'three';
import type { Crash, Flight, Landing } from '../flight/flight';
import { WEAK, type Link } from '../flight/link';
import type { Mission } from '../missions/missions';
import { FIELD, TOUCHDOWN } from '../world/terrain';

const number = (digits: number) => { const f = new Intl.NumberFormat('id', { minimumFractionDigits: digits, maximumFractionDigits: digits }); return (x: number) => f.format(x).replace('-', '−'); };
export const whole = number(0), tenth = number(1);
export const distance = (m: number) => (m < 995 ? `${whole(Math.round(m / 10) * 10)} m` : `${tenth(m / 1000)} km`);

/** One line of help for the moment, or nothing. `airborne` counts seconds since the launch, `white` the white PAPI lamps, `task` is what the mission would say. */
export function hint(f: Flight, airborne: number, launched: boolean, touch: boolean, white: number, link: Pick<Link, 'pilot' | 'countdown' | 'strength'>, task = ''): string {
  if (f.phase === 'rail') return launched ? '' : `${touch ? 'Seret sisi kanan layar' : 'Seret layar'} untuk melihat sekitar.`;
  if (f.phase !== 'air') return '';
  if (link.pilot === 'failsafe') return 'Sinyal hilang. RTL membawa pesawat pulang.';
  if (link.pilot === 'rtl') return touch ? 'RTL aktif. Geser stik untuk mengambil alih.' : 'RTL aktif. Tekan W, A, S, atau D untuk mengambil alih.';
  if (link.countdown > 0) return `Sinyal hilang. RTL mulai dalam ${Math.ceil(link.countdown)} detik.`;
  if (f.speed < 1.12 * f.stallSpeed && f.above > 3) return 'Kecepatan rendah. Tambah gas atau turunkan hidung.';
  if (link.strength < WEAK) return 'Sinyal melemah. Berbaliklah ke landasan.';
  if (launched && airborne < 5) return 'Pesawat menanjak sendiri.';
  if (airborne < 11) return touch ? 'Geser stik kiri untuk berbelok, tarik ke bawah untuk naik.' : 'A dan D berbelok, S naik, W turun.';
  if (airborne < 16) return touch ? 'Slider kanan mengatur gas.' : 'Shift menambah gas, Z mengurangi.';
  const away = f.position.z - TOUCHDOWN.z, aside = Math.abs(f.position.x - FIELD.x);
  if (away > 0 && away < 950 && aside < 30 + away * 0.25 && Math.abs(f.heading) < 0.7 && f.position.y < 180) {
    if (away < 90 && f.position.y - FIELD.height < 9) return 'Gas ke nol, biarkan pesawat turun sendiri.';
    if (white > 2) return 'Terlalu tinggi. Kurangi gas dan turunkan hidung.';
    if (white < 2) return 'Terlalu rendah. Naik sampai dua lampu putih.';
    return 'Jalur pas. Ikuti bingkai kuning ke landasan.';
  }
  return task;
}

/** What to do next in the mission. The colours are explained on the first two points only. */
export function advice(m: Mission | null, away: number, gimbal: boolean, touch: boolean): string {
  if (!m) return '';
  if (m.done) return 'Semua titik selesai. Pulang dan daratkan dari selatan.';
  if (!gimbal && away < 700) return touch ? 'Titik sudah dekat. Buka Kamera Gimbal dengan tombol kamera.' : 'Titik sudah dekat. Tekan G untuk Kamera Gimbal.';
  if (m.number > 2) return '';
  if (away >= 700) return m.number === 1 ? 'Ikuti panah kuning ke titik 1, tandanya bintang kuning.' : '';
  return touch ? 'Terpal oranye atau merah: lepas paket. Biru: lapor.' : 'Terpal oranye atau merah: Spasi untuk melepas paket. Biru: T untuk lapor.';
}

export interface Report { title: string; text: string; facts: [string, string][] }
const FAILED: Record<Crash, [string, string]> = {
  water: ['Tercebur ke air', 'Jaga ketinggian di atas air, dan tambah gas sebelum pesawat turun.'],
  hard: ['Turun terlalu keras', 'Tarik hidung naik sedikit tepat sebelum menyentuh landasan.'],
  bank: ['Sayap menyentuh lebih dulu', 'Ratakan sayap sebelum pesawat dekat dengan tanah.'],
  nose: ['Menukik ke tanah', 'Angkat hidung lebih awal, dan jaga kecepatan saat berbelok.'],
  fast: ['Terlalu cepat', 'Tutup gas lebih awal. Kecepatan yang nyaman untuk mendarat sekitar 65 km/jam.'],
  obstacle: ['Menabrak pohon atau bangunan', 'Beri jarak lebih saat terbang rendah.'],
};
export const crashed = (why: Crash): Report => ({ title: FAILED[why][0], text: FAILED[why][1], facts: [] });

export function landed(l: Landing, end: Vector3): Report {
  const inside = (x: number, z: number) => Math.abs(x - FIELD.x) < FIELD.width / 2 && Math.abs(z - FIELD.z) < FIELD.length / 2;
  const aside = Math.abs(l.x - FIELD.x), on = inside(l.x, l.z), stayed = inside(end.x, end.z), soft = l.sink < 1.2, level = Math.abs(l.bank) < 0.14;
  const title = !on ? 'Mendarat di luar landasan' : soft && level && aside < 3 && stayed ? 'Mendarat mulus' : 'Mendarat di landasan';
  const text = !on ? 'Pesawat selamat. Coba luruskan dengan garis tengah sejak jauh.'
    : !stayed ? 'Pesawat meluncur keluar landasan. Datang lebih lurus atau lebih pelan.'
    : !soft ? 'Turunnya agak keras. Tarik hidung naik sedikit di atas landasan.'
    : !level ? 'Sayap masih miring saat menyentuh. Ratakan lebih awal.'
    : aside >= 3 ? 'Turunnya halus. Berikutnya, incar garis tengah.' : 'Halus, rata, dan dekat garis tengah.';
  const facts: [string, string][] = [['Laju turun', `${tenth(l.sink)} m/dtk`], ['Kemiringan sayap', `${whole(Math.abs(l.bank) * 57.3)}°`], ['Kecepatan sentuh', `${whole(l.speed * 3.6)} km/jam`]];
  if (on) facts.push(['Dari garis tengah', `${tenth(aside)} m`]);
  return { title, text, facts: [...facts, ['Jarak seluncur', `${whole(l.slide)} m`]] };
}
