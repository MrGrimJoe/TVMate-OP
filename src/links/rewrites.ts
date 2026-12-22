/** Share-page addresses that are not the file itself, and the address that is. */
export interface Rewrite {
  url: string;
  reason: string;
  caution?: string;
}

export function rewriteKnownHost(input: URL): Rewrite | null {
  const host = input.hostname.toLowerCase().replace(/^www\./, '');
  const parts = input.pathname.split('/').filter(Boolean);

  if (host === 'github.com' && parts[2] === 'blob' && parts.length >= 5) {
    const [user, repo, , ref, ...path] = parts;
    return {
      url: `https://raw.githubusercontent.com/${user}/${repo}/${ref}/${path.join('/')}`,
      reason: 'This is a GitHub page that shows the file. The raw address returns the file itself.',
    };
  }
  if (host === 'gist.github.com' && parts.length >= 2) {
    return {
      url: `https://gist.githubusercontent.com/${parts[0]}/${parts[1]}/raw`,
      reason: 'This is a GitHub Gist page. The raw address returns the file itself.',
    };
  }
  if (host === 'pastebin.com' && parts.length === 1 && parts[0] !== 'raw') {
    return { url: `https://pastebin.com/raw/${parts[0]}`, reason: 'This is a Pastebin page. The raw address returns the text itself.' };
  }
  if (host === 'dropbox.com') {
    const u = new URL(input.toString());
    u.hostname = 'dl.dropboxusercontent.com';
    u.searchParams.delete('dl');
    u.searchParams.delete('raw');
    return {
      url: u.toString(),
      reason: 'This is a Dropbox share page. The direct address returns the file itself.',
      caution: 'Dropbox limits traffic on shared links, so long or repeated playback may stop working.',
    };
  }
  if (host === 'drive.google.com') {
    const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : input.searchParams.get('id');
    if (id && /^[\w-]{10,}$/.test(id)) {
      return {
        url: `https://drive.google.com/uc?export=download&id=${id}`,
        reason: 'This is a Google Drive share page. The download address returns the file itself.',
        caution:
          'Google Drive often refuses to stream to a web page: it does not send the headers a browser needs, and large files get a confirmation page. If playback fails, download the file or host it somewhere that serves video.',
      };
    }
  }
  return null;
}
