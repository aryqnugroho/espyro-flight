// The livery of SADYA NADYANTARA, drawn as vectors on flat maps of the airframe. Its shapes follow the owner's photograph of the real aircraft,
// its colours are the navy and yellow of the ESPYRO logo on white. The logos are the originals, only cropped.
// Maps in mm: wing, stabiliser from above (x by |z|), fin from the side (x by y), fuselage as x by the angle around its axis (0 = top, + = left, degrees).
// src/aircraft/livery.ts projects them with the same numbers.
export const MAPS = {
  wing: { x: [296, 612], v: [56, 1040] }, tail: { x: [1030, 1182], v: [0, 304] }, fin: { x: [990, 1182], v: [40, 264] }, body: { x: [0, 1106], v: [-180, 180] },
};
export const SIZES = { wingL: [768, 2048], wingR: [768, 2048], tail: [512, 1024], fin: [768, 896], body: [2048, 1536] };

/** Runs in the browser, so it may use nothing from outside. Returns [name, base64 of a webp] in two sizes. */
export async function livery({ MAPS, SIZES, word, mark }) {
  const NAVY = '#16497b', YELLOW = '#f2c900', out = [];
  const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; }, [WORD, MARK] = await Promise.all([load(word), load(mark)]);
  function sheet(name, map, draw) {
    const [w, h] = SIZES[name], big = document.createElement('canvas'); big.width = w * 2; big.height = h * 2;
    const g = big.getContext('2d'), [x0, x1] = map.x, [v0, v1] = map.v; g.imageSmoothingQuality = 'high';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w * 2, h * 2); g.scale(w * 2 / (x1 - x0), h * 2 / (v1 - v0)); g.translate(-x0, -v0); draw(g);
    for (const [tag, k] of [['', 1], ['-s', 0.5]]) {
      const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const s = c.getContext('2d'); s.imageSmoothingQuality = 'high'; s.drawImage(big, 0, 0, c.width, c.height);
      out.push([name + tag, c.toDataURL('image/webp', 0.9).split(',')[1]]);
    }
  }
  const fill = (g, colour, path) => { g.fillStyle = colour; g.beginPath(); path(g); g.closePath(); g.fill(); };

  // ---- Wing ----
  const nose = (z) => 303 + (z - 61) * 0.0385, rear = (z) => 603 - (z - 61) * 0.0851; // leading and trailing edge
  /** A logo that reads from the front, as on the photograph: its top points to the trailing edge. `side` is +1 on the left wing. */
  function logo(g, side, image, [sx, sy, sw, sh], x, z, wide) {
    const high = wide * sh / sw; g.save(); g.transform(0, side, -1, 0, x, z); g.drawImage(image, sx, sy, sw, sh, -wide / 2, -high / 2, wide, high); g.restore();
  }
  const wing = (side) => (g) => {
    // The navy edge grows toward the tip and takes it over in one sweep, with a thin yellow line along it.
    const sweep = (d) => (p) => { p.moveTo(280, 40); p.lineTo(nose(61) + 40 + d, 40); p.lineTo(nose(61) + 40 + d, 61); p.lineTo(nose(740) + 52 + d, 740); p.bezierCurveTo(nose(905) + 54 + d, 905 - d * 0.5, nose(950) + 110 + d, 950 - d, rear(985) + 40, 1000 - d * 1.3); p.lineTo(640, 1060); p.lineTo(280, 1060); };
    fill(g, YELLOW, sweep(19)); fill(g, '#ffffff', sweep(12)); fill(g, NAVY, sweep(0));
    // The yellow blade starts wide at the trailing edge of the root and points outward.
    fill(g, YELLOW, (p) => { p.moveTo(nose(56) + 104, 50); p.bezierCurveTo(nose(220) + 98, 210, nose(380) + 96, 380, nose(570) + 92, 570); p.bezierCurveTo(rear(400) - 96, 400, rear(240) - 36, 240, rear(56) - 12, 50); });
    fill(g, NAVY, (p) => { p.moveTo(rear(56) - 5, 50); p.bezierCurveTo(rear(240) - 28, 240, rear(370) - 70, 370, rear(500) - 104, 500); p.bezierCurveTo(rear(380) - 58, 380, rear(240) - 14, 240, rear(56) + 12, 50); });
    if (side > 0) logo(g, 1, MARK, [0, 0, 935, 650], 455, 742, 172); else logo(g, -1, WORD, [0, 0, 1024, 252], 450, 722, 248);
  };
  sheet('wingL', MAPS.wing, wing(1)); sheet('wingR', MAPS.wing, wing(-1));

  // ---- Tail ----
  sheet('tail', MAPS.tail, (g) => { // navy in the middle, yellow tips, a white line between them
    const cut = (z) => (p) => { p.moveTo(1020, z - 34); p.lineTo(1190, z + 34); p.lineTo(1190, 320); p.lineTo(1020, 320); };
    g.fillStyle = NAVY; g.fillRect(1020, -10, 180, 330); fill(g, '#ffffff', cut(150)); fill(g, YELLOW, cut(164));
  });
  sheet('fin', MAPS.fin, (g) => { // y grows downward here; the leading edge runs from (995, 47) to (1037, 258)
    const edge = (d) => (p) => { p.moveTo(980, 30); p.lineTo(995 + 60 + d, 30); p.bezierCurveTo(1035 + d, 90, 1050 + d, 170, 1086 + d, 270); p.lineTo(980, 270); };
    fill(g, YELLOW, edge(20)); fill(g, '#ffffff', edge(11)); fill(g, NAVY, edge(0));
  });

  // ---- Fuselage ----
  const axis = (x) => -28 + 42 * Math.min(1, Math.max(0, (x - 650) / 450));
  const top = (x) => (x < 303 ? 12 + (x / 303) * 34 : x < 603 ? 47 + 32 * Math.sin(Math.PI * Math.min(1, (x - 303) / 300) ** 0.62) : 47); // height of the spine
  const angle = (x, z) => Math.atan2(z, top(x) - axis(x)) * 180 / Math.PI;
  /** A band along the spine; `half` gives its half width in mm at x. */
  const spine = (g, colour, from, to, half) => fill(g, colour, (p) => { for (let x = from; x <= to; x += 2) p.lineTo(x, angle(x, half(x))); for (let x = to; x >= from; x -= 2) p.lineTo(x, -angle(x, half(x))); });
  const ease = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  sheet('body', MAPS.body, (g) => {
    const width = (x) => 11 + 34 * ease(x, 60, 330) - 27 * ease(x, 600, 940);
    spine(g, YELLOW, 24, 1106, (x) => width(x) + 13); spine(g, '#ffffff', 24, 1106, (x) => width(x) + 6); spine(g, NAVY, 0, 1106, width);
    for (const s of [-1, 1]) { // on each side a navy blade under the wing with a yellow one behind it, pointing at the tail
      fill(g, NAVY, (p) => { p.moveTo(0, s * 78); p.bezierCurveTo(200, s * 84, 420, s * 92, 760, s * 96); p.bezierCurveTo(460, s * 112, 220, s * 118, 0, s * 122); });
      fill(g, YELLOW, (p) => { p.moveTo(170, s * 129); p.bezierCurveTo(430, s * 118, 700, s * 108, 930, s * 92); p.bezierCurveTo(740, s * 118, 520, s * 129, 170, s * 129); });
    }
  });
  return out;
}
