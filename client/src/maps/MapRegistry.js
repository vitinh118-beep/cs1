// MapRegistry.js: Tự quét thư mục maps, xác thực manifest, chống trùng ID và quản lý danh sách bản đồ.
import { validateManifest } from './MapValidator.js';

export class MapRegistry {
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || '/assets/maps';
    this.maps = new Map();
    this.invalidMaps = [];
    this.logs = [];
  }

  log(level, message, meta = null) {
    const entry = { ts: new Date().toISOString(), level, message, meta };
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs.shift();
    if (level === 'error') console.error('[MapRegistry]', message, meta || '');
    else if (level === 'warn') console.warn('[MapRegistry]', message, meta || '');
  }

  clear() {
    this.maps.clear();
    this.invalidMaps = [];
  }

  registerCandidate(rawManifest, folderName = '', basePath = null) {
    const check = validateManifest(rawManifest, folderName);
    if (!check.valid) {
      this.invalidMaps.push({ folderName, id: rawManifest?.id || null, errors: check.errors });
      this.log('error', `Bỏ qua map lỗi "${folderName || rawManifest?.id || 'unknown'}": ${check.errors.join('; ')}`);
      return null;
    }
    for (const w of check.warnings) {
      this.log('warn', `[${check.normalized.id}] ${w}`);
    }
    const entry = check.normalized;
    if (this.maps.has(entry.id)) {
      this.invalidMaps.push({ folderName, id: entry.id, errors: [`Trùng ID bản đồ "${entry.id}"`] });
      this.log('error', `Từ chối đăng ký map trùng ID "${entry.id}" từ thư mục "${folderName}"`);
      return null;
    }
    const resolvedBase = basePath || `${this.baseUrl}/${folderName || entry.id}`;
    const pack = {
      ...entry,
      folderName: folderName || entry.id,
      basePath: resolvedBase,
      previewUrl: entry.assets.preview ? `${resolvedBase}/${entry.assets.preview}` : null,
      sceneUrl: entry.assets.scene ? `${resolvedBase}/${entry.assets.scene}` : null,
      collisionUrl: entry.assets.collision ? `${resolvedBase}/${entry.assets.collision}` : null,
      spawnsUrl: `${resolvedBase}/${entry.spawnPointsFile}`,
      lightingUrl: `${resolvedBase}/${entry.lightingFile}`,
      status: 'valid',
    };
    this.maps.set(pack.id, pack);
    return pack;
  }

  async discover(fetchImpl = fetch) {
    this.clear();
    if (typeof window !== 'undefined' && window.hachihiHost?.maps?.discover) {
      const hostResult = await window.hachihiHost.maps.discover();
      if (Array.isArray(hostResult?.entries)) {
        for (const item of hostResult.entries) {
          this.registerCandidate(item.manifest, item.folderName, item.basePath);
        }
        return this.list();
      }
    }

    try {
      const res = await fetchImpl(`${this.baseUrl}/catalog.json`, { cache: 'no-store' });
      if (res.ok) {
        const catalog = await res.json();
        const folders = Array.isArray(catalog?.maps) ? catalog.maps : [];
        for (const item of folders) {
          const folderName = typeof item === 'string' ? item : item.folderName || item.id;
          const inlineManifest = typeof item === 'object' && item.manifest ? item.manifest : null;
          if (inlineManifest) {
            this.registerCandidate(inlineManifest, folderName, `${this.baseUrl}/${folderName}`);
          } else {
            try {
              const mRes = await fetchImpl(`${this.baseUrl}/${folderName}/map.json`, { cache: 'no-store' });
              if (!mRes.ok) {
                this.invalidMaps.push({ folderName, id: null, errors: [`Không tải được map.json (HTTP ${mRes.status})`] });
                this.log('error', `Không tải được map.json cho "${folderName}" (HTTP ${mRes.status})`);
                continue;
              }
              const manifest = await mRes.json();
              this.registerCandidate(manifest, folderName, `${this.baseUrl}/${folderName}`);
            } catch (err) {
              this.invalidMaps.push({ folderName, id: null, errors: [err.message] });
              this.log('error', `Lỗi đọc map.json cho "${folderName}": ${err.message}`);
            }
          }
        }
        return this.list();
      }
    } catch (err) {
      this.log('warn', `Không tìm thấy catalog.json (${err.message}), dùng danh sách dự phòng`);
    }

    return this.list();
  }

  refresh(fetchImpl = fetch) {
    return this.discover(fetchImpl);
  }

  get(mapId) {
    return this.maps.get(mapId) || null;
  }

  has(mapId) {
    return this.maps.has(mapId);
  }

  list(filter = {}) {
    let arr = Array.from(this.maps.values());
    if (filter.environment && filter.environment !== 'all') {
      if (filter.environment === 'indoor') {
        arr = arr.filter((m) => m.settings?.indoor || m.environment === 'warehouse' || m.environment === 'indoor');
      } else if (filter.environment === 'outdoor') {
        arr = arr.filter((m) => !m.settings?.indoor && m.environment !== 'warehouse');
      } else if (filter.environment === 'weather') {
        arr = arr.filter((m) => m.features?.rain || m.features?.wind || m.features?.dust || m.features?.fog);
      } else {
        arr = arr.filter((m) => m.environment === filter.environment);
      }
    }
    if (filter.search) {
      const q = String(filter.search).toLowerCase();
      arr = arr.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
    }
    return arr;
  }
}
