import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '../..');
const source = path.resolve(frontend, 'src/assets/branding/app_icon_1024.png');
const out = path.resolve(here, '../public/icons');

await import('node:fs/promises').then(({ mkdir }) => mkdir(out, { recursive: true }));

const regular = [192, 512];
for (const size of regular) {
  await sharp(source).resize(size, size, { fit: 'cover' }).png().toFile(path.join(out, `icon-${size}.png`));
}

for (const size of regular) {
  const inset = Math.round(size * 0.12);
  await sharp({ create: { width: size, height: size, channels: 4, background: '#031D44' } })
    .composite([{ input: await sharp(source).resize(size - inset * 2, size - inset * 2, { fit: 'cover' }).png().toBuffer(), left: inset, top: inset }])
    .png().toFile(path.join(out, `icon-${size}-maskable.png`));
}

await sharp(source).resize(180, 180, { fit: 'cover' }).png().toFile(path.join(out, 'apple-touch-icon-180.png'));
console.log(`Generated Artha PWA icons in ${out}`);
