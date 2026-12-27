import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEEDED_LOREBOOK_ENTRIES,
  exportLorebookAsChubBook,
  extractResearchKeywords,
  formatLorebookForSystemPrompt,
  isSafeHttpUrl,
  matchLorebookEntries,
  mergeMissingSeededLorebookEntries,
  parseStructuredResearchResponse,
  sanitizeWebSources,
  upsertLorebookEntry,
} from './lorebook';

test('comes pre-seeded with Pokémon, Burgerkiss, and Chub.ai V2 knowledge', () => {
  const names = SEEDED_LOREBOOK_ENTRIES.map((e) => e.name.toLowerCase());
  assert.ok(names.some((n) => n.includes('pokémon')));
  assert.ok(names.some((n) => n.includes('burgerkiss')));
  assert.ok(names.some((n) => n.includes('chub')));
});

test('matches lorebook entries dynamically when keywords are mentioned', () => {
  const pokeMatches = matchLorebookEntries('build me a team with pikachu and charizard', SEEDED_LOREBOOK_ENTRIES);
  assert.equal(pokeMatches.some((e) => e.id === 'seed_pokemon'), true);

  const bkMatches = matchLorebookEntries('who is burgerkiss the artist?', SEEDED_LOREBOOK_ENTRIES);
  assert.equal(bkMatches.some((e) => e.id === 'seed_burgerkiss'), true);

  const noMatch = matchLorebookEntries('how do I boil pasta cleanly?', SEEDED_LOREBOOK_ENTRIES);
  assert.equal(noMatch.length, 0);

  const sfpMatches = matchLorebookEntries(
    'tell me about Vecchioros, Oldy, Neverland, and No Escape in Shining False Paradise',
    SEEDED_LOREBOOK_ENTRIES
  );
  assert.ok(sfpMatches.some((e) => e.id === 'seed_sfp_overview'));
  assert.ok(sfpMatches.some((e) => e.id === 'seed_sfp_neverland'));
  assert.ok(sfpMatches.some((e) => e.id === 'seed_sfp_oldy_family'));
  assert.ok(sfpMatches.some((e) => e.id === 'seed_sfp_entities'));
});

test('mergeMissingSeededLorebookEntries adds new seeds while preserving existing entries', () => {
  const oldSaved = SEEDED_LOREBOOK_ENTRIES.filter((e) => e.id === 'seed_pokemon').map((e) => ({
    ...e,
    hitCount: 7,
  }));
  const merged = mergeMissingSeededLorebookEntries(oldSaved);
  assert.equal(merged.length, SEEDED_LOREBOOK_ENTRIES.length);
  assert.equal(merged.find((e) => e.id === 'seed_pokemon')?.hitCount, 7);
  assert.ok(merged.some((e) => e.id === 'seed_sfp_overview'));
});

test('respects disabled entries and constant entries', () => {
  const list = [
    {
      ...SEEDED_LOREBOOK_ENTRIES[0],
      enabled: false,
    },
    {
      id: 'const_1',
      name: 'House Rule',
      keys: [],
      content: 'Always be sharp.',
      enabled: true,
      constant: true,
      sourceType: 'manual' as const,
      createdAt: 1,
      updatedAt: 1,
      hitCount: 0,
    },
  ];
  const matched = matchLorebookEntries('pikachu hello', list);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, 'const_1');
});

test('parses structured research response and merges upsert keys', () => {
  const raw = 'TITLE: Undertale\nKEYS: undertale, sans, toby fox, papyrus\nSUMMARY: Undertale is a 2015 RPG created by Toby Fox featuring bullet-hell combat and mercy mechanics.';
  const parsed = parseStructuredResearchResponse(raw, 'undertale game');
  assert.equal(parsed.name, 'Undertale');
  assert.ok(parsed.keys.includes('sans'));
  assert.ok(parsed.content.includes('Toby Fox'));

  const once = upsertLorebookEntry(SEEDED_LOREBOOK_ENTRIES, {
    ...parsed,
    enabled: true,
    sourceType: 'researched',
    sources: [{ url: 'https://undertale.com', title: 'Undertale' }],
  });
  const twice = upsertLorebookEntry(once, {
    name: 'Undertale',
    keys: ['deltarune'],
    content: 'Updated Undertale summary.',
    enabled: true,
    sourceType: 'researched',
    sources: [{ url: 'https://deltarune.com', title: 'Deltarune' }],
  });
  assert.equal(twice.length, once.length);
  const entry = twice.find((e) => e.name === 'Undertale')!;
  assert.ok(entry.keys.includes('sans'));
  assert.ok(entry.keys.includes('deltarune'));
  assert.equal(entry.sources?.length, 2);
});

test('filters unsafe URLs from web citations', () => {
  assert.equal(isSafeHttpUrl('https://example.com/page'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  const safe = sanitizeWebSources([
    { url: 'https://example.com', title: 'OK' },
    { url: 'javascript:alert(1)', title: 'Bad' },
    { url: 'https://example.com', title: 'Dup' },
  ]);
  assert.equal(safe.length, 1);
});

test('exports lorebook as Chub.ai character_book format and formats system prompt', () => {
  const book = exportLorebookAsChubBook(SEEDED_LOREBOOK_ENTRIES);
  assert.equal(book.entries.length, SEEDED_LOREBOOK_ENTRIES.length);
  assert.ok(book.entries[0].keys.length > 0);
  const prompt = formatLorebookForSystemPrompt(SEEDED_LOREBOOK_ENTRIES.slice(0, 1));
  assert.ok(prompt.includes('[LORE: Pokémon]'));
  assert.ok(extractResearchKeywords('tell me about sans undertale').includes('undertale'));
});
