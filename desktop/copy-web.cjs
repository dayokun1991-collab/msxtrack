// Copies ../web into desktop/web for packaging (electron-builder only packs
// files inside this folder). Run by "npm run dist".
const fs = require('node:fs');
const path = require('node:path');

const from = path.join(__dirname, '..', 'web');
const to = path.join(__dirname, 'web');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
console.log(`copied ${from} -> ${to}`);
