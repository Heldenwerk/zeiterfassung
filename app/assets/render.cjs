// Erzeugt die Quellbilder für @capacitor/assets aus icon.svg. Aufruf: node assets/render.cjs, danach npx capacitor-assets generate
const sharp = require('sharp'), fs = require('fs'), p = require('path');
const svg = fs.readFileSync(p.join(__dirname, 'icon.svg'), 'utf8');
const inner = svg.match(/<g id="uhr">[\s\S]*?<\/g>/)[0];
const wrap = (size, scale, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bg ? `<rect width="${size}" height="${size}" fill="#0b0b0c"/>` : ''}<g transform="translate(${(size - 512 * scale) / 2} ${(size - 512 * scale) / 2}) scale(${scale})">${inner}</g></svg>`;
const out = (name, s) => sharp(Buffer.from(s)).png().toFile(p.join(__dirname, name));
(async () => {
  await out('icon-only.png', wrap(1024, 2, true));
  await out('icon-foreground.png', wrap(1024, 1.3, false));   // Android schneidet runde/eckige Formen aus, Uhr bleibt im sicheren Innenbereich
  await out('icon-background.png', `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#0b0b0c"/></svg>`);
  await out('splash.png', wrap(2732, 1.2, true));
  await out('splash-dark.png', wrap(2732, 1.2, true));
  console.log('Bilder erzeugt');
})();
