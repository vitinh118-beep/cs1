// MapLoader.js: Tải tài nguyên của Map Pack (map.json, spawns.json, lighting.json, GLB nếu có) và giải phóng bộ nhớ.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class MapLoader {
  constructor(options = {}) {
    this.gltfLoader = options.gltfLoader || new GLTFLoader();
    this.cache = new Map();
  }

  async fetchJsonSafe(url, fallback = null) {
    if (!url) return fallback;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return fallback;
      return await res.json();
    } catch {
      return fallback;
    }
  }

  async loadGlbSafe(url) {
    if (!url || !this.gltfLoader) return null;
    try {
      const head = await fetch(url, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      if (head && !head.ok) return null;
      return await new Promise((resolve, reject) => {
        this.gltfLoader.load(url, (gltf) => resolve(gltf), undefined, (err) => reject(err));
      });
    } catch {
      return null;
    }
  }

  async loadPackAssets(pack, legacyMapData = null) {
    const [spawnsRaw, lightingRaw] = await Promise.all([
      this.fetchJsonSafe(pack.spawnsUrl, legacyMapData?.spawns || null),
      this.fetchJsonSafe(pack.lightingUrl, null),
    ]);

    const [sceneGltf, collisionGltf] = await Promise.all([
      this.loadGlbSafe(pack.sceneUrl),
      this.loadGlbSafe(pack.collisionUrl),
    ]);

    return {
      pack,
      spawnsData: spawnsRaw,
      lightingData: lightingRaw,
      sceneGltf,
      collisionGltf,
      legacyMapData,
    };
  }

  disposeSceneObject(obj) {
    if (!obj) return;
    obj.traverse((child) => {
      if (child.geometry) {
        child.geometry.dispose();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (!mat) continue;
          for (const key of Object.keys(mat)) {
            const val = mat[key];
            if (val && val.isTexture) val.dispose();
          }
          if (typeof mat.dispose === 'function') mat.dispose();
        }
      }
    });
  }

  clearCache() {
    this.cache.clear();
  }
}
