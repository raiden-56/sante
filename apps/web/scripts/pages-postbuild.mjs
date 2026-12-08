/**
 * GitHub Pages helpers for the guest-demo build:
 *  - 404.html = index.html, so deep links like /sante/orders load the SPA instead of a 404 page
 *  - .nojekyll, so files are served as-is
 */
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.cwd(), 'dist');
copyFileSync(path.join(dist, 'index.html'), path.join(dist, '404.html'));
writeFileSync(path.join(dist, '.nojekyll'), '');
console.log('[pages] wrote 404.html and .nojekyll');
