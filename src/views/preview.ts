import { HOME_OCTAVE, NOTE_INFO } from '../notes.js';
import { type Song, letterLabel } from '../song.js';
import { ICONS, esc } from '../dom.js';

/**
 * Compact view of every part of a song (editor and import screens).
 * With `playable`, each part number is a button that plays that part.
 */
export function previewParts(song: Song, playable = false): string {
  return song.parts.map((part, p) => `
    <div class="pv-part">
      ${playable
        ? `<button class="pv-num" data-action="hear-part" data-part="${p}" aria-label="Ouvir a parte ${p + 1}">${p + 1}</button>`
        : `<div class="pv-num" aria-hidden="true">${p + 1}</div>`}
      <div class="pv-row">
        ${part.map((item, i) => {
          if (item.kind === 'rest') return `<span class="pv-rest" data-p="${p}" data-i="${i}" role="img" aria-label="pausa"><span></span></span>`;
          const c = NOTE_INFO[item.letter];
          const dir = item.octave > HOME_OCTAVE ? 'up' : item.octave < HOME_OCTAVE ? 'down' : '';
          return `
            <span class="pv-note" data-p="${p}" data-i="${i}">
              <span class="pv-chip ${dir}" style="--bg:${c.bg};--nink:${c.ink}">
                ${dir === 'up' ? ICONS.up : ''}<b>${letterLabel(item)}</b>${dir === 'down' ? ICONS.down : ''}
              </span>
              <span class="pv-syll">${esc(item.syllable)}</span>
            </span>`;
        }).join('')}
      </div>
    </div>`).join('');
}
