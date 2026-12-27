import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ScoutLink,
  ScoutResult,
  ScoutedPage,
  StudioSettings,
  WebSource,
} from '../types';
import {
  buildScreenshotFilename,
  clampScoutPages,
  isSameDomainUrl,
  parseAndValidatePublicUrl,
} from '../utils/webScout';
import { extractResearchKeywords, isSafeHttpUrl } from '../utils/lorebook';

interface WebScoutViewProps {
  settings: StudioSettings;
  pendingUrl: string | null;
  onConsumePendingUrl: () => void;
  onSendScreenshotsToChat: (pages: ScoutedPage[], prompt: string) => void;
  onSaveToLorebook: (entry: {
    name: string;
    keys: string[];
    content: string;
    sources: WebSource[];
  }) => void;
}

const QUICK_SITES = [
  { label: 'example.com', url: 'https://example.com' },
  { label: 'Pokémon Wiki', url: 'https://en.wikipedia.org/wiki/Pok%C3%A9mon' },
  { label: 'Chub.ai Docs / Home', url: 'https://docs.chub.ai' },
];

export function WebScoutView({
  settings,
  pendingUrl,
  onConsumePendingUrl,
  onSendScreenshotsToChat,
  onSaveToLorebook,
}: WebScoutViewProps) {
  const [urlInput, setUrlInput] = useState('https://example.com');
  const [maxPagesInput, setMaxPagesInput] = useState<string>('2');
  const [fullPage, setFullPage] = useState(false);
  const [analyzeWithAi, setAnalyzeWithAi] = useState(true);
  const scoutAbortRef = useRef<AbortController | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [visitingLinkUrl, setVisitingLinkUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeDomain, setActiveDomain] = useState<string | null>(null);
  const [pages, setPages] = useState<ScoutedPage[]>([]);
  const [discoveredLinks, setDiscoveredLinks] = useState<ScoutLink[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [suggestedLore, setSuggestedLore] = useState<ScoutResult['suggestedLoreEntry']>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [lightboxPage, setLightboxPage] = useState<ScoutedPage | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const parsedMaxPages = clampScoutPages(maxPagesInput);

  const handleStopScout = () => {
    scoutAbortRef.current?.abort();
    scoutAbortRef.current = null;
  };

  const runScout = async (targetUrl: string, opts?: { appendToSession?: boolean; overrideMaxPages?: number }) => {
    const append = opts?.appendToSession === true;
    const pagesLimit = opts?.overrideMaxPages ?? clampScoutPages(maxPagesInput);
    if (!append && opts?.overrideMaxPages === undefined) {
      setMaxPagesInput(String(pagesLimit));
    }

    const validated = parseAndValidatePublicUrl(targetUrl);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    if (append && activeDomain && !isSameDomainUrl(validated.normalized, `https://${activeDomain}`)) {
      setError(`Same-domain mode keeps hops inside ${activeDomain}. Enter a new URL above to switch domains.`);
      return;
    }

    setError(null);
    setWarnings([]);
    setSavedNotice(false);
    if (append) {
      setVisitingLinkUrl(validated.normalized);
    } else {
      setIsLoading(true);
    }

    const controller = new AbortController();
    scoutAbortRef.current = controller;

    try {
      const res = await fetch('/api/v1/web/scout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          url: validated.normalized,
          maxPages: pagesLimit,
          fullPage,
          analyzeWithAi,
          filterMode: settings.filterMode,
          model: settings.model,
        }),
      });
      const data = (await res.json()) as ScoutResult & { error?: string };

      if (!res.ok) {
        setError(data.error || `Request failed with HTTP ${res.status}`);
        return;
      }

      if (Array.isArray(data.warnings) && data.warnings.length > 0) {
        setWarnings(data.warnings);
      }

      if (append && activeDomain === data.domain) {
        setPages((prev) => {
          const existingUrls = new Set(prev.map((p) => p.url.replace(/\/$/, '')));
          const fresh = (data.pages ?? []).filter(
            (p) => !existingUrls.has(p.url.replace(/\/$/, ''))
          );
          const merged = [...prev, ...fresh];
          if (fresh.length > 0) {
            setActivePageIndex(merged.length - 1);
          } else {
            const idx = prev.findIndex((p) => p.url.replace(/\/$/, '') === validated.normalized.replace(/\/$/, ''));
            if (idx >= 0) setActivePageIndex(idx);
          }
          return merged;
        });

        setDiscoveredLinks((prev) => {
          const seenVisited = new Set(
            [...pages, ...(data.pages ?? [])].map((p) => p.url.replace(/\/$/, ''))
          );
          const map = new Map<string, ScoutLink>();
          for (const l of [...prev, ...(data.discoveredLinks ?? [])]) {
            const k = l.url.replace(/\/$/, '');
            if (!seenVisited.has(k) && !map.has(k)) {
              map.set(k, l);
            }
          }
          return Array.from(map.values()).slice(0, 120);
        });

        if (data.aiAnalysis) {
          setAiAnalysis(data.aiAnalysis);
        }
        if (data.suggestedLoreEntry) {
          setSuggestedLore(data.suggestedLoreEntry);
        }
        flashNotice(`Captured ${data.pages.length} more page(s) inside ${data.domain}`);
      } else {
        setActiveDomain(data.domain);
        setPages(data.pages ?? []);
        setDiscoveredLinks(data.discoveredLinks ?? []);
        setActivePageIndex(0);
        setAiAnalysis(data.aiAnalysis ?? null);
        setSuggestedLore(data.suggestedLoreEntry ?? null);
        flashNotice(`Captured ${data.pages.length} screenshot(s) from ${data.domain}`);
      }
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        flashNotice('Stopped Web Scout crawl.');
      } else {
        setError(err instanceof Error ? err.message : 'Network error capturing website screenshots.');
      }
    } finally {
      if (scoutAbortRef.current === controller) {
        scoutAbortRef.current = null;
      }
      setIsLoading(false);
      setVisitingLinkUrl(null);
    }
  };

  useEffect(() => {
    if (pendingUrl) {
      setUrlInput(pendingUrl);
      onConsumePendingUrl();
      void runScout(pendingUrl, { appendToSession: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingUrl]);

  const activePage = pages[activePageIndex] ?? null;

  const handleDownloadPng = (page: ScoutedPage, idx: number) => {
    const a = document.createElement('a');
    a.href = page.screenshotDataUrl;
    a.download = buildScreenshotFilename(page.url, idx);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleSaveSiteToLorebook = () => {
    if (!activePage) return;
    if (suggestedLore) {
      onSaveToLorebook({
        name: suggestedLore.name,
        keys: suggestedLore.keys,
        content: suggestedLore.content,
        sources: suggestedLore.sources,
      });
    } else {
      const title = (activePage.title || activeDomain || 'Website Capture').slice(0, 64);
      const summary = pages
        .map((p) => `[${p.title}] (${p.url}): ${(p.description || p.textSnippet).slice(0, 320)}`)
        .join('\n\n')
        .slice(0, 1500);
      onSaveToLorebook({
        name: title,
        keys: extractResearchKeywords(`${title} ${activeDomain ?? ''}`),
        content: summary || `Captured screenshot from ${activePage.url}.`,
        sources: pages.map((p) => ({ url: p.url, title: p.title || activeDomain || p.url })),
      });
    }
    setSavedNotice(true);
    flashNotice(`Saved ${activeDomain ?? activePage.title} permanently into Lorebook Memory.`);
  };

  const handleClearSession = () => {
    setPages([]);
    setDiscoveredLinks([]);
    setActiveDomain(null);
    setActivePageIndex(0);
    setAiAnalysis(null);
    setSuggestedLore(null);
    setWarnings([]);
    setError(null);
    setSavedNotice(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display font-bold text-2xl md:text-3xl text-zinc-50 flex items-center gap-2.5">
              <Camera className="w-6 h-6 text-orange-500" />
              Web Scout & Screenshots
            </h1>
            <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">
              Visit any public website, capture real screenshots, follow internal links strictly within the same domain, inspect visuals with AI, and save what you find to your Lorebook or drop screenshots right into Chat.
            </p>
          </div>

          {pages.length > 0 && (
            <button
              type="button"
              onClick={handleClearSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-300 hover:text-red-300 hover:border-red-500/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Capture
            </button>
          )}
        </div>

        {/* URL Control Bar */}
        <section className="rounded-2xl border border-orange-500/35 bg-[#111113] p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 focus-within:border-orange-500">
              <Globe className="w-4 h-4 text-orange-400 shrink-0" />
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void runScout(urlInput, { appendToSession: false });
                  }
                }}
                placeholder="https://example.com"
                aria-label="Website URL to screenshot and crawl"
                className="w-full bg-transparent text-sm font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isLoading && (
                <button
                  type="button"
                  onClick={handleStopScout}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-orange-500/50 bg-orange-500/15 hover:bg-orange-500/25 text-orange-200 font-semibold text-xs whitespace-nowrap transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              )}
              <button
                type="button"
                onClick={() => void runScout(urlInput, { appendToSession: false })}
                disabled={isLoading || Boolean(visitingLinkUrl) || !urlInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                {isLoading ? 'Capturing...' : 'Screenshot & Explore'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
              <label className="inline-flex items-center gap-2">
                <span className="text-zinc-400">Same-domain pages:</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={maxPagesInput}
                  onChange={(e) => setMaxPagesInput(e.target.value)}
                  onBlur={() => setMaxPagesInput(String(clampScoutPages(maxPagesInput)))}
                  aria-label="Number of same-domain pages to crawl (no limit)"
                  placeholder="Any #"
                  className="w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 tabular-nums focus:outline-none focus:border-orange-500"
                />
                <span className="text-[11px] text-zinc-500 hidden sm:inline">
                  No limit — stops when the domain runs out of new links.
                </span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fullPage}
                  onChange={(e) => setFullPage(e.target.checked)}
                  className="accent-orange-500 w-3.5 h-3.5 rounded"
                />
                <span>Full-page capture</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={analyzeWithAi}
                  onChange={(e) => setAnalyzeWithAi(e.target.checked)}
                  className="accent-orange-500 w-3.5 h-3.5 rounded"
                />
                <span>AI visual read</span>
              </label>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-zinc-500">Quick try:</span>
              {QUICK_SITES.map((s, idx) => (
                <span key={s.url} className="inline-flex items-center gap-2">
                  {idx > 0 && <span className="text-zinc-700" aria-hidden="true">·</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setUrlInput(s.url);
                      void runScout(s.url, { appendToSession: false });
                    }}
                    disabled={isLoading}
                    className="text-[11px] font-mono text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    {s.label}
                  </button>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Notices / Warnings / Errors */}
        {notice && (
          <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 px-3.5 py-2 text-xs text-orange-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 space-y-0.5">
            {warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        )}

        {/* Loading state */}
        {isLoading && (
          <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-10 flex flex-col items-center justify-center text-center gap-3">
            <Loader2 className="w-7 h-7 text-orange-500 animate-spin" />
            <p className="text-sm font-medium text-zinc-200">
              Launching headless Chromium, capturing screenshot(s), and crawling same-domain links...
            </p>
            <p className="text-xs text-zinc-500 font-mono">
              Up to {parsedMaxPages} page{parsedMaxPages > 1 ? 's' : ''} · {fullPage ? 'Full page' : '1280×720 viewport'}
            </p>
            <button
              type="button"
              onClick={handleStopScout}
              className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-500/45 bg-orange-500/12 hover:bg-orange-500/20 text-xs font-medium text-orange-200 transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop Crawl
            </button>
          </div>
        )}

        {/* Empty state */}
        {!isLoading && pages.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#0d0d0f] p-10 text-center space-y-2">
            <Camera className="w-8 h-8 text-orange-500/80 mx-auto" />
            <h2 className="font-display font-semibold text-base text-zinc-100">
              No website captured yet
            </h2>
            <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
              Enter any public URL above to capture real PNG screenshots, explore linked pages on the same domain, inspect them with AI, and save them into your permanent Lorebook.
            </p>
          </div>
        )}

        {/* Captured Gallery & Same-Domain Explorer */}
        {!isLoading && pages.length > 0 && activePage && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Main Screenshot Stage (8 cols) */}
            <div className="lg:col-span-8 space-y-4">
              {/* Filmstrip */}
              {pages.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {pages.map((p, idx) => {
                    const active = idx === activePageIndex;
                    let shortPath = '/';
                    try {
                      const u = new URL(p.url);
                      shortPath = u.pathname === '/' ? '/' : u.pathname;
                    } catch {
                      shortPath = p.title;
                    }
                    return (
                      <button
                        key={p.url}
                        type="button"
                        onClick={() => setActivePageIndex(idx)}
                        className={`shrink-0 w-36 rounded-xl border p-1.5 text-left transition-colors ${
                          active
                            ? 'border-orange-500 bg-orange-500/10'
                            : 'border-zinc-800 bg-[#111113] hover:border-zinc-700'
                        }`}
                      >
                        <div className="aspect-video rounded-md overflow-hidden bg-zinc-950 mb-1.5">
                          <img
                            src={p.screenshotDataUrl}
                            alt={p.title}
                            className="w-full h-full object-cover object-top"
                          />
                        </div>
                        <p className="text-[11px] font-mono text-zinc-200 truncate">
                          {idx + 1}. {shortPath}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Screenshot Card */}
              <div className="rounded-2xl border border-zinc-800 bg-[#111113] overflow-hidden">
                <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display font-semibold text-sm md:text-base text-zinc-100 truncate">
                      {activePage.title}
                    </h2>
                    <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                      <span className="text-orange-400">{activeDomain}</span>
                      <span aria-hidden="true">·</span>
                      {isSafeHttpUrl(activePage.url) ? (
                        <a
                          href={activePage.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-orange-300 truncate max-w-[280px]"
                        >
                          <span className="truncate">{activePage.url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="truncate max-w-[280px]">{activePage.url}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{(activePage.latencyMs / 1000).toFixed(1)}s</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLightboxPage(activePage)}
                      aria-label="Zoom screenshot"
                      className="p-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-orange-300 hover:border-orange-500/50"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPng(activePage, activePageIndex)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-200 hover:border-orange-500/50"
                    >
                      <Download className="w-3.5 h-3.5 text-orange-400" />
                      PNG
                    </button>
                  </div>
                </div>

                {/* Screenshot Image */}
                <div
                  className="bg-zinc-950 max-h-[460px] overflow-y-auto cursor-zoom-in border-b border-zinc-800"
                  onClick={() => setLightboxPage(activePage)}
                >
                  <img
                    src={activePage.screenshotDataUrl}
                    alt={`Screenshot of ${activePage.url}`}
                    className="w-full h-auto block"
                  />
                </div>

                {/* Actions bar */}
                <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-[#0d0d0f]">
                  <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    Page {activePageIndex + 1} of {pages.length} · {activePage.links.length} internal links found
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onSendScreenshotsToChat(
                          pages.slice(0, 20),
                          `Inspect these ${Math.min(pages.length, 20)} screenshot(s) from ${activeDomain} (${pages.slice(0, 20).map((p) => p.url).join(', ')}) and tell me what you see.`
                        )
                      }
                      title={
                        pages.length > 20
                          ? `Chat attaches up to 20 images per message (Web Scout keeps all ${pages.length} screenshots here).`
                          : undefined
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-500/40 bg-orange-500/12 text-xs font-medium text-orange-200 hover:bg-orange-500/20"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      {pages.length > 20
                        ? `Send First 20 of ${pages.length} to Chat`
                        : `Send ${pages.length > 1 ? `All ${pages.length}` : 'Screenshot'} to Chat`}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSiteToLorebook}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-semibold"
                    >
                      {savedNotice ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      )}
                      {savedNotice ? 'Saved to Lorebook' : 'Save to Lorebook'}
                    </button>
                  </div>
                </div>
              </div>

              {/* AI Visual Read Summary */}
              {aiAnalysis && (
                <div className="rounded-2xl border border-orange-500/30 bg-[#111113] p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-orange-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    AI Visual & Content Breakdown
                  </h3>
                  <p className="text-xs md:text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                    {aiAnalysis}
                  </p>
                </div>
              )}

              {/* Extracted Page Text Snippet */}
              {activePage.textSnippet && (
                <details className="rounded-xl border border-zinc-800 bg-[#111113] p-3.5">
                  <summary className="text-xs font-semibold text-zinc-300 cursor-pointer">
                    Extracted Page Text ({activePage.textSnippet.length} chars)
                  </summary>
                  <p className="mt-2.5 text-xs font-mono text-zinc-400 leading-relaxed whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                    {activePage.textSnippet}
                  </p>
                </details>
              )}
            </div>

            {/* Same-Domain Link Explorer (4 cols) */}
            <aside className="lg:col-span-4 rounded-2xl border border-zinc-800 bg-[#111113] p-4 flex flex-col max-h-[680px]">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800 shrink-0">
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-orange-400" />
                  Same-Domain Links
                </h3>
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  {discoveredLinks.length}
                </span>
              </div>

              <p className="text-[11px] text-zinc-400 py-2 shrink-0">
                Locked to <span className="font-mono text-orange-400">{activeDomain}</span>. Click any internal URL below to navigate & capture it.
              </p>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {discoveredLinks.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    No unvisited same-domain links found on this page.
                  </p>
                ) : (
                  discoveredLinks.map((link) => {
                    const visitingThis = visitingLinkUrl === link.url;
                    let displayPath = link.url;
                    try {
                      const u = new URL(link.url);
                      displayPath = `${u.pathname}${u.search}` || '/';
                    } catch {
                      displayPath = link.url;
                    }
                    return (
                      <div
                        key={link.url}
                        className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-2.5 space-y-1.5"
                      >
                        <p className="text-xs font-medium text-zinc-200 line-clamp-1">
                          {link.label}
                        </p>
                        <p className="text-[10px] font-mono text-zinc-500 truncate">
                          {displayPath}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            void runScout(link.url, {
                              appendToSession: true,
                              overrideMaxPages: 1,
                            })
                          }
                          disabled={Boolean(visitingLinkUrl) || isLoading}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-orange-500/35 bg-orange-500/10 hover:bg-orange-500/20 text-[11px] font-medium text-orange-300 disabled:opacity-50 transition-colors"
                        >
                          {visitingThis ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Camera className="w-3 h-3" />
                          )}
                          {visitingThis ? 'Capturing...' : 'Go & Screenshot'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Lightbox Modal */}
      {lightboxPage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs p-4 md:p-8 flex items-center justify-center"
          onClick={() => setLightboxPage(null)}
        >
          <div
            className="relative max-w-6xl max-h-full w-full flex flex-col rounded-2xl border border-zinc-700 bg-[#0d0d0f] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-100 truncate">{lightboxPage.title}</p>
                <p className="text-[11px] font-mono text-orange-400 truncate">{lightboxPage.url}</p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPage(null)}
                aria-label="Close fullscreen screenshot"
                className="p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-zinc-950 p-2">
              <img
                src={lightboxPage.screenshotDataUrl}
                alt={`Fullscreen screenshot of ${lightboxPage.url}`}
                className="w-full h-auto block rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
