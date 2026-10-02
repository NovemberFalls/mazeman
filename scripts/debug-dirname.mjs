import { resolve, dirname } from 'node:path';
const d = import.meta.dirname;
console.log('dirname length:', d.length);
console.log('dirname chars:');
for (let i = 0; i < Math.min(d.length, 80); i++) {
  console.log('  [' + i + '] =', JSON.stringify(d[i]));
}
const up1 = resolve(d, '..');
const up2 = resolve(d, '..', '..');
console.log('up1:', up1);
console.log('up2:', up2);
console.log('up1 length:', up1.length);
