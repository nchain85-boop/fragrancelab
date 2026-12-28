import { build } from 'esbuild'; import { readFileSync as r, writeFileSync, mkdirSync } from 'node:fs';
const o = await build({ entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife', target: 'es2021', loader: { '.json': 'json' }, logLevel: 'warning', legalComments: 'none', minify: !process.argv.includes('--dev') });
if (o.warnings.length) process.exit(1);
const b64 = f => r(f).toString('base64');
const html = r('src/index.html', 'utf8').replace('__HANKEN__', () => b64('src/hanken.woff2')).replace('__IMBUE__', () => b64('src/imbue.woff2')).replace('__JS__', () => o.outputFiles[0].text.replaceAll('</script', '<\\/script'));
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html); writeFileSync('index.html', html); console.log((html.length / 1024).toFixed(0) + ' KB');
