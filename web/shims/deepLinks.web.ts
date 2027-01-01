import {
  openArthaProfileLink as nativeOpenArthaProfileLink,
  parseArthaLink as nativeParseArthaLink,
} from '../../src/navigation/deepLinks.ts';

export * from '../../src/navigation/deepLinks.ts';

export function parseArthaLink(url: string | null | undefined) {
  if (!url) return null;
  try {
    const current = new URL(url, window.location.href);
    const embedded = current.searchParams.get('link');
    if (embedded) return nativeParseArthaLink(embedded);
    if ((current.protocol === 'http:' || current.protocol === 'https:') && current.host === window.location.host) {
      let path = `${current.pathname.replace(/^\//, '')}${current.search}`;
      if (path.startsWith('group/invite/')) path = path.slice(6);
      else path = path.replace(/^invite\//, 'friend/');
      return nativeParseArthaLink(`artha://${path}`);
    }
  } catch { /* fall through to the native parser */ }
  return nativeParseArthaLink(url);
}

export async function openArthaProfileLink(url: string, onMissingApp?: (message: string) => void): Promise<boolean> {
  if (url.startsWith('artha://')) {
    const parsed = parseArthaLink(url);
    if (parsed?.kind === 'userProfile') {
      window.history.pushState({}, '', `/u/${encodeURIComponent(parsed.username)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return true;
    }
  }
  return nativeOpenArthaProfileLink(url, onMissingApp);
}
