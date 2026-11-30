// MapSpawnManager.js: Quản lý điểm spawn theo đội, kiểm tra hợp lệ và cơ chế fallback an toàn.
import { validateSpawnsData } from './MapValidator.js';

export class MapSpawnManager {
  constructor() {
    this.teamA = [];
    this.teamB = [];
    this._cursor = { teamA: 0, teamB: 0 };
  }

  loadFromData(rawSpawns, fallbackSize = 60) {
    const res = validateSpawnsData(rawSpawns);
    if (res.valid) {
      this.teamA = res.spawns.teamA;
      this.teamB = res.spawns.teamB;
    } else {
      const half = Math.max(12, fallbackSize * 0.35);
      this.teamA = [
        { id: 'fallback_a1', position: [-3, 0, half], rotation: 0 },
        { id: 'fallback_a2', position: [3, 0, half], rotation: 0 },
      ];
      this.teamB = [
        { id: 'fallback_b1', position: [-3, 0, -half], rotation: 180 },
        { id: 'fallback_b2', position: [3, 0, -half], rotation: 180 },
      ];
    }
    this._cursor = { teamA: 0, teamB: 0 };
    return { valid: res.valid, errors: res.errors, teamA: this.teamA, teamB: this.teamB };
  }

  getSpawnPoint(team = 'teamA', index = null) {
    const key = team === 'B' || team === 'teamB' ? 'teamB' : 'teamA';
    const pool = this[key] && this[key].length ? this[key] : [{ id: 'default', position: [0, 0, 0], rotation: 0 }];
    let chosen;
    if (typeof index === 'number' && index >= 0) {
      chosen = pool[index % pool.length];
    } else {
      chosen = pool[this._cursor[key] % pool.length];
      this._cursor[key] += 1;
    }
    const [x, y, z] = chosen.position;
    const safeY = Number.isFinite(y) && y >= -0.25 ? y : 0;
    return {
      id: chosen.id,
      x,
      y: safeY,
      z,
      position: [x, safeY, z],
      rotation: chosen.rotation || 0,
      yaw: ((chosen.rotation || 0) * Math.PI) / 180,
    };
  }
}
