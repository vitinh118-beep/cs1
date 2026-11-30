import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findClipName } from '../src/gfx/animLogic.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets/manifest.json'), 'utf8'));
const id = 'core/characters/mannequin/ual1_standard';
const asset = manifest.assets.find((a) => a.id === id);
if (!asset) throw new Error('Không có GLB nhân vật rig trong Core Pack');
for (const team of ['A','B']) {
  if (!manifest.bindings?.characters?.[team]?.includes(id)) throw new Error(`Phe ${team} chưa bind model rig`);
}
const glb = fs.readFileSync(path.join(root, 'assets', asset.path));
if (glb.toString('ascii',0,4) !== 'glTF') throw new Error('Header GLB không hợp lệ');
let off = 12, doc = null;
while (off < glb.length) {
  const len = glb.readUInt32LE(off); const type = glb.toString('ascii', off+4, off+8); off += 8;
  if (type === 'JSON') doc = JSON.parse(glb.toString('utf8', off, off+len).replace(/\0+$/,''));
  off += len;
}
if (!doc?.skins?.length || !doc?.animations?.length) throw new Error('GLB thiếu skeleton hoặc animation');
const names = doc.animations.map((a) => a.name);
for (const [state, expected] of [['idle','Idle_Loop'],['walk','Walk_Loop'],['run','Jog_Fwd_Loop'],['crouch','Crouch_Idle_Loop'],['crouch_walk','Crouch_Fwd_Loop'],['jump','Jump_Loop'],['death','Death01'],['fire','Pistol_Shoot'],['hit_chest','Hit_Chest'],['hit_head','Hit_Head']]) {
  const found = findClipName(names, state);
  if (found !== expected) throw new Error(`${state}: cần ${expected}, nhận ${found}`);
}
console.log(`CHARACTER RIG OK: ${doc.skins.length} skeleton, ${names.length} clips, bindings A/B, locomotion + hit/fire/death`);
