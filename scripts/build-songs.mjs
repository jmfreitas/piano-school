// Validates every song in app/songs/*.txt and writes app/songs/library.json,
// which the app loads at start-up. Runs after `tsc` (it uses the compiled parser).
// A song with an error stops the build, so a bad song never gets published.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseSong } from '../app/js/song.js';

const dir = fileURLToPath(new URL('../app/songs/', import.meta.url));
const files = (await readdir(dir)).filter((f) => f.endsWith('.txt')).sort();

const songs = [];
let failed = false;
for (const file of files) {
  const id = file.slice(0, -4);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    console.error(`✗ ${file}: o nome do ficheiro só pode ter letras minúsculas, números e hífenes`);
    failed = true;
    continue;
  }
  const text = await readFile(dir + file, 'utf8');
  try {
    const song = parseSong(text, id);
    songs.push({ id, order: song.order, title: song.title, text });
  } catch (err) {
    console.error(`✗ ${file}: ${err.message}`);
    failed = true;
  }
}
if (failed) process.exit(1);

songs.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'pt'));
await writeFile(dir + 'library.json', JSON.stringify(songs.map(({ id, text }) => ({ id, text }))) + '\n');
console.log(`✓ ${songs.length} músicas em app/songs/library.json`);
