import { DRAFT_PREFIX, findEntry, loadLibrary } from './catalog.js';
import { loadSettings } from './settings.js';
import { mountHome } from './views/home.js';
import { mountPlay } from './views/play.js';
import { mountEditor } from './views/editor.js';
import { mountImport } from './views/import.js';
import { ICONS } from './dom.js';

const root = document.getElementById('app')!;
const settings = loadSettings();
let cleanup: () => void = () => {};

const nav = {
  home: () => { location.hash = '#/'; },
  go: (hash: string) => { location.hash = hash; },
};

/*
 * Hash routes:
 *   #/                         song list
 *   #/tocar/<id>               play a published song
 *   #/tocar/rascunho/<id>      play a draft (this device only)
 *   #/editar/nova              new song
 *   #/editar/<id>              edit a published song (changes become a draft)
 *   #/editar/rascunho/<id>     edit a draft
 *   #/importar?m=<code>        song received by link
 */
function route(): void {
  cleanup();
  cleanup = () => {};
  const hash = location.hash || '#/';
  const [path = '', query = ''] = hash.slice(1).split('?');
  const segments = path.split('/').filter(Boolean).map(decodeURIComponent);
  const [screen, ...rest] = segments;
  const id = rest.join('/');

  if (screen === 'tocar') {
    const entry = findEntry(id);
    if (entry) {
      document.title = `${entry.song.title} · Piano School`;
      cleanup = mountPlay(root, entry.song, settings, nav);
      return window.scrollTo(0, 0);
    }
  } else if (screen === 'editar') {
    document.title = 'Editor · Piano School';
    const target = id === 'nova' || !id
      ? { kind: 'new' as const }
      : id.startsWith(DRAFT_PREFIX)
        ? { kind: 'draft' as const, id: id.slice(DRAFT_PREFIX.length) }
        : { kind: 'library' as const, key: id };
    cleanup = mountEditor(root, target, nav);
    return window.scrollTo(0, 0);
  } else if (screen === 'importar') {
    document.title = 'Música recebida · Piano School';
    cleanup = mountImport(root, new URLSearchParams(query).get('m') ?? '', nav);
    return window.scrollTo(0, 0);
  }

  document.title = 'Piano School';
  cleanup = mountHome(root, settings);
  window.scrollTo(0, 0);
}

async function start(): Promise<void> {
  try {
    await loadLibrary();
  } catch (err) {
    console.warn('Biblioteca de músicas indisponível:', err);
    root.innerHTML = `
      <div class="home"><div class="empty">
        <p><strong>Não consegui carregar as músicas.</strong></p>
        <p>Verifica a ligação à internet e tenta outra vez.</p>
        <button class="btn-secondary" onclick="location.reload()">${ICONS.restart} Tentar outra vez</button>
      </div></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  route();
}

void start();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker não registado:', err));
  });
}
