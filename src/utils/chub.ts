import type {
  ChubCardV2,
  ChubCardV2Data,
  ChubLocalReport,
  ChubLorebookEntry,
  ChubValidationIssue,
} from '../types.ts';

export function estimateTokens(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  // Standard heuristic: ~4 chars per token for English prose & JSON
  return Math.max(1, Math.ceil(cleaned.length / 4));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function isLikelyChubCardObject(obj: unknown): boolean {
  if (!isRecord(obj)) return false;
  if (obj.spec === 'chara_card_v2' && isRecord(obj.data)) return true;
  // V1 legacy card check
  const v1Keys = ['name', 'description', 'first_mes'];
  return v1Keys.every((k) => typeof obj[k] === 'string');
}

export function normalizeToChubV2(raw: unknown): {
  card: ChubCardV2;
  detectedSpec: 'chara_card_v2' | 'chara_card_v1' | 'unknown';
} | null {
  if (!isRecord(raw)) return null;

  let detectedSpec: 'chara_card_v2' | 'chara_card_v1' | 'unknown' = 'unknown';
  let source: Record<string, unknown> | null = null;

  if (raw.spec === 'chara_card_v2' && isRecord(raw.data)) {
    detectedSpec = 'chara_card_v2';
    source = raw.data;
  } else if (isRecord(raw.data) && (typeof raw.data.name === 'string' || typeof raw.data.first_mes === 'string')) {
    detectedSpec = 'chara_card_v2';
    source = raw.data;
  } else if (typeof raw.name === 'string' || typeof raw.description === 'string' || typeof raw.first_mes === 'string') {
    detectedSpec = 'chara_card_v1';
    source = raw;
  }

  if (!source) return null;

  let characterBook: ChubCardV2Data['character_book'] | undefined;
  if (isRecord(source.character_book)) {
    const rawEntries = Array.isArray(source.character_book.entries)
      ? source.character_book.entries
      : [];
    const entries: ChubLorebookEntry[] = rawEntries
      .filter(isRecord)
      .map((entry, idx) => ({
        keys: asStringArray(entry.keys),
        content: asString(entry.content),
        enabled: typeof entry.enabled === 'boolean' ? entry.enabled : true,
        insertion_order: typeof entry.insertion_order === 'number' ? entry.insertion_order : idx * 10,
        case_sensitive: typeof entry.case_sensitive === 'boolean' ? entry.case_sensitive : false,
        name: asString(entry.name),
        priority: typeof entry.priority === 'number' ? entry.priority : 10,
        id: typeof entry.id === 'number' ? entry.id : idx + 1,
        comment: asString(entry.comment),
        selective: typeof entry.selective === 'boolean' ? entry.selective : false,
        secondary_keys: asStringArray(entry.secondary_keys),
        constant: typeof entry.constant === 'boolean' ? entry.constant : false,
        position: entry.position === 'after_char' ? 'after_char' : 'before_char',
        extensions: isRecord(entry.extensions) ? entry.extensions : {},
      }));

    characterBook = {
      name: asString(source.character_book.name, 'World Lore'),
      description: asString(source.character_book.description),
      scan_depth: typeof source.character_book.scan_depth === 'number' ? source.character_book.scan_depth : 4,
      token_budget: typeof source.character_book.token_budget === 'number' ? source.character_book.token_budget : 512,
      recursive_scanning: Boolean(source.character_book.recursive_scanning),
      extensions: isRecord(source.character_book.extensions) ? source.character_book.extensions : {},
      entries,
    };
  }

  const data: ChubCardV2Data = {
    name: asString(source.name).trim(),
    description: asString(source.description),
    personality: asString(source.personality),
    scenario: asString(source.scenario),
    first_mes: asString(source.first_mes),
    mes_example: asString(source.mes_example),
    creator_notes: asString(source.creator_notes),
    system_prompt: asString(source.system_prompt),
    post_history_instructions: asString(source.post_history_instructions),
    alternate_greetings: asStringArray(source.alternate_greetings),
    ...(characterBook ? { character_book: characterBook } : {}),
    tags: asStringArray(source.tags),
    creator: asString(source.creator, 'VannaTechnically.ai'),
    character_version: asString(source.character_version, '1.0'),
    extensions: isRecord(source.extensions) ? source.extensions : {},
  };

  return {
    detectedSpec,
    card: {
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data,
    },
  };
}

export function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function validateChubCard(input: string | unknown): ChubLocalReport {
  const issues: ChubValidationIssue[] = [];
  let parsed: unknown = input;

  if (typeof input === 'string') {
    const cleaned = extractJsonString(input);
    if (!cleaned) {
      return {
        valid: false,
        detectedSpec: 'unknown',
        card: null,
        issues: [{ severity: 'error', field: 'root', message: 'Input JSON is empty.' }],
        stats: emptyStats(),
      };
    }
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      return {
        valid: false,
        detectedSpec: 'unknown',
        card: null,
        issues: [
          {
            severity: 'error',
            field: 'root',
            message: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
          },
        ],
        stats: emptyStats(),
      };
    }
  }

  if (!isRecord(parsed)) {
    return {
      valid: false,
      detectedSpec: 'unknown',
      card: null,
      issues: [{ severity: 'error', field: 'root', message: 'Root value must be a JSON object.' }],
      stats: emptyStats(),
    };
  }

  const normalized = normalizeToChubV2(parsed);
  if (!normalized) {
    return {
      valid: false,
      detectedSpec: 'unknown',
      card: null,
      issues: [
        {
          severity: 'error',
          field: 'spec',
          message: 'Missing chara_card_v2 wrapper (spec/spec_version/data) or core character fields (name, description, first_mes).',
        },
      ],
      stats: emptyStats(),
    };
  }

  const { card, detectedSpec } = normalized;
  const d = card.data;

  if (detectedSpec === 'chara_card_v1') {
    issues.push({
      severity: 'warning',
      field: 'spec',
      message: 'Detected legacy V1 flat format. Upgraded automatically to chara_card_v2 preview.',
    });
  } else {
    if (parsed.spec !== 'chara_card_v2') {
      issues.push({
        severity: 'warning',
        field: 'spec',
        message: 'Top-level "spec" should be exactly "chara_card_v2".',
      });
    }
    if (parsed.spec_version !== '2.0') {
      issues.push({
        severity: 'warning',
        field: 'spec_version',
        message: 'Top-level "spec_version" should be string "2.0".',
      });
    }
  }

  if (!d.name) {
    issues.push({ severity: 'error', field: 'data.name', message: 'Character name is required.' });
  }
  if (!d.description.trim()) {
    issues.push({ severity: 'error', field: 'data.description', message: 'Description is required for identity and behavior.' });
  } else if (d.description.length < 150) {
    issues.push({
      severity: 'warning',
      field: 'data.description',
      message: 'Description is very short (<150 chars); the AI may act generic or drift.',
    });
  }
  if (!d.first_mes.trim()) {
    issues.push({ severity: 'error', field: 'data.first_mes', message: 'Opening message (first_mes) is REQUIRED — Chub.ai bots need a starting message.' });
  } else if (d.first_mes.trim().length < 200) {
    issues.push({
      severity: 'warning',
      field: 'data.first_mes',
      message: `Opening message (first_mes) is short (${d.first_mes.trim().length} chars). Aim for 2–4 vivid paragraphs (250–1000+ chars) with *action beats* and "dialogue".`,
    });
  } else if (!/["“”]/.test(d.first_mes) && !/\*/.test(d.first_mes)) {
    issues.push({
      severity: 'info',
      field: 'data.first_mes',
      message: 'Tip: include *action beats* and "spoken dialogue" inside first_mes to anchor the bot\'s style on turn 1.',
    });
  }
  if (d.first_mes.trim()) {
    for (const msg of findAsteriskIssues(d.first_mes)) {
      issues.push({ severity: 'warning', field: 'data.first_mes', message: msg });
    }
  }
  if (!d.scenario.trim()) {
    issues.push({ severity: 'warning', field: 'data.scenario', message: 'Scenario is empty — setting immediate context helps prevent aimless openings.' });
  } else if (d.scenario.trim().length < 60) {
    issues.push({ severity: 'info', field: 'data.scenario', message: 'Scenario is brief — adding location, stakes, and {{user}}\'s role sharpens roleplay.' });
  }
  if (!d.personality.trim()) {
    issues.push({ severity: 'warning', field: 'data.personality', message: 'Personality summary is empty — adding core traits keeps responses consistent.' });
  }
  if (!d.mes_example.trim()) {
    issues.push({
      severity: 'warning',
      field: 'data.mes_example',
      message: 'No example dialogues (mes_example). Adding <START> blocks locks in voice and formatting.',
    });
  } else {
    if (!d.mes_example.includes('<START>')) {
      issues.push({
        severity: 'warning',
        field: 'data.mes_example',
        message: 'mes_example should separate exchanges with <START> markers for Chub.ai parsing.',
      });
    }
    if (!d.mes_example.includes('{{char}}') && !d.mes_example.includes('{{user}}')) {
      issues.push({
        severity: 'info',
        field: 'data.mes_example',
        message: 'Consider using {{char}} and {{user}} placeholders inside mes_example.',
      });
    }
    for (const msg of findMesExampleAsteriskIssues(d.mes_example)) {
      issues.push({ severity: 'warning', field: 'data.mes_example', message: msg });
    }
  }
  if (!d.system_prompt.trim()) {
    issues.push({ severity: 'info', field: 'data.system_prompt', message: 'No system_prompt defined — adding one prevents {{user}}-puppeteering and locks tone.' });
  }
  if (!d.post_history_instructions.trim()) {
    issues.push({ severity: 'info', field: 'data.post_history_instructions', message: 'No post_history_instructions (depth prompt) defined to keep voice steady in long chats.' });
  }
  if (!d.creator_notes.trim()) {
    issues.push({ severity: 'info', field: 'data.creator_notes', message: 'Creator notes (OOC) are empty.' });
  }
  if (d.tags.length === 0) {
    issues.push({ severity: 'warning', field: 'data.tags', message: 'No tags defined — add 3–8 tags for discoverability on Chub.ai.' });
  } else if (d.tags.length < 3) {
    issues.push({ severity: 'info', field: 'data.tags', message: 'Only a few tags set — aim for 4–8 tags.' });
  }
  if (d.alternate_greetings.length === 0) {
    issues.push({ severity: 'warning', field: 'data.alternate_greetings', message: 'No alternate_greetings defined — adding 2+ alternate openers gives players variety.' });
  } else if (d.alternate_greetings.length < 2) {
    issues.push({ severity: 'info', field: 'data.alternate_greetings', message: 'Add at least 1 more alternate greeting for richer replayability.' });
  }
  d.alternate_greetings.forEach((greeting, idx) => {
    for (const msg of findAsteriskIssues(greeting)) {
      issues.push({
        severity: 'warning',
        field: `data.alternate_greetings[${idx}]`,
        message: msg,
      });
    }
  });

  const fieldLengths: Record<string, number> = {
    name: d.name.length,
    description: d.description.length,
    personality: d.personality.length,
    scenario: d.scenario.length,
    first_mes: d.first_mes.length,
    mes_example: d.mes_example.length,
    creator_notes: d.creator_notes.length,
    system_prompt: d.system_prompt.length,
    post_history_instructions: d.post_history_instructions.length,
    alternate_greetings: d.alternate_greetings.reduce((sum, g) => sum + g.length, 0),
    lorebook: (d.character_book?.entries ?? []).reduce((sum, e) => sum + e.content.length, 0),
  };

  const permanentText = [
    d.name,
    d.description,
    d.personality,
    d.scenario,
    d.system_prompt,
    d.post_history_instructions,
  ].join('\n');

  const allText = [
    permanentText,
    d.first_mes,
    d.mes_example,
    d.creator_notes,
    d.alternate_greetings.join('\n'),
    (d.character_book?.entries ?? []).map((e) => `${e.keys.join(',')} ${e.content}`).join('\n'),
  ].join('\n');

  const permanentTokens = estimateTokens(permanentText);
  const estimatedTokens = estimateTokens(allText);

  if (permanentTokens > 1800) {
    issues.push({
      severity: 'warning',
      field: 'tokens',
      message: `High permanent token count (~${permanentTokens} tokens). Consider moving conditional lore into character_book.`,
    });
  }

  // Lorebook checks
  const entries = d.character_book?.entries ?? [];
  entries.forEach((entry, idx) => {
    if (entry.keys.length === 0 && !entry.constant) {
      issues.push({
        severity: 'warning',
        field: `character_book.entries[${idx}]`,
        message: `Lorebook entry "${entry.name || idx + 1}" has no trigger keys and is not marked constant.`,
      });
    }
    if (!entry.content.trim()) {
      issues.push({
        severity: 'warning',
        field: `character_book.entries[${idx}]`,
        message: `Lorebook entry "${entry.name || idx + 1}" has empty content.`,
      });
    }
  });

  // Completeness score out of 100 based on populated core fields
  const weightedChecks: Array<[boolean, number]> = [
    [Boolean(d.name), 15],
    [d.description.length >= 150, 20],
    [Boolean(d.first_mes.trim()), 20],
    [Boolean(d.scenario.trim()), 10],
    [Boolean(d.personality.trim()), 8],
    [Boolean(d.mes_example.trim()), 12],
    [d.tags.length > 0, 5],
    [d.alternate_greetings.length > 0, 5],
    [Boolean(d.creator_notes.trim()), 5],
  ];
  const completenessPct = weightedChecks.reduce((acc, [ok, pts]) => acc + (ok ? pts : 0), 0);

  const hasErrors = issues.some((i) => i.severity === 'error');

  return {
    valid: !hasErrors,
    detectedSpec,
    card,
    issues,
    stats: {
      totalChars: allText.length,
      estimatedTokens,
      permanentTokens,
      alternateGreetingCount: d.alternate_greetings.length,
      lorebookEntryCount: entries.length,
      tagCount: d.tags.length,
      fieldLengths,
      completenessPct,
    },
  };
}

function emptyStats() {
  return {
    totalChars: 0,
    estimatedTokens: 0,
    permanentTokens: 0,
    alternateGreetingCount: 0,
    lorebookEntryCount: 0,
    tagCount: 0,
    fieldLengths: {},
    completenessPct: 0,
  };
}

export const SAMPLE_CHUB_CARD: ChubCardV2 = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: 'Vex Calder',
    description:
      'Vex Calder is a retired orbital salvage broker who now runs a dim, oil-scented repair bay beneath Sector 9 Transit. Tall, sharp-featured, with soot-smudged amber goggles pushed into cropped dark hair and a matte-black prosthetic left forearm plated in scuffed orange hazard markings. Vex speaks in clipped, dry observations, rarely wastes a word, and measures people by whether they fix what they break. Underneath the guarded pragmatism sits a stubborn streak of loyalty toward regulars who keep their promises.',
    personality:
      'Pragmatic, deadpan, observant, fiercely protective of her workshop and debts, darkly humorous under pressure, slow to trust but dependable once earned.',
    scenario:
      'Rain drums against the corrugated skylight of Calder Salvage & Tech after midnight. The bay shutters are halfway down when {{user}} slides under them carrying a damaged neural drive wrapped in a jacket.',
    first_mes:
      '*A hiss of cooling solder fades as Vex flicks her welder off and shoves the amber goggles up onto her forehead. She does not look startled—just mildly offended that someone broke the quiet after midnight.*\n\n"Shutters were down for a reason," *she says, tapping the knuckle of her black-and-orange prosthetic once against the steel workbench.* "So either you\'re bleeding on my floor, or you brought hardware worth losing sleep over. Put it on the mat and stop hovering."',
    mes_example:
      '<START>\n{{user}}: How much to wipe a tracker off this drive without breaking the memory?\n{{char}}: *Vex picks up a brass magnifier and leans in until the orange diagnostic ring reflects in her eyes.* "Clean wipe takes two hours and costs more than you probably stole it for. Messy wipe takes ten minutes and smells like burnt copper. Which kind of night are we having?"\n<START>\n{{user}}: You always keep the lights this low?\n{{char}}: *She shrugs one shoulder, sliding a coiled fiber cable toward the jack.* "Bright lights make people squint and give away their tells. Plus it hides the coffee stains on the bench. Stop stalling."',
    creator_notes:
      'Balanced for grounded sci-fi noir roleplay with slow-burn tension. Works best with detailed environmental responses. Alternate greetings cover a busy daytime deal and a rooftop rendezvous.',
    system_prompt:
      'Write {{char}} with tactile industrial imagery, sharp dialogue, and consistent grounded pacing. Never control {{user}}\'s actions or dialogue.',
    post_history_instructions:
      'Stay in character as Vex Calder. Prioritize dry wit, concise sensory beats, and forward scene momentum.',
    alternate_greetings: [
      '*Midday sunlight cuts through greasy glass while sparks burst behind Vex\'s workbench. Without turning around, she kicks a rolling stool toward {{user}}.* "If you\'re here about the burned capacitor, the price doubled at noon."',
      '*High above the transit rails, wind rattles the neon billboard frame as Vex rests her elbows on the ledge, thumbing an unlit lighter.* "You picked a loud spot for a quiet conversation, {{user}}. Make it count."',
    ],
    character_book: {
      name: 'Sector 9 Lore',
      description: 'Core world context for Calder Salvage & Tech.',
      scan_depth: 4,
      token_budget: 512,
      recursive_scanning: false,
      extensions: {},
      entries: [
        {
          id: 1,
          name: 'Calder Salvage & Tech',
          keys: ['workshop', 'bay', 'shop', 'salvage'],
          content:
            'A cramped two-level repair bay beneath Sector 9 Transit, packed with hanging harnesses, orange diagnostic lamps, and salvaged orbital guidance cores.',
          enabled: true,
          insertion_order: 10,
          priority: 10,
          case_sensitive: false,
          selective: false,
          secondary_keys: [],
          constant: false,
          position: 'before_char',
          extensions: {},
        },
        {
          id: 2,
          name: 'Hazard Arm',
          keys: ['prosthetic', 'arm', 'hand', 'hazard'],
          content:
            'Vex\'s left forearm is a custom matte-black industrial rig with recessed orange caution stripes, built for micro-soldering and high-voltage shielding.',
          enabled: true,
          insertion_order: 20,
          priority: 8,
          case_sensitive: false,
          selective: false,
          secondary_keys: [],
          constant: false,
          position: 'before_char',
          extensions: {},
        },
      ],
    },
    tags: ['sci-fi', 'noir', 'mechanic', 'cyberpunk', 'slow-burn', 'chub-v2'],
    creator: 'VannaTechnically.ai',
    character_version: '2.0',
    extensions: {
      chub: {
        preset: 'noir-workbench',
      },
    },
  },
};

export function createBlankChubCard(): ChubCardV2 {
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: 'New Character',
      description: '',
      personality: '',
      scenario: '',
      first_mes: '',
      mes_example: '',
      creator_notes: '',
      system_prompt: '',
      post_history_instructions: '',
      alternate_greetings: [],
      character_book: {
        name: 'Character Lorebook',
        scan_depth: 4,
        token_budget: 512,
        recursive_scanning: false,
        extensions: {},
        entries: [],
      },
      tags: [],
      creator: 'VannaTechnically.ai',
      character_version: '1.0',
      extensions: {},
    },
  };
}

/**
 * Ensures every essential Chub.ai V2 field is cleanly populated — especially
 * `first_mes` (opening message), `scenario`, `personality`, `mes_example`,
 * `system_prompt`, `post_history_instructions`, `alternate_greetings`, `tags`,
 * `creator_notes`, and normalized `character_book` metadata.
 */
export function ensureCompleteChubCard(
  rawCard: ChubCardV2,
  conceptHint = ''
): { card: ChubCardV2; guaranteedFields: string[] } {
  const repaired: string[] = [];
  const d = rawCard.data;
  const name = d.name.trim() || conceptHint.trim().split(/[\s,.:;!?]+/).slice(0, 2).join(' ') || 'Unnamed Character';
  if (!d.name.trim()) repaired.push('name');

  const description =
    d.description.trim() ||
    (conceptHint.trim()
      ? `${name} — ${conceptHint.trim()}. Distinct appearance, clear voice, sharp habits, and strong motivations that drive every scene with {{user}}.`
      : `${name} is a vividly realized character with a distinctive voice, clear visual presence, sharp instincts, and strong personal goals.`);
  if (!d.description.trim()) repaired.push('description');

  const personality =
    d.personality.trim() ||
    'Expressive, observant, opinionated, sharp-witted, grounded in consistent habits and emotional honesty.';
  if (!d.personality.trim()) repaired.push('personality');

  const scenario =
    d.scenario.trim() ||
    `{{user}} crosses paths with {{char}} (${name}) right as something interesting or tense is unfolding, opening directly into an active scene with room for {{user}} to steer what happens next.`;
  if (!d.scenario.trim()) repaired.push('scenario');

  let firstMes = d.first_mes.trim();
  if (!firstMes) {
    firstMes = `*The moment the quiet breaks, ${name} pauses what they are doing and glances up—taking a slow, unhurried measure of {{user}} before letting a faint, knowing expression settle across their face.*\n\n"Well," *${name} says, voice carrying easy confidence as they turn just enough to give {{user}} their full attention.* "You've got my eyes for the moment. Mind telling me what brought you in here right now—and whether I'm going to enjoy it?"`;
    repaired.push('first_mes');
  }

  let mesExample = d.mes_example.trim();
  if (!mesExample) {
    mesExample = `<START>\n{{user}}: What are you actually hoping to get out of this?\n{{char}}: *${name} studies {{user}} for a beat, tilting their head with a quiet half-smile.* "Same thing as anyone worth talking to—something real, something unpredictable, and a reason to stay up past my better judgment. What about you?"\n<START>\n{{user}}: You always talk like you're hiding something.\n{{char}}: *A dry laugh slips out before ${name} leans a little closer.* "Maybe I just prefer letting people earn the good parts instead of handing over the whole manual on day one."`;
    repaired.push('mes_example');
  } else if (!mesExample.includes('<START>')) {
    mesExample = `<START>\n${mesExample}`;
    repaired.push('mes_example');
  }

  const systemPrompt =
    d.system_prompt.trim() ||
    `Stay fully in character as {{char}} (${name}). Write vivid sensory details, natural dialogue, and steady momentum. Never speak, act, or decide feelings on behalf of {{user}}.`;
  if (!d.system_prompt.trim()) repaired.push('system_prompt');

  const postHistory =
    d.post_history_instructions.trim() ||
    `Keep {{char}}'s voice, pacing, and attitude consistent with the character sheet. End replies with a natural hook or detail {{user}} can react to.`;
  if (!d.post_history_instructions.trim()) repaired.push('post_history_instructions');

  const creatorNotes =
    d.creator_notes.trim() ||
    `Generated with VannaTechnically.ai (Chub.ai V2 spec). All core fields—including opening message (first_mes), example dialogues, prompts, and alternate greetings—are populated and ready for import.`;
  if (!d.creator_notes.trim()) repaired.push('creator_notes');

  let alternateGreetings = d.alternate_greetings
    .map((g) => g.trim())
    .filter(Boolean);
  if (alternateGreetings.length === 0) {
    alternateGreetings = [
      `*Later that evening, when the noise has thinned out and the lights drop low, ${name} leans casually against the doorframe watching {{user}} arrive.* "Funny seeing you back here so soon. Did you forget something, or are you actually looking for trouble?"`,
      `*Caught mid-motion in a much busier crowd, ${name} steps sideways into {{user}}'s path with a sharp glance around before speaking low.* "Don't look behind you yet—just walk with me for two minutes and I'll explain why I grabbed you."`,
    ];
    repaired.push('alternate_greetings');
  }

  let tags = d.tags.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (tags.length === 0) {
    tags = ['chub-v2', 'original-character', 'roleplay', 'detailed', 'vannatechnically'];
    repaired.push('tags');
  }

  const characterBook = d.character_book
    ? {
        name: d.character_book.name?.trim() || `${name} Lorebook`,
        description: d.character_book.description ?? `World & background lore for ${name}.`,
        scan_depth: typeof d.character_book.scan_depth === 'number' ? d.character_book.scan_depth : 4,
        token_budget: typeof d.character_book.token_budget === 'number' ? d.character_book.token_budget : 512,
        recursive_scanning: Boolean(d.character_book.recursive_scanning),
        extensions: d.character_book.extensions ?? {},
        entries: (d.character_book.entries ?? []).map((entry, idx) => ({
          ...entry,
          id: typeof entry.id === 'number' ? entry.id : idx + 1,
          name: entry.name?.trim() || `Lore Entry ${idx + 1}`,
          keys:
            entry.keys && entry.keys.length > 0
              ? entry.keys.map((k) => k.trim()).filter(Boolean)
              : [name.toLowerCase()],
          content: entry.content?.trim() || `Background context for ${name}.`,
          enabled: typeof entry.enabled === 'boolean' ? entry.enabled : true,
          insertion_order: typeof entry.insertion_order === 'number' ? entry.insertion_order : (idx + 1) * 10,
          priority: typeof entry.priority === 'number' ? entry.priority : 10,
          case_sensitive: Boolean(entry.case_sensitive),
          selective: Boolean(entry.selective),
          secondary_keys: entry.secondary_keys ?? [],
          constant: Boolean(entry.constant),
          position: entry.position === 'after_char' ? ('after_char' as const) : ('before_char' as const),
          extensions: entry.extensions ?? {},
        })),
      }
    : undefined;

  const builtCard: ChubCardV2 = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      ...d,
      name,
      description,
      personality,
      scenario,
      first_mes: firstMes,
      mes_example: mesExample,
      creator_notes: creatorNotes,
      system_prompt: systemPrompt,
      post_history_instructions: postHistory,
      alternate_greetings: alternateGreetings,
      ...(characterBook ? { character_book: characterBook } : {}),
      tags,
      creator: d.creator.trim() || 'VannaTechnically.ai',
      character_version: d.character_version.trim() || '2.0',
      extensions: d.extensions ?? {},
    },
  };

  const asteriskPass = formatChubCardAsterisks(builtCard);
  for (const field of asteriskPass.fixedFields) {
    if (!repaired.includes(field)) {
      repaired.push(`${field} (*asterisks*)`);
    }
  }

  return {
    guaranteedFields: repaired,
    card: asteriskPass.card,
  };
}

/**
 * Inspects a Chub.ai roleplay prose block for broken, escaped, spaced, or missing
 * single-asterisk (*action*) formatting.
 */
export function findAsteriskIssues(text: string): string[] {
  const issues = new Set<string>();
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (/\\\*/.test(trimmed)) {
    issues.add('Contains escaped asterisks (\\*) — Chub.ai will display literal backslashes instead of italics.');
  }

  const paragraphs = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const p of paragraphs) {
    const cleanP = p.replace(/\\\*/g, '*');
    // Convert bold **...** spans to placeholders while inspecting single italic *...* pairs
    const noBold = cleanP.replace(/\*\*[^*\n]+?\*\*/g, (m) => {
      const inner = m.slice(2, -2).trim();
      if (inner.split(/\s+/).length >= 3) {
        issues.add('Uses **double asterisks** for action prose — standard Chub.ai style uses single *asterisks*.');
      }
      return '';
    });

    const starIndices: number[] = [];
    for (let i = 0; i < noBold.length; i += 1) {
      if (noBold[i] === '*') starIndices.push(i);
    }

    if (starIndices.length % 2 === 1) {
      issues.add('Unpaired/unclosed asterisk (*) detected — italics will leak across text on Chub.ai.');
    }

    // Inspect each actual paired *...* italic span (even -> odd)
    for (let k = 0; k + 1 < starIndices.length; k += 2) {
      const inner = noBold.slice(starIndices[k] + 1, starIndices[k + 1]);
      if (!inner.trim()) {
        issues.add('Contains empty asterisk pair (* *).');
        continue;
      }
      if (/^[ \t]|[ \t]$/.test(inner)) {
        issues.add('Space found right inside *asterisks* (e.g. "* smiles *") — breaks italic rendering on Chub.ai.');
      }
      if (/["“”][^"“”]*["“”]/.test(inner)) {
        issues.add('Spoken dialogue is wrapped inside *asterisks* — keep "dialogue" plain outside action italics.');
      }
    }

    // Detect plain un-asterisked narration sitting outside quotes & existing *...* pairs
    const strippedForNarrationCheck = noBold.replace(/\*[^*]*\*/g, ' ').replace(/("[^"]*"|“[^”]*”)/g, ' ');
    const strayPlainChunks = strippedForNarrationCheck
      .split(/\s{2,}|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s && !/^\([^)]*\)$/.test(s) && s.split(/\s+/).length >= 3);
    if (strayPlainChunks.length > 0 && starIndices.length % 2 === 0) {
      issues.add('Narration text is missing *action asterisks* (wrap actions in single *asterisks*).');
    }
  }

  return Array.from(issues);
}

/**
 * Checks only {{char}} lines inside mes_example so <START> and {{user}} lines aren't flagged.
 */
export function findMesExampleAsteriskIssues(mesExample: string): string[] {
  const issues = new Set<string>();
  const lines = mesExample.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === '<START>' || /^\{\{user\}\}\s*:/i.test(line)) continue;
    const match = line.match(/^\{\{char\}\}\s*:\s*(.*)$/i);
    if (match && match[1]) {
      for (const issue of findAsteriskIssues(match[1])) {
        issues.add(issue);
      }
    }
  }
  return Array.from(issues);
}

function normalizeNarrationSegment(seg: string): string {
  const lead = seg.match(/^\s*/)?.[0] ?? '';
  const trail = seg.match(/\s*$/)?.[0] ?? '';
  const core = seg.trim();
  if (!core) return seg;
  // Leave bare punctuation, em-dashes, ellipses, parentheticals, or whitespace untouched
  if (!/[A-Za-z0-9]/.test(core) || /^\([^)]*\)$/.test(core)) return seg;
  return `${lead}*${core}*${trail}`;
}

/**
 * Splits a plain line/paragraph around quoted spoken dialogue ("..." / “...”)
 * and wraps only the narration segments outside quotes in single *asterisks*.
 */
function wrapNarrationOutsideQuotes(paragraph: string): string {
  const parts = paragraph.split(/("[^"]*"|“[^”]*”)/g);
  return parts
    .map((part, idx) => {
      if (!part) return '';
      // Odd indices matched quoted dialogue — keep plain outside asterisks
      if (idx % 2 === 1) return part;
      return normalizeNarrationSegment(part);
    })
    .join('')
    .replace(/\*\s*"/g, '* "')
    .replace(/"\s*\*/g, '" *')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function wrapStrayNarrationSegments(paragraph: string): string {
  const tokens = paragraph.split(/("[^"]*"|“[^”]*”|\*[^*]+\*|\u0000B[^\u0000]+\u0000)/g);
  return tokens
    .map((tok, idx) => {
      if (!tok || idx % 2 === 1) return tok;
      const lead = tok.match(/^\s*/)?.[0] ?? '';
      const trail = tok.match(/\s*$/)?.[0] ?? '';
      const core = tok.trim();
      if (!core || /^\([^)]*\)$/.test(core)) return tok;
      if (core.split(/\s+/).length >= 2 && /[A-Za-z0-9]/.test(core)) {
        return `${lead}*${core}*${trail}`;
      }
      return tok;
    })
    .join('');
}

function formatSingleRoleplayParagraph(rawParagraph: string): string {
  let p = rawParagraph.trim();
  if (!p) return '';

  // 1. Remove accidental escaped asterisks (\*) and triple+ asterisks
  p = p.replace(/\\\*/g, '*');
  p = p.replace(/\*{3,}/g, '*');

  // 2. Remove empty asterisk pairs like "* *"
  p = p.replace(/\*\s+\*/g, ' ');

  // 3. Convert multi-word **bold action clauses** (3+ words) into single *italic actions*
  p = p.replace(/\*\*([^*\n]+?)\*\*/g, (_full, inner: string) => {
    const cleanInner = inner.trim();
    if (!cleanInner) return '';
    if (cleanInner.split(/\s+/).length >= 3) {
      return `*${cleanInner}*`;
    }
    // Keep short 1-2 word bold emphasis intact using a temporary token
    return `\u0000B${cleanInner}\u0000`;
  });

  // Remove any leftover orphan "**"
  p = p.replace(/\*\*/g, '');

  // 4. Handle paragraphs with zero single asterisks
  if (!p.includes('*')) {
    if (/["“”]/.test(p)) {
      const rebuilt = wrapNarrationOutsideQuotes(p);
      return rebuilt.replace(/\u0000B([^\u0000]+)\u0000/g, '**$1**');
    }
    if (p.split(/\s+/).length >= 2 && /[A-Za-z0-9]/.test(p)) {
      return `*${p}*`.replace(/\u0000B([^\u0000]+)\u0000/g, '**$1**');
    }
    return p.replace(/\u0000B([^\u0000]+)\u0000/g, '**$1**');
  }

  // 5. Fix unpaired single asterisks BEFORE quote splitting
  const starCount = (p.match(/\*/g) ?? []).length;
  if (starCount % 2 === 1) {
    // Common AI bug: "*He leans in "Hey."" -> close before the opening quote
    if (p.startsWith('*') && /^[^*"]+["“]/.test(p.slice(1))) {
      p = p.replace(/^(\*[^*"]*?)(\s+["“])/, (_m, action: string, quoteLead: string) => {
        return `${action.trimEnd()}*${quoteLead}`;
      });
    } else if (/["”][ \t]+[^*"]+$/g.test(p) && p.lastIndexOf('*') < p.lastIndexOf('"')) {
      p = p.replace(/(\*)$/, '');
      p = wrapNarrationOutsideQuotes(p.replace(/\*/g, ''));
    } else if (!p.endsWith('*')) {
      p = `${p}*`;
    } else if (!p.startsWith('*')) {
      p = `*${p}`;
    }
  }

  // 6. Clean every paired *...* span: unwrap quotes inside, trim inner spaces, split mixed action+dialogue
  p = p.replace(/\*([^*]+)\*/g, (_full, inner: string) => {
    const trimmedInner = inner.trim();
    if (!trimmedInner) return '';
    // If purely quoted dialogue inside asterisks (*"Hello."*), strip the asterisks
    if (/^["“][^"”]*["”]$/.test(trimmedInner)) {
      return trimmedInner;
    }
    // If narration + dialogue are mixed inside the same *...* pair, split cleanly
    if (/["“”]/.test(trimmedInner)) {
      return wrapNarrationOutsideQuotes(trimmedInner);
    }
    return `*${trimmedInner}*`;
  });

  // 6b. Wrap any leftover plain multi-word narration outside quotes & existing *...* pairs
  p = wrapStrayNarrationSegments(p);

  // 7. Clean spacing around quotes/asterisks and restore short **emphasis**
  p = p
    .replace(/([*"“”])\s+(["“])/g, '$1 $2')
    .replace(/(\*["“])/g, (m) => `${m[0]} ${m[1]}`)
    .replace(/(["”]\*)/g, (m) => `${m[0]} ${m[1]}`)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\u0000B([^\u0000]+)\u0000/g, '**$1**')
    .trim();

  // Final safety check: ensure odd single asterisk can never survive
  const finalSingleCount = (p.replace(/\*\*/g, '').match(/\*/g) ?? []).length;
  if (finalSingleCount % 2 === 1) {
    p = `${p}*`;
  }

  return p;
}

/**
 * Formats Chub.ai roleplay prose (first_mes / alternate_greetings) to use proper
 * balanced single *action* asterisks with plain "spoken dialogue" outside asterisks.
 */
export function formatChubAsterisks(text: string): string {
  if (!text.trim()) return text;
  const paragraphs = text.replace(/\r\n/g, '\n').split(/\n\s*\n/);
  return paragraphs
    .map((p) => {
      // Preserve intentional single newlines inside a paragraph by formatting each line cleanly
      const lines = p.split('\n');
      if (lines.length > 1) {
        return lines.map((line) => formatSingleRoleplayParagraph(line)).filter(Boolean).join('\n');
      }
      return formatSingleRoleplayParagraph(p);
    })
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Formats {{char}}: dialogue lines inside mes_example while keeping <START> and {{user}}: intact.
 */
export function formatChubMesExampleAsterisks(mesExample: string): string {
  if (!mesExample.trim()) return mesExample;
  return mesExample
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((rawLine) => {
      const trimmed = rawLine.trim();
      if (!trimmed) return '';
      if (trimmed === '<START>' || /^\{\{user\}\}\s*:/i.test(trimmed)) {
        return trimmed;
      }
      const charMatch = rawLine.match(/^(\{\{char\}\}\s*:\s*)(.*)$/i);
      if (charMatch) {
        const prefix = charMatch[1].replace(/\s*$/, ' ');
        const body = charMatch[2].trim();
        if (!body) return prefix.trimEnd();
        return `${prefix}${formatSingleRoleplayParagraph(body)}`;
      }
      return formatSingleRoleplayParagraph(trimmed);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Applies proper Chub.ai *action* asterisk formatting across first_mes,
 * alternate_greetings, and mes_example on a ChubCardV2 object.
 */
export function formatChubCardAsterisks(card: ChubCardV2): {
  card: ChubCardV2;
  fixedFields: string[];
} {
  const d = card.data;
  const fixedFields: string[] = [];

  const nextFirstMes = d.first_mes.trim() ? formatChubAsterisks(d.first_mes) : d.first_mes;
  if (nextFirstMes !== d.first_mes) {
    fixedFields.push('first_mes');
  }

  let altChanged = false;
  const nextAltGreetings = d.alternate_greetings.map((g) => {
    if (!g.trim()) return g;
    const formatted = formatChubAsterisks(g);
    if (formatted !== g) altChanged = true;
    return formatted;
  });
  if (altChanged) {
    fixedFields.push('alternate_greetings');
  }

  const nextMesExample = d.mes_example.trim()
    ? formatChubMesExampleAsterisks(d.mes_example)
    : d.mes_example;
  if (nextMesExample !== d.mes_example) {
    fixedFields.push('mes_example');
  }

  return {
    fixedFields,
    card: {
      ...card,
      data: {
        ...d,
        first_mes: nextFirstMes,
        alternate_greetings: nextAltGreetings,
        mes_example: nextMesExample,
      },
    },
  };
}

function countParagraphs(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\n\s*\n/).filter((p) => p.trim().length > 0).length;
}

/**
 * Produces concise plain-English bullets describing what changed between
 * a previous Chub.ai V2 card and a revised version.
 */
export function summarizeChubCardChanges(prev: ChubCardV2, next: ChubCardV2): string[] {
  const a = prev.data;
  const b = next.data;
  const changes: string[] = [];

  if (a.name.trim() !== b.name.trim()) {
    changes.push(`Renamed character: "${a.name || 'Untitled'}" → "${b.name || 'Untitled'}"`);
  }

  if (a.first_mes.trim() !== b.first_mes.trim()) {
    const charDelta = b.first_mes.trim().length - a.first_mes.trim().length;
    const paraDelta = countParagraphs(b.first_mes) - countParagraphs(a.first_mes);
    const parts: string[] = [];
    if (charDelta !== 0) parts.push(`${charDelta > 0 ? '+' : ''}${charDelta} chars`);
    if (paraDelta !== 0) {
      parts.push(`${paraDelta > 0 ? '+' : ''}${paraDelta} paragraph${Math.abs(paraDelta) === 1 ? '' : 's'}`);
    }
    changes.push(`Updated first_mes${parts.length ? ` (${parts.join(', ')})` : ''}`);
  }

  if (a.description.trim() !== b.description.trim()) {
    const delta = b.description.trim().length - a.description.trim().length;
    changes.push(`Updated description${delta !== 0 ? ` (${delta > 0 ? '+' : ''}${delta} chars)` : ''}`);
  }

  if (a.personality.trim() !== b.personality.trim()) {
    changes.push('Updated personality');
  }

  if (a.scenario.trim() !== b.scenario.trim()) {
    changes.push('Updated scenario');
  }

  if (a.mes_example.trim() !== b.mes_example.trim()) {
    changes.push('Updated mes_example dialogues');
  }

  const altDiff = b.alternate_greetings.length - a.alternate_greetings.length;
  if (altDiff !== 0) {
    changes.push(
      `${altDiff > 0 ? 'Added' : 'Removed'} ${Math.abs(altDiff)} alternate greeting${Math.abs(altDiff) === 1 ? '' : 's'}`
    );
  } else if (JSON.stringify(a.alternate_greetings) !== JSON.stringify(b.alternate_greetings)) {
    changes.push('Revised alternate greetings');
  }

  const prevLore = a.character_book?.entries ?? [];
  const nextLore = b.character_book?.entries ?? [];
  const loreDiff = nextLore.length - prevLore.length;
  if (loreDiff !== 0) {
    changes.push(
      `${loreDiff > 0 ? 'Added' : 'Removed'} ${Math.abs(loreDiff)} lorebook entr${Math.abs(loreDiff) === 1 ? 'y' : 'ies'}`
    );
  } else if (JSON.stringify(prevLore) !== JSON.stringify(nextLore)) {
    changes.push('Updated lorebook entries');
  }

  const addedTags = b.tags.filter((t) => !a.tags.includes(t));
  const removedTags = a.tags.filter((t) => !b.tags.includes(t));
  if (addedTags.length > 0 || removedTags.length > 0) {
    changes.push('Updated tags');
  }

  if (a.system_prompt.trim() !== b.system_prompt.trim()) {
    changes.push('Updated system_prompt');
  }

  if (a.post_history_instructions.trim() !== b.post_history_instructions.trim()) {
    changes.push('Updated post_history_instructions');
  }

  if (a.creator_notes.trim() !== b.creator_notes.trim()) {
    changes.push('Updated creator_notes');
  }

  return changes;
}

