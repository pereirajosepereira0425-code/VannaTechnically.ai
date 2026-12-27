import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_CHUB_CARD,
  createBlankChubCard,
  ensureCompleteChubCard,
  estimateTokens,
  extractJsonString,
  findAsteriskIssues,
  formatChubAsterisks,
  formatChubCardAsterisks,
  formatChubMesExampleAsterisks,
  isLikelyChubCardObject,
  normalizeToChubV2,
  summarizeChubCardChanges,
  validateChubCard,
} from './chub';

test('validates bundled SAMPLE_CHUB_CARD as valid chara_card_v2', () => {
  const report = validateChubCard(SAMPLE_CHUB_CARD);
  assert.equal(report.valid, true);
  assert.equal(report.detectedSpec, 'chara_card_v2');
  assert.equal(report.card?.spec, 'chara_card_v2');
  assert.equal(report.card?.spec_version, '2.0');
  assert.equal(report.stats.lorebookEntryCount, 2);
  assert.equal(report.stats.alternateGreetingCount, 2);
  assert.ok(report.stats.completenessPct >= 90);
});

test('upgrades legacy V1 flat card into chara_card_v2 with warning', () => {
  const v1 = {
    name: 'Kai',
    description: 'A rogue courier carrying a glowing amber box across rain-slick bridges.',
    first_mes: '"Don\'t ask what\'s humming inside."',
    personality: 'Curt, clever',
  };
  const report = validateChubCard(v1);
  assert.equal(report.valid, true);
  assert.equal(report.detectedSpec, 'chara_card_v1');
  assert.equal(report.card?.spec, 'chara_card_v2');
  assert.equal(report.card?.data.name, 'Kai');
  assert.ok(report.issues.some((i) => i.severity === 'warning' && i.field === 'spec'));
});

test('flags missing required fields on broken card', () => {
  const broken = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '', description: '', first_mes: '' } };
  const report = validateChubCard(broken);
  assert.equal(report.valid, false);
  const errorFields = report.issues.filter((i) => i.severity === 'error').map((i) => i.field);
  assert.ok(errorFields.includes('data.name'));
  assert.ok(errorFields.includes('data.description'));
  assert.ok(errorFields.includes('data.first_mes'));
});

test('extracts fenced JSON cleanly', () => {
  const raw = 'Here is your card:\n```json\n{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"A"}}\n```\nEnjoy!';
  const extracted = extractJsonString(raw);
  assert.equal(JSON.parse(extracted).data.name, 'A');
});

test('isLikelyChubCardObject detects V2 and V1 cards while rejecting random JSON', () => {
  assert.equal(isLikelyChubCardObject(SAMPLE_CHUB_CARD), true);
  assert.equal(isLikelyChubCardObject({ name: 'X', description: 'Y', first_mes: 'Z' }), true);
  assert.equal(isLikelyChubCardObject({ foo: 'bar', count: 3 }), false);
});

test('normalizeToChubV2 fills defaults for missing optional fields', () => {
  const normalized = normalizeToChubV2({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: { name: 'Orin', description: 'Desc', first_mes: 'Hello' },
  });
  assert.ok(normalized);
  assert.deepEqual(normalized.card.data.alternate_greetings, []);
  assert.deepEqual(normalized.card.data.tags, []);
  assert.equal(normalized.card.data.character_version, '1.0');
});

test('ensureCompleteChubCard guarantees first_mes and all core V2 fields', () => {
  const blank = createBlankChubCard();
  blank.data.name = 'Nova Rook';
  const { card, guaranteedFields } = ensureCompleteChubCard(blank, 'Space pirate captain');

  assert.equal(card.spec, 'chara_card_v2');
  assert.equal(card.spec_version, '2.0');
  assert.ok(card.data.first_mes.length >= 150, 'first_mes must be substantive');
  assert.ok(card.data.first_mes.includes('Nova Rook'));
  assert.ok(card.data.mes_example.includes('<START>'));
  assert.ok(card.data.alternate_greetings.length >= 2);
  assert.ok(card.data.tags.length >= 3);
  assert.ok(card.data.system_prompt.length > 20);
  assert.ok(card.data.post_history_instructions.length > 20);
  assert.ok(guaranteedFields.includes('first_mes'));
  assert.ok(guaranteedFields.includes('alternate_greetings'));
});

test('estimateTokens scales predictably', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('12345678'), 2);
});

test('summarizeChubCardChanges reports paragraph expansion, lorebook, and tag diffs', () => {
  assert.deepEqual(summarizeChubCardChanges(SAMPLE_CHUB_CARD, SAMPLE_CHUB_CARD), []);

  const revised = structuredClone(SAMPLE_CHUB_CARD);
  revised.data.first_mes += '\n\nAnother rain-soaked paragraph enters with Kaito waving from the door.';
  revised.data.description += ' Kaito is her impatient rival courier.';
  revised.data.tags.push('rival');
  revised.data.character_book?.entries.push({
    id: 3,
    name: 'Kaito',
    keys: ['kaito'],
    content: 'Vex Calder rival courier.',
    enabled: true,
    insertion_order: 30,
    priority: 10,
    case_sensitive: false,
    selective: false,
    secondary_keys: [],
    constant: false,
    position: 'before_char',
    extensions: {},
  });

  const summary = summarizeChubCardChanges(SAMPLE_CHUB_CARD, revised);
  assert.ok(summary.some((s) => s.includes('first_mes') && s.includes('+1 paragraph')));
  assert.ok(summary.some((s) => s.includes('description')));
  assert.ok(summary.some((s) => s.includes('Added 1 lorebook entry')));
  assert.ok(summary.some((s) => s.includes('Updated tags')));
});

test('SAMPLE_CHUB_CARD has zero asterisk formatting warnings', () => {
  const report = validateChubCard(SAMPLE_CHUB_CARD);
  assert.equal(
    report.issues.filter((i) => i.message.toLowerCase().includes('asterisk')).length,
    0
  );
  // Idempotent: formatting the already clean sample changes nothing
  const pass = formatChubCardAsterisks(SAMPLE_CHUB_CARD);
  assert.deepEqual(pass.fixedFields, []);
});

test('findAsteriskIssues detects escaped, unclosed, spaced, quoted, bold, and missing asterisks', () => {
  assert.ok(findAsteriskIssues('\\*smiles\\* "Hi."').some((m) => m.includes('escaped')));
  assert.ok(findAsteriskIssues('*He leans in without closing.').some((m) => m.includes('Unpaired')));
  assert.ok(findAsteriskIssues('* smiles softly * "Hi."').some((m) => m.includes('Space')));
  assert.ok(findAsteriskIssues('*"Hello there."* *she waves.*').some((m) => m.includes('dialogue')));
  assert.ok(findAsteriskIssues('**He walks across the dark room** "Stay."').some((m) => m.includes('double asterisks')));
  assert.ok(findAsteriskIssues('Rain drums on the skylight while she checks the lock.').some((m) => m.includes('missing')));
  // Clean separated action beats must NOT false-positive
  assert.deepEqual(findAsteriskIssues('*First beat.* (pause) *Second beat.*'), []);
  assert.deepEqual(findAsteriskIssues('*She grins.* "Got it." *Then she leaves.*'), []);
});

test('formatChubAsterisks repairs common Chub.ai formatting glitches cleanly', () => {
  assert.equal(
    formatChubAsterisks('\\* Vex smiles \\* "Nice to meet you."'),
    '*Vex smiles* "Nice to meet you."'
  );
  assert.equal(
    formatChubAsterisks('*Vex leans in "Hey there."'),
    '*Vex leans in* "Hey there."'
  );
  assert.equal(
    formatChubAsterisks('*"Don\'t touch that,"* *she warns.*'),
    '"Don\'t touch that," *she warns.*'
  );
  assert.equal(
    formatChubAsterisks('**He crosses the room slowly** "Stop right there."'),
    '*He crosses the room slowly* "Stop right there."'
  );
  assert.equal(
    formatChubAsterisks('Rain pounds the glass as Vex lights a match. "You\'re late." She slides a stool over.'),
    '*Rain pounds the glass as Vex lights a match.* "You\'re late." *She slides a stool over.*'
  );
  assert.equal(
    formatChubAsterisks('*She sighs softly and closes the ledger.'),
    '*She sighs softly and closes the ledger.*'
  );
  assert.equal(
    formatChubAsterisks('\\* Vex smiles softly \\* "Shutters were down." She taps the workbench.'),
    '*Vex smiles softly* "Shutters were down." *She taps the workbench.*'
  );
});

test('formatChubMesExampleAsterisks formats {{char}} lines while leaving <START> and {{user}} untouched', () => {
  const raw = [
    '<START>',
    '{{user}}: Hey, why is the door locked?',
    '{{char}}: Vex glances up from the bench. "Read the sign."',
  ].join('\n');

  const expected = [
    '<START>',
    '{{user}}: Hey, why is the door locked?',
    '{{char}}: *Vex glances up from the bench.* "Read the sign."',
  ].join('\n');

  assert.equal(formatChubMesExampleAsterisks(raw), expected);
});

test('formatChubCardAsterisks updates card fields and clears validation warnings', () => {
  const broken = structuredClone(SAMPLE_CHUB_CARD);
  broken.data.first_mes = '\\* Vex tilts her goggles \\* "You\'re late." She taps the desk.';
  broken.data.alternate_greetings = ['*Midday sparks burst behind her " Price doubled."'];
  broken.data.mes_example = '<START>\n{{user}}: Hi\n{{char}}: She shrugs. "Whatever."';

  const before = validateChubCard(broken);
  assert.ok(before.issues.some((i) => i.message.toLowerCase().includes('asterisk')));

  const { card: fixed, fixedFields } = formatChubCardAsterisks(broken);
  assert.deepEqual(fixedFields, ['first_mes', 'alternate_greetings', 'mes_example']);

  const after = validateChubCard(fixed);
  assert.equal(
    after.issues.filter((i) => i.message.toLowerCase().includes('asterisk')).length,
    0
  );
});


