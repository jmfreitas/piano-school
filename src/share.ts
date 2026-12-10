/*
 * Share a song as a link: the whole song text travels inside the URL
 * (#/importar?m=…), compressed when the browser can, so no server is needed.
 *   "z…" = deflate-raw + base64url,  "t…" = plain UTF-8 + base64url.
 */

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeSong(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    try {
      return 'z' + toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')));
    } catch {
      // fall through to plain
    }
  }
  return 't' + toBase64Url(bytes);
}

export async function decodeSong(code: string): Promise<string> {
  const kind = code[0];
  const bytes = fromBase64Url(code.slice(1));
  if (kind === 't') return new TextDecoder().decode(bytes);
  if (kind === 'z') {
    if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador não consegue abrir este link.');
    return new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw')));
  }
  throw new Error('Link inválido.');
}

/** Absolute link that opens the import screen with this song. */
export async function shareLink(text: string): Promise<string> {
  const base = location.href.split('#')[0];
  return `${base}#/importar?m=${await encodeSong(text)}`;
}

/** Share with the system sheet (Android/Windows) or copy to the clipboard. Returns what happened. */
export async function shareSong(title: string, text: string): Promise<'shared' | 'copied' | 'cancelled'> {
  const url = await shareLink(text);
  if (navigator.share) {
    try {
      await navigator.share({ title: `Piano School: ${title}`, text: `Música "${title}" para a Piano School`, url });
      return 'shared';
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return 'cancelled';
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}
