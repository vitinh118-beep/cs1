// MapCollision.js: Nạp và quản lý hình học va chạm (AABB & collision mesh) của bản đồ hiện tại.
import * as THREE from 'three';

export class MapCollision {
  constructor() {
    this.aabbs = [];
    this.collisionObject = null;
  }

  fromBoxes(boxes = []) {
    this.aabbs = boxes.map((b) => ({
      minX: b.p[0] - b.s[0] / 2,
      maxX: b.p[0] + b.s[0] / 2,
      minY: b.p[1] - b.s[1] / 2,
      maxY: b.p[1] + b.s[1] / 2,
      minZ: b.p[2] - b.s[2] / 2,
      maxZ: b.p[2] + b.s[2] / 2,
    }));
    return this.aabbs;
  }

  fromCollisionScene(gltfScene, fallbackBoxes = []) {
    this.clear();
    if (!gltfScene) {
      return this.fromBoxes(fallbackBoxes);
    }
    this.collisionObject = gltfScene;
    gltfScene.updateMatrixWorld(true);
    const derived = [];
    gltfScene.traverse((child) => {
      if (child.isMesh && child.geometry) {
        child.geometry.computeBoundingBox();
        const box = new THREE.Box3().setFromObject(child);
        if (!box.isEmpty()) {
          derived.push({
            minX: box.min.x,
            maxX: box.max.x,
            minY: box.min.y,
            maxY: box.max.y,
            minZ: box.min.z,
            maxZ: box.max.z,
          });
        }
      }
    });
    this.aabbs = derived.length > 0 ? derived : this.fromBoxes(fallbackBoxes);
    return this.aabbs;
  }

  getBoxes() {
    return this.aabbs;
  }

  clear() {
    if (this.collisionObject) {
      this.collisionObject.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((mt) => mt && mt.dispose && mt.dispose());
        }
      });
      this.collisionObject = null;
    }
    this.aabbs = [];
  }
}
