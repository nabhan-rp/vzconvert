import test from 'node:test';
import assert from 'node:assert/strict';
import { FORMAT_CATEGORIES, getCategorySeoSlug, resolveDynamicSeoMeta } from '../data/formats';
import {
  buildEdgeSemanticSsrHtml,
  buildPopularConversionPairs,
  buildRobotsTxt,
  buildRouteJsonLd,
  buildSitemapXml,
  renderDynamicOgCardPngImage,
} from './seoAndCrawlerAssets';
import { isSpaHtmlNavigationRoute } from './workerSpaRouting';

const SERP_TEST_ROUTES = [
  '/',
  '/formats',
  '/formats/dokumen',
  '/formats/vektor',
  '/formats/arsip',
  '/pdf-studio',
  '/media-studio',
  '/vz-package',
  '/api-docs',
  '/changelog',
  '/legal',
  '/docx-ke-pdf',
  '/rar-ke-zip',
  '/cdr-ke-svg',
  '/dwg-ke-dxf',
];

test('Dynamic SEO metadata keeps SERP titles <= 60 chars and descriptions within 115-160 chars', () => {
  for (const route of SERP_TEST_ROUTES) {
    const meta = resolveDynamicSeoMeta(route);
    assert.ok(
      meta.title.length >= 25 && meta.title.length <= 60,
      `${route} title out of range (${meta.title.length}): "${meta.title}"`
    );
    assert.ok(
      meta.description.length >= 115 && meta.description.length <= 160,
      `${route} description out of range (${meta.description.length}): "${meta.description}"`
    );
    assert.ok(meta.h1.length >= 10, `${route} must provide a meaningful H1`);
    assert.ok(meta.subtitle.length >= 20, `${route} must provide a meaningful subtitle`);
    assert.ok(meta.ogImageUrl.startsWith('https://convert.vz.gay/api/og'), `${route} OG image URL valid`);
  }
});

test('PNG OpenGraph renderer generates valid 1200x630 PNG buffers across routes', async () => {
  const cases = [
    { pathname: '/' },
    { from: 'docx', to: 'pdf' },
    { pathname: '/formats/dokumen', view: 'formats', category: 'document' },
    { pathname: '/pdf-studio', view: 'pdf-studio' },
  ];

  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  for (const params of cases) {
    const png = await renderDynamicOgCardPngImage(params);
    assert.ok(png instanceof Uint8Array);
    assert.ok(png.length > 2000, 'PNG output should be non-trivial');
    assert.deepEqual(Array.from(png.slice(0, 8)), pngSignature, 'Valid PNG magic bytes');

    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const ihdrType = String.fromCharCode(png[12], png[13], png[14], png[15]);
    assert.equal(ihdrType, 'IHDR');
    assert.equal(view.getUint32(16, false), 1200, 'OG PNG width must be 1200px');
    assert.equal(view.getUint32(20, false), 630, 'OG PNG height must be 630px');

    const asciiTail = new TextDecoder().decode(png.slice(-16));
    assert.ok(asciiTail.includes('IEND'), 'PNG stream must terminate with IEND chunk');
  }
});

test('Programmatic sitemap covers /formats, all 12 category slugs, and 150+ unique format pairs without private routes', () => {
  const xml = buildSitemapXml();
  const locs = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g)).map((m) => m[1]);
  const uniqueLocs = new Set(locs);

  assert.equal(locs.length, uniqueLocs.size, 'Sitemap URLs must be unique');
  assert.ok(locs.length >= 180, `Expected >= 180 URLs in sitemap, got ${locs.length}`);
  assert.ok(uniqueLocs.has('https://convert.vz.gay/'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/formats'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/pdf-studio'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/media-studio'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/docx-ke-pdf'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/rar-ke-zip'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/cdr-ke-svg'));
  assert.ok(uniqueLocs.has('https://convert.vz.gay/dwg-ke-dxf'));

  for (const cat of FORMAT_CATEGORIES) {
    const slug = getCategorySeoSlug(cat.id);
    assert.ok(
      uniqueLocs.has(`https://convert.vz.gay/formats/${slug}`),
      `Missing category directory URL /formats/${slug} in sitemap`
    );
  }

  for (const loc of locs) {
    assert.equal(loc.includes('/s/'), false, 'Sitemap must never include private /s/ links');
    assert.equal(loc.endsWith('/jobs'), false, 'Sitemap must never include private /jobs history');
  }

  const pairs = buildPopularConversionPairs(220);
  assert.ok(pairs.length >= 150, `Expected >= 150 popular pairs, got ${pairs.length}`);

  const robots = buildRobotsTxt();
  assert.ok(robots.includes('Allow: /formats'));
  assert.ok(robots.includes('Allow: /llms\n'));
  assert.ok(robots.includes('Host: https://convert.vz.gay'));
  assert.ok(robots.includes('Disallow: /jobs'));
  assert.ok(robots.includes('Disallow: /s/'));

  // RFC 9309 safety: every User-agent section (including Googlebot & AI bots) must repeat private Disallow rules
  const agentBlocks = robots
    .split(/\n(?=User-agent: )/g)
    .filter((block) => block.startsWith('User-agent: '));
  assert.ok(agentBlocks.length >= 10, `Expected >= 10 User-agent blocks, got ${agentBlocks.length}`);
  for (const block of agentBlocks) {
    const agentName = block.split('\n')[0];
    assert.ok(block.includes('Disallow: /s/'), `${agentName} must disallow /s/`);
    assert.ok(block.includes('Disallow: /jobs'), `${agentName} must disallow /jobs`);
    assert.ok(block.includes('Disallow: /api/v1/shares/'), `${agentName} must disallow /api/v1/shares/`);
    assert.ok(block.includes('Disallow: /api/v1/admin/'), `${agentName} must disallow /api/v1/admin/`);
    assert.ok(block.includes('Disallow: /api/auth/'), `${agentName} must disallow /api/auth/`);
    assert.ok(block.includes('Disallow: /internal/'), `${agentName} must disallow /internal/`);
  }
  assert.ok(uniqueLocs.has('https://convert.vz.gay/llms'), 'Sitemap should include extensionless /llms');
});

test('Route-specific JSON-LD outputs valid Schema.org graphs and suppresses private routes', () => {
  for (const route of ['/', '/formats', '/formats/dokumen', '/pdf-studio', '/media-studio', '/docx-ke-pdf']) {
    const raw = buildRouteJsonLd(route);
    assert.ok(raw.length > 100, `${route} JSON-LD should be non-empty`);
    assert.equal(/<\/script/i.test(raw), false, `${route} JSON-LD must escape </script`);
    const parsed = JSON.parse(raw) as { '@graph': Array<Record<string, unknown>> };
    const types = parsed['@graph'].map((n) => JSON.stringify(n['@type']));
    assert.ok(types.some((t) => t.includes('WebApplication')));
    assert.ok(types.some((t) => t.includes('BreadcrumbList')));
    assert.ok(types.some((t) => t.includes('FAQPage')));

    const org = parsed['@graph'].find((n) => n['@type'] === 'Organization');
    assert.ok(org, `${route} must include Organization`);
    const sameAs = Array.isArray(org?.sameAs) ? (org.sameAs as string[]) : [];
    assert.ok(sameAs.includes('https://shares.vz.gay'), `${route} Organization.sameAs must include shares.vz.gay`);
    assert.ok(sameAs.includes('https://studio.vz.gay'), `${route} Organization.sameAs must include studio.vz.gay`);

    if (route === '/formats' || route === '/formats/dokumen') {
      assert.ok(types.some((t) => t.includes('CollectionPage')), `${route} needs CollectionPage`);
    }
    if (route === '/docx-ke-pdf') {
      assert.ok(types.some((t) => t.includes('HowTo')), `${route} needs HowTo`);
    }
  }

  assert.equal(buildRouteJsonLd('/s/secret-token-123'), '');
  assert.equal(buildRouteJsonLd('/jobs'), '');
});

test('Edge semantic SSR HTML renders crawlable disambiguated markup with XSS safety and zero internal vendor terms', () => {
  for (const route of ['/', '/formats', '/formats/dokumen', '/pdf-studio', '/media-studio', '/docx-ke-pdf']) {
    const html = buildEdgeSemanticSsrHtml(route);
    assert.ok(html.includes('<h1'), `${route} SSR HTML must contain <h1>`);
    assert.ok(html.includes('href="/formats'), `${route} SSR HTML must link internally to /formats`);
    assert.ok(
      html.includes('VZ Convert') && html.includes('studio.vz.gay') && html.includes('shares.vz.gay'),
      `${route} SSR HTML must include brand disambiguation & ecosystem references`
    );
    assert.equal(
      /\b(Cloudflare|Auth0|Galbay SSO|D1|R2)\b/i.test(html),
      false,
      `${route} SSR HTML must never expose internal vendor jargon`
    );
  }

  assert.equal(buildEdgeSemanticSsrHtml('/s/secret-token'), '');
  assert.equal(buildEdgeSemanticSsrHtml('/jobs'), '');

  const xssAttempt = buildEdgeSemanticSsrHtml('/<script>alert(1)</script>');
  assert.equal(xssAttempt.includes('<script>alert(1)</script>'), false, 'Unknown path must be HTML-escaped');

  assert.equal(isSpaHtmlNavigationRoute('GET', '/formats'), true);
  assert.equal(isSpaHtmlNavigationRoute('GET', '/formats/dokumen'), true);
  assert.equal(isSpaHtmlNavigationRoute('GET', '/katalog-format'), true);
  assert.equal(isSpaHtmlNavigationRoute('GET', '/docx-ke-pdf'), true);
  assert.equal(isSpaHtmlNavigationRoute('GET', '/pdf-studio'), true);
  assert.equal(isSpaHtmlNavigationRoute('GET', '/media-studio'), true);
});
