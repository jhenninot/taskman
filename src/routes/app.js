import { Router } from 'express';

export const RELEASES_URL = 'https://api.github.com/repos/jhenninot/taskman/releases?per_page=20';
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

/** Latest release whose tag starts with `prefix` and that has an asset ending with `ext`. */
function latestRelease(releases, prefix, ext) {
  let best = null;
  for (const r of releases ?? []) {
    if (r.draft || r.prerelease || !r.tag_name?.startsWith(prefix)) continue;
    const asset = r.assets?.find((a) => a.name?.endsWith(ext));
    if (!asset) continue;
    const version = r.tag_name.slice(prefix.length);
    if (best && compareVersions(version, best.version) <= 0) continue;
    best = { version, tag: r.tag_name, url: asset.browser_download_url, htmlUrl: r.html_url, publishedAt: r.published_at };
  }
  return best;
}

/** Latest Android release among GitHub releases: { version, tag, apkUrl, htmlUrl, publishedAt } or null. */
export function latestAndroidRelease(releases) {
  const r = latestRelease(releases, 'app-v', '.apk');
  if (!r) return null;
  const { url, ...rest } = r;
  return { ...rest, apkUrl: url };
}

/** Latest Chrome extension release (tag ext-vX.Y.Z, zip asset): { version, tag, zipUrl, htmlUrl, publishedAt } or null. */
export function latestExtensionRelease(releases) {
  const r = latestRelease(releases, 'ext-v', '.zip');
  if (!r) return null;
  const { url, ...rest } = r;
  return { ...rest, zipUrl: url };
}

/** Lets the web app offer the Android APK and the Chrome extension, without the browser calling GitHub itself. */
export function appRoutes({ fetchImpl = globalThis.fetch } = {}) {
  const router = Router();
  let cache = { at: 0, value: null };

  async function releases() {
    if (Date.now() - cache.at < CACHE_MS) return cache.value;
    const res = await fetchImpl(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'taskman-server' } });
    if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`);
    cache = { at: Date.now(), value: await res.json() };
    return cache.value;
  }
  const latest = async () => latestAndroidRelease(await releases());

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

  router.get('/extension', async (_req, res) => {
    try {
      const release = latestExtensionRelease(await releases());
      if (!release) return res.status(404).json({ error: 'Aucune version de l\'extension Chrome publiée pour le moment.' });
      res.json(release);
    } catch (err) {
      res.status(502).json({ error: `Impossible de joindre GitHub : ${err.message}` });
    }
  });

  router.get('/extension.zip', async (_req, res) => {
    try {
      const release = latestExtensionRelease(await releases());
      if (!release) return res.status(404).json({ error: 'Aucune version de l\'extension Chrome publiée pour le moment.' });
      res.redirect(302, release.zipUrl);
    } catch (err) {
      res.status(502).json({ error: `Impossible de joindre GitHub : ${err.message}` });
    }
  });

  return router;
}
