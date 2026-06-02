import sharp from 'sharp';
import { writeFileSync } from 'fs';

// SVG matching the provided Fitza tuxedo logo:
// white background, dark navy jacket with lapels, bow tie, white shirt, 3 buttons
const svgSource = `<svg width="512" height="512" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- White background -->
  <rect width="512" height="512" fill="white"/>

  <!-- Left jacket panel -->
  <path d="M256 148 L180 220 L120 512 L256 512 Z" fill="#162040"/>
  <!-- Right jacket panel -->
  <path d="M256 148 L332 220 L392 512 L256 512 Z" fill="#162040"/>

  <!-- Left shoulder/upper panel -->
  <path d="M60 180 L180 220 L162 320 L60 290 Z" fill="#1c2a52"/>
  <!-- Right shoulder/upper panel -->
  <path d="M452 180 L332 220 L350 320 L452 290 Z" fill="#1c2a52"/>

  <!-- Left lapel (lighter inner face) -->
  <path d="M256 148 L200 210 L180 220 L230 155 Z" fill="#243166"/>
  <!-- Right lapel -->
  <path d="M256 148 L312 210 L332 220 L282 155 Z" fill="#243166"/>

  <!-- White shirt/collar strip in center -->
  <rect x="232" y="148" width="48" height="200" fill="white"/>
  <!-- V-collar cutout top -->
  <polygon points="232,148 280,148 256,200" fill="white"/>

  <!-- Bow tie -->
  <!-- Left bow -->
  <path d="M218 152 L248 164 L248 172 L218 184 Z" fill="#0f1a35"/>
  <!-- Right bow -->
  <path d="M294 152 L264 164 L264 172 L294 184 Z" fill="#0f1a35"/>
  <!-- Center knot -->
  <rect x="248" y="161" width="16" height="14" rx="3" fill="#162040"/>

  <!-- 3 shirt buttons -->
  <circle cx="256" cy="240" r="7" fill="#162040"/>
  <circle cx="256" cy="278" r="7" fill="#162040"/>
  <circle cx="256" cy="316" r="7" fill="#162040"/>

  <!-- Bottom trim / pocket area suggestion -->
  <rect x="120" y="490" width="136" height="22" rx="2" fill="#1c2a52"/>
  <rect x="256" y="490" width="136" height="22" rx="2" fill="#1c2a52"/>
</svg>`;

const sizes = [16, 48, 128];

for (const size of sizes) {
  const png = await sharp(Buffer.from(svgSource))
    .resize(size, size)
    .png()
    .toBuffer();
  writeFileSync(`icons/icon${size}.png`, png);
  console.log(`Generated icons/icon${size}.png (${size}x${size})`);
}

console.log('All icons generated.');
