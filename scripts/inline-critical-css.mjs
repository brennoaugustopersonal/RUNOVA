import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const htmlPath = path.join(distDir, 'index.html');
const assetsDir = path.join(distDir, 'assets');

const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/<link rel="stylesheet"[^>]*href="\/assets\/(index-[^"]+\.css)"[^>]*>\s*/);

if (!match) {
  throw new Error('Link do CSS principal não encontrado em dist/index.html');
}

const cssPath = path.join(assetsDir, match[1]);
const css = fs.readFileSync(cssPath, 'utf8');

if (css.includes('</style>')) {
  throw new Error('CSS principal contém </style> e não pode ser inline com segurança');
}

fs.writeFileSync(htmlPath, html.replace(match[0], `<style>${css}</style>\n  `));
console.log(`CSS principal incorporado ao HTML: /assets/${match[1]}`);
