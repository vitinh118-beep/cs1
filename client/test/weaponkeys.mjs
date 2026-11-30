// Phím số đổi vũ khí: node test/weaponkeys.mjs
import assert from 'assert';
import { weaponForKey } from '../src/weapons/weapons.js';

const cases = [
  ['chỉ có súng lục + dao: phím 2 về súng lục', ['pistol', 'knife'], '2', 'pistol'],
  ['chỉ có súng lục + dao: phím 1 cũng về súng lục', ['pistol', 'knife'], '1', 'pistol'],
  ['phím 3 ra dao', ['pistol', 'knife'], '3', 'knife'],
  ['có súng trường + súng lục: phím 1 = súng trường', ['rifle', 'pistol', 'knife'], '1', 'rifle'],
  ['có súng trường + súng lục: phím 2 = súng lục', ['rifle', 'pistol', 'knife'], '2', 'pistol'],
  ['chỉ có súng trường + dao: phím 2 về súng trường', ['rifle', 'knife'], '2', 'rifle'],
  ['phím lạ => null', ['pistol', 'knife'], '9', null],
  ['không có dao => phím 3 null', ['pistol'], '3', null],
];
for (const [name, owned, key, want] of cases) {
  assert.strictEqual(weaponForKey(owned, key), want, name);
  console.log('  ✓ ' + name);
}
console.log('\nWEAPON KEYS OK');
