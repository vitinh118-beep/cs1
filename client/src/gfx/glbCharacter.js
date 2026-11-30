// Nhân vật dựng từ model GLB có rig: nhiều mức LOD (mỗi mức một skeleton riêng), hoạt cảnh theo tốc độ/trạng thái.
// Quy ước asset (bindings.characters.A/B = [lod0, lod1, ...]): xương "spine*" để nghiêng theo góc ngắm; súng gắn vào node rỗng "WeaponSocket" nếu có,
// nếu không thì gắn vào ngực (xương spine_03/chest) ở tư thế súng cầm trước người, vì bộ hoạt cảnh chung (Quaternius UAL) không có tư thế cầm súng trường.
// bindings.animations (tuỳ chọn): asset chỉ chứa clip, dùng cho nhân vật nào cùng tên xương mà tự nó không có clip.
// Clip: Idle, Walk, Run, Crouch_Idle, Crouch_Walk, Jump, Reload, Death (tên khớp mờ, xem animLogic.js). Vị trí/hitbox của server không đổi; model chỉ là hình ảnh.
import * as THREE from 'three';
import { visuals } from './visuals.js';
import { AnimationController } from './animationManager.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TEAM_COLORS } from '../config.js';

const DISTANCES = [0, 18, 40, 80];

// Model nhìn về +Z (chuẩn glTF); game cần nhìn về -Z khi yaw = 0. Đặt false nếu model của bạn đã nhìn về -Z.
export const MODEL_FACES_PLUS_Z = true;
// Vị trí súng cầm trước người (hệ toạ độ nhân vật, nhìn về -Z, gốc ở chân) khi không có WeaponSocket.
const GUN_REST = new THREE.Vector3(0.14, 1.16, -0.3);
// Mức pha màu đội vào màu gốc của model (0 = giữ nguyên, 1 = màu đội hoàn toàn). Model chưa tô màu (UAL: cam/tím) cần mức cao.
const TEAM_TINT = 0.24; // giữ sắc vật liệu gốc; màu phe thể hiện chủ yếu qua áo giáp/phụ kiện

function findFirst(root, re) {
  let f = null;
  root.traverse((o) => { if (!f && re.test(o.name)) f = o; });
  return f;
}

// Vật liệu đã tô màu theo đội, dùng chung cho mọi nhân vật cùng đội (không nhân bản mỗi lần sinh nhân vật).
const tinted = new Map(); // `${team}:${material.uuid}` -> material
function tintFor(team, m) {
  const key = team + ':' + m.uuid;
  let t = tinted.get(key);
  if (!t) {
    t = m.clone();
    if (t.color) t.color.lerp(new THREE.Color(TEAM_COLORS[team] || '#888888'), TEAM_TINT);
    if (t.roughness !== undefined) t.roughness = Math.max(t.roughness, 0.7);
    tinted.set(key, t);
  }
  return t;
}
function applyTeamTint(object, team) {
  object.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => tintFor(team, m)) : tintFor(team, o.material);
  });
}

// Phụ kiện chiến thuật gắn vào xương: geometry/material dùng chung theo phe để hạn chế draw-call và VRAM.
const kitCache = new Map();
function bone(root, re) { return findFirst(root, re); }
function kitFor(team) {
  if (kitCache.has(team)) return kitCache.get(team);
  const isB = team === 'B';
  const armor = new THREE.MeshStandardMaterial({ color: isB ? 0x252d34 : 0x65583f, roughness: 0.88, metalness: 0.02 });
  const pouch = new THREE.MeshStandardMaterial({ color: isB ? 0x343c42 : 0x786b50, roughness: 0.94 });
  const accent = new THREE.MeshStandardMaterial({ color: isB ? 0x3f7bc0 : 0xc46b42, roughness: 0.72 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x171a1d, roughness: 0.96 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x59616a, roughness: 0.42, metalness: 0.72 });
  const box = (w,h,d) => new THREE.BoxGeometry(w,h,d);
  const sphere = (w,h,d) => { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(w,h,d); return g; };
  const merged = (items) => {
    const gs = items.map(([g, pos, rot]) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0,0,0]))), new THREE.Vector3(1,1,1));
      const c = g.clone(); c.applyMatrix4(m); return c;
    });
    const out = mergeGeometries(gs, false);
    gs.forEach((g) => g.dispose());
    return out;
  };
  const kit = {
    armor, pouch, accent, rubber, metal,
    chestArmor: merged([[box(0.39,0.43,0.19),[0,0.015,0.015]],[box(0.29,0.28,0.025),[0,0.015,0.118]]]),
    chestPouch: merged([[-0.145,-0.105,0.125],[-0.045,-0.105,0.125],[0.055,-0.105,0.125],[0.155,-0.105,0.125]].map((p) => [box(0.095,0.12,0.09),p])),
    chestAccent: merged([[box(0.045,0.36,0.035),[0.17,0.055,0.125],[0,0,-0.12]]]),
    chestRadio: merged([[box(0.075,0.17,0.055),[-0.205,0.075,0.015]],[box(0.045,0.36,0.035),[-0.13,0.015,-0.105],[0,0,0.34]]]),
    headArmor: sphere(0.155,0.12,0.17),
    headRubber: merged([[box(0.29,0.065,0.045),[0,-0.018,0.13]],[box(0.20,0.12,0.055),[0,-0.125,0.085]]]),
    headLens: merged([[-0.072,-0.018,0.157],[0.072,-0.018,0.157]].map((p) => [box(0.115,0.043,0.018),p])),
    knee: box(0.14,0.12,0.055),
  };
  kitCache.set(team, kit);
  return kit;
}
function addMesh(parent, geometry, material, pos, rot = null) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  m.castShadow = false; // nhân vật là nguồn bóng động đắt; body vẫn nhận ánh sáng chính
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function addTacticalKit(root, team) {
  const k = kitFor(team);
  const chest = bone(root, /^(spine_?02|spine_?03)$/i);
  const head = bone(root, /^head$/i);
  const leftCalf = bone(root, /^calf_l$/i);
  const rightCalf = bone(root, /^calf_r$/i);
  if (chest) {
    addMesh(chest, k.chestArmor, k.armor, [0,0,0]);
    addMesh(chest, k.chestPouch, k.pouch, [0,0,0]);
    addMesh(chest, k.chestAccent, k.accent, [0,0,0]);
    addMesh(chest, k.chestRadio, k.rubber, [0,0,0]);
  }
  if (head) {
    addMesh(head, k.headArmor, k.armor, [0,0.055,0]);
    addMesh(head, k.headRubber, k.rubber, [0,0,0]);
    addMesh(head, k.headLens, k.metal, [0,0,0]);
  }
  if (leftCalf) addMesh(leftCalf, k.knee, k.rubber, [0,0.08,0.075]);
  if (rightCalf) addMesh(rightCalf, k.knee, k.rubber, [0,0.08,0.075]);
}

export function tryBuildGlbCharacter(team) {
  if (!visuals.ready) return null;
  const b = visuals.assets.bindings;
  const list = b.characters && b.characters[team];
  if (!list || !list.length || !visuals.has(list[0])) return null;
  const extraClips = [].concat(b.animations || []).flatMap((id) => visuals.clips(id));

  const parts = [];
  const levels = [];
  list.forEach((id, i) => {
    if (!visuals.has(id)) return;
    const inst = visuals.instantiate(id);
    if (!inst) return;
    applyTeamTint(inst.object, team);
    addTacticalKit(inst.object, team);
    const clips = inst.animations.length ? inst.animations : extraClips;
    parts.push({ inst, ctrl: new AnimationController(inst.object, clips), spine: findFirst(inst.object, /spine/i) });
    levels.push({ object: inst.object, distance: DISTANCES[Math.min(i, DISTANCES.length - 1)] });
  });
  if (!levels.length) return null;

  const root = new THREE.Group();
  const lod = levels.length > 1 ? visuals.lod.create(levels) : null;
  const holder = new THREE.Group(); // quay model về đúng hướng nhìn của game
  if (MODEL_FACES_PLUS_Z) holder.rotation.y = Math.PI;
  holder.add(lod || levels[0].object);
  root.add(holder);
  root.updateMatrixWorld(true); // tư thế gốc (T-pose) trước khi hoạt cảnh chạy: dùng để tính trục và vị trí gắn súng

  const first = parts[0].inst.object;
  let socket = findFirst(first, /^weaponsocket$/i);
  if (!socket) {
    const chest = findFirst(first, /^(spine_?03|chest|upper_?chest)$/i) || findFirst(first, /spine/i);
    socket = new THREE.Object3D();
    if (chest) {
      // matrix cục bộ sao cho socket nằm đúng GUN_REST (hướng -Z) trong không gian nhân vật ở tư thế gốc, và đi theo ngực khi hoạt cảnh chạy
      const m = new THREE.Matrix4().copy(chest.matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(GUN_REST.x, GUN_REST.y, GUN_REST.z));
      socket.matrixAutoUpdate = false;
      socket.matrix.copy(m);
      chest.add(socket);
    } else {
      socket.position.copy(GUN_REST);
      root.add(socket);
    }
  }

  // Trục nghiêng theo góc ngắm = trục X của nhân vật (bên phải), đổi sang không gian cục bộ của xương spine; không giả định trục X của xương.
  const pitchAxes = parts.map((p) => {
    if (!p.spine) return null;
    const rot = new THREE.Quaternion();
    p.spine.getWorldQuaternion(rot);
    return new THREE.Vector3(1, 0, 0).applyQuaternion(rot.invert()).normalize();
  });
  const qTmp = new THREE.Quaternion();

  return {
    root,
    socket,
    playHit(head = false) { for (const p of parts) p.ctrl.playHit(head); },
    playFire() { for (const p of parts) p.ctrl.playFire(); },
    playDeath() { for (const p of parts) p.ctrl.playDeath(); },
    revive() { for (const p of parts) p.ctrl.revive(); },
    update(dt, speed, pitch, airborne, crouch = false, dead = false) {
      parts.forEach((p, i) => {
        if (lod && p.inst.object.visible === false) return; // chỉ cập nhật mức LOD đang hiện
        p.ctrl.setLocomotion({ speed, airborne, crouch, dead });
        p.ctrl.update(dt);
        // nghiêng thân theo góc ngắm, cộng lên hoạt cảnh (quaternion, không cộng dồn Euler)
        if (p.spine && pitchAxes[i] && !dead) p.spine.quaternion.multiply(qTmp.setFromAxisAngle(pitchAxes[i], pitch * 0.5));
      });
    },
    dispose() {
      if (lod) visuals.lod.remove(lod);
      for (const p of parts) { p.ctrl.dispose(); visuals.cache.release(p.inst); }
    },
  };
}
