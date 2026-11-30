// client/tools/build-catalog.js: Tự động quét thư mục assets/maps và sinh file assets/maps/catalog.json cho bản web/build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapsDir = path.resolve(__dirname, '../assets/maps');
const outFile = path.join(mapsDir, 'catalog.json');

const entries = [];
if (fs.existsSync(mapsDir)) {
  for (const name of fs.readdirSync(mapsDir).sort()) {
    const full = path.join(mapsDir, name);
    if (!fs.statSync(full).isDirectory()) continue;
    const manifestPath = path.join(full, 'map.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        entries.push({ folderName: name, manifest });
      } catch (err) {
        console.warn('[build-catalog] Bỏ qua map lỗi:', name, err.message);
      }
    }
  }
}

fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), maps: entries }, null, 2));
console.log(`[build-catalog] Đã sinh catalog.json với ${entries.length} map pack.`);
