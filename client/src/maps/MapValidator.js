// MapValidator.js: Kiểm tra tính hợp lệ của Map Pack (manifest, ID, phiên bản, tài nguyên, spawn, lighting).
const ID_RE = /^[a-z0-9][a-z0-9-_]{1,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function isSafeRelativePath(rel) {
  if (typeof rel !== 'string' || !rel.trim()) return false;
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[a-zA-Z]:/.test(rel)) return false;
  const parts = rel.split(/[\\/]+/);
  return !parts.some((p) => p === '..');
}

export function validateManifest(raw, folderName = '') {
  const errors = [];
  const warnings = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['map.json không phải object JSON hợp lệ'], warnings };
  }
  const id = String(raw.id || '').trim();
  if (!ID_RE.test(id)) {
    errors.push(`ID bản đồ không hợp lệ ("${id}") — chỉ cho phép chữ thường, số, gạch ngang/gạch dưới (2-64 ký tự)`);
  }
  if (folderName && id && folderName !== id && !folderName.endsWith(`-${id}`)) {
    warnings.push(`Tên thư mục "${folderName}" khác ID "${id}"`);
  }
  const name = String(raw.name || '').trim();
  if (!name) errors.push('Thiếu trường bắt buộc: name');

  const version = String(raw.version || '1.0.0').trim();
  if (!SEMVER_RE.test(version)) {
    errors.push(`Phiên bản không hợp lệ ("${version}"), cần dạng semver như 1.0.0`);
  }

  const assets = raw.assets && typeof raw.assets === 'object' ? raw.assets : {};
  for (const [k, val] of Object.entries(assets)) {
    if (val !== null && val !== undefined && val !== '' && !isSafeRelativePath(String(val))) {
      errors.push(`Đường dẫn tài nguyên assets.${k} không an toàn hoặc vượt ngoài thư mục map: "${val}"`);
    }
  }
  if (raw.spawnPoints && !isSafeRelativePath(String(raw.spawnPoints))) {
    errors.push(`Đường dẫn spawnPoints không hợp lệ: "${raw.spawnPoints}"`);
  }
  if (raw.lighting && !isSafeRelativePath(String(raw.lighting))) {
    errors.push(`Đường dẫn lighting không hợp lệ: "${raw.lighting}"`);
  }

  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const environment = String(settings.environment || raw.environment || 'generic');
  const features = raw.features && typeof raw.features === 'object' ? raw.features : {
    rain: false,
    wind: false,
    dust: false,
    fog: Boolean(settings.fog),
  };
  const performance = raw.performance && typeof raw.performance === 'object' ? raw.performance : {
    recommendedQuality: 'balanced',
    maxVisibleEffects: 80,
  };

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: {
      id,
      name: name || id,
      version,
      author: String(raw.author || 'HACHIHI').trim(),
      description: String(raw.description || '').trim(),
      environment,
      recommendedPlayers: Number(raw.recommendedPlayers) || 8,
      assets: {
        scene: assets.scene || null,
        collision: assets.collision || null,
        preview: assets.preview || null,
      },
      spawnPointsFile: raw.spawnPoints || 'spawns.json',
      lightingFile: raw.lighting || 'lighting.json',
      settings: {
        environment,
        fog: Boolean(settings.fog),
        weather: String(settings.weather || 'clear'),
        shadows: settings.shadows !== false,
        indoor: Boolean(settings.indoor),
      },
      features: {
        rain: Boolean(features.rain),
        wind: Boolean(features.wind),
        dust: Boolean(features.dust),
        fog: Boolean(features.fog),
      },
      performance: {
        recommendedQuality: ['low', 'balanced', 'high'].includes(performance.recommendedQuality)
          ? performance.recommendedQuality
          : 'balanced',
        maxVisibleEffects: Math.max(10, Math.min(500, Number(performance.maxVisibleEffects) || 80)),
      },
    },
  };
}

export function validateSpawnsData(raw) {
  const errors = [];
  const normalizeTeam = (list, teamName) => {
    if (!Array.isArray(list) || list.length === 0) {
      errors.push(`Thiếu hoặc rỗng danh sách spawn của ${teamName}`);
      return [];
    }
    const clean = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const pos = Array.isArray(item?.position) ? item.position : item;
      if (!Array.isArray(pos) || pos.length < 3 || pos.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
        errors.push(`${teamName}[${i}] có tọa độ position không hợp lệ`);
        continue;
      }
      const [x, y, z] = pos;
      const clampedY = y < -0.5 ? 0 : y;
      const rot = typeof item?.rotation === 'number' && Number.isFinite(item.rotation) ? item.rotation : 0;
      clean.push({
        id: String(item?.id || `${teamName.toLowerCase()}_${i + 1}`),
        position: [x, clampedY, z],
        rotation: rot,
      });
    }
    if (clean.length === 0) {
      errors.push(`Không có điểm spawn hợp lệ nào cho ${teamName}`);
    }
    return clean;
  };

  const teamA = normalizeTeam(raw?.teamA || raw?.A, 'teamA');
  const teamB = normalizeTeam(raw?.teamB || raw?.B, 'teamB');

  // Kiểm tra chồng lấn tối thiểu (< 1.0m)
  const checkOverlap = (pts, label) => {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].position[0] - pts[j].position[0];
        const dz = pts[i].position[2] - pts[j].position[2];
        if (Math.hypot(dx, dz) < 1.0) {
          errors.push(`Hai điểm spawn ${pts[i].id} và ${pts[j].id} ở ${label} quá gần nhau (< 1.0m)`);
        }
      }
    }
  };
  checkOverlap(teamA, 'teamA');
  checkOverlap(teamB, 'teamB');

  return {
    valid: errors.length === 0,
    errors,
    spawns: { teamA, teamB },
  };
}
