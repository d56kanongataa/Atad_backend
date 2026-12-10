// node demo/dispatcher/build.mjs -> demo/dispatcher/dist/index.html (single self-contained page)
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = await build({
  entryPoints: [join(here, 'entry.ts')], bundle: true, format: 'iife', globalName: 'Kafa', platform: 'browser',
  target: 'es2020', minify: true, write: false, alias: { 'node:crypto': join(here, 'crypto-shim.ts') },
});
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const logo = 'data:image/webp;base64,' + readFileSync(join(here, 'logo.webp')).toString('base64');
const html = readFileSync(join(here, 'page.html'), 'utf8').replace('/*KAFA*/', () => js).replace('__LOGO__', logo);
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'index.html'), html);
console.log('wrote demo/dispatcher/dist/index.html', html.length, 'bytes');
