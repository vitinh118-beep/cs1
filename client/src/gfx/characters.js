// Nhân vật 0.5 "Modern Tactical Realism": tỷ lệ người thật, cơ chi thon, mũ chiến thuật + kính, áo giáp có túi đạn,
// balo, găng, ủng. Hai phe khác trang phục rõ (A: cát/đất, B: xám xanh đậm) và đều có dải nhận diện màu đội.
// Giữ nguyên API cũ (Character, makeCorpse, updateCorpse) nên world.js không cần sửa.
// Hình học dựng một lần cho mỗi phe rồi chia sẻ giữa mọi nhân vật (tiết kiệm bộ nhớ, ít draw call).
import * as THREE from 'three';
import { TEAM_COLORS } from '../config.js';
import { buildGun, GUN_MAT } from './guns.js';
import { rbox, limb, ellipsoid, mergeAll, noiseTexture, xform, planarUV } from './shapes.js';
import { fabric as procFabric } from './proctex.js';
import { gaitParams, headingAngle, lowerBodyTarget, crouchPose, damp, readyTarget, armsPose, flinchAmount, swapAmount, SWAP_TIME, deathPose } from './gait.js';
import { tryBuildGlbCharacter } from './glbCharacter.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const fabricRough = noiseTexture(21, 128, 170, 255, 3);

// Texture vải dệt sinh bằng code cho quần áo, áo giáp, túi (map xám trung tính nhân với màu phe + pháp tuyến sợi vải).
// UV phẳng theo mét (planarUV trong part()) nên sợi vải đều trên mọi chi tiết; lỗi => giữ vật liệu cũ.
const CLOTH_TILE = 0.14;
function clothTextures() {
  try {
    const s = procFabric(256, 61, [200, 200, 200], 30);
    // Chuẩn hoá độ sáng trung bình của map về ~232 (sRGB) để vải giữ đúng màu phe, chỉ thêm biến thiên sợi dệt
    let sum = 0;
    for (let i = 0; i < s.color.length; i += 4) sum += s.color[i];
    const gain = 232 / (sum / (s.color.length / 4));
    for (let i = 0; i < s.color.length; i += 4) for (let j = 0; j < 3; j++) s.color[i + j] = Math.min(255, s.color[i + j] * gain);
    const mk = (data, srgb) => {
      const t = new THREE.DataTexture(data, s.size, s.size, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1 / CLOTH_TILE, 1 / CLOTH_TILE);
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    return { map: mk(s.color, true), normal: mk(s.normal, false) };
  } catch (e) {
    console.warn('[characters] Không sinh được texture vải, dùng vật liệu phẳng:', e);
    return null;
  }
}
let cloth; // tạo lười, dùng chung cho cả hai phe
const camoMaps = new Map();
function camouflageTexture(team) {
  if (camoMaps.has(team)) return camoMaps.get(team);
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const palettes = team === 'B'
    ? ['#303a43', '#46515a', '#20282f', '#59636a', '#343b40']
    : ['#756b50', '#918365', '#4f5139', '#a09270', '#5e5945'];
  let seed = team === 'B' ? 0x51a7 : 0x7a31;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  g.fillStyle = palettes[0]; g.fillRect(0, 0, 256, 256);
  // Mảng ngụy trang mềm, bất quy tắc; không dùng ảnh ngoài và được chia sẻ giữa các nhân vật.
  for (let i = 0; i < 95; i++) {
    g.fillStyle = palettes[1 + Math.floor(rnd() * (palettes.length - 1))];
    const x = rnd() * 256, y = rnd() * 256, rx = 5 + rnd() * 22, ry = 4 + rnd() * 15;
    g.beginPath(); g.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  camoMaps.set(team, tex); return tex;
}

const PALETTE = {
  A: { uniform: 0x7b6d52, vest: 0x5c5340, pouch: 0x4d4636, helmet: 0x6b5f47, boot: 0x2b241c, face: 'goggles', accent: 0xc4503e },
  B: { uniform: 0x3d4650, vest: 0x24282d, pouch: 0x1b1e22, helmet: 0x2b3036, boot: 0x16181b, face: 'mask', accent: 0x3f7bc0 },
};

const mats = new Map();
function teamMats(team) {
  if (mats.has(team)) return mats.get(team);
  const p = PALETTE[team] || PALETTE.A;
  const accent = new THREE.Color(TEAM_COLORS[team] || p.accent).lerp(new THREE.Color(p.accent), 0.5);
  // Vải: lớp sheen (ánh mờ ở rìa) giúp áo/quần giống vải thật thay vì nhựa mờ.
  if (cloth === undefined) cloth = clothTextures();
  const fab = (c, r = 0.95) => new THREE.MeshPhysicalMaterial({
    color: c, roughness: r, metalness: 0, roughnessMap: fabricRough, sheen: 0.7, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x9a9a92),
    ...(cloth ? { map: cloth.map, normalMap: cloth.normal, normalScale: new THREE.Vector2(0.7, 0.7) } : {}),
  });
  const m = {
    uniform: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: camouflageTexture(team), roughness: 0.94, metalness: 0, roughnessMap: fabricRough, sheen: 0.35, sheenRoughness: 0.78, ...(cloth ? { normalMap: cloth.normal, normalScale: new THREE.Vector2(0.55, 0.55) } : {}) }),
    vest: fab(p.vest, 0.88),
    pouch: fab(p.pouch, 0.9),
    helmet: new THREE.MeshStandardMaterial({ color: p.helmet, roughness: 0.55, metalness: 0.08, roughnessMap: fabricRough }),
    boot: new THREE.MeshStandardMaterial({ color: p.boot, roughness: 0.7, metalness: 0.02 }),
    mask: fab(0x15171a, 0.95),
    // Dải nhận diện đội: mờ, hơi sáng để dễ thấy nhưng không phát sáng
    team: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.7, metalness: 0, emissive: accent.clone().multiplyScalar(0.12) }),
    skin: GUN_MAT.skin,
    glove: GUN_MAT.glove,
    glass: new THREE.MeshStandardMaterial({ color: 0x0b1116, roughness: 0.05, metalness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.45, metalness: 0.85 }),
  };
  mats.set(team, m);
  return m;
}

// Cache hình học đã gộp: key -> { matName: BufferGeometry }
const geoCache = new Map();
function part(key, team, build, shadow = true) {
  const ck = `${team}:${key}`;
  let entry = geoCache.get(ck);
  if (!entry) {
    const parts = build();
    entry = {};
    for (const [name, geos] of Object.entries(parts)) if (geos.length) entry[name] = planarUV(mergeAll(geos));
    geoCache.set(ck, entry);
  }
  const m = teamMats(team);
  const g = new THREE.Group();
  for (const [name, geo] of Object.entries(entry)) {
    const mesh = new THREE.Mesh(geo, m[name]);
    mesh.castShadow = shadow;
    g.add(mesh);
  }
  return g;
}

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// Khuỷu tay theo IK hai xương: vai s, tay h, chiều dài l1/l2, hint = hướng khuỷu gập ra.
function elbow(s, h, l1, l2, hint) {
  const S = V(s);
  const H = V(h);
  const d = Math.min(S.distanceTo(H), l1 + l2 - 0.002);
  const dir = H.clone().sub(S).normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const hv = V(hint);
  const perp = hv.sub(dir.clone().multiplyScalar(hv.dot(dir))).normalize();
  return S.clone().add(dir.multiplyScalar(a)).add(perp.multiplyScalar(hh)).toArray();
}

// Tay cầm súng: vai -> khuỷu -> bàn tay (găng) cho từng loại súng. Toạ độ trong nhóm arms.
const HOLD = {
  1: { r: [0.12, -0.15, -0.165], l: [0.105, -0.085, -0.56] }, // súng trường
  2: { r: [0.12, -0.13, -0.215], l: [0.1, -0.135, -0.205] }, // súng lục
  3: { r: [0.12, -0.145, -0.17], l: [0.105, -0.1, -0.6] }, // shotgun
  4: { r: [0.12, -0.15, -0.165], l: [0.105, -0.085, -0.56] }, // AK
  5: { r: [0.12, -0.145, -0.17], l: [0.105, -0.09, -0.48] }, // tiểu liên
  6: { r: [0.12, -0.15, -0.165], l: [0.105, -0.08, -0.62] }, // bắn tỉa
  7: { r: [0.12, -0.15, -0.165], l: [0.105, -0.12, -0.5] }, // đại liên
  8: { r: [0.12, -0.13, -0.215], l: [0.095, -0.135, -0.205] }, // Desert Eagle
  9: { r: [0.12, -0.145, -0.17], l: [0.105, -0.1, -0.55] }, // shotgun tự động
  10: { r: [0.12, -0.13, -0.21], l: [0.06, -0.15, -0.14] }, // dao
};

function armsFor(team, slot) {
  return part(`arms${slot}`, team, () => {
    const P = { uniform: [], glove: [], vest: [], team: [] };
    const hold = HOLD[slot];
    for (const sx of [1, -1]) {
      const hand = sx > 0 ? hold.r : hold.l;
      const shoulder = [sx * 0.2, 0.02, 0.02];
      const el = elbow(shoulder, hand, 0.29, 0.27, [sx * 0.8, -1, 0.15]);
      P.uniform.push(ellipsoid(0.058, 0.062, 0.062, shoulder[0], shoulder[1], shoulder[2], 12, 8)); // vai
      P.uniform.push(limb(shoulder, el, 0.055, 0.046, 10));
      P.uniform.push(limb(el, [el[0] * 0.2 + hand[0] * 0.8, el[1] * 0.2 + hand[1] * 0.8, el[2] * 0.2 + hand[2] * 0.8], 0.047, 0.036, 10));
      P.uniform.push(ellipsoid(0.05, 0.05, 0.05, el[0], el[1], el[2], 10, 8)); // khuỷu
      // Găng + ngón: bàn tay chính + cụm ngón nắm
      const hp = V(hand);
      const palm = rbox(0.052, 0.036, 0.075, 0.01, hp.x, hp.y, hp.z);
      P.glove.push(palm);
      P.glove.push(rbox(0.05, 0.018, 0.034, 0.007, hp.x + sx * 0.006, hp.y - 0.022, hp.z - 0.036));
      P.glove.push(limb([hp.x - sx * 0.02, hp.y + 0.006, hp.z + 0.02], [hp.x - sx * 0.03, hp.y + 0.02, hp.z - 0.04], 0.011, 0.009, 6)); // ngón cái
      if (sx > 0) P.team.push(rbox(0.012, 0.06, 0.07, 0.003, el[0] * 0.4 + shoulder[0] * 0.6 + 0.045, (el[1] + shoulder[1]) / 2, (el[2] + shoulder[2]) / 2)); // băng tay đội
    }
    return P;
  });
}

function legPart(team, side) {
  return part(`thigh${side}`, team, () => {
    const P = { uniform: [], vest: [], pouch: [], metal: [] };
    P.uniform.push(limb([0, 0.02, 0], [0, -0.43, 0.01], 0.092, 0.066, 12));
    P.uniform.push(ellipsoid(0.095, 0.1, 0.1, 0, 0.0, 0, 12, 8)); // mông/đùi trên
    P.pouch.push(rbox(0.03, 0.15, 0.1, 0.012, side * 0.085, -0.2, 0.0)); // túi hông
    P.vest.push(ellipsoid(0.058, 0.07, 0.05, 0, -0.43, -0.05, 10, 8)); // đầu gối đệm
    P.vest.push(rbox(0.105, 0.115, 0.025, 0.012, 0, -0.43, -0.092)); // mặt bảo vệ gối
    P.metal.push(rbox(0.018, 0.018, 0.008, 0.003, -0.034, -0.43, -0.108));
    P.metal.push(rbox(0.018, 0.018, 0.008, 0.003, 0.034, -0.43, -0.108));
    if (side > 0) P.pouch.push(rbox(0.04, 0.17, 0.09, 0.012, 0.09, -0.16, 0.02)); // bao súng ngắn
    return P;
  });
}

function shinPart(team) {
  return part('shin', team, () => {
    const P = { uniform: [], boot: [], metal: [] };
    P.uniform.push(limb([0, 0.0, 0.0], [0, -0.38, 0.0], 0.066, 0.05, 12));
    P.boot.push(limb([0, -0.28, 0], [0, -0.43, 0], 0.058, 0.056, 12)); // cổ ủng
    P.boot.push(rbox(0.105, 0.075, 0.265, 0.025, 0, -0.455, -0.05)); // mũi + thân ủng
    P.boot.push(rbox(0.1, 0.05, 0.1, 0.02, 0, -0.43, 0.05)); // gót
    P.boot.push(rbox(0.108, 0.025, 0.285, 0.008, 0, -0.485, -0.055)); // đế
    // Nẹp cổ ủng, dây buộc và móc kim loại.
    for (let i = 0; i < 4; i++) {
      const y = -0.39 - i * 0.018;
      P.metal.push(limb([-0.025, y, -0.105], [0.025, y - 0.008, -0.105], 0.0035, 0.0035, 6));
    }
    P.metal.push(ellipsoid(0.008, 0.012, 0.008, 0.043, -0.34, -0.015, 6, 6));
    return P;
  });
}

function torsoPart(team) {
  return part('torso', team, () => {
    const P = { uniform: [], vest: [], pouch: [], team: [], metal: [] };
    // Thân áo + hông + thắt lưng
    P.uniform.push(rbox(0.4, 0.46, 0.23, 0.07, 0, 0.0, 0));
    P.uniform.push(rbox(0.35, 0.2, 0.22, 0.06, 0, -0.27, 0));
    P.uniform.push(ellipsoid(0.09, 0.07, 0.095, 0, 0.26, 0, 12, 8)); // gốc cổ
    P.vest.push(rbox(0.37, 0.05, 0.25, 0.015, 0, -0.18, 0)); // thắt lưng chiến thuật
    P.metal.push(rbox(0.05, 0.036, 0.02, 0.006, 0, -0.18, -0.13));
    // Áo giáp: tấm trước/sau, vai, nẹp bên
    P.vest.push(rbox(0.385, 0.42, 0.075, 0.03, 0, 0.02, -0.13));
    P.vest.push(rbox(0.38, 0.4, 0.07, 0.03, 0, 0.02, 0.125));
    P.vest.push(rbox(0.065, 0.12, 0.26, 0.02, -0.2, 0.2, 0));
    P.vest.push(rbox(0.065, 0.12, 0.26, 0.02, 0.2, 0.2, 0));
    P.vest.push(rbox(0.05, 0.3, 0.2, 0.02, -0.2, -0.03, 0)); // cummerbund bên
    P.vest.push(rbox(0.05, 0.3, 0.2, 0.02, 0.2, -0.03, 0));
    // Túi đạn ngực (3 túi có nắp) + túi dụng cụ
    for (const x of [-0.115, 0, 0.115]) {
      P.pouch.push(rbox(0.1, 0.14, 0.05, 0.012, x, -0.04, -0.19));
      P.vest.push(rbox(0.1, 0.035, 0.054, 0.01, x, 0.02, -0.19)); // nắp túi
    }
    P.pouch.push(rbox(0.12, 0.09, 0.05, 0.012, 0.12, -0.17, -0.18));
    // Bảng nhận diện đội (nhỏ, mờ) ở ngực trái + vai
    P.team.push(rbox(0.075, 0.045, 0.01, 0.004, -0.11, 0.14, -0.172));
    P.team.push(rbox(0.05, 0.03, 0.012, 0.004, -0.2, 0.26, 0.0));
    P.team.push(rbox(0.05, 0.03, 0.012, 0.004, 0.2, 0.26, 0.0));
    // Balo tấn công + cuộn chăn + dây
    P.pouch.push(rbox(0.3, 0.38, 0.13, 0.04, 0, 0.02, 0.22));
    P.pouch.push(rbox(0.22, 0.14, 0.09, 0.03, 0, -0.08, 0.31));
    P.uniform.push(limb([-0.12, 0.25, 0.26], [0.12, 0.25, 0.26], 0.05, 0.05, 10));
    P.metal.push(rbox(0.03, 0.02, 0.02, 0.004, 0, 0.0, 0.29));
    // MOLLE webbing, khóa kim loại, túi y tế và radio để silhouette đọc rõ ở cự ly trung bình.
    for (const x of [-0.145, -0.07, 0.07, 0.145]) {
      P.pouch.push(rbox(0.012, 0.31, 0.012, 0.003, x, 0.015, -0.174));
      for (const y of [-0.09, -0.015, 0.06]) P.metal.push(rbox(0.018, 0.012, 0.008, 0.002, x, y, -0.184));
    }
    // Dây đeo chéo trước ngực và khóa điều chỉnh.
    P.uniform.push(limb([-0.17, 0.22, -0.16], [0.17, -0.17, -0.16], 0.018, 0.018, 8));
    P.metal.push(rbox(0.045, 0.035, 0.012, 0.004, 0.025, 0.015, -0.19));
    // Radio vai trái, núm chỉnh và anten ngắn.
    P.pouch.push(rbox(0.085, 0.13, 0.055, 0.012, -0.205, 0.22, -0.015));
    P.metal.push(rbox(0.012, 0.12, 0.012, 0.003, -0.225, 0.31, -0.015));
    P.metal.push(ellipsoid(0.012, 0.012, 0.012, -0.205, 0.29, -0.047, 8, 6));
    // Túi hông, túi cứu thương có nắp và khóa.
    for (const x of [-0.205, 0.205]) {
      P.pouch.push(rbox(0.095, 0.13, 0.08, 0.012, x, -0.24, -0.015));
      P.vest.push(rbox(0.098, 0.025, 0.084, 0.006, x, -0.17, -0.02));
      P.metal.push(rbox(0.018, 0.018, 0.009, 0.002, x, -0.18, -0.064));
    }
    return P;
  });
}

function headPart(team) {
  const p = PALETTE[team] || PALETTE.A;
  return part('head', team, () => {
    const P = { skin: [], helmet: [], mask: [], glass: [], team: [], pouch: [], metal: [], vest: [] };
    // Cổ + đầu (mặt thon, mũi, cằm)
    P.skin.push(limb([0, -0.16, 0.0], [0, -0.01, 0.0], 0.052, 0.045, 10));
    const face = p.face === 'mask' ? P.mask : P.skin;
    face.push(ellipsoid(0.083, 0.108, 0.097, 0, 0.045, -0.005, 18, 14));
    face.push(ellipsoid(0.05, 0.05, 0.06, 0, -0.03, -0.03, 12, 8)); // hàm + cằm
    face.push(ellipsoid(0.014, 0.026, 0.02, 0, 0.03, -0.1, 8, 6)); // sống mũi
    P.skin.push(ellipsoid(0.014, 0.025, 0.012, -0.085, 0.04, 0.0, 6, 6)); // tai
    P.skin.push(ellipsoid(0.014, 0.025, 0.012, 0.085, 0.04, 0.0, 6, 6));
    // Mũ bảo hộ kiểu ACH: vỏ nửa cầu + vành trước/sau + ray hông + ngàm NVG
    const shell = new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    shell.scale(0.125, 0.118, 0.15);
    xform(shell, { p: [0, 0.07, 0.005], r: [-0.08, 0, 0] });
    P.helmet.push(shell);
    P.helmet.push(rbox(0.2, 0.014, 0.05, 0.006, 0, 0.088, -0.12)); // vành trước
    P.helmet.push(rbox(0.19, 0.016, 0.06, 0.006, 0, 0.04, 0.125)); // vành sau (gáy)
    P.helmet.push(rbox(0.02, 0.05, 0.1, 0.006, -0.123, 0.07, 0.0)); // ray hông
    P.helmet.push(rbox(0.02, 0.05, 0.1, 0.006, 0.123, 0.07, 0.0));
    P.metal.push(rbox(0.05, 0.04, 0.02, 0.006, 0, 0.115, -0.12)); // ngàm NVG
    P.team.push(rbox(0.1, 0.022, 0.012, 0.004, 0, 0.145, -0.13)); // dải đội trước mũ
    P.pouch.push(rbox(0.1, 0.045, 0.045, 0.012, 0, 0.1, 0.14)); // túi đối trọng sau mũ
    P.vest.push(rbox(0.015, 0.02, 0.08, 0.004, 0, 0.0, -0.01)); // quai cằm (đơn giản)
    // Kính bảo hộ hai tròng kiểu tactical: viền cao su, tròng phản quang và cầu nối.
    for (const x of [-0.043, 0.043]) {
      const rim = new THREE.TorusGeometry(0.039, 0.008, 8, 22);
      rim.scale(1.08, 0.78, 1); rim.translate(x, 0.066, -0.105); P.helmet.push(rim);
      P.glass.push(ellipsoid(0.035, 0.027, 0.008, x, 0.066, -0.108, 16, 10));
      // Mắt và lông mày vẫn đọc được qua tròng tối ở cự ly gần.
      P.skin.push(ellipsoid(0.012, 0.008, 0.004, x, 0.049, -0.117, 10, 6));
      P.mask.push(limb([x - 0.018, 0.094, -0.105], [x + 0.018, 0.094, -0.105], 0.004, 0.004, 6));
    }
    P.helmet.push(rbox(0.018, 0.018, 0.018, 0.004, 0, 0.066, -0.108)); // cầu nối kính
    P.vest.push(rbox(0.19, 0.014, 0.035, 0.006, 0, 0.066, -0.035)); // dây kính ôm đầu
    P.vest.push(rbox(0.19, 0.012, 0.028, 0.005, 0, 0.066, 0.075));
    // Khăn cổ/che gáy, nếp gấp vải quanh cổ.
    P.mask.push(ellipsoid(0.105, 0.055, 0.105, 0, -0.105, 0.005, 16, 10));
    P.mask.push(limb([-0.075, -0.11, -0.055], [0.075, -0.11, -0.055], 0.012, 0.012, 8));
    // Tai nghe liên lạc
    P.vest.push(ellipsoid(0.02, 0.05, 0.05, -0.095, 0.045, 0.01, 8, 8));
    P.vest.push(ellipsoid(0.02, 0.05, 0.05, 0.095, 0.045, 0.01, 8, 8));
    return P;
  });
}

function makeNameSprite(name, color) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.font = 'bold 34px Segoe UI, Arial, sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(0,0,0,0.8)';
    g.strokeText(name, 128, 44);
    g.fillStyle = color;
    g.fillText(name, 128, 44);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sp.scale.set(1.5, 0.375, 1);
  sp.position.y = 2.2;
  sp.renderOrder = 10;
  return sp;
}

// Mẫu súng dùng chung (clone nhẹ vì geometry/vật liệu được chia sẻ).
const SLOT_ID = { 1: 'rifle', 2: 'pistol', 3: 'shotgun', 4: 'ak', 5: 'smg', 6: 'sniper', 7: 'lmg', 8: 'deagle', 9: 'autoshotgun', 10: 'knife' };
const gunCache = {};
// Xoá bộ nhớ đệm súng sau khi model GLB nạp xong, để nhân vật dựng sau đó dùng súng GLB thay vì bản dựng bằng code.
export function clearGunCache() {
  for (const k of Object.keys(gunCache)) delete gunCache[k];
}
function gunFor(id) {
  if (!gunCache[id]) gunCache[id] = buildGun(id);
  return gunCache[id];
}

export class Character {
  constructor(name, team, showName) {
    this.team = team;
    this.group = new THREE.Group();
    this.phase = Math.random() * 6;
    this.slot = 1;
    this.lean = 0;
    this.t = Math.random() * 10;
    this.lowerYaw = 0; // xoay của nửa thân dưới so với hướng nhìn
    this.dir = 1; // chiều bước (-1 khi lùi)
    this.mv = 0; // mức đang di chuyển 0..1 (mượt)
    this.air = 0; // mức đang ở trên không 0..1 (mượt)
    this.kickV = 0; // giật súng khi bắn
    this.aimT = 0; // còn bao lâu thì giữ súng ngắm sau khi bắn (không hạ súng khi đang bắn)
    this.ready = 0; // mức hạ súng khi chạy 0..1 (mượt)
    this.flinchV = 0; // trúng đạn: thời gian còn lại 1 -> 0
    this.flinchHead = false;
    this.flinchBack = 1;
    this.flinchSide = 0;
    this.wantSlot = 1; // súng muốn đổi sang
    this.swapT = 0; // thời gian còn lại của động tác đổi súng

    // Model GLB (nếu thư viện tài nguyên có) hoặc nhân vật dựng bằng code (fallback)
    this.glb = tryBuildGlbCharacter(team);
    if (this.glb) {
      this.group.add(this.glb.root);
      this.legs = [];
      this.torso = new THREE.Group();
      this.head = new THREE.Group();
      this.arms = new THREE.Group();
      this.gunHolder = new THREE.Group();
      this.glb.socket.add(this.gunHolder);
    } else {
    // Nửa thân dưới (hai chân) nằm trong nhóm riêng để xoay theo hướng di chuyển, độc lập với thân trên đang nhìn/ngắm
    this.lower = new THREE.Group();
    this.lower.userData.role = 'lower';
    this.group.add(this.lower);
    // Chân: pivot ở hông, đầu gối gập khi bước
    this.legs = [];
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group();
      hip.userData.role = 'hip';
      hip.position.set(sx * 0.1, 0.92, 0);
      hip.add(legPart(team, sx));
      const knee = new THREE.Group();
      knee.userData.role = 'knee';
      knee.position.set(0, -0.43, 0.01);
      knee.add(shinPart(team));
      hip.add(knee);
      this.lower.add(hip);
      this.legs.push({ hip, knee });
    }

    this.torso = new THREE.Group();
    this.torso.userData.role = 'torso';
    this.torso.position.set(0, 1.2, 0);
    this.torso.add(torsoPart(team));
    this.group.add(this.torso);

    this.head = new THREE.Group();
    this.head.userData.role = 'head';
    this.head.position.set(0, 1.62, 0);
    this.head.add(headPart(team));
    this.group.add(this.head);

    // Tay + súng: nhóm xoay theo góc ngắm. Mỗi loại súng có bộ tay riêng (tư thế cầm đúng).
    this.arms = new THREE.Group();
    this.arms.userData.role = 'arms';
    this.arms.position.set(0, 1.4, 0);
    this.group.add(this.arms);
    this.gunHolder = new THREE.Group();
    this.gunHolder.position.set(0.12, -0.06, -0.28);
    this.arms.add(this.gunHolder);
    }

    this.guns = {};
    this.armSets = {};
    this.ensureSlot(1);
    this.guns[1].visible = true;
    if (this.armSets[1]) this.armSets[1].visible = true;

    if (showName) {
      this.label = makeNameSprite(name, TEAM_COLORS[team] || '#ffffff');
      this.group.add(this.label);
    }
    this.group.visible = false;
  }

  // Dựng súng + tay cho một kiểu dáng khi cần lần đầu (tránh dựng sẵn cả 9 bộ cho mỗi nhân vật).
  ensureSlot(slot) {
    if (this.guns[slot]) return;
    const id = SLOT_ID[slot];
    if (!id) return;
    const g = gunFor(id).group.clone();
    g.visible = false;
    g.traverse((x) => { x.castShadow = false; }); // súng nhỏ, không cần đổ bóng
    this.gunHolder.add(g);
    this.guns[slot] = g;
    if (!this.glb) { // model GLB tự có tay; nhân vật dựng bằng code cần bộ tay riêng cho từng súng
      const a = armsFor(this.team, slot);
      a.visible = false;
      this.arms.add(a);
      this.armSets[slot] = a;
    }
  }

  // Đổi súng: nhân vật đang hiện thì hạ súng xuống, đổi hình ở giữa động tác rồi nâng lên; chưa hiện (vừa hồi sinh/vào phòng) thì đổi ngay.
  setSlot(slot) {
    if (slot === this.wantSlot) return;
    this.wantSlot = slot;
    this.ensureSlot(slot);
    if (!this.group.visible) { this._showSlot(slot); this.swapT = 0; return; }
    this.swapT = SWAP_TIME;
  }

  _showSlot(slot) {
    this.slot = slot;
    for (const [s, g] of Object.entries(this.guns)) g.visible = Number(s) === slot;
    for (const [s, a] of Object.entries(this.armSets)) a.visible = Number(s) === slot;
  }

  // Trúng đạn: thân giật về phía bị đẩy (back = +1 bị bắn từ trước nên ngả ra sau, -1 từ sau; side -1..1), đầu hất mạnh hơn nếu bị bắn đầu.
  flinch(head = false, back = 1, side = 0) {
    if (this.glb) this.glb.playHit(head);
    this.flinchV = 1;
    this.flinchHead = !!head;
    this.flinchBack = back;
    this.flinchSide = side;
  }

  // Giật nhẹ khi nhân vật này bắn (súng lùi về sau, thân giật).
  kick(power = 1) {
    if (this.glb) this.glb.playFire();
    this.kickV = Math.min(1.2, power);
    this.aimT = 0.9;
  }

  // speed: m/s mặt phẳng ngang (từ nội suy). airborne: đang nhảy.
  // o (tuỳ chọn): { vx, vz, yaw } vận tốc thế giới và góc quay để chân bước đúng hướng khi đi ngang/lùi; crouch 0..1 mức ngồi.
  animate(dt, speed, pitch, airborne, o = {}) {
    const c = Math.min(1, Math.max(0, o.crouch || 0));
    // Động tác đổi súng: đổi hình đúng lúc tay hạ thấp nhất
    let swap = 0;
    if (this.swapT > 0) {
      this.swapT -= dt;
      swap = swapAmount(this.swapT);
      if (this.swapT <= SWAP_TIME / 2 && this.slot !== this.wantSlot) this._showSlot(this.wantSlot);
      if (this.swapT <= 0 && this.slot !== this.wantSlot) this._showSlot(this.wantSlot);
    }
    if (this.glb) { this.glb.update(dt, speed, pitch, airborne, c > 0.5); return; }
    this.t += dt;
    const k = Math.min(speed / 5.6, 1);
    const g = gaitParams(speed, c);
    this.mv = damp(this.mv, g.moving, 12, dt);
    this.air = damp(this.air, airborne ? 1 : 0, 14, dt);
    const mv = this.mv * (1 - this.air);

    // Hướng di chuyển so với hướng nhìn: chân xoay về hướng chạy, thân trên vẫn quay mặt về phía ngắm
    const a = o.vx !== undefined && speed > 0.35 ? headingAngle(o.vx, o.vz, o.yaw || 0) : 0;
    const tg = lowerBodyTarget(a, speed);
    this.lowerYaw = damp(this.lowerYaw, tg.yaw, 9, dt);
    if (tg.active) this.dir = tg.dir;
    this.lower.rotation.y = this.lowerYaw;
    this.phase += this.dir * g.omega * dt;

    // Chân: đùi vung theo sin, gối chỉ gập (rotation.x ÂM) trong pha vung chân về trước, gần như thẳng khi chạm đất
    const cp = crouchPose(c);
    for (let i = 0; i < 2; i++) {
      const ph = this.phase + (i ? Math.PI : 0);
      const swing = Math.sin(ph) * g.amp * mv;
      const swingFlex = Math.max(0, Math.cos(ph) * this.dir);
      const flex = mv * (0.08 + 1.2 * swingFlex * (0.35 + 0.65 * k));
      const leg = this.legs[i];
      leg.hip.rotation.x = (swing + cp.thigh) * (1 - this.air) + (i ? 0.55 : -0.4) * this.air;
      leg.knee.rotation.x = (-flex + cp.knee) * (1 - this.air) - 0.95 * this.air;
    }
    this.lower.position.y = -cp.hipDrop;

    // Thân: nghiêng về trước khi chạy, xoắn nhẹ theo bước và theo chân, nghiêng sang bên khi đi ngang, thở khi đứng yên
    const target = k * 0.1 + this.air * 0.04;
    this.lean += (target - this.lean) * Math.min(1, dt * 10);
    const bob = Math.abs(Math.cos(this.phase)) * 0.035 * mv * (1 - 0.5 * c);
    const breath = Math.sin(this.t * 1.7) * (1 - mv);
    this.flinchV = Math.max(0, this.flinchV - dt * 4.5);
    const fl = flinchAmount(this.flinchV);
    const flB = this.flinchBack;
    this.torso.position.y = 1.2 + bob - this.air * 0.05 - cp.torsoDrop + breath * 0.003 - fl * 0.02;
    this.torso.position.z = -cp.forward * 0.6;
    this.torso.rotation.x = this.lean + cp.torsoLean + breath * 0.006 - fl * 0.16 * flB;
    this.torso.rotation.y = Math.sin(this.phase) * 0.07 * mv + this.lowerYaw * 0.3;
    this.torso.rotation.z = Math.sin(this.phase) * 0.025 * mv - Math.sin(a) * 0.05 * k + fl * 0.09 * this.flinchSide;
    this.head.position.y = 1.62 + bob * 0.85 - cp.headDrop + breath * 0.002;
    this.head.position.z = -cp.forward * 1.6;
    this.head.rotation.x = pitch * 0.8 - (this.lean + cp.torsoLean) * 0.6 - fl * (this.flinchHead ? 0.5 : 0.18) * flB;
    this.head.rotation.y = -this.torso.rotation.y * 0.8; // đầu giữ hướng nhìn dù thân xoắn

    // Tay + súng bám theo hướng ngắm; chạy nhanh thì hạ nòng xuống (low ready), bắn thì nâng lên ngay; giật khi bắn, đung đưa khi chạy
    this.kickV = Math.max(0, this.kickV - dt * 7);
    this.aimT = Math.max(0, this.aimT - dt);
    this.ready = damp(this.ready, readyTarget(speed, this.aimT, airborne), this.aimT > 0 ? 18 : 7, dt);
    const kick = this.kickV * this.kickV;
    const ap = armsPose(this.ready, pitch);
    this.arms.position.y = 1.4 + bob - cp.torsoDrop + breath * 0.004 + ap.y - swap * 0.1;
    this.arms.position.z = -cp.forward + kick * 0.035 + ap.z;
    this.arms.rotation.x = ap.rx + kick * 0.05 - swap * 0.85 + fl * 0.12;
    this.arms.rotation.y = -Math.sin(this.phase) * 0.03 * mv + ap.ry;
    this.arms.rotation.z = Math.sin(this.phase * 2) * 0.008 * mv + ap.rz + swap * 0.18;
  }

  dispose() {
    if (this.glb) this.glb.dispose();
    if (this.label) {
      this.label.material.map.dispose();
      this.label.material.dispose();
    }
  }
}

// Xác chết. Nhân vật dựng bằng code: ngã theo từng khớp (gối khuỵu, thân đổ như vật rơi, tay buông súng, nảy nhẹ lúc chạm đất; xem deathPose trong gait.js),
// hướng ngã theo hướng bị bắn. Nhân vật GLB: đổ ngửa cả khối như cũ.
// info (tuỳ chọn): { head: bị bắn đầu, back: +1 ngã ngửa / -1 ngã sấp, side: -1..1 }.
export function makeCorpse(character, x, y, z, yaw, info = null) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  pivot.rotation.y = yaw;
  const body = character.glb ? cloneSkinned(character.group) : character.group.clone(true);
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  body.visible = true;
  const parts = { hips: [], knees: [] };
  body.traverse((o) => {
    if (o.isSprite) o.visible = false;
    const r = o.userData && o.userData.role;
    if (!character.glb && r) {
      if (r === 'hip') parts.hips.push(o);
      else if (r === 'knee') parts.knees.push(o);
      else parts[r] = o;
    }
  });
  pivot.add(body);
  const side = info && typeof info.side === 'number' ? info.side : Math.random() < 0.5 ? -0.7 : 0.7;
  const c = { pivot, body, t: 0, life: 7, side, back: info && info.back ? info.back : 1, head: !!(info && info.head) };
  if (parts.torso && parts.head && parts.arms && parts.lower && parts.hips.length === 2 && parts.knees.length === 2) {
    const snap = (o) => ({ o, px: o.position.x, py: o.position.y, pz: o.position.z, rx: o.rotation.x, ry: o.rotation.y, rz: o.rotation.z });
    c.rig = {
      torso: snap(parts.torso), head: snap(parts.head), arms: snap(parts.arms), lower: snap(parts.lower),
      hips: parts.hips.map(snap), knees: parts.knees.map(snap),
    };
  }
  return c;
}

export function updateCorpse(c, dt) {
  c.t += dt;
  if (c.rig) {
    const d = deathPose(c.t, { back: c.back, side: c.side, head: c.head });
    const R = c.rig;
    c.body.rotation.x = d.bodyRx;
    c.body.rotation.z = d.bodyRz;
    c.body.position.y = d.bodyY;
    R.lower.o.position.y = R.lower.py - d.lowerDrop;
    R.hips.forEach((h, i) => {
      h.o.rotation.x = h.rx + d.hipX * (i ? 1 : 0.6);
      h.o.rotation.z = h.rz + d.hipSplay * (i ? 1 : -1);
    });
    R.knees.forEach((k) => { k.o.rotation.x = k.rx + d.kneeX; });
    R.torso.o.rotation.x = R.torso.rx + d.torsoRx;
    R.torso.o.position.y = R.torso.py - d.lowerDrop;
    R.head.o.rotation.x = R.head.rx + d.headRx;
    R.head.o.position.y = R.head.py - d.lowerDrop;
    R.arms.o.rotation.x = R.arms.rx + d.armsRx;
    R.arms.o.rotation.z = R.arms.rz + d.armsRz;
    R.arms.o.position.y = R.arms.py - d.lowerDrop - d.armsDrop;
  } else {
    const k = Math.min(c.t / 0.55, 1);
    const ease = 1 - Math.pow(1 - k, 3);
    c.body.rotation.x = ease * (Math.PI / 2 - 0.12);
    c.body.rotation.z = ease * 0.25 * Math.sign(c.side || 1);
    c.body.position.y = ease * 0.12;
  }
  if (c.t > c.life - 1) c.pivot.position.y -= dt * 0.25; // chìm xuống trước khi biến mất
  return c.t < c.life;
}
