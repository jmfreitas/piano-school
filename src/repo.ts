/*
 * Publishing songs to everyone = adding a file to app/songs/ in the GitHub
 * repository. The app never holds a GitHub password or token: it opens
 * GitHub's own page with the file ready, and the person confirms the commit.
 * The deploy workflow then republishes the app with the new song.
 */

export interface Repo {
  owner: string;
  name: string;
  branch: string;
}

/** Used when the app is not served from <owner>.github.io/<repo>/ (e.g. localhost). */
const DEFAULT_REPO: Repo = { owner: 'jmfreitas', name: 'piano-school', branch: 'main' };

export function currentRepo(): Repo {
  const host = location.hostname;
  if (host.endsWith('.github.io')) {
    const owner = host.slice(0, -'.github.io'.length);
    const first = location.pathname.split('/').filter(Boolean)[0];
    return { owner, name: first ?? host, branch: 'main' };
  }
  return DEFAULT_REPO;
}

const SONGS_DIR = 'app/songs';

/** GitHub "new file" page with name and content filled in. */
export function newFileUrl(key: string, text: string, repo = currentRepo()): string {
  const q = new URLSearchParams({ filename: `${key}.txt`, value: text.endsWith('\n') ? text : text + '\n' });
  return `https://github.com/${repo.owner}/${repo.name}/new/${repo.branch}/${SONGS_DIR}?${q.toString()}`;
}

/** GitHub "edit file" page for a song that is already published. */
export function editFileUrl(key: string, repo = currentRepo()): string {
  return `https://github.com/${repo.owner}/${repo.name}/edit/${repo.branch}/${SONGS_DIR}/${encodeURIComponent(key)}.txt`;
}
