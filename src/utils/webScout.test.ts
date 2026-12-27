import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildScreenshotFilename,
  clampScoutPages,
  extractFirstUrlFromText,
  extractSameDomainLinks,
  isPrivateIpAddress,
  isSameDomainUrl,
  parseAndValidatePublicUrl,
} from './webScout.ts';

test('parseAndValidatePublicUrl accepts public http/https and prepends https', () => {
  const ok1 = parseAndValidatePublicUrl('https://example.com/about#team');
  assert.equal(ok1.ok, true);
  if (ok1.ok) {
    assert.equal(ok1.normalized, 'https://example.com/about');
    assert.equal(ok1.domain, 'example.com');
  }

  const ok2 = parseAndValidatePublicUrl('www.example.com/docs');
  assert.equal(ok2.ok, true);
  if (ok2.ok) {
    assert.equal(ok2.normalized, 'https://www.example.com/docs');
    assert.equal(ok2.domain, 'example.com');
  }
});

test('parseAndValidatePublicUrl blocks SSRF targets and unsafe schemes', () => {
  for (const bad of [
    'http://localhost:3000',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5/secret',
    'http://192.168.1.10',
    'http://172.16.0.4',
    'http://[::1]:8080',
    'http://metadata.google.internal/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com',
  ]) {
    const res = parseAndValidatePublicUrl(bad);
    assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
  }
});

test('isPrivateIpAddress handles IPv4, IPv6, and IPv4-mapped IPv6', () => {
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('10.20.30.40'), true);
  assert.equal(isPrivateIpAddress('172.24.1.1'), true);
  assert.equal(isPrivateIpAddress('192.168.0.1'), true);
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('100.64.0.1'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('93.184.216.34'), false);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
});

test('isSameDomainUrl matches exact and www-normalized hostnames only', () => {
  assert.equal(isSameDomainUrl('https://www.example.com/guide', 'https://example.com'), true);
  assert.equal(isSameDomainUrl('/relative/path', 'https://example.com/start'), true);
  assert.equal(isSameDomainUrl('https://evil.example.com/a', 'https://example.com'), false);
  assert.equal(isSameDomainUrl('https://example.org/a', 'https://example.com'), false);
});

test('extractSameDomainLinks deduplicates, skips assets and external domains', () => {
  const links = extractSameDomainLinks(
    [
      { href: '/about', text: 'About Us' },
      { href: 'https://www.example.com/about#bio', text: 'Duplicate About' },
      { href: 'https://other-site.com/page', text: 'External' },
      { href: '/assets/logo.png', text: 'Logo' },
      { href: 'mailto:hi@example.com', text: 'Email' },
      { href: 'javascript:void(0)', text: 'JS' },
      { href: 'https://example.com/', text: 'Home self' },
      { href: '/lore/pokemon', text: '  Pokemon   Lore  ' },
    ],
    'https://example.com/',
    10
  );

  assert.equal(links.length, 2);
  assert.equal(links[0].url, 'https://example.com/about');
  assert.equal(links[0].label, 'About Us');
  assert.equal(links[1].url, 'https://example.com/lore/pokemon');
  assert.equal(links[1].label, 'Pokemon Lore');
});

test('extractFirstUrlFromText and clampScoutPages behave cleanly', () => {
  assert.equal(
    extractFirstUrlFromText('Can you check https://en.wikipedia.org/wiki/Pokemon, thanks!'),
    'https://en.wikipedia.org/wiki/Pokemon'
  );
  assert.equal(extractFirstUrlFromText('check http://127.0.0.1:3000'), null);
  assert.equal(clampScoutPages(0), 1);
  assert.equal(clampScoutPages(3), 3);
  assert.equal(clampScoutPages(99), 99);
  assert.equal(clampScoutPages(12.8), 12);
  assert.equal(clampScoutPages('invalid'), 1);
  assert.match(buildScreenshotFilename('https://example.com/docs/intro', 1), /example\.com_docs_intro_2\.png$/);
});
