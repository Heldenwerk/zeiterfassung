// Icon Runde 4: Zeigerformen 1:1 aus Dominiks Vorlage (Punkte aus der Vorlage übertragen), Farben Rot/Blau.
// Aufruf: node app/assets/entwuerfe/render4.cjs
const sharp = require('../../node_modules/sharp'), p = require('path');
const S = 1024;
const BLAU = { hell: '#5cc4ff', mitte: '#2f9be6', dunkel: '#0f4f8f' };
const ROT = { hell: '#ff6a5c', mitte: '#e6332a', dunkel: '#7d140f' };

// Punkte aus der vergrößerten Vorlage (900x660) auf die 1024er-Kachel umrechnen, leicht nach links gerückt zur Mitte
const P = (x, y) => [72 + (25 + x / 6) * 4.63 - 22, 72 + (38 + y / 6) * 4.63].map(v => Math.round(v * 10) / 10);
const pt = (x, y) => P(x, y).join(' ');

// Klinge rechts: spiegelgleich zur Achse (Spitze bis Mitte des runden Endes), breiteste Stelle im unteren Drittel, Ende als Halbkreis
const tipB = P(835, 75), base = [471, 680], b = 52, k = 1.45, f = 0.32;
const L = Math.hypot(tipB[0] - base[0], tipB[1] - base[1]), ux = (tipB[0] - base[0]) / L, uy = (tipB[1] - base[1]) / L;
// lokale Koordinaten der Klinge: x quer (negativ = Seite zum Keil), y entlang der Achse (negativ = Richtung Spitze)
const g = (x, y) => [base[0] + x * -uy - y * ux, base[1] + x * ux - y * uy].map(v => Math.round(v * 10) / 10).join(' ');
const klinge = `M ${g(0, -L)} Q ${g(k * b, -L * f)} ${g(b, 0)} A ${b} ${b} 0 0 1 ${g(-b, 0)} Q ${g(-k * b, -L * f)} ${g(0, -L)} Z`;

// Keil links: Spitze frei, das breite Ende folgt dem Umriss der Klinge im festen Abstand (Wölbung und Rundung)
const keil = (() => {
  const ABSTAND = 20, VON = -84, BIS = 24;   // Bereich entlang der Klingenachse, an dem der Keil anliegt
  // Umriss der Klinge auf der Keilseite: Kante (Bezier) und anschließend die Rundung, als dichte Punktreihe
  const rand = [];
  for (let t = 0; t <= 1.0001; t += 0.005) rand.push([(1 - t) ** 2 * 0 + 2 * (1 - t) * t * -k * b + t * t * -b, (1 - t) ** 2 * -L + 2 * (1 - t) * t * -L * f]);
  for (let a = 180; a >= 90; a -= 2) rand.push([b * Math.cos(a * Math.PI / 180), b * Math.sin(a * Math.PI / 180)]);
  // nach außen versetzen (Normale zeigt weg von der Klinge)
  const off = rand.map((q, i) => {
    const n0 = rand[Math.max(i - 1, 0)], n1 = rand[Math.min(i + 1, rand.length - 1)];
    let nx = -(n1[1] - n0[1]), ny = n1[0] - n0[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    if (nx > 0) { nx = -nx; ny = -ny; }
    return [q[0] + nx * ABSTAND, q[1] + ny * ABSTAND];
  }).filter(q => q[1] >= VON && q[1] <= BIS);
  const spitze = [-340, -51];
  return `M ${g(...spitze)} ` + off.map(q => `L ${g(...q)}`).join(' ') + ' Z';
})();

const farbe = (id, c, a, b) => `
  <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${P(...a)[0]}" y1="${P(...a)[1]}" x2="${P(...b)[0]}" y2="${P(...b)[1]}">
    <stop offset="0" stop-color="${c.hell}"/><stop offset=".55" stop-color="${c.mitte}"/><stop offset="1" stop-color="${c.dunkel}"/>
  </linearGradient>`;

// art: 'kachel' (dunkle Kachel), 'voll' (randlos fürs App-Symbol), 'glas-hell' / 'glas-dunkel' (Glas, transparent), 'ohne' (nur Zeiger)
function icon(links, rechts, art = 'kachel') {
  const dunkel = art === 'glas-dunkel' || art === 'icon-dunkel' || art === 'grund-dunkel';
  const zeiger = art !== 'grund-dunkel';
  const glas = `
    <linearGradient id="glasF" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${dunkel ? '#1c2230' : '#ffffff'}" stop-opacity="${dunkel ? '.62' : '.30'}"/>
      <stop offset="1" stop-color="${dunkel ? '#0b0e16' : '#ffffff'}" stop-opacity="${dunkel ? '.42' : '.07'}"/>
    </linearGradient>
    <linearGradient id="glasRand" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#fff" stop-opacity=".22"/>
      <stop offset=".7" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#fff" stop-opacity=".65"/>
    </linearGradient>
    <linearGradient id="glanz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  const r = 210, glasFlaeche = `
  <rect x="72" y="72" width="880" height="880" rx="${r}" fill="url(#glasF)"/>
  <path d="M ${72 + r} 84 H ${952 - r} A ${r - 12} ${r - 12} 0 0 1 940 ${72 + r} V 400 H 84 V ${72 + r} A ${r - 12} ${r - 12} 0 0 1 ${72 + r} 84 Z" fill="url(#glanz)" opacity=".28"/>
  <rect x="72" y="72" width="880" height="880" rx="${r}" fill="none" stroke="url(#glasRand)" stroke-width="12"/>`;
  const hintergrund = {
    kachel: `<rect x="72" y="72" width="880" height="880" rx="210" fill="url(#kachel)" filter="url(#kschatten)"/>
  <rect x="72" y="72" width="880" height="880" rx="210" fill="url(#licht)"/>
  <rect x="76" y="76" width="872" height="872" rx="206" fill="none" stroke="url(#rand)" stroke-width="6"/>`,
    voll: `<rect width="${S}" height="${S}" fill="url(#kachel)"/><rect width="${S}" height="${S}" fill="url(#licht)"/>`,
    'glas-hell': glasFlaeche, 'glas-dunkel': glasFlaeche, ohne: '',
  }[art] ?? (() => {
    // App-Symbol randlos (iPhone/Android runden selbst ab): fester Grund, darauf das Glas, Rand folgt der Rundung des Handys
    const grund = dunkel ? '#14161c' : '#dfe4ec';
    return `<rect width="${S}" height="${S}" fill="${grund}"/><rect width="${S}" height="${S}" fill="url(#glasF)"/>
  <path d="M 230 14 H 794 A 216 216 0 0 1 1010 230 V 400 H 14 V 230 A 216 216 0 0 1 230 14 Z" fill="url(#glanz)" opacity=".28"/>
  <rect x="7" y="7" width="1010" height="1010" rx="224" fill="none" stroke="url(#glasRand)" stroke-width="14"/>`;
  })();
  const kachel = null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    ${farbe('gl', links, [75, 180], [310, 470])}
    ${farbe('gr', rechts, [835, 75], [360, 590])}
    <linearGradient id="kachel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#25272c"/><stop offset="1" stop-color="#111215"/></linearGradient>
    <linearGradient id="rand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".5" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>
    <radialGradient id="licht" cx=".5" cy=".28" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="kante" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".6" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>
    <!-- dunkler Saum direkt um den Zeiger wie in der Vorlage, darunter ein weicher Schatten -->
    <filter id="schatten" x="-30%" y="-30%" width="160%" height="160%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="7" result="dick"/>
      <feGaussianBlur in="dick" stdDeviation="3" result="saum"/>
      <feFlood flood-color="#030a16" flood-opacity=".95"/><feComposite in2="saum" operator="in" result="saumF"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="16" result="weich"/>
      <feOffset in="weich" dx="4" dy="16" result="weichV"/>
      <feFlood flood-color="#000" flood-opacity=".6"/><feComposite in2="weichV" operator="in" result="weichF"/>
      <feMerge><feMergeNode in="weichF"/><feMergeNode in="saumF"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="kschatten" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="20" flood-color="#000" flood-opacity=".45"/></filter>
    ${glas}
  </defs>
  ${hintergrund}
  ${zeiger ? `<g filter="url(#schatten)">
    <path d="${keil}" fill="url(#gl)" stroke-linejoin="round"/>
    <path d="${klinge}" fill="url(#gr)"/>
  </g>
  <path d="${keil}" fill="none" stroke="url(#kante)" stroke-width="3.5" stroke-linejoin="round" opacity=".7"/>
  <path d="${klinge}" fill="none" stroke="url(#kante)" stroke-width="3.5" opacity=".7"/>` : ''}
</svg>`;
}

const V = { 'L-rot-blau': [ROT, BLAU], 'M-blau-rot': [BLAU, ROT] };

if (require.main === module) (async () => {
  const dir = __dirname, files = [];
  for (const [name, [a, b]] of Object.entries(V)) { const f = p.join(dir, name + '.png'); await sharp(Buffer.from(icon(a, b))).png().toFile(f); files.push(f); }
  const tile = 460, gap = 30, w = files.length * (tile + gap) + gap, h = tile + 2 * gap, comp = [];
  for (const [i, f] of files.entries()) comp.push({ input: await sharp(f).resize(tile).toBuffer(), left: gap + i * (tile + gap), top: gap });
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#2b2d33"/></svg>`;
  await sharp(Buffer.from(bg)).composite(comp).png().toFile(p.join(dir, 'Uebersicht-4.png'));
  // Glas-Varianten (transparent), Übersicht auf hellem und dunklem Grund
  const glas = [];
  for (const art of ['glas-hell', 'glas-dunkel']) { const f = p.join(dir, `N-${art}.png`); await sharp(Buffer.from(icon(ROT, BLAU, art))).png().toFile(f); glas.push(f); }
  const t2 = 420, w2 = 2 * (t2 + gap) + gap, h2 = 2 * (t2 + gap) + gap, c2 = [];
  for (const row of [0, 1]) for (const [i, f] of glas.entries()) c2.push({ input: await sharp(f).resize(t2).toBuffer(), left: gap + i * (t2 + gap), top: gap + row * (t2 + gap) });
  const bg2 = `<svg xmlns="http://www.w3.org/2000/svg" width="${w2}" height="${h2}"><rect width="${w2}" height="${h2 / 2}" fill="#dfe4ec"/><rect y="${h2 / 2}" width="${w2}" height="${h2 / 2}" fill="#14161c"/></svg>`;
  await sharp(Buffer.from(bg2)).composite(c2).png().toFile(p.join(dir, 'Uebersicht-Glas.png'));
  console.log('ok');
})();

module.exports = { icon, BLAU, ROT };
