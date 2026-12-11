const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const src = 'C:/Users/DELL/.gemini/antigravity-ide/brain/624919be-f97d-47d2-bf24-b0f14aada8f4/.user_uploaded/media_1792065354088.jpg';
const outDir = path.resolve(__dirname, '..', 'public', 'icons');

async function generate() {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  // 1. 512x512 PNG
  await sharp(src)
    .resize(512, 512, { fit: 'cover', kernel: 'lanczos3' })
    .png({ quality: 100 })
    .toFile(path.join(outDir, 'icon-512x512.png'));
  console.log('✓ Created icon-512x512.png');

  // 2. 192x192 PNG
  await sharp(src)
    .resize(192, 192, { fit: 'cover', kernel: 'lanczos3' })
    .png({ quality: 100 })
    .toFile(path.join(outDir, 'icon-192x192.png'));
  console.log('✓ Created icon-192x192.png');

  // 3. Maskable 512x512 PNG with safe-area padding
  await sharp(src)
    .resize(420, 420, { fit: 'contain' })
    .extend({
      top: 46,
      bottom: 46,
      left: 46,
      right: 46,
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    })
    .png({ quality: 100 })
    .toFile(path.join(outDir, 'icon-maskable.png'));
  console.log('✓ Created icon-maskable.png');

  // 4. Apple Touch Icon 180x180
  await sharp(src)
    .resize(180, 180, { fit: 'cover', kernel: 'lanczos3' })
    .png({ quality: 100 })
    .toFile(path.resolve(__dirname, '..', 'public', 'apple-touch-icon.png'));
  console.log('✓ Created apple-touch-icon.png');

  // 5. Favicon 32x32 & 64x64
  await sharp(src)
    .resize(32, 32, { fit: 'cover' })
    .png()
    .toFile(path.resolve(__dirname, '..', 'public', 'favicon.ico'));
  console.log('✓ Created favicon.ico');

  await sharp(src)
    .resize(64, 64, { fit: 'cover' })
    .png()
    .toFile(path.resolve(__dirname, '..', 'public', 'favicon.png'));
  console.log('✓ Created favicon.png');

  // 6. SVG wrapper embedding base64
  const b64 = fs.readFileSync(path.join(outDir, 'icon-192x192.png')).toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image href="data:image/png;base64,${b64}" width="192" height="192" /></svg>`;
  fs.writeFileSync(path.resolve(__dirname, '..', 'public', 'favicon.svg'), svg, 'utf8');
  fs.writeFileSync(path.join(outDir, 'icon.svg'), svg, 'utf8');
  console.log('✓ Updated favicon.svg and icon.svg');
}

generate().catch(err => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
