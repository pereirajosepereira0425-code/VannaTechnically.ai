import { useState } from 'react';
import { Check, Copy, Loader2, Play, Terminal } from 'lucide-react';
import type { StudioSettings } from '../types';
import { SAMPLE_CHUB_CARD } from '../utils/chub';

interface ApiDocsViewProps {
  settings: StudioSettings;
}

interface EndpointSpec {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  title: string;
  summary: string;
  sampleBody?: Record<string, unknown>;
}

export function ApiDocsView({ settings }: ApiDocsViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const endpoints: EndpointSpec[] = [
    {
      id: 'health',
      method: 'GET',
      path: '/api/health',
      title: 'Health & Capabilities',
      summary: 'Checks API availability, image limits, and active routes.',
    },
    {
      id: 'chat',
      method: 'POST',
      path: '/api/v1/chat',
      title: 'Multimodal Chat API',
      summary:
        'Send text, up to 20 base64 images, history, censored/uncensored filterMode, exact minChars/maxChars bounds, Google Search grounding (webSearch), autoSaveResearch, and optional Lorebook entries.',
      sampleBody: {
        message: 'Give me a gritty two-sentence intro for a noir space station.',
        filterMode: settings.filterMode,
        minChars: settings.minChars,
        maxChars: settings.maxChars,
        outputMode: 'auto',
        webSearch: settings.webSearch,
        autoSaveResearch: settings.autoSaveResearch,
        model: settings.model,
        images: [],
      },
    },
    {
      id: 'chat-stream',
      method: 'POST',
      path: '/api/v1/chat/stream',
      title: 'Live Streaming Chat (SSE)',
      summary:
        'Same payload as /api/v1/chat, returning text/event-stream events: meta, delta (live tokens), done (files, length eval, citations), and error.',
      sampleBody: {
        message: 'Write a punchy neon-noir opening monologue in two short paragraphs.',
        filterMode: settings.filterMode,
        minChars: settings.minChars,
        maxChars: settings.maxChars,
        outputMode: 'auto',
        webSearch: false,
        model: settings.model,
        images: [],
      },
    },
    {
      id: 'lorebook-research',
      method: 'POST',
      path: '/api/v1/lorebook/research',
      title: 'Research & Build Lorebook Entry',
      summary:
        'Runs Google Search grounding to research any topic, character, creator, or meme and returns a permanent keyword-triggered Lorebook entry with source citations.',
      sampleBody: {
        topic: 'Burgerkiss artist',
        filterMode: settings.filterMode,
        model: settings.model,
      },
    },
    {
      id: 'web-scout',
      method: 'POST',
      path: '/api/v1/web/scout',
      title: 'Screenshot & Crawl Same Domain',
      summary:
        'Captures real PNG screenshots of a public website using headless Chromium, follows internal links strictly within the same domain (pass any positive integer maxPages — no fixed limit), and optionally analyzes screenshots with AI.',
      sampleBody: {
        url: 'https://example.com',
        maxPages: 2,
        fullPage: false,
        analyzeWithAi: true,
        filterMode: settings.filterMode,
        model: settings.model,
      },
    },
    {
      id: 'generate-file',
      method: 'POST',
      path: '/api/v1/generate-file',
      title: 'Generate .TXT / .JSON File',
      summary: 'Dedicated file builder returning clean downloadable txt, json, or Chub V2 output.',
      sampleBody: {
        prompt: 'Create a JSON config for a sci-fi RPG weapons shop with 3 items.',
        format: 'json',
        filterMode: settings.filterMode,
        minChars: 120,
        maxChars: 1600,
        model: settings.model,
      },
    },
    {
      id: 'chub-analyze',
      method: 'POST',
      path: '/api/v1/chub/analyze',
      title: 'Analyze Chub.ai Card JSON',
      summary: 'Runs deterministic V1/V2 schema checks plus AI editorial critique and upgraded snippets.',
      sampleBody: {
        filterMode: settings.filterMode,
        model: settings.model,
        card: SAMPLE_CHUB_CARD,
      },
    },
    {
      id: 'chub-generate',
      method: 'POST',
      path: '/api/v1/chub/generate',
      title: 'Generate Chub.ai V2 Card',
      summary:
        'Generates a complete import-ready chara_card_v2 JSON card guaranteeing first_mes, scenario, personality, mes_example, alternate_greetings, system_prompt, post_history_instructions, tags, and lorebook, with automatic model fallback on 429/503.',
      sampleBody: {
        concept: 'A sharp-witted mech courier who drinks burnt espresso and owes favors across three moons.',
        includeLorebook: true,
        filterMode: settings.filterMode,
        model: settings.model,
      },
    },
    {
      id: 'chub-first-mes',
      method: 'POST',
      path: '/api/v1/chub/first-mes',
      title: 'Generate Rich First Message',
      summary:
        'Writes or rewrites a vivid 2–4 paragraph opening message (first_mes) with action beats, spoken dialogue, and a hook for {{user}}.',
      sampleBody: {
        filterMode: settings.filterMode,
        model: settings.model,
        card: SAMPLE_CHUB_CARD,
      },
    },
    {
      id: 'chub-generate-stream',
      method: 'POST',
      path: '/api/v1/chub/generate/stream',
      title: 'Live Streaming Chub V2 Generator (SSE)',
      summary:
        'Streams raw chara_card_v2 JSON token-by-token as the AI builds the character, recalls matching Lorebook entries automatically (pass optional lorebook array), then validates and guarantees every required field (including first_mes) on the done event.',
      sampleBody: {
        concept: 'A cynical orbital salvage diver who trades haunted flight recorders for noodles.',
        includeLorebook: true,
        filterMode: settings.filterMode,
        model: settings.model,
      },
    },
    {
      id: 'chub-first-mes-stream',
      method: 'POST',
      path: '/api/v1/chub/first-mes/stream',
      title: 'Live Streaming First Message (SSE)',
      summary:
        'Streams the opening message (first_mes) prose live via SSE events: meta, delta, done, and error.',
      sampleBody: {
        filterMode: settings.filterMode,
        model: settings.model,
        card: SAMPLE_CHUB_CARD,
      },
    },
    {
      id: 'chub-revise-stream',
      method: 'POST',
      path: '/api/v1/chub/revise/stream',
      title: 'Reply & Revise Chub V2 Card (SSE)',
      summary:
        'Takes the current Chub.ai V2 card plus user reply feedback (e.g. "add a rival character" or "more paragraphs in first_mes!"), recalls matching Lorebook entries automatically (pass optional lorebook array), streams the updated JSON live, and returns a plain-English diff summary.',
      sampleBody: {
        feedback: 'Add a rival courier character named Kaito and expand first_mes with 2 more paragraphs.',
        includeLorebook: true,
        filterMode: settings.filterMode,
        model: settings.model,
        card: SAMPLE_CHUB_CARD,
      },
    },
  ];

  const [selectedId, setSelectedId] = useState<string>('health');
  const [testing, setTesting] = useState(false);
  const [responseOut, setResponseOut] = useState<string>('');
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const selected = endpoints.find((e) => e.id === selectedId) ?? endpoints[0];

  const curlSnippet =
    selected.method === 'GET'
      ? `curl ${origin}${selected.path}`
      : `curl -X POST ${origin}${selected.path} \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(selected.sampleBody ?? {}, null, 2)}'`;

  const handleRunTest = async () => {
    setTesting(true);
    setResponseOut('');
    setResponseStatus(null);
    try {
      const res = await fetch(selected.path, {
        method: selected.method,
        ...(selected.method === 'POST'
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(selected.sampleBody ?? {}),
            }
          : {}),
      });
      setResponseStatus(res.status);
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/event-stream')) {
        const text = await res.text();
        setResponseOut(text);
      } else {
        const data = await res.json();
        setResponseOut(JSON.stringify(data, null, 2));
      }
    } catch (err) {
      setResponseStatus(0);
      setResponseOut(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setTesting(false);
    }
  };

  const handleCopyCurl = async () => {
    await navigator.clipboard.writeText(curlSnippet);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display font-bold text-2xl md:text-3xl text-zinc-50 flex items-center gap-2.5">
            <Terminal className="w-6 h-6 text-orange-500" />
            VannaTechnically.ai REST API
          </h1>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">
            Call VannaTechnically.ai directly from scripts, bots, or frontends. Every endpoint supports your server-configured engine, toggleable content filter mode, min/max character bounds, and up to 20 base64 images per request.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Endpoint List */}
          <div className="lg:col-span-4 space-y-2">
            {endpoints.map((ep) => {
              const active = ep.id === selected.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(ep.id);
                    setResponseOut('');
                    setResponseStatus(null);
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/12'
                      : 'border-zinc-800 bg-[#111113] hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        ep.method === 'GET' ? 'text-zinc-300' : 'text-orange-400'
                      }`}
                    >
                      {ep.method}
                    </span>
                    <span className="font-mono text-xs text-zinc-100 truncate">
                      {ep.path}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{ep.title}</p>
                </button>
              );
            })}
          </div>

          {/* Interactive Detail & Live Tester */}
          <div className="lg:col-span-8 rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-mono text-sm">
                  <span className="text-orange-400 font-semibold">{selected.method}</span>
                  <span className="text-zinc-100">{selected.path}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed max-w-xl">
                  {selected.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunTest}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold text-xs whitespace-nowrap"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Test Endpoint
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">cURL Example</h2>
                <button
                  type="button"
                  onClick={handleCopyCurl}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  {copiedCurl ? <Check className="w-3.5 h-3.5 text-orange-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCurl ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="rounded-xl border border-zinc-800 bg-[#09090b] p-3.5 font-mono text-xs text-zinc-200 overflow-x-auto max-h-64">
                <code>{curlSnippet}</code>
              </pre>
            </div>

            {responseOut && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-zinc-300 font-sans font-semibold">Live Response</span>
                  <span
                    className={
                      responseStatus && responseStatus >= 200 && responseStatus < 300
                        ? 'text-orange-400 tabular-nums'
                        : 'text-red-400 tabular-nums'
                    }
                  >
                    HTTP {responseStatus || 'ERR'}
                  </span>
                </div>
                <pre className="rounded-xl border border-zinc-800 bg-[#09090b] p-3.5 font-mono text-xs text-zinc-200 overflow-x-auto max-h-80">
                  <code>{responseOut}</code>
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
