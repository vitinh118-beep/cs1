// Kiểm thử bản đồ bằng bộ điều khiển thật của client (không cần trình duyệt): mỗi bản đồ nạp được, đi thẳng không xuyên tường bao,
// cầu thang lên được sàn/tường thành, kim tự tháp trèo được, và dữ liệu client trùng server.
import fs from 'node:fs';
import assert from 'node:assert';
import { Controller, makeBoxes } from '../src/game/controller.js';
import { FixedStepper } from '../src/game/loop.js';
import { createRequire } from 'node:module';
import { PHYSICS_STEP } from '../src/config.js';
const require = createRequire(import.meta.url);
const { applyPose } = require('../../server/src/game/movement');
const { getMap } = require('../../server/src/game/map');
const { Player } = require('../../server/src/rooms/player');

const dir = new URL('../assets/maps/', import.meta.url);
const sdir = new URL('../../server/src/maps/', import.meta.url);
const ids = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
let fails = 0;
const check = (name, cond, extra = '') => {
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails++;
};
const load = (id) => JSON.parse(fs.readFileSync(new URL(id + '.json', dir), 'utf8'));

let peakY = 0; // độ cao lớn nhất đạt được trong lần chạy gần nhất
function run(map, x, z, yaw, seconds, setup) {
  peakY = 0;
  const c = new Controller(makeBoxes(map));
  c.setPosition(x, 0, z, yaw);
  c.canMove = true;
  setup && setup(c);
  const st = new FixedStepper(PHYSICS_STEP);
  for (let f = 0; f < seconds * 60; f++) {
    c.keys.f = true;
    st.advance(1 / 60, (h) => { c.update(h); peakY = Math.max(peakY, c.y); });
  }
  return c;
}

check(`Có ${ids.length} bản đồ`, ids.length >= 7, ids.join(', '));
for (const id of ids) {
  const a = fs.readFileSync(new URL(id + '.json', dir), 'utf8');
  const b = fs.readFileSync(new URL(id + '.json', sdir), 'utf8');
  check(`${id}: client = server`, a === b);
  const map = load(id);
  const half = map.size / 2;
  // Đi thẳng từ spawn A (yaw 0 = hướng -z) 30 giây: không bao giờ ra ngoài tường bao
  const sp = map.spawns.A.points[2];
  const c = run(map, sp[0], sp[1], 0, 30);
  check(`${id}: đi thẳng 30s không ra khỏi bản đồ`, Math.abs(c.x) < half && Math.abs(c.z) < half, `(${c.x.toFixed(1)}, ${c.z.toFixed(1)})`);
}

// Cầu thang Trường Thành: từ (18, 15) đi về -z lên tường cao 5m
{
  const map = load('greatwall');
  const c = run(map, 18, 15, 0, 9);
  check('Trường Thành: đi lên cầu thang tới đường đi trên tường (y ≥ 4.5)', c.y >= 4.5, `y=${c.y.toFixed(2)} z=${c.z.toFixed(1)}`);
}
// Kim tự tháp Giza: trèo bậc lên đỉnh
{
  const map = load('giza');
  run(map, -22, 0, 0, 6); // đi về -z, qua pyramid tâm (-22,-14), đáy 20 (z -4..-24)
  check('Giza: trèo được lên đỉnh kim tự tháp (độ cao tối đa ≥ 4)', peakY >= 4, `đỉnh y=${peakY.toFixed(2)}`);
}
// Sàn thao tác kho hàng vẫn lên được
{
  const map = load('warehouse');
  const c = run(map, -22, 20, 0, 5);
  check('Kho hàng: lên cầu thang sàn thao tác (y ≥ 3)', c.y >= 3, `y=${c.y.toFixed(2)}`);
}
// Cầu Cổng Vàng: đi dọc mặt cầu từ A sang B không bị kẹt
{
  const map = load('bridge');
  const c = run(map, 1.5, 36, 0, 12, (cc) => { cc.keys.f = true; });
  check('Cầu Cổng Vàng: đi dọc mặt cầu qua phía bên kia (z < -20)', c.z < -20, `z=${c.z.toFixed(1)}`);
}
// Mansion: phòng phải có cửa/sổ khai báo và các lối cửa thật phải đi qua được bằng bộ va chạm.
{
  const map = load('mansion');
  check('Mansion: có dữ liệu phòng với cửa và cửa sổ', Array.isArray(map.rooms) && map.rooms.length >= 6 && map.rooms.every((r) => Array.isArray(r.doorways) && r.doorways.length > 0 && Array.isArray(r.windows) && r.windows.length > 0));
  const left = run(map, 0, -29, Math.PI / 2, 6);
  const right = run(map, 0, -29, -Math.PI / 2, 6);
  check('Mansion: cửa nối sảnh với cánh trái thông', left.x < -10);
  check('Mansion: cửa nối sảnh với cánh phải thông', right.x > 10);
  const rearLeft = run(map, -9.5, -29, 0, 5);
  const rearRight = run(map, 9.5, -29, 0, 5);
  check('Mansion: cửa cánh trái ra hành lang sau nhà thông', rearLeft.z < -40);
  check('Mansion: cửa cánh phải ra hành lang sau nhà thông', rearRight.z < -40);
  const mansionStairs = map.boxes.filter((b) => b.m === 'stone' && Math.abs(Math.abs(b.p[0]) - 13.5) < 0.01 && b.s[0] >= 5.0);
  check('Mansion: hai cầu thang bên rộng 5m', mansionStairs.length === 40);
  const rearSteps = map.boxes.filter((b) => b.m === 'stone' && Math.abs(b.p[0]) < 0.01 && b.p[2] < -43 && b.p[2] > -65 && b.s[0] >= 3.5 && b.s[1] > 0.3);
  check('Mansion: có cầu thang ngoài phía sau đủ 20 bậc', rearSteps.length === 20);
  check('Mansion: cửa sổ không còn kính chắn', !map.decor.some((d) => d.c === '#6c807e' && d.m === 'plaster'));
  const rearAccess = run(map, 0, -64, Math.PI, 22);
  check('Mansion: leo cầu thang ngoài phía sau lên tầng hai', rearAccess.y >= 7.5 && rearAccess.z > -45, `y=${rearAccess.y.toFixed(2)} z=${rearAccess.z.toFixed(1)}`);
}

// Server chấp nhận chuyển động của client trên cầu thang/kim tự tháp (không kéo lại oan)
for (const [id, x, z, secs] of [['greatwall', 18, 15, 9], ['giza', -22, 0, 6], ['warehouse', -22, 20, 6], ['bridge', 1.5, 36, 10]]) {
  const map = load(id);
  const c = new Controller(makeBoxes(map));
  c.setPosition(x, 0, z, 0);
  c.canMove = true;
  c.keys.f = true;
  const room = { match: { phase: 'live' }, map: getMap(id) };
  let corrections = 0;
  const p = new Player(1, 'T', { readyState: 1, send(m) { if (JSON.parse(m).t === 'correct') corrections++; }, bufferedAmount: 0 });
  p.alive = true; p.x = x; p.y = 0; p.z = z; p.lastMoveAt = 0; p.lastCorrect = -1e9;
  const st = new FixedStepper(PHYSICS_STEP);
  let now = 1000;
  for (let f = 0; f < secs * 60; f++) {
    st.advance(1 / 60, (h) => c.update(h));
    if (f % 3 === 0) { now += 50; applyPose(room, p, { x: c.x, y: c.y, z: c.z, yaw: 0, pitch: 0 }, now); }
  }
  check(`${id}: server không kéo lại người chơi khi leo/đi (${corrections} lần)`, corrections === 0);
}
// Mansion: kiểm tra đường đi thực tế qua cầu thang sau bằng cả client controller và server collision.
{
  const map = load('mansion');
  const c = new Controller(makeBoxes(map));
  c.setPosition(0, 0, -64, Math.PI);
  c.canMove = true;
  const room = { match: { phase: 'live' }, map: getMap('mansion') };
  let corrections = 0;
  let supportedStepsStayGrounded = true;
  const p = new Player(91, 'MansionRoute', { readyState: 1, send(m) { if (JSON.parse(m).t === 'correct') corrections++; }, bufferedAmount: 0 });
  p.alive = true; p.x = 0; p.y = 0; p.z = -64; p.lastMoveAt = 1000; p.lastCorrect = -1e9;
  const st = new FixedStepper(PHYSICS_STEP);
  let now = 1000;
  for (let f = 0; f < 22 * 60; f++) {
    c.keys.f = true;
    st.advance(1 / 60, (h) => c.update(h));
    if (f % 3 === 0) {
      now += 50;
      applyPose(room, p, { x: c.x, y: c.y, z: c.z, yaw: Math.PI, pitch: 0, c: 0 }, now);
      if (room.map.supported(p.x, p.y, p.z) && p.airborne) supportedStepsStayGrounded = false;
    }
  }
  check('Mansion: server chấp nhận leo từ sân sau qua cầu thang và cửa sổ lên tầng hai', corrections === 0 && p.y >= 8.4 && p.z > -43, `y=${p.y.toFixed(2)} z=${p.z.toFixed(1)} corrections=${corrections}`);
  check('Mansion: bước trên mặt bậc không bị đánh dấu đang bay', supportedStepsStayGrounded);
}

if (fails) { console.log(`\n${fails} LỖI`); process.exit(1); }
console.log('\nMAPS OK');
