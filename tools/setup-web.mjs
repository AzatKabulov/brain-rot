// Copies CanvasKit's wasm into public/ so the web design preview (npm run web) can draw with Skia.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const source = join(dirname(require.resolve('canvaskit-wasm/package.json')), 'bin', 'full', 'canvaskit.wasm');
mkdirSync('public', { recursive: true });
copyFileSync(source, join('public', 'canvaskit.wasm'));
console.log('Copied canvaskit.wasm to public/. Run `npm run web` to open the design preview.');
