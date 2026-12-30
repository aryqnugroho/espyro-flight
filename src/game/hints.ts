import { Vector3 } from 'three';
import type { FlightModel } from '../flight/airframes';
import type { Crash, Flight, Landing } from '../flight/flight';
import { WEAK, type Link } from '../flight/link';
import { Delivery, type Mission } from '../missions/missions';
import { Mapping } from '../missions/mapping';
import { CLOSE, Glide, LOW, Race, STEEP, Search, Survey, TALL } from '../missions/trials';
import { FIELD, TOUCHDOWN } from '../world/terrain';

const number = (digits: number) => { const f = new Intl.NumberFormat('id', { minimumFractionDigits: digits, maximumFractionDigits: digits }); return (x: number) => f.format(x).replace('-', '−'); };
export const whole = number(0), tenth = number(1);
export const distance = (m: number) => (m < 995 ? `${whole(Math.round(m / 10) * 10)} m` : `${tenth(m / 1000)} km`);

/** One line of help for the moment, or nothing. Names of keys stand in brackets. `airborne` counts seconds since the launch, `white` the white PAPI lamps, `task` is what the mission would say. During a race, a survey or a search the way to the strip does not matter, and without a motor the throttle does not. */
export function hint(f: Flight, airborne: number, launched: boolean, touch: boolean, white: number, link: Pick<Link, 'pilot' | 'countdown' | 'strength'>, task = '', mission: Mission | null = null, focused = false): string {
  const dead = mission instanceof Glide, trial = !!mission && !(mission instanceof Delivery); // who flies those knows the controls, and needs the task at once
  if (f.phase === 'rail') return launched || focused ? '' : `${touch ? 'Seret sisi kanan layar' : 'Seret layar'} untuk melihat sekitar.`;
  if (f.phase !== 'air') return '';
  if (link.pilot === 'failsafe') return 'Sinyal hilang. RTL membawa pesawat pulang.';
  if (link.pilot === 'auto') return 'AUTO aktif. Pilih FBWA, Manual, atau RTL untuk mengambil alih.';
  if (link.pilot === 'rtl') return touch ? 'RTL aktif. Geser stik untuk mengambil alih.' : 'RTL aktif. Tekan [W] [A] [S] [D] untuk mengambil alih.';
  if (link.countdown > 0) return `Sinyal hilang. RTL aktif dalam ${Math.ceil(link.countdown)} detik.`;
  if (f.speed < 1.12 * f.stallSpeed && f.above > 3) return dead ? 'Kecepatan rendah. Turunkan hidung.' : 'Kecepatan rendah. Tambah throttle atau turunkan hidung.';
  if (link.strength < WEAK) return 'Sinyal melemah. Berbaliklah ke runway.';
  if (!focused && launched && airborne < 5) return 'Pesawat menanjak sendiri.';
  if (!focused && airborne < 11 && !trial) return touch ? 'Geser stik kiri untuk berbelok, tarik ke bawah untuk naik.' : '[A] [D] berbelok, [S] naik, [W] turun.';
  if (!focused && airborne < 16 && !trial) return touch ? 'Slider kanan mengatur throttle.' : '[Shift] menambah throttle, [Z] mengurangi.';
  const away = f.position.z - TOUCHDOWN.z, aside = Math.abs(f.position.x - FIELD.x);
  if (!(trial && !dead && !mission.done) && away > 0 && away < 950 && aside < 30 + away * 0.25 && Math.abs(f.heading) < 0.7 && f.position.y < 180) {
    if (away < 90 && f.position.y - FIELD.height < 9) return dead ? 'Biarkan pesawat turun sendiri.' : 'Throttle idle, biarkan pesawat turun sendiri.';
    if (white > 2) return dead ? 'Terlalu tinggi. Belok kiri dan kanan untuk membuang ketinggian.' : 'Terlalu tinggi. Kurangi throttle dan turunkan hidung.';
    if (white < 2) return dead ? 'Agak rendah. Meluncurlah lurus ke runway.' : 'Terlalu rendah. Naik sampai dua lampu putih.';
    return 'Glide path pas. Ikuti bingkai kuning ke runway.';
  }
  return task;
}

/** What to do next in the mission. The colours are explained on the first two points only. */
export function advice(m: Mission | null, away: number, gimbal: boolean, touch: boolean, tilt = 0, above = 0): string {
  if (!m) return '';
  if (m instanceof Race) return m.done ? 'Semua gate selesai. Daratkan pesawat, atau pilih misi lain lewat Pause.' : m.next ? '' : 'Lewati gate kuning. Waktu berjalan sejak gate pertama.';
  if (m instanceof Survey) {
    if (m.done) return 'Semua petak terpotret. Pulang dan daratkan dari selatan.';
    if (tilt < STEEP) return touch ? 'Arahkan gimbal lurus ke bawah: buka Gimbal Camera, lalu seret ke atas.' : 'Arahkan gimbal lurus ke bawah: tahan [F].';
    if (away < 400 && above > TALL) return `Terlalu tinggi untuk foto. Turun ke bawah ${TALL} m.`; if (away < 400 && above < LOW) return `Terlalu rendah untuk foto. Naik ke atas ${LOW} m.`;
    return m.count ? '' : 'Terbang lurus di atas petak putih. Foto diambil sendiri.';
  }
  if (m instanceof Mapping) {
    if (m.done) return 'Sungai selesai dipetakan. Pulang dan daratkan dari selatan.';
    if (away > 700) return m.photos ? 'Kembali ke sungai. Bintang menunjuk petak yang belum terfoto.' : 'Terbang ke Sungai Welang di timur, sekitar 3 km dari runway.';
    if (tilt < STEEP) return touch ? 'Arahkan gimbal lurus ke bawah: buka Gimbal Camera, lalu seret ke atas.' : 'Arahkan gimbal lurus ke bawah: tahan [F].';
    if (above > TALL) return `Terlalu tinggi untuk foto. Turun ke bawah ${TALL} m.`; if (above < LOW) return `Terlalu rendah untuk foto. Naik ke atas ${LOW} m.`;
    return m.count > 1 ? '' : 'Ikuti alur sungai. Foto diambil sendiri dan saling menutup.';
  }
  if (m instanceof Search) {
    if (m.done) return 'Pesawat ditemukan. Pulang dan daratkan dari selatan.';
    return m.strength > 0.66 ? `Beacon dekat. Cari parasut oranye, lalu Report dari jarak ${CLOSE} m.` : m.time < 40 ? 'Berputar sampai beacon paling kuat, lalu terbang ke arah itu.' : '';
  }
  if (m instanceof Glide) return 'Motor mati. Jaga ketinggian untuk sampai ke runway.';
  if (!(m instanceof Delivery)) return '';
  if (m.done) return 'Semua target selesai. Pulang dan daratkan dari selatan.';
  if (!gimbal && away < 700) return touch ? 'Target sudah dekat. Buka Gimbal Camera.' : 'Target sudah dekat. Tekan [G] untuk Gimbal Camera.';
  if (m.number > 2) return '';
  if (away >= 700) return m.number === 1 ? 'Belok sampai bintang kuning ada di tengah kompas.' : '';
  return touch ? 'Terpal oranye atau merah: Drop Payload. Biru: Report.' : 'Terpal oranye atau merah: [Space] Drop Payload. Biru: [T] Report.';
}

export interface Report { title: string; text: string; facts: [string, string][] }
const FAILED: Record<Crash, [string, string]> = {
  water: ['Water Impact', 'Jaga ketinggian di atas air, dan tambah throttle sebelum pesawat turun.'],
  hard: ['Hard Impact', 'Tarik hidung naik sedikit tepat sebelum menyentuh runway.'],
  bank: ['Wingtip Strike', 'Sayap menyentuh tanah lebih dulu. Ratakan sayap sebelum pesawat dekat dengan tanah.'],
  nose: ['Nose-Down Impact', 'Pesawat menukik ke tanah. Angkat hidung lebih awal, dan jaga kecepatan saat berbelok.'],
  fast: ['Overspeed Touchdown', 'Tutup throttle lebih awal. Kecepatan yang nyaman untuk mendarat sekitar'],
  obstacle: ['Obstacle Collision', 'Pesawat menabrak pohon atau bangunan. Beri jarak lebih saat terbang rendah.'],
};
export const crashed = (why: Crash, { approach }: FlightModel): Report => ({ title: FAILED[why][0], text: why === 'fast' ? `${FAILED.fast[1]} ${approach.short - 1} m/s.` : FAILED[why][1], facts: [] });

export function landed(l: Landing, end: Vector3): Report {
  const inside = (x: number, z: number) => Math.abs(x - FIELD.x) < FIELD.width / 2 && Math.abs(z - FIELD.z) < FIELD.length / 2;
  const aside = Math.abs(l.x - FIELD.x), on = inside(l.x, l.z), stayed = inside(end.x, end.z), soft = l.sink < 1.2, level = Math.abs(l.bank) < 0.14;
  const title = !on ? 'Off-Runway Landing' : soft && level && aside < 3 && stayed ? 'Smooth Landing' : 'Runway Landing';
  const text = !on ? 'Pesawat selamat. Coba luruskan dengan centerline sejak jauh.'
    : !stayed ? 'Pesawat meluncur keluar runway. Datang lebih lurus atau lebih pelan.'
    : !soft ? 'Turunnya agak keras. Tarik hidung naik sedikit di atas runway.'
    : !level ? 'Sayap masih miring saat menyentuh. Ratakan lebih awal.'
    : aside >= 3 ? 'Turunnya halus. Berikutnya, incar centerline.' : 'Halus, rata, dan dekat centerline.';
  const facts: [string, string][] = [['Sink Rate', `${tenth(l.sink)} m/s`], ['Bank Angle', `${whole(Math.abs(l.bank) * 57.3)}°`], ['Touchdown Speed', `${tenth(l.speed)} m/s`]];
  if (on) facts.push(['Centerline Offset', `${tenth(aside)} m`]);
  return { title, text, facts: [...facts, ['Slide Distance', `${whole(l.slide)} m`]] };
}
