// Copies the live site into dist/, using live/config.js. Nothing else is published.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
for (const f of ['_headers', 'css', 'js', 'vendor']) cpSync(f, `dist/${f}`, { recursive: true });
rmSync('dist/js/demo-store.js');
cpSync('live/config.js', 'dist/js/config.js');
// The preview's description doesn't belong on the live site.
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace(/<meta name="claude:search".*\n/, ''));
