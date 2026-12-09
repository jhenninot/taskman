import { Router } from 'express';

export const RELEASES_URL = 'https://api.github.com/repos/jhenninot/taskman/releases?per_page=20';
const TAG_PREFIX = 'app-v';
const CACHE_MS = 10 * 60_000;

const versionParts = (v) => v.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
export function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** Latest Android release among GitHub releases: { version, tag, apkUrl, htmlUrl, publishedAt } or null. */
export function latestAndroidRelease(releases) {
  let best = null;
  for (const r of releases ?? []) {
    if (r.draft || r.prerelease || !r.tag_name?.startsWith(TAG_PREFIX)) continue;
    const apk = r.assets?.find((a) => a.name?.endsWith('.apk'));
    if (!apk) continue;
    const version = r.tag_name.slice(TAG_PREFIX.length);
    if (best && compareVersions(version, best.version) <= 0) continue;
    best = { version, tag: r.tag_name, apkUrl: apk.browser_download_url, htmlUrl: r.html_url, publishedAt: r.published_at };
  }
  return best;
}

/** Lets the web app offer the Android APK, without the browser calling GitHub itself. */
export function appRoutes({ fetchImpl = globalThis.fetch } = {}) {
  const router = Router();
  let cache = { at: 0, value: null };

  async function latest() {
    if (Date.now() - cache.at < CACHE_MS) return cache.value;
    const res = await fetchImpl(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'taskman-server' } });
    if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`);
    cache = { at: Date.now(), value: latestAndroidRelease(await res.json()) };
    return cache.value;
  }

  router.get('/android', async (_req, res) => {
    try {
      const release = await latest();
      if (!release) return res.status(404).json({ error: 'Aucune version Android publiée pour le moment.' });
      res.json(release);
    } catch (err) {
      res.status(502).json({ error: `Impossible de joindre GitHub : ${err.message}` });
    }
  });

  router.get('/android.apk', async (_req, res) => {
    try {
      const release = await latest();
      if (!release) return res.status(404).json({ error: 'Aucune version Android publiée pour le moment.' });
      res.redirect(302, release.apkUrl);
    } catch (err) {
      res.status(502).json({ error: `Impossible de joindre GitHub : ${err.message}` });
    }
  });

  return router;
}
