import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const UPDATES_DIR = path.join(DIST_DIR, 'updates');
const CONFIG_PATH = path.join(ROOT_DIR, 'ota-config.json');

const APP_ORIGIN = (
  process.env.VITE_APP_URL ||
  process.env.CAPACITOR_SERVER_URL ||
  'https://travelmoods.sbs'
).replace(/\/+$/, '');

function readOtaConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      minNativeVersionCode: Number(parsed?.minNativeVersionCode) || 1,
      channel: String(parsed?.channel || 'production'),
    };
  } catch {
    return { minNativeVersionCode: 1, channel: 'production' };
  }
}

function getCommitSha() {
  const envSha =
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    '';
  if (envSha) return envSha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    return 'local';
  }
}

function collectFiles(dir, baseDir = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (
      rel === 'updates' ||
      rel.startsWith('updates/') ||
      rel === 'wallpapers' ||
      rel.startsWith('wallpapers/') ||
      rel === 'ota-bundle.json' ||
      rel === '_headers' ||
      rel === '_redirects' ||
      rel === '_routes.json' ||
      rel === 'pwa-192x192.png' ||
      rel === 'pwa-512x512.png' ||
      rel === 'manifest.webmanifest' ||
      rel === 'sw.js' ||
      rel === 'robots.txt' ||
      rel === 'sitemap.xml' ||
      /^workbox-.*\.js$/.test(rel) ||
      /^google.*\.html$/.test(rel)
    ) {
      continue;
    }
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, baseDir));
    } else if (entry.isFile()) {
      out.push({ full, rel });
    }
  }
  return out;
}

// Standard IEEE CRC32 lookup table so pure-Node zip works cleanly on all Node runtimes
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);
    const nameBuf = Buffer.from(file.rel, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12); // reproducible DOS date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html not found; run vite build first');
  }

  const config = readOtaConfig();
  const commitSha = getCommitSha();
  const indexHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');

  // Hash index.html + core JS/CSS chunks deterministically so Cloudflare and CI match on the exact bundleId
  const contentHash = crypto.createHash('sha256');
  contentHash.update(indexHtml);
  const allFiles = collectFiles(DIST_DIR);
  for (const f of allFiles) {
    if (f.rel.endsWith('.js') || f.rel.endsWith('.css') || f.rel === 'manifest.webmanifest') {
      contentHash.update(f.rel);
      contentHash.update(fs.readFileSync(f.full));
    }
  }
  const bundleHash = contentHash.digest('hex').slice(0, 12);
  const bundleId = `tm-${bundleHash}`;
  const builtAt = new Date().toISOString();

  // Stamp ota-bundle.json inside dist BEFORE zipping so bundled APKs & OTA zips agree on identity
  const bundleMeta = {
    bundleId,
    commitSha,
    minNativeVersionCode: config.minNativeVersionCode,
    channel: config.channel,
    builtAt,
  };
  const bundleMetaPath = path.join(DIST_DIR, 'ota-bundle.json');
  fs.writeFileSync(bundleMetaPath, JSON.stringify(bundleMeta, null, 2));

  // Re-collect including ota-bundle.json, still excluding dist/updates/
  const filesToZip = collectFiles(DIST_DIR);
  // Add ota-bundle.json explicitly since collectFiles skips it during hashing phase
  filesToZip.push({ full: bundleMetaPath, rel: 'ota-bundle.json' });
  filesToZip.sort((a, b) => a.rel.localeCompare(b.rel));

  const zipBuf = createZipBuffer(filesToZip);
  const zipChecksum = crypto.createHash('sha256').update(zipBuf).digest('hex');

  fs.mkdirSync(UPDATES_DIR, { recursive: true });
  const versionedZipName = `bundle-${bundleId}.zip`;
  const zipPath = path.join(UPDATES_DIR, versionedZipName);
  fs.writeFileSync(zipPath, zipBuf);
  // Keep legacy unversioned alias for older APK clients
  fs.writeFileSync(path.join(UPDATES_DIR, 'bundle.zip'), zipBuf);

  const manifest = {
    bundleId,
    commitSha,
    channel: config.channel,
    minNativeVersionCode: config.minNativeVersionCode,
    zipUrl: `${APP_ORIGIN}/updates/${versionedZipName}`,
    fallbackZipUrl: 'https://github.com/akramiyi/travel-moods/releases/download/latest/ota-bundle.zip',
    checksum: zipChecksum,
    sizeBytes: zipBuf.length,
    builtAt,
  };
  fs.writeFileSync(path.join(UPDATES_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  // Alias for compatibility
  fs.writeFileSync(path.join(UPDATES_DIR, 'bundle.json'), JSON.stringify(manifest, null, 2));

  console.log(
    `[OTA] Built bundleId=${bundleId} commit=${commitSha} minNative=${config.minNativeVersionCode} zipSize=${(
      zipBuf.length /
      (1024 * 1024)
    ).toFixed(2)}MB sha256=${zipChecksum.slice(0, 12)}...`
  );
}

main();
