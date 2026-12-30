import { WIDTH } from './roads';
import { riverNear } from './river';
import { landHeight } from './terrain';

/** Height of a road or rail: on the land, and in a low arch over the river. */
export function deckHeight(x: number, z: number) {
  const land = landHeight(x, z), r = riverNear(x, z); if (!r) return land;
  const t = Math.min(1, Math.max(0, (9 - r.out) / 15)); return land + 0.9 * t * t * (3 - 2 * t);
}
export interface Bridge { /** End over the west or north bank, direction of the way, length and width in metres. */ x: number; z: number; dx: number; dz: number; long: number; wide: number; kind: number; /** Place along the river. */ along: number; /** Distances from the start at which a pier stands in the water. */ piers: number[] }

/** Every place where a road or the railway crosses the river. */
export function findBridges(roads: number[][]): Bridge[] {
  const out: Bridge[] = [];
  for (const road of roads) {
    let inside: { x: number; z: number }[] = [];
    for (let i = 1; i + 3 < road.length; i += 2) {
      const [ax, az, bx, bz] = road.slice(i, i + 4), l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 1.5));
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n, r = riverNear(x, z);
        if (r && r.out < 5.5) { inside.push({ x, z }); continue; }
        close();
      }
    }
    close();
    function close() {
      const all = inside, a = all[0], b = all[all.length - 1]; inside = []; if (all.length < 8) return;
      const long = Math.hypot(b.x - a.x, b.z - a.z), mid = riverNear((a.x + b.x) / 2, (a.z + b.z) / 2); if (!mid || mid.out > -4 || long < 14 || long > 160) return; // a lane that only runs along the bank
      const dx = (b.x - a.x) / long, dz = (b.z - a.z) / long, spans = Math.max(1, Math.round(long / (road[0] === 5 ? 34 : 19)));
      out.push({ x: a.x, z: a.z, dx, dz, long, wide: WIDTH[road[0]], kind: road[0], along: mid.along, piers: Array.from({ length: spans - 1 }, (_, i) => ((i + 1) * long) / spans) });
    }
  }
  return out;
}
