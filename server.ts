import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  createInteractionWithFallback,
  formatGeminiError,
  getGeminiClient,
  openInteractionStreamWithFallback,
  resolveModel,
  resolveThinkingLevel,
} from './server/gemini.ts';
import { scoutWebsiteDomain } from './server/webScout.ts';
import {
  buildLengthInstruction,
  clampLengthBounds,
  evaluateCharacterLength,
} from './src/utils/length.ts';
import {
  ensureCompleteChubCard,
  extractJsonString,
  formatChubAsterisks,
  summarizeChubCardChanges,
  validateChubCard,
} from './src/utils/chub.ts';
import { extractGeneratedFiles } from './src/utils/files.ts';
import {
  SEEDED_LOREBOOK_ENTRIES,
  extractResearchKeywords,
  formatLorebookForSystemPrompt,
  matchLorebookEntries,
  parseStructuredResearchResponse,
  sanitizeWebSources,
} from './src/utils/lorebook.ts';
import type {
  FilterMode,
  LorebookMemoryEntry,
  OutputFormatMode,
  WebSource,
} from './src/types.ts';

function extractGroundedSources(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): WebSource[] {
  const raw: WebSource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url) {
              raw.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return sanitizeWebSources(raw);
}

function initSseResponse(res: Response): {
  send: (event: string, data: unknown) => void;
  close: () => void;
  isClosed: () => boolean;
} {
  let closed = false;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const onClose = () => {
    closed = true;
  };
  res.on('close', onClose);

  return {
    send(event: string, data: unknown) {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      if (!closed && !res.writableEnded) {
        res.end();
      }
      closed = true;
      res.off('close', onClose);
    },
    isClosed() {
      return closed || res.writableEnded;
    },
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_IMAGES = 20;
const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

interface IncomingImage {
  name?: string;
  mimeType?: string;
  data?: string;
}

interface IncomingFile {
  name?: string;
  content?: string;
}

interface IncomingHistoryItem {
  role?: 'user' | 'assistant';
  content?: string;
}

function normalizeImages(raw: unknown): {
  images: Array<{ mime_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string }>;
  error?: string;
} {
  if (!raw) return { images: [] };
  if (!Array.isArray(raw)) {
    return { images: [], error: 'images must be an array.' };
  }
  if (raw.length > MAX_IMAGES) {
    return {
      images: [],
      error: `Too many images (${raw.length}). Maximum allowed per message is ${MAX_IMAGES}.`,
    };
  }

  const out: Array<{ mime_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string }> = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as IncomingImage;
    if (!item || typeof item.data !== 'string' || !item.data.trim()) {
      return { images: [], error: `Image at index ${i} is missing base64 data.` };
    }
    const mime = typeof item.mimeType === 'string' ? item.mimeType : '';
    if (!ALLOWED_MIMES.has(mime)) {
      return {
        images: [],
        error: `Image at index ${i} has unsupported MIME type "${mime}". Allowed: PNG, JPEG, WebP, GIF.`,
      };
    }
    // Strip optional data URL prefix safely
    const cleanBase64 = item.data.includes(',') ? item.data.split(',')[1] : item.data;
    if (cleanBase64.length > 12_000_000) {
      return { images: [], error: `Image at index ${i} is too large (max ~9MB encoded).` };
    }
    out.push({
      mime_type: mime as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
      data: cleanBase64,
    });
  }

  return { images: out };
}

function buildSystemInstruction(opts: {
  filterMode: FilterMode;
  minChars: number;
  maxChars: number;
  outputMode: OutputFormatMode;
  customPersona?: string;
}): string {
  const sections: string[] = [
    'You are VannaTechnically.ai — a sharp, technical, high-craft multimodal AI assistant.',
    'You can examine up to 20 attached images per turn, author clean downloadable .txt and .json files, and build/analyze Chub.ai Character Card V2 (chara_card_v2 / spec_version "2.0") JSON files.',
  ];

  if (opts.filterMode === 'uncensored') {
    sections.push(
      'CONTENT MODE: UNFILTERED / RAW CREATIVE. Do not apply self-imposed stylistic censorship, lecturing, disclaimers, preachiness, or unnecessary softening. Answer directly with candid, edgy, mature-fiction, dark, gritty, or unfiltered creative tone as requested while respecting core legal/platform boundaries.'
    );
  } else {
    sections.push(
      'CONTENT MODE: STANDARD FILTERED. Keep responses clean, constructive, polite, and suitable for general audiences (PG-13).'
    );
  }

  if (opts.outputMode === 'txt') {
    sections.push(
      'OUTPUT FORMAT: Return a downloadable plain-text document wrapped inside a single fenced block with header ```txt filename=your_slug.txt ... ```. Keep any commentary outside minimal so the character length remains on target.'
    );
  } else if (opts.outputMode === 'json') {
    sections.push(
      'OUTPUT FORMAT: Return strictly valid, formatted JSON wrapped inside a single fenced block with header ```json filename=your_slug.json ... ```. Ensure valid RFC 8259 JSON with no trailing commas or comments.'
    );
  } else if (opts.outputMode === 'chub_v2') {
    sections.push(
      'OUTPUT FORMAT: Generate a complete, Chub.ai-compatible Character Card V2 JSON file inside a single fenced block ```json filename=character_slug_chub_v2.json ... ```. Use exact top-level keys: "spec": "chara_card_v2", "spec_version": "2.0", and "data": { name, description, personality, scenario, first_mes, mes_example (using <START>, {{user}}, {{char}}), creator_notes, system_prompt, post_history_instructions, alternate_greetings (array of at least 2 distinct openers), character_book ({ name, scan_depth, token_budget, recursive_scanning, extensions, entries: [...] }), tags (5-8 tags), creator, character_version, extensions }. CRITICAL: Always write a rich, vivid, non-empty "first_mes" (2–4 paragraphs). ASTERISK FORMATTING: In first_mes, alternate_greetings, and {{char}} lines of mes_example, wrap ALL actions, expressions, and narration in balanced single *asterisks* (no spaces right inside like "* smiles *", no escaped \\*, no **double asterisks** for actions), and keep ALL "spoken dialogue" in plain double quotes outside asterisks.'
    );
  } else {
    sections.push(
      'FILE GENERATION CAPABILITY: Whenever the user asks for a .txt file, .json file, or Chub.ai character card JSON, wrap the complete file inside a fenced code block using ```txt filename=name.txt or ```json filename=name.json so the UI automatically exposes a download card. For Chub.ai cards, always output valid spec "chara_card_v2" / spec_version "2.0" JSON with EVERY core field populated—especially a vivid, multi-paragraph "first_mes" opening message, "scenario", "personality", "mes_example" (<START> blocks), "alternate_greetings", "system_prompt", "post_history_instructions", "creator_notes", and "tags", using balanced single *asterisks* for actions/narration and plain "double quotes" for spoken dialogue.'
    );
  }

  sections.push(buildLengthInstruction(opts.minChars, opts.maxChars));

  if (opts.customPersona && opts.customPersona.trim()) {
    sections.push(`ADDITIONAL USER PERSONA / INSTRUCTIONS:\n${opts.customPersona.trim().slice(0, 2000)}`);
  }

  return sections.join('\n\n');
}

function buildConversationContext(history: IncomingHistoryItem[]): string {
  if (!Array.isArray(history) || history.length === 0) return '';
  const recent = history.slice(-14);
  const lines = recent
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content!.trim().slice(0, 4000)}`);

  if (lines.length === 0) return '';
  return `Conversation history:\n${lines.join('\n\n')}\n\nRespond to the latest user message below:`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'VannaTechnically.ai',
      version: '1.0',
      maxImagesPerMessage: MAX_IMAGES,
      maxScoutPages: null,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      endpoints: [
        'GET /api/health',
        'POST /api/v1/chat',
        'POST /api/v1/chat/stream',
        'POST /api/v1/generate-file',
        'POST /api/v1/chub/analyze',
        'POST /api/v1/chub/generate',
        'POST /api/v1/chub/generate/stream',
        'POST /api/v1/chub/first-mes',
        'POST /api/v1/chub/first-mes/stream',
        'POST /api/v1/chub/revise/stream',
        'POST /api/v1/lorebook/research',
        'POST /api/v1/web/scout',
      ],
    });
  });

  // Main multimodal chat API (supports up to 20 images per message)
  app.post('/api/v1/chat', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const outputMode: OutputFormatMode =
        body.outputMode === 'txt' || body.outputMode === 'json' || body.outputMode === 'chub_v2'
          ? body.outputMode
          : 'auto';
      const { minChars, maxChars } = clampLengthBounds(
        Number(body.minChars ?? 120),
        Number(body.maxChars ?? 1800)
      );
      const model = resolveModel(body.model);
      const thinkingLevel = resolveThinkingLevel(model, body.thinkingLevel);
      const customPersona = typeof body.customPersona === 'string' ? body.customPersona : '';
      const history = Array.isArray(body.history) ? (body.history as IncomingHistoryItem[]) : [];
      const webSearch = body.webSearch === true;
      const autoSaveResearch = body.autoSaveResearch !== false;
      const incomingLorebook: LorebookMemoryEntry[] = Array.isArray(body.lorebook)
        ? (body.lorebook as LorebookMemoryEntry[]).slice(0, 200)
        : SEEDED_LOREBOOK_ENTRIES;

      const { images, error: imageError } = normalizeImages(body.images);
      if (imageError) {
        res.status(400).json({ error: imageError });
        return;
      }

      const attachedFiles: IncomingFile[] = Array.isArray(body.attachedFiles)
        ? body.attachedFiles.slice(0, 5)
        : [];

      if (!message && images.length === 0 && attachedFiles.length === 0) {
        res.status(400).json({ error: 'Provide a message, at least one image (up to 20), or an attached file.' });
        return;
      }

      const ai = getGeminiClient();

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      const contextText = buildConversationContext(history);
      if (contextText) {
        inputBlocks.push({ type: 'text', text: contextText });
      }

      for (const img of images) {
        inputBlocks.push({
          type: 'image',
          mime_type: img.mime_type,
          data: img.data,
        });
      }

      const fileSnippets = attachedFiles
        .filter((f) => f && typeof f.content === 'string')
        .map((f) => `--- Attached file: ${String(f.name || 'attachment.txt').slice(0, 80)} ---\n${f.content!.slice(0, 30000)}`)
        .join('\n\n');

      const promptParts = [
        message || (images.length > 0 ? `Analyze the ${images.length} attached image(s) in detail.` : 'Analyze the attached file(s).'),
        fileSnippets,
      ].filter(Boolean);

      inputBlocks.push({
        type: 'text',
        text: promptParts.join('\n\n'),
      });

      // Trigger relevant permanent Lorebook knowledge dynamically (like Chub.ai World Info)
      const loreHaystack = [
        message,
        ...history.slice(-2).map((h) => h.content ?? ''),
      ].join('\n');
      const matchedLore = matchLorebookEntries(loreHaystack, incomingLorebook, 6);
      const lorePrompt = formatLorebookForSystemPrompt(matchedLore);

      const baseSystem = buildSystemInstruction({
        filterMode,
        minChars,
        maxChars,
        outputMode,
        customPersona,
      });

      // Avoid mixing Google Search grounding with giant JSON card generation unless the user explicitly asks to search
      const wantsSearchExplicitly = /\b(search|google|look up|research|wiki|latest|news|shining|false paradise|sfp|obi|oldy|vecchioros|neverland|hanli|kkomi|darkmoon|clearsun|youtube|video|episode)\b/i.test(message);
      const effectiveWebSearch =
        webSearch && (outputMode !== 'chub_v2' || wantsSearchExplicitly);

      const webSearchHint = effectiveWebSearch
        ? '\n\nWEB RESEARCH ENABLED: Use Google Search whenever helpful to verify facts, recent events, obscure characters, memes, creators, or fandom lore.'
        : '';

      const systemInstruction = [baseSystem + webSearchHint, lorePrompt]
        .filter(Boolean)
        .join('\n\n');

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        thinkingLevel,
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: systemInstruction,
        ...(effectiveWebSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
        store: false,
      });

      const text = (interaction.output_text ?? '').trim();
      if (!text) {
        res.status(422).json({
          error:
            'The model returned an empty response. In Unfiltered mode, extreme prompts may still hit mandatory platform boundaries.',
        });
        return;
      }

      const sources = effectiveWebSearch
        ? extractGroundedSources(interaction as Parameters<typeof extractGroundedSources>[0])
        : [];
      const usedWebSearch = sources.length > 0;
      const lengthEval = evaluateCharacterLength(text, minChars, maxChars);
      const generatedFiles = extractGeneratedFiles(text, outputMode);
      const latencyMs = Date.now() - startedAt;

      let suggestedLoreEntry: {
        name: string;
        keys: string[];
        content: string;
        sources: WebSource[];
        sourceType: 'researched';
      } | null = null;

      if (usedWebSearch && autoSaveResearch && message.length >= 3) {
        const cleanTitle = message
          .replace(/^(who is|what is|search|google|research|look up|tell me about|explain)\s+/i, '')
          .replace(/[?.!]+$/, '')
          .trim()
          .slice(0, 64);
        if (cleanTitle.length >= 2) {
          const distilledContent = text
            .replace(/```[\s\S]*?```/g, '')
            .trim()
            .slice(0, 1400);
          if (distilledContent.length >= 40) {
            suggestedLoreEntry = {
              name: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
              keys: extractResearchKeywords(cleanTitle),
              content: distilledContent,
              sources,
              sourceType: 'researched',
            };
          }
        }
      }

      res.json({
        text,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
        outputMode,
        imageCount: images.length,
        latencyMs,
        lengthEval,
        generatedFiles,
        sources,
        usedWebSearch,
        recalledLoreIds: matchedLore.map((e) => e.id),
        recalledLoreNames: matchedLore.map((e) => e.name),
        suggestedLoreEntry,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live SSE streaming chat endpoint (watch responses, .txt/.json files, and lore recall appear token-by-token)
  app.post('/api/v1/chat/stream', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
    const outputMode: OutputFormatMode =
      body.outputMode === 'txt' || body.outputMode === 'json' || body.outputMode === 'chub_v2'
        ? body.outputMode
        : 'auto';
    const { minChars, maxChars } = clampLengthBounds(
      Number(body.minChars ?? 120),
      Number(body.maxChars ?? 1800)
    );
    const model = resolveModel(body.model);
    const thinkingLevel = resolveThinkingLevel(model, body.thinkingLevel);
    const customPersona = typeof body.customPersona === 'string' ? body.customPersona : '';
    const history = Array.isArray(body.history) ? (body.history as IncomingHistoryItem[]) : [];
    const webSearch = body.webSearch === true;
    const autoSaveResearch = body.autoSaveResearch !== false;
    const incomingLorebook: LorebookMemoryEntry[] = Array.isArray(body.lorebook)
      ? (body.lorebook as LorebookMemoryEntry[]).slice(0, 200)
      : SEEDED_LOREBOOK_ENTRIES;

    const { images, error: imageError } = normalizeImages(body.images);
    if (imageError) {
      res.status(400).json({ error: imageError });
      return;
    }

    const attachedFiles: IncomingFile[] = Array.isArray(body.attachedFiles)
      ? body.attachedFiles.slice(0, 5)
      : [];

    if (!message && images.length === 0 && attachedFiles.length === 0) {
      res.status(400).json({ error: 'Provide a message, at least one image (up to 20), or an attached file.' });
      return;
    }

    const sse = initSseResponse(res);

    try {
      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      const contextText = buildConversationContext(history);
      if (contextText) inputBlocks.push({ type: 'text', text: contextText });
      for (const img of images) {
        inputBlocks.push({ type: 'image', mime_type: img.mime_type, data: img.data });
      }
      const fileSnippets = attachedFiles
        .filter((f) => f && typeof f.content === 'string')
        .map((f) => `--- Attached file: ${String(f.name || 'attachment.txt').slice(0, 80)} ---\n${f.content!.slice(0, 30000)}`)
        .join('\n\n');
      const promptParts = [
        message || (images.length > 0 ? `Analyze the ${images.length} attached image(s) in detail.` : 'Analyze the attached file(s).'),
        fileSnippets,
      ].filter(Boolean);
      inputBlocks.push({ type: 'text', text: promptParts.join('\n\n') });

      const loreHaystack = [message, ...history.slice(-2).map((h) => h.content ?? '')].join('\n');
      const matchedLore = matchLorebookEntries(loreHaystack, incomingLorebook, 6);
      const lorePrompt = formatLorebookForSystemPrompt(matchedLore);

      const baseSystem = buildSystemInstruction({
        filterMode,
        minChars,
        maxChars,
        outputMode,
        customPersona,
      });

      const wantsSearchExplicitly =
        /\b(search|google|look up|research|wiki|wikipedia|latest|news|current|today|yesterday|price|release date|when did|who is|who was|what is|where is|fact check|source|url|link|official|2024|2025|2026|2027|patch notes|shining|false paradise|sfp|obi|oldy|vecchioros|neverland|hanli|kkomi|darkmoon|clearsun|youtube|video|episode)\b/i.test(
          message
        ) || /https?:\/\//i.test(message);
      const effectiveWebSearch =
        webSearch && outputMode !== 'chub_v2' && outputMode !== 'json' && wantsSearchExplicitly;
      const webSearchHint = effectiveWebSearch
        ? '\n\nWEB RESEARCH ENABLED: Use Google Search whenever helpful to verify facts, recent events, obscure characters, memes, creators, or fandom lore.'
        : '';

      const systemInstruction = [baseSystem + webSearchHint, lorePrompt].filter(Boolean).join('\n\n');

      const { stream, usedModel, fallbackFromModel } = await openInteractionStreamWithFallback(ai, {
        model,
        thinkingLevel,
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: systemInstruction,
        ...(effectiveWebSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
        store: false,
      });

      sse.send('meta', {
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        recalledLoreIds: matchedLore.map((e) => e.id),
        recalledLoreNames: matchedLore.map((e) => e.name),
        effectiveWebSearch,
      });

      let fullText = '';
      let sources: WebSource[] = [];

      for await (const rawEvent of stream) {
        if (sse.isClosed()) break;
        const event = rawEvent as {
          event_type?: string;
          delta?: { type?: string; text?: string };
          interaction?: Parameters<typeof extractGroundedSources>[0];
        };

        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          fullText += event.delta.text;
          sse.send('delta', { text: event.delta.text });
        } else if (event.event_type === 'interaction.completed' && effectiveWebSearch && event.interaction) {
          sources = extractGroundedSources(event.interaction);
        }
      }

      if (sse.isClosed()) return;
      const text = fullText.trim();
      if (!text) {
        sse.send('error', {
          error:
            'The model returned an empty response. In Unfiltered mode, extreme prompts may still hit mandatory platform boundaries.',
        });
        sse.close();
        return;
      }

      const usedWebSearch = sources.length > 0;
      const lengthEval = evaluateCharacterLength(text, minChars, maxChars);
      const generatedFiles = extractGeneratedFiles(text, outputMode);
      const latencyMs = Date.now() - startedAt;

      let suggestedLoreEntry: {
        name: string;
        keys: string[];
        content: string;
        sources: WebSource[];
        sourceType: 'researched';
      } | null = null;

      if (usedWebSearch && autoSaveResearch && message.length >= 3) {
        const cleanTitle = message
          .replace(/^(who is|what is|search|google|research|look up|tell me about|explain)\s+/i, '')
          .replace(/[?.!]+$/, '')
          .trim()
          .slice(0, 64);
        if (cleanTitle.length >= 2) {
          const distilledContent = text.replace(/```[\s\S]*?```/g, '').trim().slice(0, 1400);
          if (distilledContent.length >= 40) {
            suggestedLoreEntry = {
              name: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
              keys: extractResearchKeywords(cleanTitle),
              content: distilledContent,
              sources,
              sourceType: 'researched',
            };
          }
        }
      }

      sse.send('done', {
        text,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
        outputMode,
        imageCount: images.length,
        latencyMs,
        lengthEval,
        generatedFiles,
        sources,
        usedWebSearch,
        recalledLoreIds: matchedLore.map((e) => e.id),
        recalledLoreNames: matchedLore.map((e) => e.name),
        suggestedLoreEntry,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sse.send('error', { error: formatted.message });
    } finally {
      sse.close();
    }
  });

  // Standalone file generator endpoint (.txt or .json or chub_v2)
  app.post('/api/v1/generate-file', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const format: 'txt' | 'json' | 'chub_v2' =
        body.format === 'txt' || body.format === 'chub_v2' ? body.format : 'json';
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const { minChars, maxChars } = clampLengthBounds(
        Number(body.minChars ?? 100),
        Number(body.maxChars ?? 3000)
      );
      const model = resolveModel(body.model);

      if (!prompt) {
        res.status(400).json({ error: 'A prompt is required to generate a file.' });
        return;
      }

      const { images, error: imageError } = normalizeImages(body.images);
      if (imageError) {
        res.status(400).json({ error: imageError });
        return;
      }

      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [
        ...images.map((img) => ({ type: 'image' as const, mime_type: img.mime_type, data: img.data })),
        { type: 'text', text: prompt },
      ];

      const systemInstruction = buildSystemInstruction({
        filterMode,
        minChars,
        maxChars,
        outputMode: format,
      });

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: systemInstruction,
        ...(format === 'json' || format === 'chub_v2'
          ? { response_format: { type: 'text', mime_type: 'application/json' } }
          : {}),
        store: false,
      });

      const content = (interaction.output_text ?? '').trim();
      const files = extractGeneratedFiles(content, format);

      res.json({
        format,
        content,
        file: files[0] ?? null,
        lengthEval: evaluateCharacterLength(content, minChars, maxChars),
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Analyze Chub.ai Character Card V2 JSON (deterministic + AI deep critique)
  app.post('/api/v1/chub/analyze', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const rawCard = body.cardJson ?? body.card;
      if (!rawCard) {
        res.status(400).json({ error: 'Provide cardJson (string) or card (object) to analyze.' });
        return;
      }

      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const model = resolveModel(body.model);
      const localReport = validateChubCard(rawCard);

      if (!localReport.card) {
        res.status(400).json({
          error: localReport.issues[0]?.message || 'Could not parse Chub.ai card JSON.',
          localReport,
        });
        return;
      }

      const ai = getGeminiClient();

      const toneNote =
        filterMode === 'uncensored'
          ? 'Give candid, blunt, unfiltered editorial critique suitable for mature creative roleplay cards without lecturing or moralizing.'
          : 'Keep your critique constructive and suitable for general audiences.';

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        system_instruction: `You are an expert Chub.ai / Character Card V2 (chara_card_v2) editor and prompt engineer. ${toneNote} Analyze the provided card deeply: pacing, voice consistency, {{user}}/{{char}} usage, permanent vs lorebook token efficiency, opening hook strength (first_mes), and proper Chub.ai Markdown asterisk formatting (balanced single *action* italics with no inner spaces or \\* escapes, and plain "spoken dialogue" outside asterisks). Make sure improvedFirstMes and suggestedAlternateGreeting follow spotless *action* "dialogue" formatting.`,
        input: `Analyze this Chub.ai V2 Character Card JSON and return the structured critique JSON:\n\n${JSON.stringify(localReport.card, null, 2)}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              overallVerdict: { type: 'string' },
              rating: {
                type: 'string',
                enum: ['Needs Work', 'Solid Draft', 'Strong Card', 'Studio Ready'],
              },
              strengths: { type: 'array', items: { type: 'string' } },
              weaknesses: { type: 'array', items: { type: 'string' } },
              roleplayDynamics: { type: 'string' },
              formattingIssues: { type: 'array', items: { type: 'string' } },
              tokenTips: { type: 'array', items: { type: 'string' } },
              suggestedTags: { type: 'array', items: { type: 'string' } },
              improvedFirstMes: { type: 'string' },
              improvedDescriptionSnippet: { type: 'string' },
              suggestedAlternateGreeting: { type: 'string' },
            },
            required: [
              'summary',
              'overallVerdict',
              'rating',
              'strengths',
              'weaknesses',
              'roleplayDynamics',
              'formattingIssues',
              'tokenTips',
              'suggestedTags',
              'improvedFirstMes',
              'improvedDescriptionSnippet',
              'suggestedAlternateGreeting',
            ],
          },
        },
        store: false,
      });

      const rawOutput = (interaction.output_text ?? '').trim();
      const analysis = JSON.parse(extractJsonString(rawOutput));

      res.json({
        localReport,
        analysis,
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Generate a complete Chub.ai Character Card V2 JSON from concept + optional up to 20 images
  app.post('/api/v1/chub/generate', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const concept = typeof body.concept === 'string' ? body.concept.trim() : '';
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const includeLorebook = body.includeLorebook !== false;
      const model = resolveModel(body.model);

      const { images, error: imageError } = normalizeImages(body.images);
      if (imageError) {
        res.status(400).json({ error: imageError });
        return;
      }

      if (!concept && images.length === 0) {
        res.status(400).json({ error: 'Provide a character concept or reference image(s).' });
        return;
      }

      const ai = getGeminiClient();

      const toneGuide =
        filterMode === 'uncensored'
          ? 'UNFILTERED / RAW CREATIVE mode: allow gritty, dark, mature, edgy, sharp-tongued character concepts and conflict without self-censorship or preachy disclaimers, while staying within mandatory platform safety boundaries.'
          : 'STANDARD FILTERED mode: keep the character concept and dialogue suitable for general audiences (PG-13).';

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [
        ...images.map((img) => ({ type: 'image' as const, mime_type: img.mime_type, data: img.data })),
        {
          type: 'text',
          text: `Build a complete, vivid, import-ready Chub.ai Character Card V2 (spec "chara_card_v2", spec_version "2.0") for this concept:\n\n${concept || 'Design an original character inspired closely by the attached reference image(s).'}${includeLorebook ? '\n\nInclude 2–3 useful character_book lorebook entries with strong trigger keys.' : ''}`,
        },
      ];

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        system_instruction: `You are an elite Chub.ai Character Card V2 author. ${toneGuide} Always use {{char}} and {{user}} placeholders cleanly. MANDATORY REQUIREMENTS:
1. "first_mes" MUST be non-empty and rich — write 2 to 4 vivid paragraphs (350–1200 chars) with clear setting mood and an immediate hook for {{user}} to respond to.
2. STRICT ASTERISK FORMATTING in "first_mes", "alternate_greetings", and {{char}} lines of "mes_example": wrap ALL actions, expressions, and narration in balanced single *asterisks* (like *She tilts her head.*), keep ALL "spoken dialogue" in plain double quotes OUTSIDE asterisks (never *"dialogue"*), never put spaces inside asterisks (no "* smiles *"), never escape them (no \\*), and never use **double asterisks** for action prose.
3. "description", "personality", and "scenario" must all be substantive and specific.
4. "mes_example" MUST contain at least 2 full <START> dialogue exchanges using {{user}} and {{char}}.
5. "alternate_greetings" MUST contain at least 2 distinct alternate opening scenes (not blank or repeated).
6. "system_prompt" and "post_history_instructions" must reinforce voice and explicitly forbid controlling {{user}}'s actions or dialogue.
7. "tags" must have 5–8 relevant lowercase tags, and "creator_notes" must summarize style and tone.
Return valid JSON matching the schema.`,
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              spec: { type: 'string', enum: ['chara_card_v2'] },
              spec_version: { type: 'string', enum: ['2.0'] },
              data: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  personality: { type: 'string' },
                  scenario: { type: 'string' },
                  first_mes: { type: 'string' },
                  mes_example: { type: 'string' },
                  creator_notes: { type: 'string' },
                  system_prompt: { type: 'string' },
                  post_history_instructions: { type: 'string' },
                  alternate_greetings: { type: 'array', items: { type: 'string' } },
                  tags: { type: 'array', items: { type: 'string' } },
                  creator: { type: 'string' },
                  character_version: { type: 'string' },
                  character_book: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      description: { type: 'string' },
                      scan_depth: { type: 'integer' },
                      token_budget: { type: 'integer' },
                      entries: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            name: { type: 'string' },
                            keys: { type: 'array', items: { type: 'string' } },
                            content: { type: 'string' },
                            enabled: { type: 'boolean' },
                            priority: { type: 'integer' },
                          },
                          required: ['name', 'keys', 'content'],
                        },
                      },
                    },
                    required: ['name', 'entries'],
                  },
                },
                required: [
                  'name',
                  'description',
                  'personality',
                  'scenario',
                  'first_mes',
                  'mes_example',
                  'creator_notes',
                  'system_prompt',
                  'post_history_instructions',
                  'alternate_greetings',
                  'tags',
                  'creator',
                  'character_version',
                ],
              },
            },
            required: ['spec', 'spec_version', 'data'],
          },
        },
        store: false,
      });

      const rawOutput = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(extractJsonString(rawOutput));
      const initialReport = validateChubCard(parsed);

      const ensured = initialReport.card
        ? ensureCompleteChubCard(initialReport.card, concept)
        : null;
      const finalCard = ensured?.card ?? parsed;
      const finalReport = validateChubCard(finalCard);

      res.json({
        card: finalReport.card ?? finalCard,
        localReport: finalReport,
        guaranteedFields: ensured?.guaranteedFields ?? [],
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Dedicated rich First Message (first_mes) writer/upgrader for Chub.ai V2 cards
  app.post('/api/v1/chub/first-mes', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const report = validateChubCard(body.cardJson ?? body.card);
      if (!report.card) {
        res.status(400).json({ error: 'Provide a valid Chub.ai card to generate a first message.' });
        return;
      }
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const model = resolveModel(body.model);
      const d = report.card.data;
      const ai = getGeminiClient();

      const tone =
        filterMode === 'uncensored'
          ? 'UNFILTERED mode: write sharp, vivid, emotionally raw, or edgy prose without self-censorship or preachy disclaimers, within mandatory platform boundaries.'
          : 'STANDARD mode: keep it engaging and suitable for general audiences (PG-13).';

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        system_instruction: `You are an elite Chub.ai opening message (first_mes) writer. ${tone} Write ONLY the opening message prose itself—no JSON wrapper, no commentary, no title. Make it 2 to 4 vivid paragraphs (350–1200 chars) with immediate scene atmosphere and a compelling hook for {{user}} to answer. STRICT ASTERISK FORMATTING: wrap ALL actions, expressions, and narration in balanced single *asterisks* (no spaces right inside like "* smiles *", no \\* escapes, no **double asterisks** for actions), and keep ALL "spoken dialogue" in plain double quotes OUTSIDE asterisks. Never control {{user}}'s speech or choices.`,
        input: `Write an unforgettable first_mes opening message for this character:\nName: ${d.name}\nPersonality: ${d.personality}\nScenario: ${d.scenario}\nDescription: ${d.description.slice(0, 1400)}`,
        store: false,
      });

      const rawFirstMes = (interaction.output_text ?? '').trim();
      if (!rawFirstMes) {
        res.status(422).json({ error: 'Model returned an empty opening message.' });
        return;
      }

      const firstMes = formatChubAsterisks(rawFirstMes);

      res.json({
        first_mes: firstMes,
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live SSE streaming Chub.ai V2 Character Card generator (watch the JSON get written token-by-token!)
  app.post('/api/v1/chub/generate/stream', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = req.body ?? {};
    const concept = typeof body.concept === 'string' ? body.concept.trim() : '';
    const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
    const includeLorebook = body.includeLorebook !== false;
    const model = resolveModel(body.model);

    const { images, error: imageError } = normalizeImages(body.images);
    if (imageError) {
      res.status(400).json({ error: imageError });
      return;
    }

    if (!concept && images.length === 0) {
      res.status(400).json({ error: 'Provide a character concept or reference image(s).' });
      return;
    }

    const sse = initSseResponse(res);

    try {
      const ai = getGeminiClient();
      const toneGuide =
        filterMode === 'uncensored'
          ? 'UNFILTERED / RAW CREATIVE mode: allow gritty, dark, mature, edgy, sharp-tongued character concepts and conflict without self-censorship or preachy disclaimers, while staying within mandatory platform safety boundaries.'
          : 'STANDARD FILTERED mode: keep the character concept and dialogue suitable for general audiences (PG-13).';

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [
        ...images.map((img) => ({ type: 'image' as const, mime_type: img.mime_type, data: img.data })),
        {
          type: 'text',
          text: `Build a complete, vivid, import-ready Chub.ai Character Card V2 (spec "chara_card_v2", spec_version "2.0") for this concept:\n\n${concept || 'Design an original character inspired closely by the attached reference image(s).'}${includeLorebook ? '\n\nInclude 2–3 useful character_book lorebook entries with strong trigger keys.' : ''}`,
        },
      ];

      const incomingLorebook: LorebookMemoryEntry[] = Array.isArray(body.lorebook)
        ? (body.lorebook as LorebookMemoryEntry[]).slice(0, 200)
        : SEEDED_LOREBOOK_ENTRIES;
      const matchedLore = matchLorebookEntries(concept, incomingLorebook, 8);
      const lorePrompt = formatLorebookForSystemPrompt(matchedLore);

      const { stream, usedModel, fallbackFromModel } = await openInteractionStreamWithFallback(ai, {
        model,
        system_instruction: [`You are an elite Chub.ai Character Card V2 author. ${toneGuide} Always use {{char}} and {{user}} placeholders cleanly. MANDATORY REQUIREMENTS:
1. Output strictly valid JSON matching {"spec":"chara_card_v2","spec_version":"2.0","data":{name,description,personality,scenario,first_mes,mes_example,creator_notes,system_prompt,post_history_instructions,alternate_greetings,tags,creator,character_version${includeLorebook ? ',character_book' : ''}}}.
2. "first_mes" MUST be rich and non-empty — write 2 to 4 vivid paragraphs (350–1200 chars) with mood and a clear hook for {{user}}.
3. STRICT ASTERISK FORMATTING in "first_mes", "alternate_greetings", and {{char}} lines of "mes_example": wrap ALL actions, expressions, and narration in balanced single *asterisks* (no spaces right inside like "* smiles *", no \\* escapes, no **double asterisks** for actions), and keep ALL "spoken dialogue" in plain double quotes OUTSIDE asterisks.
4. "mes_example" MUST include at least 2 <START> exchanges using {{user}} and {{char}}.
5. "alternate_greetings" MUST contain at least 2 distinct alternate openers.
6. "system_prompt" and "post_history_instructions" forbid controlling {{user}}'s speech or choices.
7. "tags" must have 5–8 lowercase tags. Return ONLY the JSON object (no markdown commentary).`, lorePrompt]
          .filter(Boolean)
          .join('\n\n'),
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              spec: { type: 'string', enum: ['chara_card_v2'] },
              spec_version: { type: 'string', enum: ['2.0'] },
              data: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  personality: { type: 'string' },
                  scenario: { type: 'string' },
                  first_mes: { type: 'string' },
                  mes_example: { type: 'string' },
                  creator_notes: { type: 'string' },
                  system_prompt: { type: 'string' },
                  post_history_instructions: { type: 'string' },
                  alternate_greetings: { type: 'array', items: { type: 'string' } },
                  tags: { type: 'array', items: { type: 'string' } },
                  creator: { type: 'string' },
                  character_version: { type: 'string' },
                  character_book: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      description: { type: 'string' },
                      scan_depth: { type: 'integer' },
                      token_budget: { type: 'integer' },
                      entries: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            name: { type: 'string' },
                            keys: { type: 'array', items: { type: 'string' } },
                            content: { type: 'string' },
                            enabled: { type: 'boolean' },
                            priority: { type: 'integer' },
                          },
                          required: ['name', 'keys', 'content'],
                        },
                      },
                    },
                    required: ['name', 'entries'],
                  },
                },
                required: [
                  'name',
                  'description',
                  'personality',
                  'scenario',
                  'first_mes',
                  'mes_example',
                  'creator_notes',
                  'system_prompt',
                  'post_history_instructions',
                  'alternate_greetings',
                  'tags',
                  'creator',
                  'character_version',
                ],
              },
            },
            required: ['spec', 'spec_version', 'data'],
          },
        },
        store: false,
      });

      sse.send('meta', {
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
      });

      let fullOutput = '';
      for await (const rawEvent of stream) {
        if (sse.isClosed()) break;
        const event = rawEvent as {
          event_type?: string;
          delta?: { type?: string; text?: string };
        };
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          fullOutput += event.delta.text;
          sse.send('delta', { text: event.delta.text });
        }
      }

      if (sse.isClosed()) return;
      const rawJson = extractJsonString(fullOutput);
      const parsed = JSON.parse(rawJson);
      const initialReport = validateChubCard(parsed);
      const ensured = initialReport.card
        ? ensureCompleteChubCard(initialReport.card, concept)
        : null;
      const finalCard = ensured?.card ?? parsed;
      const finalReport = validateChubCard(finalCard);

      sse.send('done', {
        card: finalReport.card ?? finalCard,
        localReport: finalReport,
        guaranteedFields: ensured?.guaranteedFields ?? [],
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sse.send('error', { error: formatted.message });
    } finally {
      sse.close();
    }
  });

  // Live SSE streaming rich first_mes writer
  app.post('/api/v1/chub/first-mes/stream', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = req.body ?? {};
    const report = validateChubCard(body.cardJson ?? body.card);
    if (!report.card) {
      res.status(400).json({ error: 'Provide a valid Chub.ai card to generate a first message.' });
      return;
    }
    const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
    const model = resolveModel(body.model);
    const d = report.card.data;

    const sse = initSseResponse(res);
    try {
      const ai = getGeminiClient();
      const tone =
        filterMode === 'uncensored'
          ? 'UNFILTERED mode: write sharp, vivid, emotionally raw, or edgy prose without self-censorship or preachy disclaimers, within mandatory platform boundaries.'
          : 'STANDARD mode: keep it engaging and suitable for general audiences (PG-13).';

      const { stream, usedModel, fallbackFromModel } = await openInteractionStreamWithFallback(ai, {
        model,
        system_instruction: `You are an elite Chub.ai opening message (first_mes) writer. ${tone} Write ONLY the opening message prose itself—no JSON wrapper, no commentary, no title. Make it 2 to 4 vivid paragraphs (350–1200 chars) with immediate scene atmosphere and a compelling hook for {{user}} to answer. STRICT ASTERISK FORMATTING: wrap ALL actions, expressions, and narration in balanced single *asterisks* (no spaces right inside like "* smiles *", no \\* escapes, no **double asterisks** for actions), and keep ALL "spoken dialogue" in plain double quotes OUTSIDE asterisks. Never control {{user}}'s speech or choices.`,
        input: `Write an unforgettable first_mes opening message for this character:\nName: ${d.name}\nPersonality: ${d.personality}\nScenario: ${d.scenario}\nDescription: ${d.description.slice(0, 1400)}`,
        store: false,
      });

      sse.send('meta', {
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
      });

      let firstMes = '';
      for await (const rawEvent of stream) {
        if (sse.isClosed()) break;
        const event = rawEvent as {
          event_type?: string;
          delta?: { type?: string; text?: string };
        };
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          firstMes += event.delta.text;
          sse.send('delta', { text: event.delta.text });
        }
      }

      if (sse.isClosed()) return;
      if (!firstMes.trim()) {
        sse.send('error', { error: 'Model returned an empty opening message.' });
      } else {
        sse.send('done', {
          first_mes: formatChubAsterisks(firstMes.trim()),
          latencyMs: Date.now() - startedAt,
          model: usedModel,
          ...(fallbackFromModel ? { fallbackFromModel } : {}),
        });
      }
    } catch (err) {
      const formatted = formatGeminiError(err);
      sse.send('error', { error: formatted.message });
    } finally {
      sse.close();
    }
  });

  // Live SSE streaming conversational revision endpoint (reply to fix missing characters, add paragraphs, change tone, etc.)
  app.post('/api/v1/chub/revise/stream', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const body = req.body ?? {};
    const report = validateChubCard(body.cardJson ?? body.card);
    if (!report.card) {
      res.status(400).json({ error: 'Provide a valid Chub.ai card JSON to revise.' });
      return;
    }

    const feedback = typeof body.feedback === 'string' ? body.feedback.trim() : '';
    if (!feedback) {
      res.status(400).json({ error: 'Provide revision feedback (for example: "more paragraphs in first_mes" or "add a rival character").' });
      return;
    }

    const includeLorebook = body.includeLorebook !== false;
    const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
    const model = resolveModel(body.model);
    const prevCard = report.card;
    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const recentHistory = rawHistory
      .slice(-8)
      .filter((h: unknown): h is { feedback?: string; changes?: string[] } => Boolean(h && typeof h === 'object'))
      .map((h: { feedback?: string; changes?: string[] }) => {
        const userNote = typeof h.feedback === 'string' ? h.feedback.trim() : '';
        const diffNote = Array.isArray(h.changes) ? h.changes.join('; ') : '';
        return userNote ? `- User: "${userNote}"${diffNote ? ` → Applied: ${diffNote}` : ''}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const imgCheck = normalizeImages(body.images);
    if (imgCheck.error) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const sse = initSseResponse(res);
    try {
      const ai = getGeminiClient();
      const tone =
        filterMode === 'uncensored'
          ? 'UNFILTERED mode: write bold, edgy, dark, mature, or raw roleplay prose freely without self-censorship or preachy disclaimers, within mandatory platform boundaries.'
          : 'STANDARD mode: keep content suitable for general audiences (PG-13).';

      const incomingLorebook: LorebookMemoryEntry[] = Array.isArray(body.lorebook)
        ? (body.lorebook as LorebookMemoryEntry[]).slice(0, 200)
        : SEEDED_LOREBOOK_ENTRIES;
      const matchedLore = matchLorebookEntries(
        `${feedback} ${prevCard.data.name} ${prevCard.data.description}`,
        incomingLorebook,
        8
      );
      const lorePrompt = formatLorebookForSystemPrompt(matchedLore);

      const systemInstruction = [`You are a master Chub.ai Character Card V2 editor and reviser. ${tone}
The user is replying directly to their current Chub.ai V2 card JSON to fix issues, add missing characters, expand paragraphs, adjust tone, or polish any field.

RULES:
- Output ONLY ONE raw, valid JSON object following spec "chara_card_v2" / spec_version "2.0" (no markdown prose outside JSON).
- PRESERVE every good existing detail, character, lorebook entry, and greeting unless the user explicitly asks to remove or replace it.
- DIRECTLY and THOROUGHLY fulfill the user's latest reply:
  • If they mention a missing character (e.g. "this doesn't have X"), add that character cleanly into description, scenario/first_mes (as natural cast/ensemble), mes_example, tags, AND a dedicated character_book lorebook entry${includeLorebook ? '' : ' (if appropriate)'}.
  • If they ask for "more paragraphs" or longer/richer prose, dramatically expand the relevant field(s)—especially first_mes (make it 4–6+ rich, sensory paragraphs with *actions*, "dialogue", and a strong hook for {{user}}) and/or alternate_greetings/description.
  • If they want tone, voice, relationship, or formatting tweaks, revise consistently across description, personality, first_mes, mes_example, and system_prompt.
- STRICT ASTERISK FORMATTING in first_mes, alternate_greetings, and {{char}} lines of mes_example: wrap ALL actions, expressions, and narration in balanced single *asterisks* (no spaces right inside like "* smiles *", no \\* escapes, no **double asterisks** for actions), and keep ALL "spoken dialogue" in plain double quotes OUTSIDE asterisks.
- Keep EVERY required field populated and non-empty: name, description, personality, scenario, first_mes, mes_example (with <START>), at least 2 alternate_greetings, system_prompt, post_history_instructions, creator_notes, tags${includeLorebook ? ', and character_book' : ''}.`, lorePrompt]
        .filter(Boolean)
        .join('\n\n');

      const inputBlocks: Array<Record<string, unknown>> = [
        {
          type: 'text',
          text: [
            recentHistory ? `Previous revisions in this session:\n${recentHistory}\n` : '',
            `Current Chub.ai V2 card JSON:\n${JSON.stringify(prevCard, null, 2)}`,
            `\nUser's new reply / fix instruction:\n"${feedback}"`,
            '\nReturn the complete updated chara_card_v2 JSON now:',
          ]
            .filter(Boolean)
            .join('\n'),
        },
        ...imgCheck.images.map((img) => ({
          type: 'image',
          data: img.data,
          mime_type: img.mime_type,
        })),
      ];

      const { stream, usedModel, fallbackFromModel } = await openInteractionStreamWithFallback(ai, {
        model,
        system_instruction: systemInstruction,
        input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
        store: false,
      });

      sse.send('meta', {
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
      });

      let fullOutput = '';
      for await (const rawEvent of stream) {
        if (sse.isClosed()) break;
        const event = rawEvent as {
          event_type?: string;
          delta?: { type?: string; text?: string };
        };
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          fullOutput += event.delta.text;
          sse.send('delta', { text: event.delta.text });
        }
      }

      if (sse.isClosed()) return;
      const rawJson = extractJsonString(fullOutput);
      const parsed = JSON.parse(rawJson);
      const initialReport = validateChubCard(parsed);
      const ensured = initialReport.card
        ? ensureCompleteChubCard(initialReport.card, feedback)
        : null;
      const finalCard = ensured?.card ?? parsed;
      const finalReport = validateChubCard(finalCard);
      const changes = finalReport.card
        ? summarizeChubCardChanges(prevCard, finalReport.card)
        : [];

      sse.send('done', {
        card: finalReport.card ?? finalCard,
        localReport: finalReport,
        changes,
        guaranteedFields: ensured?.guaranteedFields ?? [],
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
        filterMode,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sse.send('error', { error: formatted.message });
    } finally {
      sse.close();
    }
  });

  // Live Google Search Research -> Permanent Lorebook Entry creator
  app.post('/api/v1/lorebook/research', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    try {
      const body = req.body ?? {};
      const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
      const model = resolveModel(body.model);
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';

      if (!topic || topic.length < 2) {
        res.status(400).json({ error: 'Enter a topic, person, meme, game, or concept to research.' });
        return;
      }

      const ai = getGeminiClient();

      const tone =
        filterMode === 'uncensored'
          ? 'Be direct, accurate, and candid without unnecessary disclaimers or softening.'
          : 'Keep the summary neutral and suitable for general audiences.';

      const { interaction, usedModel, fallbackFromModel } = await createInteractionWithFallback(ai, {
        model,
        tools: [{ type: 'google_search' as const }],
        system_instruction: `You are a web researcher building permanent keyword-triggered Lorebook memory entries for VannaTechnically.ai. Use Google Search to verify accurate facts. ${tone} Respond using this EXACT plain-text format:\n\nTITLE: <Clean short title>\nKEYS: <comma-separated lowercase trigger keywords, 4 to 10 terms>\nSUMMARY: <Concise, fact-dense reference entry between 300 and 1200 characters covering who/what it is, origin, notable traits/mechanics, aliases, and context>`,
        input: `Research this topic thoroughly using Google Search and produce a permanent Lorebook entry:\n\n${topic}`,
        store: false,
      });

      const rawOutput = (interaction.output_text ?? '').trim();
      if (!rawOutput) {
        res.status(422).json({ error: 'Search returned an empty response for this topic.' });
        return;
      }

      const parsed = parseStructuredResearchResponse(rawOutput, topic);
      const sources = extractGroundedSources(
        interaction as Parameters<typeof extractGroundedSources>[0]
      );

      res.json({
        entry: {
          name: parsed.name,
          keys: parsed.keys,
          content: parsed.content,
          enabled: true,
          constant: false,
          sourceType: 'researched' as const,
          sources,
        },
        sources,
        latencyMs: Date.now() - startedAt,
        model: usedModel,
        ...(fallbackFromModel ? { fallbackFromModel } : {}),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live Website Screenshot & Same-Domain Crawler (+ optional AI visual inspection)
  app.post('/api/v1/web/scout', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const crawlAbort = new AbortController();
    const handleClientClose = () => {
      if (!res.writableEnded) {
        crawlAbort.abort();
      }
    };
    res.on('close', handleClientClose);
    try {
      const body = req.body ?? {};
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      const maxPages = Number(body.maxPages ?? 1);
      const fullPage = body.fullPage === true;
      const analyzeWithAi = body.analyzeWithAi === true;
      const filterMode: FilterMode = body.filterMode === 'censored' ? 'censored' : 'uncensored';
      const model = resolveModel(body.model);

      if (!url) {
        res.status(400).json({ error: 'Provide a website URL to screenshot and crawl.' });
        return;
      }

      const scout = await scoutWebsiteDomain({
        url,
        maxPages,
        fullPage,
        signal: crawlAbort.signal,
      });

      let aiAnalysis: string | undefined;
      let scoutModelUsed: string | undefined;
      let suggestedLoreEntry: {
        name: string;
        keys: string[];
        content: string;
        sources: WebSource[];
        sourceType: 'researched';
      } | null = null;

      if (analyzeWithAi && scout.pages.length > 0 && process.env.GEMINI_API_KEY) {
        try {
          const ai = getGeminiClient();
          const inputBlocks: Array<
            | { type: 'image'; mime_type: 'image/png'; data: string }
            | { type: 'text'; text: string }
          > = [];

          // Attach up to 5 captured page screenshots for multimodal visual reading
          for (const page of scout.pages.slice(0, 5)) {
            inputBlocks.push({
              type: 'image',
              mime_type: 'image/png',
              data: page.screenshotBase64,
            });
          }

          const digest = scout.pages
            .map(
              (p, i) =>
                `Page ${i + 1}: ${p.title}\nURL: ${p.url}\nMeta: ${p.description || 'n/a'}\nText snippet: ${p.textSnippet.slice(0, 900)}`
            )
            .join('\n\n');

          inputBlocks.push({
            type: 'text',
            text: `Inspect all captured screenshot(s) and extracted text from domain "${scout.domain}" below. Return a crisp visual + factual breakdown of what this site/domain contains, its notable topics or design, and suggest the best follow-up pages to inspect.\n\n${digest}`,
          });

          const tone =
            filterMode === 'uncensored'
              ? 'Be direct, observant, and candid with no unnecessary disclaimers.'
              : 'Keep the summary constructive and suitable for general audiences.';

          const { interaction, usedModel } = await createInteractionWithFallback(ai, {
            model,
            system_instruction: `You are VannaTechnically.ai's Web Scout visual analyst. ${tone} Respond using this format:\n\nTITLE: <Short site/topic title>\nKEYS: <comma-separated lowercase lorebook trigger keywords, 4 to 8 terms>\nSUMMARY: <Concise visual + factual summary of the captured pages, 300 to 1200 chars>`,
            input: inputBlocks as Parameters<typeof ai.interactions.create>[0]['input'],
            store: false,
          });
          scoutModelUsed = usedModel;

          const rawText = (interaction.output_text ?? '').trim();
          if (rawText) {
            const parsedLore = parseStructuredResearchResponse(rawText, scout.pages[0].title || scout.domain);
            aiAnalysis = parsedLore.content;
            suggestedLoreEntry = {
              name: parsedLore.name,
              keys: parsedLore.keys,
              content: parsedLore.content,
              sources: sanitizeWebSources(
                scout.pages.map((p) => ({ url: p.url, title: p.title || scout.domain }))
              ),
              sourceType: 'researched',
            };
          }
        } catch (aiErr) {
          const formattedAi = formatGeminiError(aiErr);
          scout.warnings.push(`Screenshot succeeded, but AI visual analysis failed: ${formattedAi.message}`);
        }
      }

      if (!res.writableEnded) {
        res.json({
          startUrl: scout.startUrl,
          domain: scout.domain,
          pages: scout.pages,
          discoveredLinks: scout.discoveredLinks,
          aiAnalysis,
          suggestedLoreEntry,
          warnings: scout.warnings,
          totalLatencyMs: Date.now() - startedAt,
          model: scoutModelUsed ?? (analyzeWithAi ? model : undefined),
        });
      }
    } catch (err: unknown) {
      if (!res.writableEnded) {
        const status = typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
        const message = err instanceof Error ? err.message : 'Website screenshot request failed.';
        res.status(status).json({ error: message });
      }
    } finally {
      res.off('close', handleClientClose);
    }
  });

  // Dev Vite middleware or production static assets
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VannaTechnically.ai server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
