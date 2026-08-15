/**
 * Titel, Bild und Designer zu einem Modell-Link ermitteln.
 *
 * MakerWorld und Printables blocken serverseitige Abrufe ihrer HTML-Seiten
 * (403 durch die Bot-Erkennung). Für MakerWorld gibt es aber eine offene
 * JSON-API, die ohne Anmeldung antwortet — die wird bevorzugt genutzt.
 * Für alles andere bleibt es beim OpenGraph-Auslesen, und wenn auch das
 * scheitert, wird wenigstens ein lesbarer Titel aus der URL abgeleitet.
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type LinkMeta = {
  title?: string;
  image?: string;
  designer?: string;
  license?: string;
  source: 'makerworld' | 'opengraph' | 'url';
};

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function metaTag(html: string, property: string): string | undefined {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return decodeEntities(match[1]);
  }
  return undefined;
}

/** Aus `/models/1234-mein-cooles-teil` wird „Mein Cooles Teil“. */
function titleFromUrl(url: string): string {
  try {
    const { pathname, hostname } = new URL(url);
    const slug = pathname.split('/').filter(Boolean).pop() ?? '';
    const words = slug
      .replace(/\.\w{2,5}$/, '')
      .replace(/^\d+[-_]/, '')
      .replace(/[-_+]+/g, ' ')
      .trim();

    if (words.length < 3) return hostname.replace(/^www\./, '');
    return words
      .split(' ')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  } catch {
    return url;
  }
}

function makerworldId(url: string): string | null {
  const match = url.match(/makerworld\.com\/[^?#]*\/?models\/(\d+)/i);
  return match?.[1] ?? null;
}

async function fromMakerworld(id: string): Promise<LinkMeta | null> {
  try {
    const response = await fetch(`https://makerworld.com/api/v1/design-service/design/${id}`, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;

    const data = (await response.json()) as {
      title?: string;
      coverUrl?: string;
      license?: string;
      designCreator?: { name?: string };
    };
    if (!data?.title) return null;

    return {
      title: data.title,
      image: data.coverUrl,
      designer: data.designCreator?.name,
      license: data.license,
      source: 'makerworld',
    };
  } catch {
    return null;
  }
}

async function fromOpenGraph(url: string): Promise<LinkMeta | null> {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;

    const html = (await response.text()).slice(0, 400_000);
    const rawTitle = metaTag(html, 'og:title') ?? html.match(/<title>([^<]*)<\/title>/i)?.[1];
    if (!rawTitle) return null;

    return {
      title: decodeEntities(rawTitle).replace(/\s*[|·–-]\s*(MakerWorld|Printables\.com|Thingiverse)\s*$/i, '').trim(),
      image: metaTag(html, 'og:image'),
      designer: metaTag(html, 'article:author'),
      source: 'opengraph',
    };
  } catch {
    return null;
  }
}

export async function resolveLink(url: string): Promise<LinkMeta> {
  const mwId = makerworldId(url);
  if (mwId) {
    const meta = await fromMakerworld(mwId);
    if (meta) return meta;
  }

  const og = await fromOpenGraph(url);
  if (og) return og;

  return { title: titleFromUrl(url), source: 'url' };
}
