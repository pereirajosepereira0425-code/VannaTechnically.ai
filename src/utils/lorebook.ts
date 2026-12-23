import type { ChubCharacterBook, LorebookMemoryEntry, WebSource } from '../types';

const NOW_SEED = 1798061400000;

export const SEEDED_LOREBOOK_ENTRIES: LorebookMemoryEntry[] = [
  {
    id: 'seed_pokemon',
    name: 'Pokémon',
    keys: [
      'pokemon',
      'pokémon',
      'pikachu',
      'pokeball',
      'pokéball',
      'pokedex',
      'pokédex',
      'starter',
      'charizard',
      'eevee',
      'mewtwo',
      'kanto',
      'johto',
      'hoenn',
      'sinnoh',
      'unova',
      'kalos',
      'alola',
      'galar',
      'paldea',
      'gym leader',
      'elite four',
      'shiny hunting',
      'tera',
      'mega evolution',
    ],
    content:
      'Pokémon is a major media franchise created by Satoshi Tajiri and Ken Sugimori (Nintendo, Game Freak, Creatures Inc.), launched in 1996 with Red and Green in Japan. Core gameplay revolves around catching, training, evolving, and battling creatures across 18 elemental types (Normal, Fire, Water, Grass, Electric, Ice, Fighting, Poison, Ground, Flying, Psychic, Bug, Rock, Ghost, Dragon, Dark, Steel, Fairy). Key concepts include starter trios (Fire/Water/Grass), regional Pokédexes spanning Kanto through Paldea (Gen 1–9), shiny variants, held items, abilities, EVs/IVs, natures, Gym Badges, the Elite Four, and generational mechanics (Mega Evolution, Z-Moves, Dynamax/Gigantamax, Terastallization). Spin-offs and media include the long-running anime, Pokémon TCG, Pokémon GO, Mystery Dungeon, Legends: Arceus, and competitive VGC/Smogon singles.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
  {
    id: 'seed_burgerkiss',
    name: 'Burgerkiss',
    keys: ['burgerkiss', 'burger kiss', 'burgerkiss art', 'burgerkiss artist'],
    content:
      'Burgerkiss is an independent digital artist active online since around 2018, known within internet art subcultures for bold, vibrant, colorful anthropomorphic (furry) and fantasy character illustrations, dynamic compositions, original characters, and pop-culture/gaming crossover fan-art (including comic dubs and mature-themed works). Burgerkiss primarily shares work across platforms including Newgrounds, DeviantArt, Fur Affinity, and Patreon. When referring to Burgerkiss in chat or character creation, recognize him as that well-known online digital artist ("the guy, the dude") rather than confusing the name with a generic literal fast-food burger meme.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    sources: [
      { url: 'https://www.everybodywiki.com', title: 'EverybodyWiki — Burgerkiss' },
      { url: 'https://www.newgrounds.com', title: 'Newgrounds' },
    ],
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
  {
    id: 'seed_chub_v2',
    name: 'Chub.ai Character Card V2 Spec',
    keys: ['chub', 'chub.ai', 'chara_card_v2', 'sillytavern', 'lorebook', 'character_book', 'world info'],
    content:
      'Chub.ai uses the open Character Card V2 specification (top-level keys: "spec": "chara_card_v2", "spec_version": "2.0", "data": { ... }). Standard data fields include name, description, personality, scenario, first_mes, mes_example (formatted with <START>, {{user}}, {{char}}), creator_notes, system_prompt, post_history_instructions, alternate_greetings (array), character_book (embedded keyword-triggered lorebook with entries[]), tags (array), creator, character_version, and extensions. Moving conditional lore into character_book saves permanent prompt tokens so cards perform better in long roleplay chats.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeWebSources(raw: unknown): WebSource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WebSource[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const url = typeof (item as WebSource).url === 'string' ? (item as WebSource).url.trim() : '';
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const title = typeof (item as WebSource).title === 'string' ? (item as WebSource).title!.trim() : undefined;
    out.push({ url, ...(title ? { title } : {}) });
  }
  return out;
}

export function matchLorebookEntries(
  queryText: string,
  entries: LorebookMemoryEntry[],
  maxEntries = 6
): LorebookMemoryEntry[] {
  const haystack = queryText.toLowerCase();
  const matched: Array<{ entry: LorebookMemoryEntry; score: number }> = [];

  for (const entry of entries) {
    if (!entry.enabled || !entry.content.trim()) continue;
    if (entry.constant) {
      matched.push({ entry, score: 1000 });
      continue;
    }

    let score = 0;
    for (const rawKey of entry.keys) {
      const key = rawKey.trim().toLowerCase();
      if (!key) continue;

      if (key.length <= 3) {
        // Short keys require word boundaries to avoid false positives
        const wordRegex = new RegExp(`\\b${escapeRegex(key)}\\b`, 'i');
        if (wordRegex.test(haystack)) {
          score += key.length + 1;
        }
      } else if (haystack.includes(key)) {
        score += key.length;
      }
    }

    // Also trigger if the entry's exact title is mentioned
    const titleKey = entry.name.trim().toLowerCase();
    if (titleKey.length >= 4 && haystack.includes(titleKey)) {
      score += titleKey.length + 2;
    }

    if (score > 0) {
      matched.push({ entry, score });
    }
  }

  return matched
    .sort((a, b) => b.score - a.score)
    .slice(0, maxEntries)
    .map((item) => item.entry);
}

export function formatLorebookForSystemPrompt(matched: LorebookMemoryEntry[]): string {
  if (matched.length === 0) return '';
  const blocks = matched.map(
    (entry) => `[LORE: ${entry.name}]\n${entry.content.trim()}`
  );
  return [
    'ACTIVE LOREBOOK MEMORY (permanently recalled knowledge triggered by keywords in this conversation — rely on these facts seamlessly):',
    ...blocks,
  ].join('\n\n');
}

export function extractResearchKeywords(topic: string, extraKeys: string[] = []): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'about', 'who', 'what', 'when', 'where', 'why',
    'how', 'are', 'was', 'were', 'from', 'into', 'that', 'this', 'tell', 'search',
    'google', 'look', 'find', 'research', 'info', 'information', 'please', 'know',
    'guy', 'dude', 'make', 'can', 'you',
  ]);

  const combined = new Set<string>();
  const cleanTopic = topic.trim().toLowerCase().replace(/[^a-z0-9\s.'-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleanTopic && cleanTopic.length >= 2 && cleanTopic.length <= 48) {
    combined.add(cleanTopic);
  }

  for (const k of extraKeys) {
    const cleaned = k.trim().toLowerCase();
    if (cleaned.length >= 2 && !stopWords.has(cleaned)) {
      combined.add(cleaned);
    }
  }

  for (const word of cleanTopic.split(' ')) {
    if (word.length >= 3 && !stopWords.has(word)) {
      combined.add(word);
    }
  }

  return Array.from(combined).slice(0, 12);
}

export function parseStructuredResearchResponse(
  rawText: string,
  fallbackTopic: string
): { name: string; keys: string[]; content: string } {
  const titleMatch = rawText.match(/^TITLE:\s*(.+)$/im);
  const keysMatch = rawText.match(/^KEYS:\s*(.+)$/im);
  const summaryMatch = rawText.match(/SUMMARY:\s*([\s\S]+)$/i);

  const name = (titleMatch?.[1] || fallbackTopic).trim().slice(0, 80) || 'Researched Topic';
  const parsedKeys = keysMatch?.[1]
    ? keysMatch[1]
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length >= 2)
    : [];

  const keys = extractResearchKeywords(name, [
    ...parsedKeys,
    ...extractResearchKeywords(fallbackTopic),
  ]);

  const content = (summaryMatch?.[1] || rawText)
    .replace(/```[\s\S]*?```/g, '')
    .trim()
    .slice(0, 2400);

  return { name, keys, content };
}

export function upsertLorebookEntry(
  entries: LorebookMemoryEntry[],
  incoming: Omit<LorebookMemoryEntry, 'id' | 'createdAt' | 'updatedAt' | 'hitCount'> & {
    id?: string;
  }
): LorebookMemoryEntry[] {
  const normName = incoming.name.trim().toLowerCase();
  const existingIdx = entries.findIndex(
    (e) =>
      (incoming.id && e.id === incoming.id) ||
      e.name.trim().toLowerCase() === normName
  );
  const now = Date.now();

  if (existingIdx !== -1) {
    const prev = entries[existingIdx];
    const mergedKeys = Array.from(
      new Set([...prev.keys, ...incoming.keys].map((k) => k.trim().toLowerCase()).filter(Boolean))
    );
    const mergedSources = sanitizeWebSources([
      ...(prev.sources ?? []),
      ...(incoming.sources ?? []),
    ]);

    const next = [...entries];
    next[existingIdx] = {
      ...prev,
      ...incoming,
      id: prev.id,
      keys: mergedKeys,
      sources: mergedSources,
      updatedAt: now,
      createdAt: prev.createdAt,
      hitCount: prev.hitCount,
    };
    return next;
  }

  const created: LorebookMemoryEntry = {
    ...incoming,
    id: incoming.id || `lore_${now}_${Math.random().toString(36).slice(2, 7)}`,
    keys: Array.from(new Set(incoming.keys.map((k) => k.trim().toLowerCase()).filter(Boolean))),
    sources: sanitizeWebSources(incoming.sources ?? []),
    createdAt: now,
    updatedAt: now,
    hitCount: 0,
  };
  return [created, ...entries];
}

export function exportLorebookAsChubBook(entries: LorebookMemoryEntry[]): ChubCharacterBook {
  return {
    name: 'VannaTechnically.ai Memory Lorebook',
    description: 'Exported permanent knowledge & researched web entries from VannaTechnically.ai.',
    scan_depth: 6,
    token_budget: 1024,
    recursive_scanning: false,
    extensions: { source: 'VannaTechnically.ai' },
    entries: entries.map((e, idx) => ({
      id: idx + 1,
      name: e.name,
      keys: e.keys,
      content: e.content,
      enabled: e.enabled,
      insertion_order: (idx + 1) * 10,
      priority: e.constant ? 100 : 10,
      case_sensitive: false,
      selective: false,
      secondary_keys: [],
      constant: Boolean(e.constant),
      position: 'before_char',
      comment: e.sourceType === 'researched' ? 'Researched via Google Search' : e.sourceType,
      extensions: {
        sources: e.sources ?? [],
      },
    })),
  };
}
