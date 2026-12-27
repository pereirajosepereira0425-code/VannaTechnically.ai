import type { ScoutLink } from '../types.ts';

// No fixed upper limit — user controls how many same-domain pages to crawl.
export const MAX_SCOUT_PAGES: number | null = null;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'ip6-localhost',
  'ip6-loopback',
]);

const SKIPPED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.avif',
  '.pdf', '.zip', '.tar', '.gz', '.rar', '.7z', '.exe', '.dmg', '.apk',
  '.mp4', '.webm', '.mov', '.avi', '.mp3', '.wav', '.ogg', '.flac',
  '.css', '.js', '.mjs', '.map', '.woff', '.woff2', '.ttf', '.eot', '.json', '.xml', '.rss',
]);

/**
 * Checks whether an IPv4 or IPv6 literal belongs to a private, loopback,
 * link-local, CGNAT, multicast, or otherwise non-public address range.
 */
export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (mapped.includes('.')) {
      return isPrivateIpAddress(mapped);
    }
    return true;
  }

  // IPv4 check
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // IPv6 check
  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
    if (ip.startsWith('ff')) return true; // multicast ff00::/8
    return false;
  }

  return false;
}

/**
 * Normalizes a hostname for same-domain comparison (lowercases & strips leading www.).
 */
export function normalizeDomainHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^www\./, '');
}

/**
 * Parses and validates a user-supplied URL, restricting strictly to public http(s) URLs.
 */
export function parseAndValidatePublicUrl(rawInput: string):
  | { ok: true; url: URL; normalized: string; domain: string }
  | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a website URL to screenshot and explore.' };
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('://')
      ? trimmed
      : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Enter a valid website URL (for example https://example.com).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// websites are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, error: 'URL is missing a hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { ok: false, error: 'Local and internal network addresses cannot be accessed.' };
  }

  if (
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) ||
    hostname.includes(':')
  ) {
    if (isPrivateIpAddress(hostname)) {
      return { ok: false, error: 'Private or loopback IP addresses cannot be accessed.' };
    }
  } else if (!hostname.includes('.')) {
    return { ok: false, error: 'Enter a full public domain name (for example https://example.com).' };
  }

  parsed.hash = '';
  return {
    ok: true,
    url: parsed,
    normalized: parsed.toString(),
    domain: normalizeDomainHost(hostname),
  };
}

/**
 * Checks whether a candidate URL belongs to the same domain as baseUrl.
 */
export function isSameDomainUrl(candidateUrl: string, baseUrl: string): boolean {
  try {
    const cand = new URL(candidateUrl, baseUrl);
    const base = new URL(baseUrl);
    if (cand.protocol !== 'http:' && cand.protocol !== 'https:') return false;
    return normalizeDomainHost(cand.hostname) === normalizeDomainHost(base.hostname);
  } catch {
    return false;
  }
}

function hasSkippedExtension(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  for (const ext of SKIPPED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Filters, normalizes, and deduplicates discovered <a href> links to stay
 * strictly on the same domain and skip binary downloads or anchors.
 */
export function extractSameDomainLinks(
  rawLinks: Array<{ href: string; text?: string }>,
  baseUrl: string,
  maxLinks = 30
): ScoutLink[] {
  const seen = new Set<string>();
  const baseKey = (() => {
    try {
      const b = new URL(baseUrl);
      b.hash = '';
      return `${normalizeDomainHost(b.hostname)}${b.pathname.replace(/\/$/, '')}${b.search}`;
    } catch {
      return baseUrl.replace(/\/$/, '');
    }
  })();

  const result: ScoutLink[] = [];

  for (const item of rawLinks) {
    if (!item || typeof item.href !== 'string') continue;
    const rawHref = item.href.trim();
    if (!rawHref || rawHref.startsWith('#') || /^(mailto:|tel:|javascript:|data:)/i.test(rawHref)) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    if (resolved.username || resolved.password) continue;
    if (!isSameDomainUrl(resolved.toString(), baseUrl)) continue;
    if (hasSkippedExtension(resolved.pathname)) continue;

    resolved.hash = '';
    const finalUrl = resolved.toString();
    const dedupeKey = `${normalizeDomainHost(resolved.hostname)}${resolved.pathname.replace(/\/$/, '')}${resolved.search}`;
    if (dedupeKey === baseKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const cleanLabel = (item.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 72);
    const fallbackLabel =
      resolved.pathname && resolved.pathname !== '/'
        ? `${resolved.pathname}${resolved.search}`.slice(0, 72)
        : resolved.hostname;

    result.push({
      url: finalUrl,
      label: cleanLabel || fallbackLabel,
    });

    if (result.length >= maxLinks) break;
  }

  return result;
}

/**
 * Extracts the first http(s) URL found in a chat message (if any).
 */
export function extractFirstUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>)"'`]+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,;:!?]+$/, '');
  const check = parseAndValidatePublicUrl(cleaned);
  return check.ok ? check.normalized : null;
}

/**
 * Builds a clean slug filename for a screenshot download.
 */
export function buildScreenshotFilename(pageUrl: string, index = 0): string {
  try {
    const u = new URL(pageUrl);
    const pathPart = u.pathname === '/' ? 'home' : u.pathname.replace(/[^a-zA-Z0-9]+/g, '_');
    const slug = `${u.hostname}_${pathPart}`.replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48);
    return `${slug || 'site'}_${index + 1}.png`;
  } catch {
    return `vanna_screenshot_${index + 1}.png`;
  }
}

/**
 * Normalizes maxPages to any positive integer (>= 1) with no artificial upper limit.
 */
export function clampScoutPages(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.floor(num);
}
