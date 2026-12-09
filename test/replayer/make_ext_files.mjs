// Writes the extension test song for the cartridge tracker test:
// <dir>/ext.mtk (with the trailer) and <dir>/ext_nofx2.mtk (what the
// tracker should play: it has no second effect column).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { FX2BASE, FX2SIZE, MAXPAT } from '../../web/js/mtk.js';
import { extSong } from './ext_song.mjs';

const dir = process.argv[2];
const s = extSong();
writeFileSync(path.join(dir, 'ext.mtk'), s.toMTK());
s.data.fill(0, FX2BASE, FX2BASE + MAXPAT * FX2SIZE);
writeFileSync(path.join(dir, 'ext_nofx2.mtk'), s.toMTK());
