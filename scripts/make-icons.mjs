// Renders assets/salmon.svg into the PNG icons in public/ (transparent background).
// Run with: npm run icons
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const svg = await readFile(new URL('../assets/salmon.svg', import.meta.url));
const sizes = [
  [128, 'salmon-128.png'], // top-nav logo
  [32, 'favicon-32.png'], // browser tab
  [180, 'apple-touch-icon.png'], // iPhone home screen
];
for (const [size, name] of sizes) {
  await sharp(svg, { density: Math.ceil((72 * size) / 128) * 4 })
    .resize(size, size)
    .png()
    .toFile(new URL(`../public/${name}`, import.meta.url).pathname);
  console.log(`public/${name} (${size}×${size})`);
}
