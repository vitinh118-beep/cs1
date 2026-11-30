// Thế giới 3D: bản đồ PBR, bầu trời, ánh sáng, hậu kỳ, người chơi khác, hiệu ứng.
import * as THREE from 'three';
import { applyHeightFog } from '../gfx/heightfog.js';
import { getMapData } from './maps.js';
import { INTERP_DELAY_MS } from '../config.js';
import { EYE } from './controller.js';
import { SnapshotBuffer, ClockSync } from '../multiplayer/interp.js';
import { buildEnvironment } from '../gfx/environment.js';
import { makeSky, makeEnvironment, setSkyTheme } from '../gfx/sky.js';
import { Post } from '../gfx/post.js';
import { Fx } from '../gfx/fx.js';
import { GrenadeFx } from '../gfx/grenadefx.js';
import { AmbientFx } from '../gfx/ambientfx.js';
import { Weather } from '../gfx/weather.js';
import { Decals, GRIME, WET, disableGrime } from '../gfx/surfacefx.js';
import { visuals } from '../gfx/visuals.js';
import { Character, makeCorpse, updateCorpse } from '../gfx/characters.js';
import { faceNormalAt } from '../gfx/impact.js';
import { setAnisotropy } from '../gfx/textures.js';

applyHeightFog(); // sương mù theo độ cao: phải chạy trước khi vật liệu nào được biên dịch
const MAP = getMapData('warehouse');
export const MAP_DATA = MAP;

const boxesOf = (data, doorStates = {}) => {
  const boxes = data.boxes.map((b) => ({ p: b.p, s: b.s }));
  for (const d of data.doors || []) {
    if (doorStates[d.id] === true) continue;
    boxes.push({ p: [d.p[0], d.p[1] + (d.h || 2.8) / 2, d.p[2]], s: [0.18, d.h || 2.8, d.w || 1.2] });
  }
  return boxes.map((b) => ({
    minX: b.p[0] - b.s[0] / 2, maxX: b.p[0] + b.s[0] / 2,
    minY: b.p[1] - b.s[1] / 2, maxY: b.p[1] + b.s[1] / 2,
    minZ: b.p[2] - b.s[2] / 2, maxZ: b.p[2] + b.s[2] / 2,
  }));
};
let AABBS = boxesOf(MAP);
const DOOR_MARK_GEOMETRY = new THREE.SphereGeometry(0.035, 7, 5);
const DOOR_MARK_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 1 });

class RemotePlayer {
  constructor(id, name, team, showName) {
    this.id = id;
    this.name = name;
    this.team = team;
    this.alive = false;
    this.pitch = 0;
    this.buf = new SnapshotBuffer();
    this.lastX = 0;
    this.lastZ = 0;
    this.lastY = 0;
    this.hasLast = false;
    this.stepDist = 0;
    this.speed = 0;
    this.deathInfo = null; // hướng bị bắn lúc chết (từ tin 'kill'), dùng khi dựng xác
    this.vx = 0; // vận tốc ngang đã làm mượt (m/s), để chân bước đúng hướng khi đi ngang/lùi
    this.vz = 0;
    this.crouch = false; // từ snapshot
    this.ct = 0; // mức ngồi 0..1 (mượt dần) để hạ thấp thân hình
    this.eyeH = EYE; // độ cao mắt hiện tại (dùng khi theo dõi người khác)
    this.ch = new Character(name, team, showName);
    this.group = this.ch.group;
    this.head = this.ch.head;
    this.arms = this.ch.arms;
  }
  setSlot(slot) {
    this.ch.setSlot(slot);
  }
  dispose() {
    this.ch.dispose();
  }
}

export class World {
  constructor(container) {
    // MSAA phần cứng rất tốn ở độ phân giải cao: chỉ bật khi màn hình ≤ 2560×1440 (vật lý).
    const px = window.innerWidth * window.innerHeight * (window.devicePixelRatio || 1) ** 2;
    this.interpDelay = INTERP_DELAY_MS; // server báo giá trị thực khi vào phòng (LAN dùng 50 ms)
    this.renderer = new THREE.WebGLRenderer({ antialias: px <= 2560 * 1440, powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false; // ta reset tay mỗi khung để đếm đủ cả các lần vẽ
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scale = 1; // Render Scale (hệ số độ phân giải dựng 3D so với độ phân giải màn hình)
    this.gfx = null; // thông số đồ họa đang áp dụng
    this.onStep = null;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.contextLost = false;
    this.onContextEvent = null; // (type: 'lost' | 'restored') => void
    // Card đồ họa/trình duyệt có thể thu hồi WebGL (quá tải, treo driver): khi đó mọi lệnh vẽ bị bỏ qua (Draw 0, màn hình trắng).
    this.canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault(); // cho phép trình duyệt khôi phục
      this.contextLost = true;
      if (this.onContextEvent) this.onContextEvent('lost');
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      try { this.reloadMap(); } catch (e) { console.warn('[gfx] Dựng lại bản đồ sau khi khôi phục WebGL thất bại:', e); }
      if (this.onContextEvent) this.onContextEvent('restored');
    });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 700);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.sky = makeSky();
    this.scene.add(this.sky);
    this.envTex = null;
    try {
      this.envTex = makeEnvironment(this.renderer);
      this.scene.environment = this.envTex;
      this.scene.environmentIntensity = 0.9;
    } catch (e) {
      console.warn('[gfx] Không tạo được bản đồ môi trường:', e);
    }
    this.mapId = MAP.id || 'warehouse';
    this.mapData = MAP;
    this.doorStates = {};
    this.mapDoorDebris = [];
    WET.uniform.value = MAP.theme && MAP.theme.wet !== undefined ? MAP.theme.wet : 0.5;
    this.env = buildEnvironment(this.scene, MAP, this.renderer);
    this.sun = this.env.sun;
    this.setupRoomLights(MAP);
    this.setupMapDoors(MAP);
    this.fx = new Fx(this.scene);
    this.gren = new GrenadeFx(this.scene, this.fx);
    this.decals = new Decals(this.scene);
    this.post = new Post(this.renderer, this.scene, this.camera);
    this.weather = new Weather(this); // Environment FX: mưa, sấm chớp, gió, sương, bụi, lá, tuyết (toàn bộ bằng shader)
    this.weather.setMap(this.mapId);
    // Shader lỗi trên máy này: báo lên màn hình và tự tắt hiệu ứng gây lỗi (không làm hỏng toàn cảnh)
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const src = gl.getShaderSource(fs) || '';
      const log = (gl.getShaderInfoLog(vs) || '') + (gl.getShaderInfoLog(fs) || '');
      const kind = src.includes('vWPos') ? 'bám bẩn' : src.includes('uSharp') ? 'làm nét' : 'khác';
      if (window.__fatal) window.__fatal.once('shader-' + kind, `Lỗi shader (${kind}); game đã tự tắt hiệu ứng này`, log.slice(0, 500));
      if (kind === 'bám bẩn') disableGrime();
      else if (kind === 'làm nét') this.post.disableSharpen();
    };
    this.corpses = [];
    this.time = 0;

    this.roster = new Map();
    this.remotes = new Map();
    this.hiddenId = 0;
    this.effects = [];
    this.onResize = null;
    this.clock = new ClockSync();
    this._s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

    window.addEventListener('resize', () => this.resize());
    this.beamMeshes = [];
    this.env.root.traverse((o) => { if (o.userData.beam) this.beamMeshes.push(o); });
    this.applyGfx({ shadow: 3, shadowSize: 2048, ao: 0, post: 1, fx: 2, scale: 1, aniso: 8 });
  }

  // Hiệu ứng không khí của bản đồ (cát bay, hoa rơi, sương, mưa). kinds: mảng tên hoặc undefined.
  setAmbient(kinds) {
    // theme.ambient có thể là thông số cường độ ánh sáng dạng số ở các map cũ;
    // chỉ nhận danh sách hiệu ứng hạt/sương để tránh gọi .filter trên number/object.
    this._ambKinds = Array.isArray(kinds) ? kinds.filter((k) => typeof k === 'string') : [];
    this.applyAmbient();
  }

  // Khi hệ thống Environment FX bật thì nó tự lo mưa (có điều khiển bật/tắt, cường độ, gió); bỏ lớp mưa phùn cũ để không chồng hai lớp mưa.
  applyAmbient() {
    let kinds = Array.isArray(this._ambKinds) ? this._ambKinds : [];
    if (this.weather && this.weather.settings.enabled) kinds = kinds.filter((k) => k !== 'rain');
    const sig = kinds.join(',');
    if (sig === this._ambSig && this.ambient !== undefined) return;
    this._ambSig = sig;
    if (this.ambient) this.ambient.dispose();
    this.ambient = kinds.length ? new AmbientFx(this.scene, kinds) : null;
    if (this.ambient && this.gfx) this.ambient.setVisible(this.gfx.fx >= 1);
  }

  // Tên card đồ họa (nếu trình duyệt cho phép đọc), dùng để chọn mức đồ họa Auto ban đầu.
  gpuName() {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    } catch { return ''; }
  }

  // Dựng lại môi trường của bản đồ hiện tại (ví dụ sau khi nạp xong texture chất lượng cao).
  reloadMap() {
    const id = this.mapId;
    this.mapId = null;
    return this.loadMap(id);
  }

  // Đổi bản đồ: dựng lại môi trường, ánh sáng, trời và hộp va chạm hiển thị. Trả về dữ liệu bản đồ.
  loadMap(id) {
    const data = getMapData(id);
    if (this.mapId === data.id) return data;
    this.mapId = data.id;
    this.mapData = data;
    this.doorStates = {};
    this.mapDoorDebris = [];
    if (this.weather) this.weather.restore(); // trả ánh sáng/sương về gốc trước khi bỏ môi trường cũ
    const old = this.env;
    this.scene.remove(old.root, old.sun, old.sun.target, old.hemi, old.bounce, old.dust);
    old.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.userData && o.userData.ownedMaterial && o.material) o.material.dispose();
      if (o.userData && o.userData.ownedMaterials) for (const material of o.userData.ownedMaterials) material.dispose();
    }); // chỉ giải phóng tài nguyên riêng của map; vật liệu/texture dùng chung được giữ lại
    if (old.sun.shadow.map) old.sun.shadow.map.dispose();
    setSkyTheme(this.sky, data.theme);
    WET.uniform.value = data.theme && data.theme.wet !== undefined ? data.theme.wet : 0;
    if (this.envTex) this.envTex.dispose();
    try {
      this.envTex = makeEnvironment(this.renderer, data.theme);
      this.scene.environment = this.envTex;
    } catch (e) {
      console.warn('[gfx] Không tạo được bản đồ môi trường:', e);
    }
    this.env = buildEnvironment(this.scene, data, this.renderer);
    this.sun = this.env.sun;
    this.setupRoomLights(data);
    this.setupMapDoors(data);
    AABBS = boxesOf(data, this.doorStates);
    this.beamMeshes = [];
    this.env.root.traverse((o) => { if (o.userData.beam) this.beamMeshes.push(o); });
    this.clearEffects();
    if (this.weather) this.weather.setMap(data.id);
    this.setAmbient(data.theme && data.theme.ambient);
    const g = this.gfx;
    this.gfx = null;
    if (g) this.applyGfx(g); // áp lại bóng đổ/hiệu ứng cho đèn mặt trời mới
    return data;
  }

  // Áp dụng thông số đồ họa (từ settings.effective). Chỉ làm phần gì thật sự thay đổi, để Auto đổi mức không gây khựng:
  // không dựng lại scene, không tạo lại texture; shader chỉ biên dịch lại khi bật/tắt bóng đổ hoặc đèn loé nòng.
  applyGfx(e) {
    const p = this.gfx || {};
    this.gfx = e;
    const on = e.shadowSize > 0;
    if (p.shadowSize === undefined || (p.shadowSize > 0) !== on) {
      this.renderer.shadowMap.enabled = on;
      this.sun.castShadow = on;
      this.scene.traverse((o) => {
        if (o.material && !o.isSprite) {
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
        }
      });
    }
    if (on && p.shadowSize !== e.shadowSize) {
      this.sun.shadow.mapSize.set(e.shadowSize, e.shadowSize);
      // normalBias theo kích thước texel: bản đồ bóng nhỏ (Thấp/Vừa) có texel to nên 0.05 cố định gây nhiễu bóng (acne) trên mặt nghiêng;
      // bản đồ lớn (Rất cao) thì 0.05 làm bóng hở chân vật (peter-panning). 1.2 x texel cho đúng 0.05 ở 2048 (mặc định) nên mức Cao giữ nguyên.
      const texel = (2 * this.env.shadowExt) / e.shadowSize;
      this.sun.shadow.normalBias = Math.min(0.2, Math.max(0.02, texel * 1.2));
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
    if (p.post !== e.post || p.ao !== e.ao) this.post.setLevel(e.post, e.ao);
    if (this.ambient) this.ambient.setVisible(e.fx >= 1);
    this.gren.setQuality(e.fx);
    visuals.applyQuality(e);
    GRIME.uniform.value = e.fx >= 1 ? 1 : 0;
    if (p.fx !== e.fx) {
      this.fx.setLevel(e.fx);
      const cfg = this.fx.cfg;
      for (const b of this.beamMeshes) b.visible = cfg.beams;
      const dust = this.env.dust;
      dust.visible = cfg.dust > 0;
      dust.geometry.setDrawRange(0, Math.floor(dust.geometry.attributes.position.count * cfg.dust));
    }
    if (p.aniso !== e.aniso) setAnisotropy(Math.min(e.aniso, this.renderer.capabilities.getMaxAnisotropy()));
    if (p.scale !== e.scale) {
      this.scale = e.scale;
      this.resize();
    }
  }

  // Biên dịch trước shader (cảnh chính + súng cầm tay) để lần vẽ đầu không bị khựng.
  warmup(extraScene, extraCamera) {
    try {
      this.renderer.compile(this.scene, this.camera);
      if (extraScene) this.renderer.compile(extraScene, extraCamera);
    } catch (e) {
      /* không quan trọng */
    }
  }

  // Tỉ lệ điểm ảnh: độ phân giải gốc của màn hình (DPR, tối đa 2) nhân Render Scale. HUD là DOM nên luôn nét.
  get pixelRatio() {
    return Math.max(0.35, Math.min(window.devicePixelRatio || 1, 2) * this.scale);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h); // kích thước CSS giữ nguyên = cửa sổ; chỉ bộ đệm vẽ đổi theo Render Scale
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.post) this.post.setSize(w, h, this.pixelRatio);
    if (this.onResize) this.onResize(w / h);
  }

  // ---------- Người chơi khác ----------
  setRoster(roster) {
    this.roster = roster;
    for (const [id, rp] of this.remotes) {
      const info = roster.get(id);
      if (!info || info.team !== rp.team) this.removeRemote(id);
    }
  }

  removeRemote(id) {
    const rp = this.remotes.get(id);
    if (!rp) return;
    this.scene.remove(rp.group);
    rp.dispose();
    this.remotes.delete(id);
  }

  clearRemotes() {
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
  }

  // ts: thời điểm snapshot theo đồng hồ server; recvNow: lúc nhận theo đồng hồ client (performance.now()).
  applySnapshot(list, ts, recvNow, myId, myTeam) {
    const t = this.clock.map(ts, recvNow);
    const seen = new Set();
    for (const e of list) {
      const [id, x, y, z, yaw, pitch, , slot, cr, air] = e;
      if (id === myId) continue;
      const info = this.roster.get(id);
      if (!info) continue;
      let rp = this.remotes.get(id);
      if (!rp) {
        rp = new RemotePlayer(id, info.name, info.team, info.team === myTeam);
        this.scene.add(rp.group);
        this.remotes.set(id, rp);
      }
      if (!rp.alive) {
        // Vừa hồi sinh: bỏ dữ liệu cũ để không nội suy từ vị trí vòng trước.
        rp.buf.clear();
        rp.hasLast = false;
      }
      rp.buf.push(t, x, y, z, yaw, pitch, air === 1 || air === true);
      rp.setSlot(slot);
      rp.crouch = cr === 1;
      if (!rp.alive && rp.ch && rp.ch.glb && rp.ch.glb.revive) rp.ch.glb.revive();
      rp.alive = true;
      seen.add(id);
    }
    for (const rp of this.remotes.values()) {
      if (!seen.has(rp.id) && rp.alive) {
        rp.alive = false;
        rp.buf.clear();
        if (rp.group.visible && rp.hasLast) this.spawnCorpse(rp);
        rp.group.visible = false;
      }
    }
  }

  aliveRemotes() {
    const out = [];
    for (const rp of this.remotes.values()) if (rp.alive) out.push(rp);
    return out.sort((a, b) => a.id - b.id);
  }

  // ---------- Phản ứng trúng đạn / chết ----------
  // Hướng đòn so với nhân vật bị bắn: back = +1 nếu kẻ bắn ở phía trước (bị đẩy ngả ra sau), -1 nếu ở phía sau; side = -1..1 nghiêng sang bên.
  _hitDir(rp, kId, myId, ctl) {
    let sx;
    let sz;
    if (kId === myId && ctl) { sx = ctl.x; sz = ctl.z; } else {
      const k = this.remotes.get(kId);
      if (!k || !k.hasLast) return { back: 1, side: Math.random() < 0.5 ? -0.6 : 0.6 };
      sx = k.lastX; sz = k.lastZ;
    }
    const yaw = rp.group.rotation.y;
    const dx = sx - rp.group.position.x;
    const dz = sz - rp.group.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const front = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / len;
    const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / len;
    return { back: front >= 0 ? 1 : -1, side: -right };
  }

  noteHit(vId, kId, head, myId, ctl) {
    const rp = this.remotes.get(vId);
    if (!rp || !rp.alive) return;
    const d = this._hitDir(rp, kId, myId, ctl);
    rp.ch.flinch(head, d.back, d.side);
  }

  noteKill(vId, kId, head, myId, ctl) {
    const rp = this.remotes.get(vId);
    if (!rp) return;
    const d = this._hitDir(rp, kId, myId, ctl);
    rp.deathInfo = { head: !!head, back: d.back, side: d.side };
    if (rp.ch && rp.ch.glb) rp.ch.glb.playDeath();
  }

  // ---------- Hiệu ứng ----------
  spawnCorpse(rp) {
    const c = makeCorpse(rp.ch, rp.group.position.x, rp.group.position.y, rp.group.position.z, rp.group.rotation.y, rp.deathInfo);
    rp.deathInfo = null;
    this.scene.add(c.pivot);
    this.corpses.push(c);
    while (this.corpses.length > 8) this.removeCorpse(this.corpses.shift());
  }

  removeCorpse(c) {
    this.scene.remove(c.pivot);
  }

  // Vệt đạn + va chạm. hit: trúng người (từ server). Trả về điểm trúng để nơi khác dùng nếu cần.
  addTracer(from, to, color, hit) {
    this.fx.tracer(from, to);
    const p = [to[0], to[1], to[2]];
    const nrm = hit ? null : faceNormalAt(AABBS, p);
    this.fx.impact(p, nrm, !!hit);
    if (nrm && this.gfx && this.gfx.fx >= 1) this.decals.hole(p, nrm); // vết đạn bám lại trên tường
  }

  muzzleFlash(pos, strength) {
    this.fx.muzzleFlash(pos, strength);
  }

  // Công tắc đèn phòng: đèn cục bộ tiết kiệm draw call, chỉ giảm ánh sáng nền khi người chơi ở trong phòng tắt đèn.
  setupRoomLights(data) {
    for (const entry of this.roomLights || []) {
      this.scene.remove(entry.light);
      entry.buttonMat.dispose();
    }
    this.roomLights = [];
    for (const room of data.roomLights || []) {
      const light = new THREE.PointLight(0xffd49a, room.on === false ? 0 : 22, 13, 2);
      light.position.set(room.light[0], room.light[1], room.light[2]);
      light.castShadow = false;
      this.scene.add(light);
      const plateMat = new THREE.MeshStandardMaterial({ color: 0x292723, metalness: 0.55, roughness: 0.45 });
      const buttonMat = new THREE.MeshStandardMaterial({ color: 0x8a3328, emissive: 0x5b160e, emissiveIntensity: room.on === false ? 0.05 : 0.8 });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.045), plateMat);
      plate.position.set(room.switch[0], room.switch[1], room.switch[2]);
      const button = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.055), buttonMat);
      button.position.set(room.switch[0], room.switch[1], room.switch[2] + 0.035);
      this.env.root.add(plate, button);
      this.roomLights.push({ data: room, light, buttonMat, on: room.on !== false });
    }
    this._roomDark = false;
    this._roomLightBase = this.env ? { hemi: this.env.hemi.intensity, sun: this.env.sun.intensity, bounce: this.env.bounce.intensity } : null;
  }

  nearbyRoomLightId(x, z) {
    const px = Number(x), pz = Number(z);
    let best = null, bestD = Infinity;
    for (const entry of this.roomLights || []) {
      const sw = entry.data.switch;
      const d = Math.hypot(px - sw[0], pz - sw[2]);
      if (d <= (entry.data.radius || 2.2) && d < bestD) { best = entry; bestD = d; }
    }
    return best ? best.data.id : null;
  }

  setupMapDoors(data) {
    this.mapDoors = (this.env.root.userData.mapDoors || []).map((door) => {
      const cfg = (data.doors || []).find((d) => d.id === door.id) || door.data;
      door.angle = 0;
      door.target = 0;
      door.broken = false;
      door.hinge.rotation.y = cfg.yaw || 0;
      return { ...door, data: cfg };
    });
  }

  nearbyDoorId(x, z) {
    let best = null, bestD = Infinity;
    for (const door of this.mapDoors || []) {
      if (door.broken) continue;
      const p = door.data.p;
      const d = Math.hypot(Number(x) - p[0], Number(z) - p[2]);
      if (d <= (door.data.radius || 2.2) && d < bestD) { best = door; bestD = d; }
    }
    return best ? best.id : null;
  }

  setDoorOpen(id, open) {
    const door = (this.mapDoors || []).find((d) => d.id === id);
    if (!door || door.broken) return null;
    door.target = open ? door.openYaw : 0;
    this.doorStates[id] = !!open;
    AABBS = boxesOf(this.mapData, this.doorStates);
    return { id, open: !!open, label: door.data.label || 'Cửa' };
  }

  setDoorDamage(id, hp, maxHp) {
    const door = (this.mapDoors || []).find((d) => d.id === id && !d.broken);
    if (!door || !door.panel || !door.panel.material) return null;
    const ratio = Math.max(0, Math.min(1, Number(hp) / Math.max(1, Number(maxHp) || 150)));
    door.panel.material.color.setHex(ratio > 0.66 ? 0x68452b : ratio > 0.33 ? 0x4b3526 : 0x30251e);
    door.panel.material.needsUpdate = true;
    door.damageRatio = ratio;
    door.hitMarks = door.hitMarks || [];
    if (door.hitMarks.length < 12) {
      const mark = new THREE.Mesh(DOOR_MARK_GEOMETRY.clone(), DOOR_MARK_MATERIAL);
      mark.position.set((Math.random() - 0.5) * (door.data.w || 1.2) * 0.72,
        0.35 + Math.random() * Math.max(0.3, (door.data.h || 2.8) - 0.7), 0.075);
      door.leaf.add(mark);
      door.hitMarks.push(mark);
    }
    return { id, hp, maxHp };
  }

  breakMapDoor(id) {
    const door = (this.mapDoors || []).find((d) => d.id === id);
    if (!door || door.broken) return null;
    door.broken = true;
    door.hinge.visible = false;
    door.target = 0;
    this.doorStates[id] = true;
    AABBS = boxesOf(this.mapData, this.doorStates);

    // Mảnh gỗ nhỏ văng ra tại vị trí cửa; số lượng thấp để không ảnh hưởng FPS.
    const debris = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x68452b, roughness: 0.9 });
    const geometry = new THREE.BoxGeometry(0.22, 0.07, 0.08);
    debris.userData.ownedMaterials = [material];
    const p = door.data.p;
    for (let i = 0; i < 9; i++) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(p[0] + (Math.random() - 0.5) * (door.data.w || 1.2), p[1] + 0.5 + Math.random() * 1.5, p[2] + (Math.random() - 0.5) * 0.3);
      mesh.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
      mesh.scale.set(0.7 + Math.random(), 0.7 + Math.random(), 0.7 + Math.random());
      debris.add(mesh);
      mesh.userData.velocity = new THREE.Vector3((Math.random() - 0.5) * 3.2, 1.2 + Math.random() * 3.2, (Math.random() - 0.5) * 3.2);
    }
    this.env.root.add(debris);
    this.mapDoorDebris.push({ group: debris, geometry, material, age: 0 });
    return { id, label: door.data.label || 'Cửa' };
  }

  animateMapDoors(dt) {
    for (const door of this.mapDoors || []) {
      if (door.broken) continue;
      door.angle += (door.target - door.angle) * Math.min(1, dt * 7);
      door.leaf.rotation.y = door.angle;
    }
    for (let i = this.mapDoorDebris.length - 1; i >= 0; i--) {
      const item = this.mapDoorDebris[i];
      item.age += dt;
      for (const mesh of item.group.children) {
        const v = mesh.userData.velocity;
        v.y -= 9.8 * dt;
        mesh.position.addScaledVector(v, dt);
        mesh.rotation.x += dt * 4;
        mesh.rotation.z += dt * 3;
      }
      if (item.age >= 1.8) {
        this.env.root.remove(item.group);
        item.geometry.dispose();
        item.material.dispose();
        this.mapDoorDebris.splice(i, 1);
      }
    }
  }

  setRoomLight(id, on) {
    const entry = (this.roomLights || []).find((r) => r.data.id === id);
    if (!entry) return null;
    entry.on = !!on;
    entry.light.intensity = entry.on ? 22 : 0;
    entry.buttonMat.emissiveIntensity = entry.on ? 0.8 : 0.05;
    entry.buttonMat.color.set(entry.on ? 0x8a3328 : 0x302c29);
    return { on: entry.on, label: entry.data.label || 'Phòng' };
  }

  updateRoomLighting(position) {
    const room = (this.roomLights || []).find((r) => {
      const b = r.data.bounds;
      return position.x >= b[0] && position.x <= b[2] && position.z >= b[1] && position.z <= b[3];
    });
    const dark = !!room && !room.on;
    if (dark === this._roomDark) return;
    this._roomDark = dark;
    const base = this._roomLightBase;
    if (!base || !this.env) return;
    this.env.hemi.intensity = dark ? 0.035 : base.hemi;
    this.env.sun.intensity = dark ? 0.025 : base.sun;
    this.env.bounce.intensity = dark ? 0.01 : base.bounce;
  }

  // ---------- Cập nhật & vẽ ----------
  // now: performance.now() (ms). Đối thủ được vẽ ở quá khứ INTERP_DELAY_MS để luôn có 2 snapshot để nội suy.
  update(dt, now) {
    const renderT = now - this.interpDelay;
    const s = this._s;
    for (const rp of this.remotes.values()) {
      if (!rp.alive || !rp.buf.sample(renderT, s)) continue;
      const g = rp.group;
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.yaw;
      rp.pitch = s.pitch;
      // Ngồi: mức ngồi mượt 0..1, nhân vật tự gập hông/gối (xem gait.js crouchPose), mắt hạ 0.45 m khớp hitbox server.
      rp.ct += ((rp.crouch ? 1 : 0) - rp.ct) * Math.min(1, dt * 14);
      g.scale.y = 1;
      rp.eyeH = EYE - 0.45 * rp.ct;
      g.visible = rp.id !== this.hiddenId;

      // Tiếng bước chân: mỗi ~2.3m đi bộ trên mặt đất.
      if (rp.hasLast) {
        const d = Math.hypot(s.x - rp.lastX, s.z - rp.lastZ);
        if (d < 1.5) rp.stepDist += d;
        if (rp.stepDist > 2.3) {
          rp.stepDist = 0;
          if (this.onStep) this.onStep(s.x, s.z, rp.id);
        }
      }
      if (rp.hasLast && dt > 0) {
        const inst = Math.hypot(s.x - rp.lastX, s.z - rp.lastZ) / dt;
        rp.speed += (Math.min(inst, 9) - rp.speed) * Math.min(1, dt * 10);
        if (inst < 12) { // bỏ qua bước nhảy vị trí (dịch chuyển/hồi sinh)
          const kk = Math.min(1, dt * 10);
          rp.vx += ((s.x - rp.lastX) / dt - rp.vx) * kk;
          rp.vz += ((s.z - rp.lastZ) / dt - rp.vz) * kk;
        }
      }
      rp.ch.animate(dt, rp.speed, s.pitch, !!s.airborne, { vx: rp.vx, vz: rp.vz, yaw: s.yaw, crouch: rp.ct });
      rp.lastX = s.x;
      rp.lastY = s.y;
      rp.lastZ = s.z;
      rp.hasLast = true;
    }

    this.time += dt;
    this.fx.update(dt);
    this.gren.update(dt);
    this.decals.update(dt);
    if (this.ambient) this.ambient.update(dt, this.camera.position);
    if (this.weather) this.weather.update(dt);
    this.env.update(dt, this.camera.position);
    this.updateRoomLighting(this.camera.position);
    this.animateMapDoors(dt);
    this.sky.material.uniforms.uTime.value = this.time;
    this.sky.position.copy(this.camera.position);
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      if (!updateCorpse(this.corpses[i], dt)) {
        this.removeCorpse(this.corpses[i]);
        this.corpses.splice(i, 1);
      }
    }
  }

  setCamera(x, y, z, yaw, pitch) {
    this.camera.position.set(x, y, z);
    this.camera.rotation.set(pitch, yaw, 0);
  }

  // Góc nhìn dọc (độ): đổi khi vào/ra ống ngắm.
  setFov(deg) {
    if (Math.abs(this.camera.fov - deg) < 0.01) return;
    this.camera.fov = deg;
    this.camera.updateProjectionMatrix();
  }

  get boxes() { return AABBS; }

  // Bản đồ lớn: đưa vùng bóng đổ theo người chơi, làm tròn theo texel để bóng không nhấp nháy khi di chuyển.
  followShadow() {
    const e = this.env;
    if (!e.follow || !this.sun.castShadow) return;
    const texel = (2 * e.shadowExt) / this.sun.shadow.mapSize.x;
    const x = Math.round(this.camera.position.x / texel) * texel;
    const z = Math.round(this.camera.position.z / texel) * texel;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + e.sunDir.x * e.sunDist, e.sunDir.y * e.sunDist, z + e.sunDir.z * e.sunDist);
    this.sun.target.updateMatrixWorld();
  }

  render(viewmodel) {
    this.followShadow();
    this.renderer.info.reset();
    if (this.post.enabled) {
      this.post.render(1 / 60, this.time);
    } else {
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
    }
    if (viewmodel) {
      this.renderer.clearDepth();
      this.renderer.render(viewmodel.scene, viewmodel.camera);
    }
  }

  clearEffects() {
    this.fx.clear();
    this.gren.clear();
    this.decals.clear();
    for (const c of this.corpses) this.removeCorpse(c);
    this.corpses.length = 0;
  }
}

export { EYE };
