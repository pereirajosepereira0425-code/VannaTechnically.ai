import type { ChubCharacterBook, LorebookMemoryEntry, WebSource } from '../types.ts';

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
  {
    id: 'seed_sfp_overview',
    name: 'Shining False Paradise — Series, Creator & Videos',
    keys: [
      'shining false paradise',
      'shining: false paradise',
      'shining false paradice',
      'sfp',
      'kid friendly',
      'obi',
      'ob_ob_e',
      'obi5467',
      'ilonglong',
      'ilonglong_1231',
      'no escape',
      'basics in behavior',
      'sfp episode 1',
      'sfp episode 2',
      'sfp episode 3',
      'sfp videos',
    ],
    content:
      'Shining False Paradise (abbreviated SFP; sometimes stylized "Shining False Paradice" and originally tied to / known as "Kid Friendly") is a South Korean indie web-animation, music-video, and original-character (OC) universe created by animator Obi (former handles include @ob_ob_e, obi5467, and DeviantArt ilonglong / ilonglong_1231). Visually and tonally, fans group it alongside indie horror/animation-meme communities such as Fundamental Paper Education (FPE / Basics in Behavior) and Dandy\'s World. Narrative storytelling unfolds through stylized animated shorts, vignettes, and music videos rather than traditional TV episodes—notably Episode 1, Episode 2 ("No Escape!"), Episode 3 segments, and the "Kid Friendly" theme/music video, plus fan compilations, character rankings, AMVs, and reupload playlists on YouTube. IMPORTANT ARCHIVAL STATUS: Obi later officially canceled Shining False Paradise, deleted the original YouTube channel and videos, and stepped away for privacy, so centralized Fandom wikis (including the Unofficial Shining False Paradise Wiki and Kid Friendly Wiki) were taken down out of respect for the creator. Be honest that the original deleted video files are not directly playable/streamable inside this app—never fabricate fake timestamps or fake episode scripts—while recalling every documented character, setting, theme, and community detail seamlessly, and using Google Search if asked about specific reuploads or newer fan discussions.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    sources: [
      { url: 'https://www.youtube.com', title: 'YouTube (SFP fan archives & reuploads)' },
      { url: 'https://www.deviantart.com', title: 'DeviantArt (SFP creator history & fan art)' },
    ],
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
  {
    id: 'seed_sfp_neverland',
    name: 'Shining False Paradise — Neverland & Locations',
    keys: [
      'neverland',
      'false paradise',
      'oldy house',
      'oldy family home',
      'shining false paradise world',
      'shining false paradise setting',
      'shining false paradise places',
      'sfp world',
      'sfp lore',
    ],
    content:
      'The world of Shining False Paradise is often referred to as Neverland—a deceptively bright, colorful, whimsical, and child-friendly dreamscape masking psychological horror and fatal danger. Its defining aesthetic contrast is a sunny, storybook-like "kid-friendly" surface hiding sinister, predatory, and cannibalistic threats underneath. Key recurring settings include the Oldy Family household (where Oldy, Cloo, and Callcat live together) and the surreal, seemingly safe neighborhood/community spaces patrolled by ordinary-looking figures like Mr. Clock, Darkmoon, and Clearsun. Across early episodes—including the tense pursuit and dread of "No Escape!"—premonitions and glimpses of a grim future crack the illusion, transforming Neverland from a cheerful paradise into a surreal trap of paranoia and survival.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
  {
    id: 'seed_sfp_oldy_family',
    name: 'Shining False Paradise — Oldy Family, Jasper, Hanli & Kkomi',
    keys: [
      'oldy',
      'oldy family',
      'cloo',
      'callcat',
      'jasper',
      'hanli',
      'kkomi',
      'sfp characters',
      'shining false paradise characters',
    ],
    content:
      'Core documented characters from Obi\'s Shining False Paradise universe include:\n• Oldy — The young daughter and focal child protagonist of the Oldy Family, who navigates Neverland\'s unsettling world while trying to survive hidden threats and disturbing premonitions of a grim future.\n• Cloo — The cloud-like father figure of the Oldy Family.\n• Callcat — The mother figure of the Oldy Family household.\n• Jasper — A character linked in SFP lore/summaries to premonitions and uncovering the dark truths and future events hidden beneath Neverland\'s surface.\n• Hanli — A recurring character from Obi\'s SFP universe frequently featured in fan art, discussions, and roleplay cards.\n• Kkomi — Another notable recurring character/OC from Obi\'s SFP world and concept art.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
  {
    id: 'seed_sfp_entities',
    name: 'Shining False Paradise — Vecchioros, Mr. Clock, Darkmoon, Clearsun & Fan OCs',
    keys: [
      'vecchioros',
      'mr. clock',
      'mr clock',
      'darkmoon',
      'dark moon',
      'clearsun',
      'clear sun',
      'miss cerise',
      'pink lady',
      'rose murderer',
      'mr. funshow',
      'mr funshow',
      'dicebat',
      'confetto',
    ],
    content:
      'Prominent ominous entities, antagonists, and wider community OCs in Shining False Paradise:\n• Vecchioros — One of the most iconic canon SFP characters, widely noted as a towering male entity (around 400 cm tall) central to the project\'s darker, uncanny aesthetic.\n• Mr. Clock — Appears friendly or ordinary on the surface of Neverland, but hides darker, sinister/predatory (cannibalistic) intentions beneath the innocent facade.\n• Darkmoon (Dark Moon) — Another core smiling-facade entity tied to the series\' unsettling, predatory twist.\n• Clearsun — Paired thematically with Darkmoon and Mr. Clock as a seemingly cheerful figure concealing dark, violent undertones.\n• Notable Community / Fan-Wiki OCs (distinct from Obi\'s original canon cast): Miss Cerise ("The Pink Lady" / "Rose Murderer", recognized by her umbrella weapon and deceptive ladylike demeanor), Mr. Funshow, Dicebat, and Confetto, plus popular AU/swap iterations across DeviantArt, Castle, and chatbot communities.',
    enabled: true,
    constant: false,
    sourceType: 'seeded',
    createdAt: NOW_SEED,
    updatedAt: NOW_SEED,
    hitCount: 0,
  },
];

/**
 * Ensures any newly introduced seeded Lorebook entries are added to an existing
 * user-saved Lorebook without overwriting edits, researched entries, or hit counts.
 */
export function mergeMissingSeededLorebookEntries(
  existing: LorebookMemoryEntry[]
): LorebookMemoryEntry[] {
  const existingIds = new Set(existing.map((e) => e.id));
  const missing = SEEDED_LOREBOOK_ENTRIES.filter((seed) => !existingIds.has(seed.id));
  if (missing.length === 0) return existing;
  return [...existing, ...missing];
}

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
