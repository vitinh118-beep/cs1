// Bước chân và tư thế ngồi của nhân vật dựng bằng code (thuần toán, không phụ thuộc three nên kiểm thử được trong Node).
// Quy ước: nhân vật nhìn về -Z, xoay quanh trục X dương = chân/cẳng chân vung về phía trước (-Z).
export const LEG = { thigh: 0.43, shin: 0.485, hipY: 0.92 };

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Nhịp bước theo tốc độ: chiều dài bước tăng theo tốc độ, biên độ vung chân suy ra từ chiều dài bước (bàn chân không "trượt" trên đất),
// omega = tốc độ pha (rad/s), một chu kỳ 2π = hai bước.
export function gaitParams(speed, crouch = 0) {
  const v = Math.max(0, speed);
  const step = Math.min(1.25, 0.5 + 0.11 * v);
  const amp = Math.asin(Math.min(0.85, step / (2 * LEG.hipY)));
  const omega = Math.min(17, (Math.PI * v) / step * 0.9);
  return { step, amp: amp * (1 - 0.45 * crouch), omega: omega * (1 - 0.2 * crouch), moving: smooth(0.15, 1.0, v) };
}

// Góc hướng di chuyển so với hướng mặt (0 = đi thẳng tới, +π/2 = đi sang phải, ±π = lùi). vx, vz: vận tốc thế giới; yaw: góc quay của nhân vật.
export function headingAngle(vx, vz, yaw) {
  const f = -vx * Math.sin(yaw) - vz * Math.cos(yaw);
  const r = vx * Math.cos(yaw) - vz * Math.sin(yaw);
  return Math.atan2(r, f);
}

// Nửa thân dưới xoay về hướng di chuyển (tối đa ~63°), lùi thì giữ chân hướng ra trước nhưng bước ngược (dir = -1).
// Trả về yaw của nhóm chân (rotation.y, dương = quay sang trái) và chiều bước.
export function lowerBodyTarget(a, speed) {
  if (speed < 0.35) return { yaw: 0, dir: 1, active: false };
  let b = a;
  let dir = 1;
  if (Math.abs(a) > 1.75) { b = a - Math.sign(a) * Math.PI; dir = -1; }
  return { yaw: -clamp(b, -1.1, 1.1), dir, active: true };
}

// Tư thế ngồi theo mức c (0..1): hông hạ xuống, đùi nâng về trước, gối gập ra sau (rotation.x của gối ÂM = gập đúng chiều),
// thân cúi nhẹ. Số liệu chọn để bàn chân vẫn chạm đất và độ cao mắt giảm 0.45 m (khớp hitbox server).
export function crouchPose(c) {
  c = clamp(c);
  return { hipDrop: 0.34 * c, thigh: 1.0 * c, knee: -1.785 * c, torsoLean: 0.3 * c, torsoDrop: 0.38 * c, headDrop: 0.45 * c, forward: 0.06 * c };
}

// Độ cao đáy bàn chân so với mặt đất khi đứng yên ở tư thế c (kiểm thử: phải ~0).
export function footHeight(c) {
  const p = crouchPose(c);
  const hip = LEG.hipY - p.hipDrop;
  const knee = hip - LEG.thigh * Math.cos(p.thigh);
  return knee - LEG.shin * Math.cos(p.thigh + p.knee);
}

// Quán tính cho thông số hoạt cảnh (không phụ thuộc tốc độ khung hình).
export function damp(cur, target, rate, dt) {
  return cur + (target - cur) * Math.min(1, rate * dt);
}

// ---------- Tư thế hạ súng khi chạy (low ready) ----------
// Mức hạ súng mục tiêu 0..1: chạy nhanh thì hạ nòng xuống, đang bắn/vừa bắn (aimLeft > 0) thì nâng lên ngắm.
export function readyTarget(speed, aimLeft, airborne = false) {
  if (aimLeft > 0) return 0;
  return smooth(3.8, 5.0, speed) * (airborne ? 0.6 : 1);
}
// Nhóm tay + súng xoay quanh vai: r = 0 ngắm theo góc nhìn, r = 1 nòng chúc xuống ~45° và hơi chéo người.
export function armsPose(r, pitch) {
  return { rx: pitch * (1 - r) + (-0.78 + pitch * 0.2) * r, rz: 0.1 * r, ry: 0.12 * r, y: -0.06 * r, z: 0.04 * r };
}

// ---------- Phản ứng trúng đạn ----------
// v = thời gian còn lại 1 -> 0; trả về 0..1 dạng chuông (giật nhanh rồi hồi lại).
export function flinchAmount(v) {
  const t = 1 - clamp(v);
  return v <= 0 ? 0 : Math.sin(Math.PI * t);
}

// ---------- Đổi súng ----------
export const SWAP_TIME = 0.24;
// Hạ súng xuống rồi nâng lên: 0 -> 1 (giữa lúc đổi hình súng) -> 0. t = thời gian còn lại (SWAP_TIME -> 0).
export function swapAmount(t) {
  if (t <= 0) return 0;
  return Math.sin(Math.PI * (1 - clamp(t / SWAP_TIME)));
}

// ---------- Ngã chết ----------
// t: giây kể từ lúc chết. back = +1 ngã ngửa (bị bắn từ phía trước), -1 ngã sấp; side: -1..1 nghiêng sang bên; head: bị bắn đầu.
// Trình tự: gối khuỵu (0.28 s) -> thân đổ như vật rơi (gia tốc) -> chạm đất nảy nhẹ.
export function deathPose(t, { back = 1, side = 0, head = false } = {}) {
  const kb = smooth(0, 0.28, t);
  const t0 = head ? 0.05 : 0.14;
  const dur = head ? 0.55 : 0.72;
  const tk = clamp((t - t0) / dur);
  const topple = tk * tk;
  const land = Math.max(0, t - (t0 + dur));
  const bounce = Math.exp(-land * 11) * Math.sin(land * 32) * 0.03;
  const fwd = back > 0;
  return {
    kb, topple,
    bodyRx: back * (Math.PI / 2 - 0.1) * topple,
    bodyRz: side * 0.3 * topple,
    bodyY: 0.1 * topple + bounce,
    lowerDrop: 0.3 * kb * (1 - topple),
    hipX: 0.5 * kb,
    kneeX: -0.95 * kb * (1 - 0.65 * topple),
    hipSplay: 0.2 * topple,
    torsoRx: fwd ? -0.3 * kb : 0.45 * kb,
    headRx: -back * (0.35 * topple + (head ? 0.6 : 0) * kb),
    armsRx: fwd ? 0.55 * kb : -0.35 * kb,
    armsRz: side * 0.6 * topple,
    armsDrop: 0.1 * kb,
  };
}
