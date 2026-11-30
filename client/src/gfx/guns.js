// Súng 0.5: dựng từ profile cạnh bên (extrude có vát), ray picatinny, ốp tản nhiệt, nòng/đầu giảm giật bằng lathe.
// Giữ nguyên API cũ: buildGun(id) -> { group, muzzle, eject, len }, buildHands(id), GUN_MAT.
// Hướng nòng về -Z, gốc ở khối thân; muzzle/eject giữ đúng toạ độ cũ nên không ảnh hưởng gameplay.
import * as THREE from 'three';
import { rbox, side, tubeZ, latheZ, limb, ellipsoid, xform, buildGroup, noiseTexture } from './shapes.js';
import { visuals } from './visuals.js';
import { steel, parkerized, polymer, wood, fabric } from './proctex.js';

const rough = noiseTexture(7, 128, 120, 255, 5);

// Vật liệu PBR sinh bằng code: màu + pháp tuyến + độ nhám/kim loại cùng một nguồn nhiễu (xem proctex.js).
// UV tính theo mét (planarUV) nên tile = kích thước (m) của một ô texture. Lỗi bất kỳ => dùng vật liệu phẳng cũ (game vẫn chạy).
function dataTex(data, size, tile, srgb) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
// Độ phân giải texture súng (điểm ảnh mỗi ô): 512 mặc định để vân không mờ khi nhìn sát; đổi bằng localStorage 'hachihi.guntex' = 256 | 512 | 1024.
const GUN_TEX = (() => {
  try { const v = Number(localStorage.getItem('hachihi.guntex')); return v === 256 || v === 1024 ? v : 512; } catch { return 512; }
})();
function pbr(gen, args, tile, normalScale, fallback, size = GUN_TEX) {
  try {
    const s = gen(size, ...args);
    const orm = dataTex(s.orm, s.size, tile, false);
    return new THREE.MeshStandardMaterial({
      map: dataTex(s.color, s.size, tile, true),
      normalMap: dataTex(s.normal, s.size, tile, false),
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: orm,
      metalnessMap: orm,
      roughness: 1,
      metalness: 1,
    });
  } catch (e) {
    console.warn('[guns] Không sinh được texture PBR, dùng vật liệu phẳng:', e);
    return fallback;
  }
}

export const GUN_MAT = {
  steel: pbr(steel, [11], 0.12, 0.7, new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.42, metalness: 0.9, roughnessMap: rough })),
  dark: pbr(parkerized, [23], 0.12, 0.6, new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5, metalness: 0.7, roughnessMap: rough })),
  poly: pbr(polymer, [31], 0.06, 0.8, new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.78, metalness: 0.05, roughnessMap: rough })),
  wood: pbr(wood, [41], 0.16, 0.7, new THREE.MeshStandardMaterial({ color: 0x6b4328, roughness: 0.55, metalness: 0.03, roughnessMap: rough })),
  brass: new THREE.MeshStandardMaterial({ color: 0xb8923f, roughness: 0.35, metalness: 0.9 }),
  dot: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.25, 0.2), toneMapped: false }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0a1218, roughness: 0.05, metalness: 0.6 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xb98563, roughness: 0.72, metalness: 0 }),
  glove: pbr(fabric, [53, [34, 37, 41], 30], 0.05, 0.9, new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.85, metalness: 0, roughnessMap: rough }), 256),
  sleeve: pbr(fabric, [51, [75, 83, 64], 26], 0.06, 1.0, new THREE.MeshStandardMaterial({ color: 0x4b5340, roughness: 0.92, metalness: 0, roughnessMap: rough }), 256),
};

// Ray picatinny: dãy răng nhỏ dọc theo z.
function rail(z0, z1, y, w = 0.026, step = 0.016) {
  const out = [rbox(w * 0.8, 0.006, z1 - z0, 0.0015, 0, y - 0.004, (z0 + z1) / 2)];
  for (let z = z0 + step / 2; z < z1; z += step) out.push(rbox(w, 0.006, step * 0.55, 0.001, 0, y, z));
  return out;
}

const MODELS = {
  rifle() {
    const P = { steel: [], dark: [], poly: [], wood: [], brass: [], dot: [], glass: [] };
    // Hộp khoá nòng dưới + trên (profile cạnh bên)
    P.dark.push(side([[-0.13, -0.04], [0.2, -0.04], [0.23, -0.02], [0.23, 0.04], [-0.13, 0.04], [-0.14, 0.0]], 0.052, 0.004));
    P.steel.push(side([[-0.12, 0.034], [0.22, 0.034], [0.23, 0.052], [0.17, 0.066], [-0.1, 0.066], [-0.13, 0.05]], 0.046, 0.003));
    P.steel.push(...rail(-0.12, 0.2, 0.07));
    // Cửa thoát vỏ + cần lên đạn + nút khoá
    P.dark.push(rbox(0.006, 0.024, 0.07, 0.002, 0.027, 0.018, -0.03));
    P.steel.push(rbox(0.012, 0.014, 0.03, 0.003, 0.03, 0.034, 0.05));
    P.dark.push(rbox(0.006, 0.014, 0.022, 0.002, -0.028, -0.005, 0.01));
    // Ốp lót nòng polymer có khe tản nhiệt + ray trên, ray dưới ngắn
    P.poly.push(side([[-0.12, -0.034], [-0.52, -0.026], [-0.52, 0.03], [-0.12, 0.038]], 0.05, 0.005));
    for (let z = -0.18; z > -0.5; z -= 0.045) P.dark.push(rbox(0.054, 0.008, 0.02, 0.002, 0, 0.0, z));
    P.steel.push(...rail(-0.5, -0.13, 0.036, 0.022, 0.018));
    P.steel.push(...rail(-0.44, -0.2, -0.032, 0.02, 0.018));
    // Khối khí + nòng + ống dẫn + đầu giảm giật
    P.steel.push(rbox(0.026, 0.034, 0.04, 0.005, 0, 0.012, -0.55));
    P.steel.push(tubeZ(0.0105, 0.0105, -0.52, -0.8, 0, 0.012, 14));
    P.steel.push(tubeZ(0.007, 0.007, -0.53, -0.7, 0, 0.034, 8));
    P.dark.push(latheZ([[0.011, -0.8], [0.019, -0.805], [0.019, -0.825], [0.016, -0.83], [0.019, -0.835], [0.019, -0.855], [0.014, -0.87], [0.0, -0.87]], 0, 0.012, 16));
    // Đầu ruồi + chân đế
    P.dark.push(side([[-0.74, 0.02], [-0.72, 0.02], [-0.725, 0.056], [-0.735, 0.056]], 0.006, 0.0008));
    P.dark.push(rbox(0.026, 0.016, 0.03, 0.003, 0, 0.026, -0.73));
    // Hộp tiếp đạn cong (profile), có gân
    P.steel.push(side([[-0.05, -0.036], [0.012, -0.036], [-0.004, -0.1], [-0.034, -0.16], [-0.058, -0.208], [-0.118, -0.196], [-0.098, -0.15], [-0.078, -0.1]], 0.032, 0.0035));
    P.dark.push(side([[-0.058, -0.208], [-0.118, -0.196], [-0.12, -0.206], [-0.06, -0.218]], 0.034, 0.002));
    P.dark.push(rbox(0.036, 0.04, 0.012, 0.002, 0, -0.024, -0.07)); // cổ hộp tiếp đạn
    // Tay cầm + cò + bảo vệ cò
    P.poly.push(side([[0.07, -0.03], [0.115, -0.03], [0.158, -0.138], [0.105, -0.148], [0.088, -0.12]], 0.034, 0.005));
    P.dark.push(rbox(0.008, 0.034, 0.012, 0.002, 0, -0.056, 0.055));
    P.dark.push(rbox(0.01, 0.006, 0.07, 0.002, 0.014, -0.075, 0.03));
    P.dark.push(rbox(0.01, 0.006, 0.07, 0.002, -0.014, -0.075, 0.03));
    P.dark.push(rbox(0.036, 0.006, 0.01, 0.002, 0, -0.075, -0.004));
    // Báng gập: hai thanh + má + đế cao su
    P.poly.push(side([[0.22, 0.03], [0.31, 0.024], [0.425, -0.004], [0.428, -0.112], [0.31, -0.068], [0.22, -0.038]], 0.04, 0.006));
    P.dark.push(rbox(0.044, 0.118, 0.02, 0.005, 0, -0.058, 0.432));
    P.dark.push(rbox(0.03, 0.01, 0.1, 0.003, 0, 0.026, 0.3));
    // Ống ngắm chấm đỏ: đế, thân, kính, chấm
    P.dark.push(rbox(0.03, 0.012, 0.06, 0.003, 0, 0.078, 0.02));
    P.dark.push(rbox(0.04, 0.042, 0.075, 0.008, 0, 0.1, 0.02));
    P.dark.push(rbox(0.044, 0.008, 0.08, 0.003, 0, 0.123, 0.02));
    P.glass.push(rbox(0.032, 0.028, 0.004, 0.001, 0, 0.1, -0.019));
    P.dot.push(rbox(0.004, 0.004, 0.004, 0.0005, 0, 0.104, -0.021));
    // Dây đeo gắn (khuyên) ở hai đầu
    P.steel.push(tubeZ(0.004, 0.004, 0.19, 0.2, 0.03, 0.0, 6));
    return {
      group: buildGroup(P, GUN_MAT),
      muzzle: new THREE.Vector3(0, 0.012, -0.87),
      eject: new THREE.Vector3(0.04, 0.02, -0.02),
      len: 0.88,
    };
  },

  pistol() {
    const P = { steel: [], dark: [], poly: [], dot: [] };
    // Thanh trượt có rãnh trượt, khuyết ngắm, đầu ruồi
    P.steel.push(side([[-0.19, 0.012], [0.062, 0.012], [0.066, 0.05], [0.058, 0.056], [-0.17, 0.056], [-0.19, 0.04]], 0.03, 0.004));
    for (let i = 0; i < 6; i++) P.dark.push(rbox(0.034, 0.036, 0.004, 0.0012, 0, 0.034, 0.012 + i * 0.008));
    P.dark.push(rbox(0.02, 0.006, 0.014, 0.0015, 0, 0.06, 0.05));
    P.dark.push(rbox(0.006, 0.01, 0.008, 0.001, 0, 0.061, -0.16));
    P.dot.push(rbox(0.0025, 0.0025, 0.0025, 0.0003, 0, 0.0635, -0.1635));
    P.dark.push(rbox(0.006, 0.008, 0.03, 0.002, 0.016, 0.035, -0.02)); // cửa thoát vỏ
    // Khung + báng cầm có vân
    P.dark.push(side([[-0.15, 0.012], [0.066, 0.012], [0.07, -0.008], [0.1, -0.12], [0.06, -0.135], [0.036, -0.03], [-0.07, -0.03], [-0.13, -0.012]], 0.026, 0.003));
    P.poly.push(side([[0.07, -0.006], [0.098, -0.12], [0.064, -0.13], [0.04, -0.03]], 0.032, 0.004));
    for (let i = 0; i < 5; i++) P.dark.push(rbox(0.036, 0.004, 0.044, 0.001, 0, -0.03 - i * 0.018, 0.068 + i * 0.006));
    P.dark.push(rbox(0.008, 0.026, 0.01, 0.002, 0, -0.02, 0.012)); // cò
    P.dark.push(rbox(0.028, 0.006, 0.07, 0.002, 0, -0.038, -0.025)); // vành bảo vệ cò
    P.dark.push(rbox(0.026, 0.01, 0.07, 0.002, 0, -0.02, -0.07)); // ray dưới
    // Nòng nhô khỏi thanh trượt
    P.steel.push(tubeZ(0.0085, 0.0085, -0.19, -0.215, 0, 0.032, 12));
    return {
      group: buildGroup(P, GUN_MAT),
      muzzle: new THREE.Vector3(0, 0.032, -0.215),
      eject: new THREE.Vector3(0.02, 0.05, -0.04),
      len: 0.24,
    };
  },

  shotgun() {
    const P = { steel: [], dark: [], poly: [], wood: [] };
    // Thân máy + cửa nạp đạn dưới
    P.dark.push(side([[-0.12, -0.044], [0.17, -0.044], [0.19, -0.02], [0.19, 0.04], [-0.12, 0.04]], 0.05, 0.005));
    P.steel.push(rbox(0.012, 0.022, 0.07, 0.003, 0.028, 0.012, -0.02)); // cửa thoát vỏ
    P.steel.push(rbox(0.01, 0.01, 0.026, 0.003, 0.03, 0.026, 0.06)); // cần lên đạn
    // Nòng + ống tiếp đạn + vành giữ + đầu ruồi
    P.steel.push(tubeZ(0.017, 0.017, -0.12, -0.84, 0, 0.022, 16));
    P.steel.push(tubeZ(0.0135, 0.0135, -0.12, -0.62, 0, -0.026, 14));
    for (const z of [-0.3, -0.6]) P.dark.push(latheZ([[0.0, z], [0.022, z], [0.022, z - 0.016], [0.0, z - 0.016]], 0, -0.026, 12));
    P.steel.push(latheZ([[0.017, -0.82], [0.02, -0.826], [0.02, -0.84], [0.0, -0.84]], 0, 0.022, 14));
    P.dark.push(rbox(0.006, 0.014, 0.01, 0.0015, 0, 0.046, -0.8));
    // Tay bơm gỗ có rãnh
    P.wood.push(side([[-0.2, -0.05], [-0.46, -0.05], [-0.46, 0.0], [-0.2, 0.0]], 0.048, 0.006));
    for (let i = 0; i < 7; i++) P.dark.push(rbox(0.05, 0.004, 0.006, 0.0012, 0, -0.025, -0.24 - i * 0.032));
    // Báng gỗ cong + đế cao su
    P.wood.push(side([[0.18, 0.032], [0.3, 0.026], [0.43, -0.006], [0.435, -0.115], [0.3, -0.07], [0.18, -0.04]], 0.044, 0.008));
    P.dark.push(rbox(0.05, 0.118, 0.02, 0.005, 0, -0.06, 0.44));
    // Tay cầm, cò, bảo vệ cò
    P.poly.push(side([[0.08, -0.04], [0.12, -0.04], [0.145, -0.115], [0.1, -0.125]], 0.034, 0.005));
    P.dark.push(rbox(0.008, 0.03, 0.012, 0.002, 0, -0.06, 0.06));
    P.dark.push(rbox(0.026, 0.006, 0.08, 0.002, 0, -0.08, 0.035));
    return {
      group: buildGroup(P, GUN_MAT),
      muzzle: new THREE.Vector3(0, 0.022, -0.84),
      eject: new THREE.Vector3(0.04, 0.03, -0.05),
      len: 0.86,
    };
  },
};


// ---------------------------------------------------------------------------------------------
// Các súng bổ sung (0.7): AK, tiểu liên, bắn tỉa, đại liên, Desert Eagle, shotgun tự động.
// ---------------------------------------------------------------------------------------------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const mk = () => ({ steel: [], dark: [], poly: [], wood: [], brass: [], dot: [], glass: [] });

MODELS.ak = function ak() {
  const P = mk();
  P.dark.push(side([[-0.13, -0.04], [0.2, -0.04], [0.22, -0.02], [0.22, 0.045], [-0.13, 0.045], [-0.14, 0.0]], 0.05, 0.004));
  P.steel.push(side([[-0.12, 0.04], [0.22, 0.04], [0.22, 0.06], [0.16, 0.07], [-0.1, 0.07], [-0.12, 0.055]], 0.048, 0.003));
  P.wood.push(side([[-0.12, -0.032], [-0.5, -0.024], [-0.5, 0.03], [-0.12, 0.036]], 0.052, 0.006)); // ốp lót gỗ
  P.wood.push(side([[-0.12, 0.036], [-0.46, 0.033], [-0.46, 0.047], [-0.12, 0.052]], 0.04, 0.003));
  P.steel.push(tubeZ(0.0105, 0.0105, -0.5, -0.78, 0, 0.01, 14));
  P.steel.push(tubeZ(0.0075, 0.0075, -0.2, -0.66, 0, 0.034, 8)); // ống dẫn khí
  P.dark.push(latheZ([[0.011, -0.78], [0.017, -0.785], [0.017, -0.82], [0.013, -0.84], [0.0, -0.84]], 0, 0.01, 14));
  P.dark.push(side([[-0.7, 0.018], [-0.68, 0.018], [-0.685, 0.05], [-0.695, 0.05]], 0.006, 0.0008)); // đầu ruồi
  P.dark.push(rbox(0.012, 0.016, 0.03, 0.002, 0, 0.074, -0.04)); // thước ngắm sau
  P.steel.push(side([[-0.05, -0.036], [0.012, -0.036], [-0.012, -0.1], [-0.05, -0.16], [-0.095, -0.2], [-0.16, -0.19], [-0.13, -0.15], [-0.09, -0.1]], 0.034, 0.0035));
  P.wood.push(side([[0.07, -0.03], [0.115, -0.03], [0.15, -0.135], [0.1, -0.145], [0.085, -0.12]], 0.034, 0.005));
  P.dark.push(rbox(0.008, 0.034, 0.012, 0.002, 0, -0.056, 0.055));
  P.dark.push(rbox(0.036, 0.006, 0.07, 0.002, 0, -0.075, 0.03));
  P.wood.push(side([[0.22, 0.03], [0.32, 0.02], [0.43, -0.015], [0.43, -0.115], [0.32, -0.07], [0.22, -0.04]], 0.04, 0.007));
  P.dark.push(rbox(0.044, 0.1, 0.018, 0.005, 0, -0.065, 0.434));
  P.dark.push(rbox(0.006, 0.014, 0.05, 0.002, 0.027, 0.02, -0.02)); // cửa thoát vỏ
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.01, -0.84), eject: V3(0.04, 0.02, -0.02), len: 0.86 };
};

MODELS.smg = function smg() {
  const P = mk();
  P.dark.push(side([[-0.1, -0.04], [0.18, -0.04], [0.2, -0.02], [0.2, 0.045], [-0.1, 0.045], [-0.11, 0.0]], 0.05, 0.004));
  P.steel.push(...rail(-0.08, 0.18, 0.05, 0.022, 0.016));
  P.poly.push(side([[-0.1, -0.03], [-0.34, -0.026], [-0.34, 0.03], [-0.1, 0.036]], 0.048, 0.005));
  for (let z = -0.14; z > -0.32; z -= 0.035) P.dark.push(rbox(0.05, 0.008, 0.016, 0.002, 0, 0.0, z));
  P.steel.push(tubeZ(0.01, 0.01, -0.34, -0.42, 0, 0.012, 12));
  P.dark.push(latheZ([[0.013, -0.4], [0.021, -0.405], [0.021, -0.52], [0.016, -0.53], [0.0, -0.53]], 0, 0.012, 16)); // giảm thanh
  P.dark.push(side([[-0.02, -0.038], [0.03, -0.038], [0.034, -0.12], [0.036, -0.2], [-0.004, -0.205], [-0.006, -0.12]], 0.028, 0.003)); // mag thẳng
  P.poly.push(side([[0.07, -0.03], [0.114, -0.03], [0.142, -0.13], [0.1, -0.14], [0.086, -0.115]], 0.034, 0.005));
  P.dark.push(rbox(0.008, 0.03, 0.012, 0.002, 0, -0.054, 0.055));
  P.dark.push(rbox(0.032, 0.006, 0.07, 0.002, 0, -0.072, 0.03));
  P.dark.push(rbox(0.012, 0.014, 0.1, 0.003, 0.016, 0.0, 0.26)); // báng gập
  P.dark.push(rbox(0.012, 0.014, 0.1, 0.003, -0.016, 0.0, 0.26));
  P.dark.push(rbox(0.04, 0.09, 0.016, 0.004, 0, -0.03, 0.32));
  P.dark.push(rbox(0.036, 0.034, 0.05, 0.007, 0, 0.074, 0.02)); // chấm đỏ nhỏ
  P.glass.push(rbox(0.026, 0.022, 0.004, 0.001, 0, 0.074, -0.006));
  P.dot.push(rbox(0.003, 0.003, 0.003, 0.0005, 0, 0.077, -0.008));
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.012, -0.53), eject: V3(0.04, 0.02, -0.01), len: 0.56 };
};

MODELS.sniper = function sniper() {
  const P = mk();
  P.dark.push(side([[-0.1, -0.035], [0.2, -0.035], [0.22, -0.015], [0.22, 0.04], [-0.1, 0.04], [-0.11, 0.0]], 0.046, 0.004));
  P.steel.push(tubeZ(0.014, 0.012, -0.12, -0.75, 0, 0.012, 16)); // nòng nặng
  P.steel.push(tubeZ(0.011, 0.011, -0.75, -1.0, 0, 0.012, 14));
  P.dark.push(latheZ([[0.012, -1.0], [0.02, -1.005], [0.02, -1.04], [0.015, -1.06], [0.0, -1.06]], 0, 0.012, 16)); // đầu giảm giật
  P.poly.push(side([[-0.1, -0.035], [-0.6, -0.03], [-0.6, 0.02], [-0.1, 0.03]], 0.044, 0.006)); // ốp lót dài
  P.poly.push(side([[0.2, 0.03], [0.34, 0.025], [0.44, 0.0], [0.45, -0.13], [0.34, -0.09], [0.2, -0.04]], 0.044, 0.007)); // báng + má tựa
  P.dark.push(rbox(0.048, 0.12, 0.02, 0.005, 0, -0.065, 0.455));
  // Ống ngắm: thân lathe dọc Z + hai đầu loe + kính
  P.dark.push(latheZ([[0.0, -0.2], [0.026, -0.2], [0.02, -0.17], [0.02, 0.1], [0.027, 0.13], [0.0, 0.13]], 0, 0.08, 18));
  P.glass.push(latheZ([[0.0, -0.205], [0.022, -0.203], [0.0, -0.2]], 0, 0.08, 14));
  P.steel.push(rbox(0.012, 0.03, 0.016, 0.003, 0, 0.05, -0.02), rbox(0.012, 0.03, 0.016, 0.003, 0, 0.05, 0.1));
  // Cò khoá nòng: tay kéo bên phải + núm
  P.steel.push(rbox(0.05, 0.008, 0.008, 0.002, 0.04, 0.012, 0.06));
  P.steel.push(rbox(0.016, 0.016, 0.016, 0.006, 0.07, 0.012, 0.06));
  P.dark.push(side([[-0.04, -0.034], [0.03, -0.034], [0.03, -0.09], [-0.04, -0.09]], 0.03, 0.003)); // hộp tiếp đạn
  P.poly.push(side([[0.08, -0.03], [0.12, -0.03], [0.15, -0.13], [0.105, -0.14]], 0.032, 0.005));
  P.dark.push(rbox(0.008, 0.03, 0.012, 0.002, 0, -0.05, 0.06));
  P.dark.push(rbox(0.01, 0.006, 0.08, 0.002, 0, -0.07, 0.03));
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.012, -1.06), eject: V3(0.04, 0.02, 0.02), len: 1.1 };
};

MODELS.lmg = function lmg() {
  const P = mk();
  P.dark.push(side([[-0.13, -0.045], [0.22, -0.045], [0.24, -0.02], [0.24, 0.05], [-0.13, 0.05], [-0.14, 0.0]], 0.056, 0.004));
  P.steel.push(side([[-0.12, 0.045], [0.22, 0.045], [0.22, 0.068], [0.17, 0.078], [-0.1, 0.078], [-0.12, 0.06]], 0.05, 0.003));
  P.steel.push(...rail(-0.1, 0.18, 0.082, 0.03, 0.016));
  P.poly.push(side([[-0.12, -0.04], [-0.55, -0.03], [-0.55, 0.035], [-0.12, 0.042]], 0.056, 0.006));
  for (let z = -0.18; z > -0.54; z -= 0.04) P.dark.push(rbox(0.06, 0.01, 0.018, 0.002, 0, 0.0, z));
  P.steel.push(tubeZ(0.0125, 0.0125, -0.55, -0.88, 0, 0.012, 14));
  P.dark.push(latheZ([[0.013, -0.88], [0.02, -0.885], [0.02, -0.92], [0.015, -0.94], [0.0, -0.94]], 0, 0.012, 16));
  P.dark.push(rbox(0.1, 0.1, 0.12, 0.012, 0, -0.1, -0.02)); // hộp đạn lớn bên dưới
  P.dark.push(rbox(0.06, 0.016, 0.1, 0.004, 0, -0.158, -0.02));
  // chân chống hai càng gập
  P.steel.push(tubeZ(0.006, 0.006, -0.45, -0.45, 0.035, -0.07, 6));
  P.steel.push(limb([0.03, -0.03, -0.5], [0.07, -0.16, -0.58], 0.006, 0.006, 6), limb([-0.03, -0.03, -0.5], [-0.07, -0.16, -0.58], 0.006, 0.006, 6));
  P.poly.push(side([[0.07, -0.04], [0.116, -0.04], [0.15, -0.14], [0.1, -0.15], [0.088, -0.125]], 0.036, 0.005));
  P.dark.push(rbox(0.008, 0.034, 0.012, 0.002, 0, -0.06, 0.055));
  P.poly.push(side([[0.23, 0.03], [0.33, 0.02], [0.44, -0.005], [0.44, -0.115], [0.33, -0.07], [0.23, -0.04]], 0.044, 0.007));
  P.dark.push(rbox(0.048, 0.118, 0.02, 0.005, 0, -0.058, 0.446));
  P.dark.push(rbox(0.012, 0.016, 0.03, 0.003, 0.03, 0.04, 0.04)); // cần lên đạn
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.012, -0.94), eject: V3(0.045, 0.02, -0.03), len: 0.95 };
};

MODELS.deagle = function deagle() {
  const P = mk();
  P.steel.push(side([[-0.21, 0.01], [0.07, 0.01], [0.072, 0.056], [0.062, 0.062], [-0.2, 0.062], [-0.22, 0.04]], 0.034, 0.005)); // thanh trượt dày
  for (let i = 0; i < 5; i++) P.dark.push(rbox(0.038, 0.04, 0.004, 0.0012, 0, 0.036, 0.016 + i * 0.008));
  P.dark.push(side([[-0.17, 0.01], [0.07, 0.01], [0.074, -0.01], [0.1, -0.13], [0.056, -0.145], [0.034, -0.04], [-0.08, -0.04], [-0.15, -0.015]], 0.03, 0.004));
  P.poly.push(side([[0.074, -0.006], [0.1, -0.13], [0.06, -0.14], [0.04, -0.04]], 0.036, 0.005));
  P.dark.push(rbox(0.008, 0.026, 0.01, 0.002, 0, -0.02, 0.012));
  P.dark.push(rbox(0.03, 0.006, 0.07, 0.002, 0, -0.042, -0.03));
  P.steel.push(...rail(-0.2, 0.0, 0.066, 0.016, 0.012)); // ray ngang trên nòng
  P.steel.push(tubeZ(0.01, 0.01, -0.21, -0.235, 0, 0.034, 12));
  P.dark.push(rbox(0.008, 0.012, 0.01, 0.0015, 0, 0.068, -0.19)); // đầu ruồi
  P.dark.push(rbox(0.014, 0.012, 0.012, 0.0015, 0, 0.068, 0.05)); // thước ngắm
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.034, -0.235), eject: V3(0.025, 0.05, -0.04), len: 0.27 };
};

MODELS.autoshotgun = function autoshotgun() {
  const P = mk();
  P.dark.push(side([[-0.12, -0.044], [0.17, -0.044], [0.19, -0.02], [0.19, 0.04], [-0.12, 0.04]], 0.052, 0.005));
  P.steel.push(...rail(-0.1, 0.16, 0.044, 0.024, 0.016));
  P.steel.push(tubeZ(0.017, 0.017, -0.12, -0.7, 0, 0.018, 16));
  P.steel.push(tubeZ(0.0125, 0.0125, -0.12, -0.55, 0, -0.022, 14));
  P.dark.push(latheZ([[0.017, -0.7], [0.021, -0.706], [0.021, -0.73], [0.0, -0.73]], 0, 0.018, 14));
  P.poly.push(side([[-0.2, -0.05], [-0.42, -0.05], [-0.42, 0.004], [-0.2, 0.004]], 0.05, 0.006)); // ốp lót
  P.dark.push(rbox(0.06, 0.13, 0.07, 0.01, 0, -0.1, -0.02)); // hộp tiếp đạn
  P.poly.push(side([[0.18, 0.03], [0.3, 0.024], [0.42, -0.005], [0.425, -0.11], [0.3, -0.07], [0.18, -0.04]], 0.044, 0.008));
  P.dark.push(rbox(0.05, 0.116, 0.02, 0.005, 0, -0.058, 0.43));
  P.poly.push(side([[0.08, -0.04], [0.12, -0.04], [0.145, -0.115], [0.1, -0.125]], 0.034, 0.005));
  P.dark.push(rbox(0.008, 0.03, 0.012, 0.002, 0, -0.06, 0.06));
  P.dark.push(rbox(0.026, 0.006, 0.08, 0.002, 0, -0.08, 0.035));
  P.dark.push(rbox(0.006, 0.02, 0.05, 0.002, 0.028, 0.012, -0.03));
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, 0.018, -0.73), eject: V3(0.04, 0.03, -0.04), len: 0.75 };
};

MODELS.knife = function knife() {
  const P = mk();
  P.poly.push(rbox(0.022, 0.028, 0.11, 0.005, 0, -0.02, 0.02));
  P.dark.push(rbox(0.036, 0.042, 0.012, 0.003, 0, -0.02, -0.04));
  P.steel.push(side([[-0.045, -0.008], [-0.19, -0.014], [-0.23, -0.024], [-0.17, -0.034], [-0.045, -0.032]], 0.005, 0.001));
  return { group: buildGroup(P, GUN_MAT), muzzle: V3(0, -0.02, -0.23), eject: V3(0, 0, 0), len: 0.25 };
};

// Chi tiết hoàn thiện nhẹ cho model procedural: chốt thân, vít đầu dẹt và các gờ nhận diện.
// Gộp theo vật liệu để giữ số draw-call thấp; không thay đổi muzzle/eject hay hitbox.
function addWeaponFinish(model, id) {
  if (!model?.group || model.userData?.finishApplied) return model;
  const parts = { steel: [], dark: [], brass: [] };
  const isSidearm = id === 'pistol' || id === 'deagle';
  const isLong = !isSidearm && id !== 'knife';
  const bodyY = isSidearm ? 0.035 : 0.025;
  const bodyZ = isSidearm ? -0.055 : 0.055;

  // Đầu vít nhỏ hai bên thân; hình cầu dẹt tạo highlight kim loại khi lia súng.
  for (const sideSign of [-1, 1]) {
    for (const [z, y, radius] of (isSidearm
      ? [[-0.12, 0.035, 0.004], [0.045, -0.018, 0.0035]]
      : [[-0.06, bodyY, 0.0045], [0.145, bodyY, 0.004], [0.055, -0.035, 0.0035]])) {
      const g = new THREE.SphereGeometry(radius, 8, 6);
      g.scale(0.28, 1, 1);
      g.translate(sideSign * (isSidearm ? 0.016 : 0.027), y, z);
      parts.steel.push(g);
    }
  }

  // Cụm chốt/cần chọn chế độ ở cạnh thân, không gắn vào dao.
  if (id !== 'knife') {
    const x = isSidearm ? 0.018 : 0.029;
    parts.dark.push(rbox(0.004, 0.009, 0.018, 0.0015, x, isSidearm ? 0.004 : -0.004, isSidearm ? -0.035 : 0.085));
    parts.brass.push(rbox(0.0025, 0.003, 0.009, 0.001, x * 1.08, isSidearm ? 0.004 : -0.004, isSidearm ? -0.035 : 0.085));
  }

  // Gân chống trượt mảnh trên tay cầm; chỉ thêm cho súng có báng cầm.
  if (id !== 'knife' && id !== 'sniper') {
    for (let i = 0; i < 3; i++) {
      const z = isSidearm ? 0.055 + i * 0.012 : 0.045 + i * 0.014;
      parts.dark.push(rbox(isSidearm ? 0.002 : 0.003, 0.0022, 0.008, 0.0008, isSidearm ? 0.016 : 0.018, -0.078 - i * 0.006, z));
    }
  }

  const detail = buildGroup(parts, GUN_MAT, { shadow: false });
  detail.name = `weapon-finish-${id}`;
  model.group.add(detail);
  model.userData = { ...(model.userData || {}), finishApplied: true };
  return model;
}

// Trả về { group, muzzle, eject, len } cho súng id; group hướng nòng về -Z, gốc ở khối thân.
export function buildGun(id) {
  const glb = visuals.weaponModel(id); // model GLB nếu thư viện tài nguyên có
  // Không sửa model GLB do asset có thể đã có chi tiết/fit riêng.
  if (glb) return glb;
  return addWeaponFinish((MODELS[id] || MODELS.rifle)(), id);
}

// Bàn tay găng: lòng bàn tay có gờ khớp, 4 ngón 3 đốt cong dần (khớp tròn), ngón cái 2 đốt, cổ tay găng có đai. mirror = -1 cho tay trái.
function glove(P, x, y, z, { rx = 0, mirror = 1, curl = 0.9, scale = 1 } = {}) {
  const parts = [];
  const k = scale;
  parts.push(rbox(0.05 * k, 0.026 * k, 0.058 * k, 0.009, 0, 0, 0)); // lòng bàn tay
  parts.push(rbox(0.052 * k, 0.012 * k, 0.014 * k, 0.005, 0, 0.012 * k, -0.026 * k)); // gờ khớp ngón (mu bàn tay)
  const len = [1.0, 1.12, 1.04, 0.86]; // trỏ, giữa, nhẫn, út
  for (let i = 0; i < 4; i++) {
    const fx = (-0.018 + i * 0.012) * k;
    const L = len[i] * k;
    const c = curl;
    // 3 đốt: gần, giữa, xa; mỗi đốt gập thêm theo curl
    const p0 = [fx, 0.003 * k, -0.03 * k];
    const p1 = [fx, (0.0 - 0.006 * c) * k, p0[2] - 0.026 * L];
    const p2 = [fx, (-0.007 - 0.016 * c) * k, p1[2] - 0.018 * L * (1 - 0.25 * c)];
    const p3 = [fx, (-0.01 - 0.03 * c) * k, p2[2] - 0.012 * L * (1 - 0.5 * c)];
    parts.push(limb(p0, p1, 0.0078 * k, 0.0072 * k, 8), limb(p1, p2, 0.0072 * k, 0.0066 * k, 8), limb(p2, p3, 0.0066 * k, 0.006 * k, 8));
    parts.push(ellipsoid(0.0076 * k, 0.0076 * k, 0.0076 * k, p1[0], p1[1], p1[2], 8, 6), ellipsoid(0.007 * k, 0.007 * k, 0.007 * k, p2[0], p2[1], p2[2], 8, 6));
  }
  const t0 = [0.024 * mirror * k, 0.0, -0.006 * k];
  const t1 = [0.032 * mirror * k, 0.008 * k, -0.03 * k];
  const t2 = [0.03 * mirror * k, 0.014 * k, -0.052 * k];
  parts.push(limb(t0, t1, 0.0098 * k, 0.0085 * k, 8), limb(t1, t2, 0.0085 * k, 0.0072 * k, 8), ellipsoid(0.0085 * k, 0.0085 * k, 0.0085 * k, t1[0], t1[1], t1[2], 8, 6));
  for (const g of parts) {
    xform(g, { r: [rx, 0, 0], p: [x, y, z] });
    P.glove.push(g);
  }
  P.glove.push(rbox(0.056 * k, 0.03 * k, 0.012, 0.004, x, y - 0.002, z + 0.04 * k)); // cổ tay găng
  P.glove.push(rbox(0.06 * k, 0.034 * k, 0.006, 0.0025, x, y - 0.002, z + 0.052 * k)); // đai găng
}

// Cánh tay áo: ống thon + vài nếp gấp (vòng nhẹ phình ra) + gấu tay áo ở chỗ nối găng.
function sleeveArm(P, a, b, ra, rb) {
  P.sleeve.push(limb(a, b, ra, rb, 12));
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  for (const [t, bump, h] of [[0.18, 1.1, 0.014], [0.4, 1.06, 0.012], [0.62, 1.08, 0.013], [0.82, 1.05, 0.01]]) {
    const c = A.clone().lerp(B, t);
    const r = (ra + (rb - ra) * t) * bump;
    const half = new THREE.Vector3().subVectors(B, A).normalize().multiplyScalar(h);
    P.sleeve.push(limb(c.clone().sub(half).toArray(), c.clone().add(half).toArray(), r, r, 12));
  }
  const cuffC = A.clone().lerp(B, 0.02);
  const dir = new THREE.Vector3().subVectors(B, A).normalize().multiplyScalar(0.012);
  P.sleeve.push(limb(cuffC.clone().sub(dir).toArray(), cuffC.clone().add(dir).toArray(), ra * 1.12, ra * 1.12, 12)); // gấu tay
}

// Cánh tay + găng cầm súng cho góc nhìn thứ nhất (gộp thành vài mesh).
function buildHandsDetailed(id) {
  const P = { sleeve: [], glove: [] };
  const fit = id === 'knife' ? null : visuals.weaponFit(id);
  if (fit) { // súng GLB: đặt găng theo số đo của chính model (bindings.weaponFit), không theo toạ độ của súng dựng bằng code
    const [gy, gz] = fit.grip;
    if (id === 'pistol' || id === 'deagle') {
      glove(P, 0.0, gy, gz, { rx: 0.1, curl: 1.0 });
      sleeveArm(P, [0.012, gy - 0.02, gz + 0.07], [0.04, gy - 0.095, gz + 0.37], 0.03, 0.04);
      glove(P, -0.034, gy - 0.005, gz + 0.006, { rx: 0.1, mirror: -1, curl: 0.8, scale: 0.9 });
      sleeveArm(P, [-0.03, gy - 0.025, gz + 0.07], [-0.07, gy - 0.105, gz + 0.37], 0.028, 0.038);
    } else {
      const [fy, fz] = fit.fore || [-0.012, -0.3];
      glove(P, 0.0, gy, gz, { rx: 0.35, curl: 1.0 });
      sleeveArm(P, [0.012, gy - 0.015, gz + 0.042], [0.045, gy - 0.1, gz + 0.312], 0.032, 0.044);
      glove(P, -0.05, fy, fz, { rx: 0.0, mirror: -1, curl: 0.55, scale: 1.05 });
      sleeveArm(P, [-0.052, fy - 0.018, fz + 0.06], [-0.1, fy - 0.138, fz + 0.4], 0.03, 0.042);
    }
    return buildGroup(P, GUN_MAT, { shadow: false });
  }
  if (id === 'knife') {
    glove(P, 0.0, -0.025, 0.02, { rx: 0.15, curl: 1.0 });
    sleeveArm(P, [0.012, -0.05, 0.09], [0.045, -0.14, 0.38], 0.03, 0.04);
    return buildGroup(P, GUN_MAT, { shadow: false });
  }
  if (id === 'pistol' || id === 'deagle') {
    glove(P, 0.0, -0.055, 0.03, { rx: 0.1, curl: 1.0 });
    sleeveArm(P, [0.012, -0.075, 0.1], [0.04, -0.15, 0.4], 0.03, 0.04);
    glove(P, -0.034, -0.06, 0.036, { rx: 0.1, mirror: -1, curl: 0.8, scale: 0.9 });
    sleeveArm(P, [-0.03, -0.08, 0.1], [-0.07, -0.16, 0.4], 0.028, 0.038);
  } else {
    // Tay phải ôm báng, tay trái đỡ ốp lót
    glove(P, 0.0, -0.1, 0.108, { rx: 0.35, curl: 1.0 });
    sleeveArm(P, [0.012, -0.115, 0.15], [0.045, -0.2, 0.42], 0.032, 0.044);
    glove(P, -0.05, -0.012, -0.3, { rx: 0.0, mirror: -1, curl: 0.55, scale: 1.05 });
    sleeveArm(P, [-0.052, -0.03, -0.24], [-0.1, -0.15, 0.1], 0.03, 0.042);
  }
  return buildGroup(P, GUN_MAT, { shadow: false });
}

// Lỗi dựng tay không được làm hỏng cả viewmodel: nếu có lỗi thì để trống tay (súng vẫn hiện) và báo ở console.
export function buildHands(id) {
  try {
    return buildHandsDetailed(id);
  } catch (e) {
    console.warn('[guns] Dựng tay lỗi, bỏ qua phần tay:', e);
    return new THREE.Group();
  }
}

export { ellipsoid };
