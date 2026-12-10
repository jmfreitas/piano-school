import { HOME_OCTAVE, LETTERS, NOTE_INFO, fromMidi, toMidi } from '../notes.js';
import { type Item, type Note, type Song, letterLabel, octaveRange } from '../song.js';
import type { Settings } from '../settings.js';
import { ICONS, esc, toast } from '../dom.js';
import { isFavorite, toggleFavorite } from '../favorites.js';
import { favButton } from './home.js';
import { DRAFT_PREFIX, idPath } from '../catalog.js';
import { NotePlayer, partSteps } from '../synth.js';
import { ListenError, PianoListener, listenPreferred, setListenPreferred } from '../listen.js';

const NEUTRAL = { bg: '#FFFFFF', ink: '#1F2430' };

/** White-key indexes (inside one octave) that have a black key to their right. */
const BLACK_AFTER = [0, 1, 3, 4, 5];
/** Black key width as a fraction of a white key. */
const BLACK_WIDTH = 0.58;

interface PlayNav {
  home(): void;
}

/**
 * Mount the play screen. The song is shown one part at a time; the child
 * plays it on the real piano and taps "Seguinte" to move on.
 * Returns a cleanup function.
 */
export function mountPlay(root: HTMLElement, song: Song, settings: Settings, nav: PlayNav): () => void {
  const total = song.parts.length;
  let part = 0; // `total` means "finished"
  let heard: number | null = null;

  const listener = new PianoListener((midi) => {
    heard = midi;
    showHeard(root, heard, currentNotes());
  });
  const player = new NotePlayer();
  let unmuteTimer: number | undefined;

  /** Play the current part, lighting each note and key as it sounds. */
  function hear(): void {
    if (player.playing) { player.stop(); return; }
    if (part >= total) return;
    playSteps(partSteps(song.parts[part]!));
  }

  function playSteps(steps: Array<number | null>, cards = true): void {
    window.clearTimeout(unmuteTimer);
    listener.muted = true;
    player.play(steps, {
      onStep: (i) => {
        showSounding(root, i, i === null ? null : steps[i] ?? null, cards);
        if (i === null) {
          updateHearButton(root, false);
          // Let the room go quiet before listening again.
          unmuteTimer = window.setTimeout(() => { listener.muted = false; }, 600);
        }
      },
    });
    updateHearButton(root, true);
  }

  const currentNotes = () => new Set(part < total ? song.parts[part]!.filter((i): i is Note => i.kind === 'note').map((n) => n.midi) : []);

  async function startListening(): Promise<void> {
    try {
      await listener.start();
      setListenPreferred(true);
    } catch (err) {
      setListenPreferred(false);
      toast(err instanceof ListenError ? err.message : 'Não consegui ligar o microfone.');
    }
    render();
  }

  function toggleListening(): void {
    if (listener.active) {
      listener.stop();
      setListenPreferred(false);
      render();
    } else {
      void startListening();
    }
  }

  const go = (next: number) => {
    player.stop();
    part = Math.max(0, Math.min(total, next));
    render();
  };

  const actions: Record<string, () => void> = {
    home: () => nav.home(),
    prev: () => go(part - 1),
    next: () => go(part + 1),
    restart: () => go(0),
    fav: () => { toggleFavorite(song.id); render(); },
    listen: () => toggleListening(),
    hear: () => hear(),
  };

  function render(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.action;
    root.innerHTML = view(song, part, settings, listener.active);
    showHeard(root, heard, currentNotes());
    if (focused) root.querySelector<HTMLElement>(`[data-action="${focused}"]:not(:disabled)`)?.focus();
  }

  const onClick = (event: MouseEvent) => {
    listener.resume();
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    const action = target?.dataset.action;
    if (action === 'key' && target?.dataset.midi) { playSteps([Number(target.dataset.midi)], false); return; }
    if (action && actions[action] && !(target as HTMLButtonElement).disabled) actions[action]();
  };

  // Keyboard, Bluetooth page-turner pedals and presenters send these keys.
  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const onButton = (event.target as HTMLElement).tagName === 'BUTTON';
    if (onButton && (event.key === ' ' || event.key === 'Enter')) return; // the button's own click handles it
    const map: Record<string, string> = {
      ArrowRight: 'next', PageDown: 'next', ' ': 'next', Enter: 'next',
      ArrowLeft: 'prev', PageUp: 'prev',
      Home: 'restart', Escape: 'home',
    };
    const action = map[event.key];
    if (!action) return;
    event.preventDefault();
    if (action === 'prev' && part === 0) return;
    actions[action]!();
  };

  const wakeLock = keepScreenOn();

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey);
  render();
  if (listenPreferred()) void startListening();

  return () => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
    wakeLock.release();
    player.stop();
    window.clearTimeout(unmuteTimer);
    listener.stop();
  };
}

function view(song: Song, part: number, s: Settings, listening: boolean): string {
  const total = song.parts.length;
  const done = part >= total;
  const items = done ? [] : song.parts[part]!;
  const progress = Math.round((Math.min(part + 1, total) / total) * 100);
  const label = done ? 'Fim da música' : `Parte ${part + 1} de ${total}`;
  const nextLabel = done ? 'De novo' : part === total - 1 ? 'Terminar' : 'Seguinte';

  return `
  <div class="play">
    <header class="bar">
      <button class="icon-btn" data-action="home" aria-label="Voltar às músicas">${ICONS.back}</button>
      <div class="bar-text">
        <h1 class="song-title">${esc(song.title)}</h1>
        <div class="part-label">${esc(label)}</div>
      </div>
      <button class="mic-btn${listening ? ' on' : ''}" data-action="listen" aria-pressed="${listening}" aria-label="Ouvir o piano">
        ${listening ? ICONS.mic : ICONS.micOff}<span class="mic-note" aria-live="off"></span>
      </button>
      ${favButton(song.id, isFavorite(song.id), 'bar-fav')}
      ${song.id.startsWith(DRAFT_PREFIX) ? `<a class="icon-btn bar-edit" href="#/editar/${idPath(song.id)}" aria-label="Editar rascunho">${ICONS.edit}</a>` : ''}
      <div class="progress" role="progressbar" aria-label="Progresso na música" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
        <div style="width:${progress}%"></div>
      </div>
    </header>

    <section class="notes-area" aria-label="Notas a tocar">
      ${done ? doneCard() : notesRow(items, s)}
    </section>

    <section class="kbd-area" aria-label="Teclado de referência">
      ${keyboard(song, items, s)}
    </section>

    <nav class="controls" aria-label="Navegação na música">
      <button class="ctl ctl-prev" data-action="prev" ${part === 0 ? 'disabled' : ''} aria-label="Notas anteriores">
        ${ICONS.prev}<span>Atrás</span>
      </button>
      <button class="ctl ctl-hear" data-action="hear" ${done ? 'disabled' : ''}>
        ${ICONS.speaker}<span>Ouvir</span>
      </button>
      <button class="ctl ctl-restart" data-action="restart" aria-label="Recomeçar a música">
        ${ICONS.restart}<span>Início</span>
      </button>
      <button class="ctl ctl-next" data-action="${done ? 'restart' : 'next'}">
        <span>${nextLabel}</span>${ICONS.next}
      </button>
    </nav>
  </div>`;
}

function colors(n: Pick<Note, 'letter'>, s: Settings) {
  return s.showColors ? NOTE_INFO[n.letter] : NEUTRAL;
}

function noteName(n: Pick<Note, 'letter' | 'sharp'>): string {
  return NOTE_INFO[n.letter].name + (n.sharp ? '#' : '');
}

function notesRow(items: Item[], s: Settings): string {
  const notes = items.filter((i) => i.kind === 'note').length;
  const rests = items.length - notes;
  const lyrics = s.showLyrics && items.some((i) => i.kind === 'note' && i.syllable);
  // Vertical layout: 4 cards per row; 5 when that fits the part better (5 notes in one row, long parts in 2 rows).
  const cols = notes === 5 || notes > 8 ? 5 : 4;
  const cells = items.map((item, i) => (item.kind === 'rest' ? restCell(i) : noteCell(item, s, i))).join('');
  return `<div class="notes${lyrics ? '' : ' no-lyrics'}" style="--n:${notes};--r:${rests};--cols:${cols}">${cells}</div>`;
}

function restCell(step: number): string {
  return `<div class="rest" data-step="${step}" role="img" aria-label="pausa"><span></span></div>`;
}

function noteCell(n: Note, s: Settings, step: number): string {
  const c = colors(n, s);
  const dir = n.octave > HOME_OCTAVE ? 'up' : n.octave < HOME_OCTAVE ? 'down' : '';
  const octaveText = dir === 'up' ? ', oitava acima' : dir === 'down' ? ', oitava abaixo' : '';
  const main = s.showLetters ? letterLabel(n) : noteName(n);
  const mainClass = s.showLetters ? (n.sharp ? 'tile-main sharp' : 'tile-main') : 'tile-main name';
  return `
    <div class="tile-col">
      <div class="tile ${dir}" data-step="${step}" style="--bg:${c.bg};--nink:${c.ink}" role="img" aria-label="${esc(noteName(n) + ' (' + letterLabel(n) + ')' + octaveText)}">
        ${dir === 'up' ? `<span class="tile-arrow">${ICONS.up}</span>` : ''}
        <span class="${mainClass}">${esc(main)}</span>
        ${s.showLetters ? `<span class="tile-sub">${esc(noteName(n))}</span>` : ''}
        ${dir === 'down' ? `<span class="tile-arrow">${ICONS.down}</span>` : ''}
      </div>
      <div class="syll">${s.showLyrics ? esc(n.syllable) : ''}</div>
    </div>`;
}

function doneCard(): string {
  return `
    <div class="done" role="status">
      <div class="stars">${ICONS.star}${ICONS.star}${ICONS.star}</div>
      <h2>Muito bem!</h2>
      <p>Tocaste a música toda</p>
      <button class="btn-secondary" data-action="home">Outras músicas</button>
    </div>`;
}

/** Reference keyboard: the octaves the song needs; keys used in this part light up. */
function keyboard(song: Song, items: Item[], s: Settings): string {
  const [lo, hi] = octaveRange(song, HOME_OCTAVE);
  const octaves = hi - lo + 1;
  const whites = octaves * 7;
  const lit = new Set(items.filter((i): i is Note => i.kind === 'note').map((n) => n.midi));

  let whiteKeys = '';
  let blackKeys = '';
  for (let o = lo; o <= hi; o++) {
    LETTERS.forEach((letter, i) => {
      const midi = toMidi(letter, 0, o);
      const on = lit.has(midi);
      const c = s.showColors ? NOTE_INFO[letter] : { bg: '#E9E6DF', ink: '#1F2430' };
      const home = letter === 'C' && o === HOME_OCTAVE;
      const arrow = on && o !== HOME_OCTAVE ? (o > HOME_OCTAVE ? ICONS.up : ICONS.down) : '';
      const label = `Tecla ${NOTE_INFO[letter].name} (${letter}${o})${home ? ', Dó central' : ''}${on ? ', usada agora' : ''}`;
      whiteKeys += `
        <button type="button" class="wkey${on ? ' lit' : ''}" data-action="key" data-midi="${midi}" style="--bg:${c.bg};--nink:${c.ink}" aria-label="${esc(label)}">
          ${home ? `<span class="key-star">${ICONS.star}</span>` : ''}
          ${arrow ? `<span class="key-arrow">${arrow}</span>` : ''}
          <span class="key-letter">${letter}</span>
          <span class="key-name">${NOTE_INFO[letter].name}</span>
        </button>`;

      if (BLACK_AFTER.includes(i)) {
        const index = (o - lo) * 7 + i;
        const bMidi = midi + 1;
        const bOn = lit.has(bMidi);
        const width = (BLACK_WIDTH / whites) * 100;
        const left = ((index + 1) / whites) * 100 - width / 2;
        const bc = s.showColors ? NOTE_INFO[letter] : { bg: '#E9E6DF', ink: '#1F2430' };
        blackKeys += `<button type="button" class="bkey${bOn ? ' lit' : ''}" data-action="key" data-midi="${bMidi}" style="left:${left.toFixed(3)}%;width:${width.toFixed(3)}%;--bg:${bc.bg};--nink:${bc.ink}" aria-label="Tecla ${NOTE_INFO[letter].name}# (${letter}#${o})"></button>`;
      }
    });
  }
  return `<div class="kbd" style="--whites:${whites}">${whiteKeys}${blackKeys}</div>`;
}

/** Keep the screen awake while playing (Screen Wake Lock API, where supported). */
function keepScreenOn(): { release(): void } {
  type Sentinel = { release(): Promise<void> };
  const api = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }).wakeLock;
  if (!api) return { release() {} };

  let sentinel: Sentinel | null = null;
  let active = true;
  const request = () => {
    if (!active || document.visibilityState !== 'visible') return;
    api.request('screen').then((s) => { sentinel = s; }).catch(() => {});
  };
  const onVisible = () => request();
  document.addEventListener('visibilitychange', onVisible);
  request();
  return {
    release() {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      sentinel?.release().catch(() => {});
    },
  };
}

/** Mark the key being heard on the reference keyboard and show its name by the microphone button. */
function showHeard(root: HTMLElement, midi: number | null, partNotes: Set<number>): void {
  root.querySelectorAll('.heard').forEach((el) => el.classList.remove('heard', 'in-part'));
  const label = root.querySelector<HTMLElement>('.mic-note');
  if (midi === null) {
    if (label) label.textContent = '';
    return;
  }
  const key = root.querySelector<HTMLElement>(`[data-midi="${midi}"]`);
  key?.classList.add('heard');
  if (partNotes.has(midi)) key?.classList.add('in-part');
  if (label) label.textContent = noteName(fromMidi(midi));
}

/** Highlight the note card and key that are sounding (null clears). */
function showSounding(root: HTMLElement, step: number | null, midi: number | null, cards: boolean): void {
  root.querySelectorAll('.sounding').forEach((el) => el.classList.remove('sounding'));
  if (step === null) return;
  if (cards) root.querySelector(`.notes [data-step="${step}"]`)?.classList.add('sounding');
  if (midi !== null) root.querySelector(`.kbd [data-midi="${midi}"]`)?.classList.add('sounding');
}

function updateHearButton(root: HTMLElement, playing: boolean): void {
  const btn = root.querySelector<HTMLButtonElement>('.ctl-hear');
  if (!btn) return;
  btn.classList.toggle('on', playing);
  btn.innerHTML = playing ? `${ICONS.stop}<span>Parar</span>` : `${ICONS.speaker}<span>Ouvir</span>`;
}
