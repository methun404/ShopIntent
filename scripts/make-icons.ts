// Renders the ShopIntent logo into every icon size the PWA / iOS / Android need.
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

// Vantage: blue-black paper, steel ring, one lime arc, a pale centre point. Flat, no gradients.
const mark = `
    <circle cx="256" cy="256" r="148" fill="none" stroke="#2b3a44" stroke-width="44"/>
    <circle cx="256" cy="256" r="148" fill="none" stroke="#bcf053" stroke-width="44"
      stroke-dasharray="680 1000" transform="rotate(-90 256 256)"/>
    <circle cx="256" cy="256" r="58" fill="#ebeff2"/>`;

const svg = (rounded: boolean, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${rounded ? 'rx="96"' : ''} fill="#04090c"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${mark}</g>
</svg>`;

writeFileSync('public/favicon.svg', svg(true));
const out: [string, number, string][] = [
  ['public/icons/icon-192.png', 192, svg(true)],
  ['public/icons/icon-512.png', 512, svg(true)],
  ['public/icons/maskable-512.png', 512, svg(false, 0.74)],
  ['public/icons/maskable-192.png', 192, svg(false, 0.74)],
  ['public/icons/apple-touch-icon.png', 180, svg(false, 0.86)],
  ['public/icons/favicon-32.png', 32, svg(true)],
];
for (const [file, size, s] of out) {
  await sharp(Buffer.from(s)).resize(size, size).png({ compressionLevel: 9 }).toFile(file);
  console.log('✓', file);
}
