import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ScoutLink, ScoutedPage } from '../src/types.ts';
import {
  clampScoutPages,
  extractSameDomainLinks,
  isPrivateIpAddress,
  isSameDomainUrl,
  parseAndValidatePublicUrl,
} from '../src/utils/webScout.ts';

const execFileAsync = promisify(execFile);

const MAX_CONCURRENT_CRAWLS = 2;
let activeCrawls = 0;

/**
 * Resolves DNS records for a hostname and rejects any private, loopback,
 * link-local, CGNAT, or reserved IP address to prevent SSRF / DNS rebinding.
 */
export async function assertPublicHostname(hostname: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost) || cleanHost.includes(':')) {
    return isPrivateIpAddress(cleanHost)
      ? { ok: false, error: 'Private or loopback IP addresses cannot be accessed.' }
      : { ok: true };
  }

  try {
    const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: `Could not resolve hostname "${cleanHost}".` };
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        return { ok: false, error: 'This hostname resolves to a restricted internal network address.' };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, error: `Could not resolve hostname "${cleanHost}".` };
  }
}

/**
 * Extracts a JSON value from playwright-cli `eval` stdout output.
 */
function parsePlaywrightEvalOutput(stdout: string): unknown {
  const markerIdx = stdout.indexOf('### Result');
  let body = markerIdx >= 0 ? stdout.slice(markerIdx + '### Result'.length) : stdout;
  const nextSectionIdx = body.search(/\n###\s/);
  if (nextSectionIdx >= 0) {
    body = body.slice(0, nextSectionIdx);
  }
  const trimmed = body.trim();
  if (!trimmed) return null;

  // playwright-cli sometimes wraps JSON strings in quotes or outputs raw JSON
  try {
    const first = JSON.parse(trimmed);
    if (typeof first === 'string') {
      try {
        return JSON.parse(first);
      } catch {
        return first;
      }
    }
    return first;
  } catch {
    const startBrace = trimmed.indexOf('{');
    const endBrace = trimmed.lastIndexOf('}');
    if (startBrace >= 0 && endBrace > startBrace) {
      return JSON.parse(trimmed.slice(startBrace, endBrace + 1));
    }
    return null;
  }
}

async function runCli(args: string[], cwd: string, timeoutMs = 24_000): Promise<string> {
  const { stdout } = await execFileAsync('playwright-cli', args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      NO_COLOR: '1',
    },
  });
  return stdout;
}

interface RawPageExtract {
  url?: string;
  title?: string;
  description?: string;
  textSnippet?: string;
  links?: Array<{ href: string; text?: string }>;
}

const EXTRACT_PAGE_EXPR = `() => {
  const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content')
    || document.querySelector('meta[property="og:description"]')?.getAttribute('content')
    || '';
  const bodyText = (document.body?.innerText || '')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 3500);
  const rawLinks = Array.from(document.querySelectorAll('a[href]'))
    .slice(0, 140)
    .map((a) => ({
      href: a.getAttribute('href') || '',
      text: (a.innerText || a.getAttribute('aria-label') || a.getAttribute('title') || '').trim().slice(0, 80),
    }))
    .filter((l) => l.href.length > 0);
  return JSON.stringify({
    url: location.href,
    title: (document.title || '').trim().slice(0, 180),
    description: metaDesc.trim().slice(0, 400),
    textSnippet: bodyText,
    links: rawLinks,
  });
}`;

/**
 * Visits a public URL with headless Chromium, takes PNG screenshots, and crawls
 * additional links strictly within the same domain up to maxPages (no fixed limit).
 */
export async function scoutWebsiteDomain(options: {
  url: string;
  maxPages?: number;
  fullPage?: boolean;
  signal?: AbortSignal;
}): Promise<{
  startUrl: string;
  domain: string;
  pages: ScoutedPage[];
  discoveredLinks: ScoutLink[];
  warnings: string[];
}> {
  const parsedCheck = parseAndValidatePublicUrl(options.url);
  if (!parsedCheck.ok) {
    throw Object.assign(new Error(parsedCheck.error), { status: 400 });
  }

  const dnsCheck = await assertPublicHostname(parsedCheck.url.hostname);
  if (!dnsCheck.ok) {
    throw Object.assign(new Error(dnsCheck.error), { status: 400 });
  }

  if (activeCrawls >= MAX_CONCURRENT_CRAWLS) {
    throw Object.assign(
      new Error('Another website crawl is already running. Wait a few seconds and try again.'),
      { status: 429 }
    );
  }

  const maxPages = clampScoutPages(options.maxPages ?? 1);
  const fullPage = options.fullPage === true;
  const sessionId = `scout_${crypto.randomBytes(5).toString('hex')}`;
  const sessionFlag = `-s=${sessionId}`;
  const tempWorkDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vanna-scout-'));
  const resolvedBase = path.resolve(tempWorkDir);

  activeCrawls += 1;
  const pages: ScoutedPage[] = [];
  const warnings: string[] = [];
  const visited = new Set<string>();
  const queue: string[] = [parsedCheck.normalized];
  const allDiscoveredMap = new Map<string, ScoutLink>();
  let browserOpened = false;

  try {
    while (queue.length > 0 && pages.length < maxPages) {
      if (options.signal?.aborted) {
        warnings.push(`Crawl stopped by user after ${pages.length} page(s).`);
        break;
      }
      const targetUrl = queue.shift()!;
      const normKey = targetUrl.replace(/\/$/, '');
      if (visited.has(normKey)) continue;
      visited.add(normKey);

      const urlCheck = parseAndValidatePublicUrl(targetUrl);
      if (!urlCheck.ok) {
        warnings.push(`Skipped invalid URL: ${targetUrl}`);
        continue;
      }
      if (!isSameDomainUrl(urlCheck.normalized, parsedCheck.normalized)) {
        warnings.push(`Skipped off-domain URL: ${targetUrl}`);
        continue;
      }

      const hopDns = await assertPublicHostname(urlCheck.url.hostname);
      if (!hopDns.ok) {
        warnings.push(`Blocked ${targetUrl}: ${hopDns.error}`);
        continue;
      }

      const pageStart = Date.now();
      try {
        if (!browserOpened) {
          await runCli(
            [sessionFlag, 'open', '--browser=chromium', urlCheck.normalized],
            tempWorkDir,
            26_000
          );
          browserOpened = true;
          await runCli([sessionFlag, 'resize', '1280', '720'], tempWorkDir, 10_000).catch(() => '');
        } else {
          await runCli([sessionFlag, 'goto', urlCheck.normalized], tempWorkDir, 24_000);
        }

        // Allow client-side content/fonts a brief moment to settle
        await new Promise((r) => setTimeout(r, 900));

        const evalOut = await runCli(
          [sessionFlag, 'eval', EXTRACT_PAGE_EXPR],
          tempWorkDir,
          15_000
        );
        const extracted = (parsePlaywrightEvalOutput(evalOut) ?? {}) as RawPageExtract;
        const actualUrl = typeof extracted.url === 'string' && extracted.url.startsWith('http')
          ? extracted.url
          : urlCheck.normalized;

        // Re-check final URL after any redirects to ensure we stayed on the public target domain
        const finalCheck = parseAndValidatePublicUrl(actualUrl);
        if (!finalCheck.ok) {
          warnings.push(`Stopped after redirect to restricted URL from ${targetUrl}`);
          continue;
        }
        if (!isSameDomainUrl(finalCheck.normalized, parsedCheck.normalized)) {
          warnings.push(`Skipped redirect outside ${parsedCheck.domain}: ${finalCheck.normalized}`);
          continue;
        }

        visited.add(finalCheck.normalized.replace(/\/$/, ''));

        const shotName = `shot_${pages.length}.png`;
        const resolvedShotPath = path.resolve(tempWorkDir, shotName);
        if (!resolvedShotPath.startsWith(resolvedBase + path.sep)) {
          throw new Error('Invalid screenshot path.');
        }

        const shotArgs = [sessionFlag, 'screenshot', `--filename=${shotName}`, '--type=png'];
        if (fullPage) {
          shotArgs.push('--full-page');
        }
        await runCli(shotArgs, tempWorkDir, 22_000);

        const pngBuf = await fs.readFile(resolvedShotPath);
        const screenshotBase64 = pngBuf.toString('base64');
        const screenshotDataUrl = `data:image/png;base64,${screenshotBase64}`;

        const sameDomainLinks = extractSameDomainLinks(
          Array.isArray(extracted.links) ? extracted.links : [],
          finalCheck.normalized,
          120
        );

        for (const link of sameDomainLinks) {
          const linkKey = link.url.replace(/\/$/, '');
          if (!visited.has(linkKey) && !allDiscoveredMap.has(linkKey)) {
            allDiscoveredMap.set(linkKey, link);
            if (queue.length < Math.max(maxPages * 3, 40)) {
              queue.push(link.url);
            }
          }
        }

        pages.push({
          url: finalCheck.normalized,
          title: (extracted.title || finalCheck.url.hostname).trim(),
          description: (extracted.description || '').trim(),
          textSnippet: (extracted.textSnippet || '').trim(),
          screenshotBase64,
          screenshotDataUrl,
          mimeType: 'image/png',
          links: sameDomainLinks,
          latencyMs: Date.now() - pageStart,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Could not capture ${targetUrl}: ${msg.slice(0, 140)}`);
      }
    }
  } finally {
    if (browserOpened) {
      await runCli([sessionFlag, 'close'], tempWorkDir, 8_000).catch(() => '');
    }
    await fs.rm(tempWorkDir, { recursive: true, force: true }).catch(() => '');
    activeCrawls = Math.max(0, activeCrawls - 1);
  }

  if (pages.length === 0) {
    throw Object.assign(
      new Error(warnings[0] || `Unable to capture a screenshot of ${parsedCheck.normalized}.`),
      { status: 502 }
    );
  }

  // Filter out links that we already captured from the discovered pool
  const discoveredLinks = Array.from(allDiscoveredMap.values())
    .filter((l) => !visited.has(l.url.replace(/\/$/, '')))
    .slice(0, 120);

  return {
    startUrl: parsedCheck.normalized,
    domain: parsedCheck.domain,
    pages,
    discoveredLinks,
    warnings,
  };
}
