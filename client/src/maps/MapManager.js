// MapManager.js: Điều phối vòng đời Map Pack (đăng ký, chọn map, nạp, giải phóng tài nguyên, spawn, chất lượng).
import { MapRegistry } from './MapRegistry.js';
import { MapLoader } from './MapLoader.js';
import { MapCollision } from './MapCollision.js';
import { MapSpawnManager } from './MapSpawnManager.js';
import { MapEnvironment } from './MapEnvironment.js';
import { getMapData, DEFAULT_MAP_ID } from '../game/maps.js';

export class MapManager {
  constructor(options = {}) {
    this.registry = options.registry || new MapRegistry({ baseUrl: options.baseUrl || '/assets/maps' });
    this.loader = options.loader || new MapLoader();
    this.collision = new MapCollision();
    this.spawns = new MapSpawnManager();
    this.environment = new MapEnvironment(options.quality || 'balanced');
    this.currentPack = null;
    this.currentLoaded = null;
    this.currentWorldData = null;

    // Seed các bản đồ built-in có sẵn để luôn khả dụng kể cả khi chưa có catalog.json
    this._seedBuiltinPacks();
  }

  _seedBuiltinPacks() {
    const builtinIds = [
      'warehouse', 'bridge', 'giza', 'greatwall', 'hoguom', 'paris', 'rome',
      'halong', 'hoian', 'sapa', 'hue', 'danang', 'dalat', 'nhatrang',
      'phuquoc', 'saigon', 'mocchau', 'fuji', 'petra', 'machupicchu',
      'santorini', 'angkor', 'london', 'newyork', 'seoul', 'rio', 'iceland',
    ];
    for (const id of builtinIds) {
      const d = getMapData(id);
      if (!d) continue;
      this.registry.registerCandidate(
        {
          id,
          name: d.name || id,
          version: '1.0.0',
          author: 'HACHIHI',
          description: d.desc || '',
          environment: d.theme?.kind || 'city',
          assets: {
            scene: 'scene.glb',
            collision: 'collision.glb',
            preview: 'preview.webp',
          },
          settings: {
            environment: d.theme?.kind || 'city',
            fog: Boolean(d.theme?.fog),
            weather: Array.isArray(d.theme?.ambient) && d.theme.ambient.includes('rain') ? 'rain' : 'clear',
            shadows: true,
          },
          features: {
            rain: Array.isArray(d.theme?.ambient) && d.theme.ambient.includes('rain'),
            wind: true,
            dust: Array.isArray(d.theme?.ambient) && d.theme.ambient.includes('sand'),
            fog: Boolean(d.theme?.fog),
          },
          performance: {
            recommendedQuality: 'balanced',
            maxVisibleEffects: 80,
          },
        },
        id,
        `/assets/maps/${id}`
      );
    }
  }

  async discoverMaps(fetchImpl = fetch) {
    await this.registry.discover(fetchImpl);
    return this.registry.list();
  }

  refreshMaps(fetchImpl = fetch) {
    return this.discoverMaps(fetchImpl);
  }

  listMaps(filter = {}) {
    return this.registry.list(filter);
  }

  getCurrentMap() {
    return this.currentPack;
  }

  getSpawnPoint(team = 'teamA', index = null) {
    return this.spawns.getSpawnPoint(team, index);
  }

  setQuality(quality) {
    const preset = this.environment.setQuality(quality);
    if (this.currentPack && this.currentLoaded) {
      this.environment.buildLightingConfig(this.currentPack, this.currentLoaded.lightingData || {});
    }
    return preset;
  }

  unloadCurrentMap() {
    if (this.currentLoaded?.sceneGltf?.scene) {
      this.loader.disposeSceneObject(this.currentLoaded.sceneGltf.scene);
    }
    this.collision.clear();
    this.currentLoaded = null;
    this.currentPack = null;
    this.currentWorldData = null;
  }

  async loadMap(mapId) {
    const targetId = mapId || DEFAULT_MAP_ID;
    let pack = this.registry.get(targetId);
    if (!pack) {
      await this.discoverMaps();
      pack = this.registry.get(targetId) || this.registry.get(DEFAULT_MAP_ID);
    }
    if (!pack) {
      throw new Error(`Không tìm thấy bản đồ hợp lệ: "${targetId}"`);
    }

    this.unloadCurrentMap();

    const legacyData = getMapData(pack.id);
    const loaded = await this.loader.loadPackAssets(pack, legacyData);

    const rawSpawns = loaded.spawnsData || (legacyData?.spawns ? {
      teamA: (legacyData.spawns.A?.points || []).map((pt, idx) => ({
        id: `a_${idx + 1}`,
        position: [pt[0], 0, pt[1]],
        rotation: 0,
      })),
      teamB: (legacyData.spawns.B?.points || []).map((pt, idx) => ({
        id: `b_${idx + 1}`,
        position: [pt[0], 0, pt[1]],
        rotation: 180,
      })),
    } : null);

    this.spawns.loadFromData(rawSpawns, legacyData?.size || 64);

    if (loaded.collisionGltf?.scene) {
      this.collision.fromCollisionScene(loaded.collisionGltf.scene, legacyData?.boxes || []);
    } else {
      this.collision.fromBoxes(legacyData?.boxes || []);
    }

    const lighting = this.environment.buildLightingConfig(pack, loaded.lightingData || {});

    this.currentPack = pack;
    this.currentLoaded = loaded;
    this.currentWorldData = {
      ...(legacyData || {}),
      id: pack.id,
      name: pack.name,
      version: pack.version,
      pack,
      lighting,
      sceneGltf: loaded.sceneGltf,
      boxes: legacyData?.boxes || [],
    };

    return this.currentWorldData;
  }
}
