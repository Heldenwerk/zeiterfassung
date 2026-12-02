// App-Symbole aus dem Design in entwuerfe/render4.cjs (Zeiger Rot/Blau auf Glas) erzeugen.
// Aufruf im Ordner app/: node assets/make-icons.cjs, danach
// npx capacitor-assets generate --android --ios --iconBackgroundColor '#14161c' --iconBackgroundColorDark '#14161c' --splashBackgroundColor '#0b0b0c' --splashBackgroundColorDark '#0b0b0c'
// und nochmal node assets/make-icons.cjs --ios-dunkel (trägt das dunkle iPhone-Symbol ein, capacitor-assets überschreibt Contents.json)
const sharp = require('sharp'), fs = require('fs'), p = require('path');
const { icon, ROT, BLAU } = require('./entwuerfe/render4.cjs');
const A = __dirname, png = (svg, f) => sharp(Buffer.from(svg)).png().toFile(f);

async function iosDunkel() {
  const set = p.join(A, '../ios/App/App/Assets.xcassets/AppIcon.appiconset');
  await sharp(Buffer.from(icon(ROT, BLAU, 'icon-dunkel'))).flatten({ background: '#14161c' }).png().toFile(p.join(set, 'AppIcon-dunkel.png'));
  const c = JSON.parse(fs.readFileSync(p.join(set, 'Contents.json'), 'utf8'));
  c.images = c.images.filter(i => !i.appearances);
  c.images.push({ appearances: [{ appearance: 'luminosity', value: 'dark' }], filename: 'AppIcon-dunkel.png', idiom: 'universal', platform: 'ios', size: '1024x1024' });
  fs.writeFileSync(p.join(set, 'Contents.json'), JSON.stringify(c, null, 2) + '\n');
  console.log('iPhone: dunkles Symbol eingetragen');
}

(async () => {
  if (process.argv.includes('--ios-dunkel')) return iosDunkel();
  // iPhone hell als Standard, Android/Legacy dunkel; App-Symbole dürfen keine Transparenz haben
  await sharp(Buffer.from(icon(ROT, BLAU, 'icon-hell'))).flatten({ background: '#dfe4ec' }).png().toFile(p.join(A, 'icon-only.png'));
  // Android: Hintergrund-Ebene (dunkles Glas) und Vordergrund (nur Zeiger, in die sichere Mitte verkleinert)
  await png(icon(ROT, BLAU, 'grund-dunkel'), p.join(A, 'icon-background.png'));
  const vorne = await sharp(Buffer.from(icon(ROT, BLAU, 'ohne'))).resize(800).png().toBuffer();
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: vorne, left: 112, top: 112 }]).png().toFile(p.join(A, 'icon-foreground.png'));
  // Startbildschirm: Zeiger mittig auf dem App-Hintergrund
  const klein = await sharp(Buffer.from(icon(ROT, BLAU, 'ohne'))).resize(900).png().toBuffer();
  for (const f of ['splash.png', 'splash-dark.png']) await sharp({ create: { width: 2732, height: 2732, channels: 4, background: '#0b0b0c' } }).composite([{ input: klein, left: 916, top: 916 }]).png().toFile(p.join(A, f));
  // Web-App (Home-Bildschirm im Browser): dunkles Symbol
  const web = await sharp(Buffer.from(icon(ROT, BLAU, 'icon-dunkel'))).flatten({ background: '#14161c' }).png().toBuffer();
  for (const s of [512, 192, 180]) await sharp(web).resize(s).png().toFile(p.join(A, `../../icon-${s}.png`));
  console.log('Symbole erzeugt');
})();
