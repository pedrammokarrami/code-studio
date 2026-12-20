/* Before/after comparison sheets: the v1 pack's own screenshots (legacy
 * Ready Player Me / Mixamo founder) beside the new AAA Rocketbox founder, with
 * the captions printed on the image. Composed with sharp in CI.
 *
 *   node tools/character-art/aaa/build-compare.mjs
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const docs = path.join(root, 'docs', 'character-art');
const beforeDir = path.join(docs, 'images');
const afterDir = path.join(docs, 'aaa', 'images');

const SHEETS = [
  {
    out: 'compare-founder.png',
    before: 'portrait-founder.png',
    after: 'portrait-founder.png',
    beforeLabel: 'BEFORE — v1 founder (Ready Player Me avatar, 15.8k tris, 1K maps)',
    afterLabel: 'AFTER — AAA founder (Rocketbox Business_Male_01, MIT, PBR 2K, 67 blendshapes)',
  },
  {
    out: 'compare-looks.png',
    before: 'looks-desktop.png',
    after: 'looks-desktop.png',
    beforeLabel: 'BEFORE — v1 pack (RPM founder, Mixamo staff, mannequin fallback)',
    afterLabel: 'AFTER — AAA pack (Business_Male_01, Business_Male_02, Business_Female_01)',
  },
];

function labelSvg(width, height, text, accent) {
  return Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#070b10"/>
      <rect x="0" y="${height - 64}" width="100%" height="64" fill="#0d141c"/>
      <rect x="0" y="${height - 64}" width="8" height="64" fill="${accent}"/>
      <text x="24" y="${height - 26}" font-family="Helvetica, Arial, sans-serif" font-size="19" fill="#e8eef6">${text}</text>
    </svg>`,
  );
}

for (const sheet of SHEETS) {
  const beforeFile = path.join(beforeDir, sheet.before);
  const afterFile = path.join(afterDir, sheet.after);
  const [beforeMeta, afterMeta] = await Promise.all([sharp(beforeFile).metadata(), sharp(afterFile).metadata()]);
  const height = 760;
  const widthEach = Math.round((height * beforeMeta.width) / beforeMeta.height);
  const afterWidth = Math.round((height * afterMeta.width) / afterMeta.height);
  const width = widthEach + afterWidth;
  const before = await sharp(beforeFile).resize(widthEach, height, { fit: 'cover' }).toBuffer();
  const after = await sharp(afterFile).resize(afterWidth, height, { fit: 'cover' }).toBuffer();
  const outFile = path.join(afterDir, sheet.out);
  await sharp({ create: { width, height: height + 64, channels: 3, background: '#070b10' } })
    .composite([
      { input: labelSvg(widthEach, height + 64, sheet.beforeLabel, '#8a93a1'), left: 0, top: 0 },
      { input: labelSvg(afterWidth, height + 64, sheet.afterLabel, '#f5a524'), left: widthEach, top: 0 },
      { input: before, left: 0, top: 64 },
      { input: after, left: widthEach, top: 64 },
    ])
    .png()
    .toFile(outFile);
  console.log(`compare sheet ${sheet.out}: ${width}x${height + 64} (${(await fsp.stat(outFile)).size} bytes)`);
}
