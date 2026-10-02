import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const d = import.meta.dirname;
console.log('import.meta.dirname:', JSON.stringify(d));
const ROOT = resolve(d, '..', '..');
console.log('ROOT:', JSON.stringify(ROOT));
console.log('ROOT realpath test:');
const fs = await import('node:fs/promises');
try { const s = await fs.stat(ROOT + '/index.html'); console.log('  index.html EXISTS in ROOT'); } catch { console.log('  index.html NOT in ROOT'); }
try { const s = await fs.stat(d + '/../index.html'); console.log('  index.html EXISTS in d/../'); } catch { console.log('  index.html NOT in d/../'); }
