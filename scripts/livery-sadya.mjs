// The livery of SADYA NADYANTARA, drawn as vectors on flat maps of the airframe. Navy leading edge and tips and a yellow blade on the wing follow
// the owner's photograph of the real aircraft; the colours are the navy and yellow of the ESPYRO logo on white. The owner asked for it to stay
// simple (2026-12-30): few large fields that touch each other, no outlines and no thin lines. The logos are the originals, only cropped.
// Maps in mm: wing and stabiliser from above (x by |z|), fin and fuselage from the side (x by y). src/aircraft/livery.ts projects them with the same numbers.
export const MAPS = {
  wing: { x: [296, 612], v: [56, 1040] }, tail: { x: [1030, 1182], v: [0, 304] }, fin: { x: [980, 1182], v: [44, 264] }, body: { x: [0, 1106], v: [-108, 84] },
};
export const SIZES = { wingL: [768, 2048], wingR: [768, 2048], tail: [512, 1024], fin: [512, 512], body: [2048, 384] };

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
  const wing = (side) => (g) => {
    // The blade lies under the navy, so the two share one edge.
    fill(g, YELLOW, (p) => { p.moveTo(290, 50); p.lineTo(nose(56) + 156, 50); p.lineTo(nose(600) + 60, 600); p.lineTo(290, 600); });
    fill(g, NAVY, (p) => { p.moveTo(280, 40); p.lineTo(nose(40) + 46, 40); p.lineTo(nose(470) + 50, 470); p.bezierCurveTo(nose(590) + 52, 590, nose(650) + 90, 655, rear(690) + 20, 690); p.lineTo(640, 1060); p.lineTo(280, 1060); });
    // Its name reads from the front, as on the photograph: the top of the letters points to the trailing edge.
    const wide = 268, high = wide * 252 / 1024; g.save(); g.transform(0, side, -1, 0, 440, 846); g.drawImage(WORD, 0, 0, 1024, 252, -wide / 2, -high / 2, wide, high); g.restore();
  };
  sheet('wingL', MAPS.wing, wing(1)); sheet('wingR', MAPS.wing, wing(-1));

  // ---- Tail ----
  sheet('tail', MAPS.tail, (g) => { g.fillStyle = NAVY; g.fillRect(1020, -10, 180, 330); fill(g, YELLOW, (p) => { p.moveTo(1020, 148); p.lineTo(1190, 212); p.lineTo(1190, 320); p.lineTo(1020, 320); }); });
  sheet('fin', MAPS.fin, (g) => { g.fillStyle = NAVY; g.fillRect(970, 30, 220, 250); g.fillStyle = YELLOW; g.fillRect(1104, 30, 100, 250); }); // the whole rudder is yellow

  // ---- Fuselage ----
  sheet('body', MAPS.body, (g) => {
    // The tail grows out of the belly in one straight cut, with a yellow slash in front of it.
    const cut = (d, up) => (p) => { p.moveTo(470 - d, -110); p.lineTo(870 - d - up, 50); p.lineTo(960, 50); p.lineTo(960, 90); p.lineTo(1120, 90); p.lineTo(1120, -110); };
    fill(g, YELLOW, cut(84, 40)); fill(g, NAVY, cut(0, 0));
    fill(g, NAVY, (p) => { p.moveTo(-10, -110); p.lineTo(-10, 90); p.lineTo(100, 90); p.lineTo(72, 50); p.lineTo(8, -110); }); // the nose is cut at the same slant
    g.fillStyle = NAVY; g.fillRect(296, 47.6, 370, 40); // the saddle over the wing
    const wide = 128, high = wide * 650 / 935; g.save(); g.translate(208, -24); g.scale(1, -1); g.drawImage(MARK, 0, 0, 935, 650, -wide / 2, -high / 2, wide, high); g.restore();
  });
  return out;
}
