// Tooling only: npm install --prefix scratch/brand-tools --no-save --ignore-scripts @resvg/resvg-js@2.6.2
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const { Resvg } = createRequire(resolve('scratch/brand-tools/package.json'))('@resvg/resvg-js');
const source = readFileSync('public/brand/orbita.svg', 'utf8');
function render(size, padding = .08, badge = false) {
  const mark = badge ? source.replace(/#c3e68a|#8fb9a1/g, '#ffffff') : source;
  const inner = mark.replace('<svg ', `<svg x="${size * padding}" y="${size * padding}" width="${size * (1 - padding * 2)}" height="${size * (1 - padding * 2)}" `);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${badge ? '' : '<rect width="100%" height="100%" fill="#101916"/>'}${inner}</svg>`;
  return new Resvg(svg).render().asPng();
}
for (const size of [32, 180, 192, 512]) writeFileSync(`public/brand/orbita-${size}.png`, render(size));
writeFileSync('public/brand/orbita-maskable-512.png', render(512, .2));
writeFileSync('public/brand/orbita-badge-96.png', render(96, .08, true));
// Existing bookmarks and notification payloads can still reference these URLs.
writeFileSync('public/icon.png', render(512));
writeFileSync('public/icon-192.png', render(192));
console.log('Generated Orbit icons from public/brand/orbita.svg.');
