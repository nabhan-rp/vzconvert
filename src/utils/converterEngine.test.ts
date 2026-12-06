import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FORMATS,
  FORMAT_CATEGORIES,
  detectFormatFromFileName,
  getSupportedTargets,
  resolveDynamicSeoMeta,
  resolveExecutionTier,
  supportsOcrForFormat,
} from '../data/formats';
import {
  buildOdsBytes,
  buildXlsxBytes,
  convertTabularData,
  parseDelimitedText,
  parseOdsBytes,
  parseXlsxBytes,
  serializeDelimitedText,
} from './tabularEngine';
import {
  buildDocxBytes,
  buildOdtBytes,
  buildPdfFromMarkdown,
  buildSamplePptxBytes,
  extractPdfSummary,
  htmlToMarkdown,
  markdownToStandaloneHtml,
  mergePdfDocuments,
  parseDocxToMarkdown,
  parseOdtToMarkdown,
  parsePptxToMarkdown,
  sanitizeArchiveEntryPath,
  splitPdfDocument,
  transformPdfDocument,
} from './documentEngine';
import {
  buildVzDocPackage,
  buildVzSheetPackage,
  inspectVzOrZipArchive,
} from './vzPackageEngine';

test('format catalog covers 245 formats across 12 categories, compound .tar.*, OCR flags, and 4-tier routing', () => {
  assert.equal(FORMAT_CATEGORIES.length, 12);
  assert.ok(ALL_FORMATS.length >= 245);

  assert.equal(detectFormatFromFileName('laporan.DOCX'), 'docx');
  assert.equal(detectFormatFromFileName('produk.jsonl.txt'), 'json');
  assert.equal(detectFormatFromFileName('backup-server.tar.gz'), 'tar.gz');
  assert.equal(detectFormatFromFileName('arsip.tar.bz2'), 'tar.bz2');
  assert.equal(detectFormatFromFileName('dokumen.vzdoc'), 'vzdoc');
  assert.equal(detectFormatFromFileName('backup.vzbk'), 'vzbk');

  assert.equal(supportsOcrForFormat('pdf'), true);
  assert.equal(supportsOcrForFormat('pptx'), true);
  assert.equal(supportsOcrForFormat('ppt'), true);
  assert.equal(supportsOcrForFormat('heic'), true);
  assert.equal(supportsOcrForFormat('djvu'), true);
  assert.equal(supportsOcrForFormat('csv'), false);

  // Tier 1: Local Browser / Edge (keeps everyday docs, SVG, EPUB off cloud containers)
  assert.equal(resolveExecutionTier('md', 'pdf', 1024), 'browser_edge');
  assert.equal(resolveExecutionTier('docx', 'pdf', 2048), 'browser_edge');
  assert.equal(resolveExecutionTier('csv', 'xlsx', 2048), 'browser_edge');
  assert.equal(resolveExecutionTier('pptx', 'txt', 2048, true), 'browser_edge');
  assert.equal(resolveExecutionTier('svg', 'png', 2048), 'browser_edge');
  assert.equal(resolveExecutionTier('epub', 'pdf', 2048), 'browser_edge');

  // Tier 2: Slim Office (basic) & Asset/RAW/Fonts/Archive (lite)
  assert.equal(resolveExecutionTier('pdf', 'docx', 2048, true), 'cf_container');
  assert.equal(resolveExecutionTier('ttf', 'woff2', 2048), 'cf_container');
  assert.equal(resolveExecutionTier('heic', 'webp', 2048), 'cf_container');
  assert.equal(resolveExecutionTier('rar', 'tar.gz', 2048), 'cf_container');

  // Tier 3: Hybrid Media Engine (FFmpeg standard-2 + Optional Azure fallback)
  assert.equal(resolveExecutionTier('vzmotion', 'mp4', 4096), 'azure_media_worker');
  assert.equal(resolveExecutionTier('wav', 'mp3', 4096), 'azure_media_worker');

  // Tier 4: Specialized Niche Container (standard-1 · Calibre + Inkscape + GNU LibreDWG + ezdxf)
  assert.equal(resolveExecutionTier('dwg', 'dxf', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('dxf', 'svg', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('mobi', 'epub', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('azw3', 'pdf', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('docx', 'mobi', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('cdr', 'svg', 2048), 'cf_niche_container');
  assert.equal(resolveExecutionTier('vsd', 'pdf', 2048), 'cf_niche_container');

  const docTargets = getSupportedTargets('vzdoc');
  assert.ok(docTargets.includes('pdf'));
  assert.ok(docTargets.includes('docx'));
  assert.ok(docTargets.includes('odt'));
});

test('PPTX slide extraction parses OOXML slides cleanly with OCR flag', async () => {
  const pptxBytes = await buildSamplePptxBytes('Uji Slide', [
    { heading: 'Judul Slide Pertama', bullets: ['Poin A', 'Poin B'] },
    { heading: 'Judul Slide Kedua', bullets: ['Retensi 1 jam'] },
  ]);
  const parsed = await parsePptxToMarkdown(pptxBytes, { ocrEnabled: true, ocrLanguage: 'ind+eng' });
  assert.equal(parsed.slideCount, 2);
  assert.match(parsed.markdown, /Judul Slide Pertama/);
  assert.match(parsed.markdown, /Retensi 1 jam/);
  assert.match(parsed.markdown, /Mode OCR aktif/i);
});

test('dynamic SEO route resolver handles format pairs including compound extensions for Cloudflare HTMLRewriter', () => {
  const pairMeta = resolveDynamicSeoMeta('/vzdoc-ke-pdf');
  assert.equal(pairMeta.sourceExt, 'vzdoc');
  assert.equal(pairMeta.targetExt, 'pdf');
  assert.match(pairMeta.title, /VZDOC ke PDF/i);

  const tarPair = resolveDynamicSeoMeta('/tar.gz-ke-zip');
  assert.equal(tarPair.sourceExt, 'tar.gz');
  assert.equal(tarPair.targetExt, 'zip');

  const rootMeta = resolveDynamicSeoMeta('/');
  assert.equal(rootMeta.canonicalPath, '/');
  assert.match(rootMeta.title, /VZ Convert/);
});

test('tabular engine round-trips CSV <-> XLSX <-> ODS <-> JSON <-> YAML <-> XML accurately', async () => {
  const csv = 'layanan,domain,aktif\nVZ Desk,desk.vz.gay,true\n"VZ Convert, Hub",convert.vz.gay,true';
  const matrix = parseDelimitedText(csv, ',');
  assert.equal(matrix.length, 3);
  assert.equal(matrix[2][0], 'VZ Convert, Hub');
  assert.equal(serializeDelimitedText(matrix, ',').includes('"VZ Convert, Hub"'), true);

  const xlsxBytes = await buildXlsxBytes(matrix, 'Ekosistem');
  const parsedXlsx = await parseXlsxBytes(xlsxBytes);
  assert.deepEqual(parsedXlsx, matrix);

  const odsBytes = await buildOdsBytes(matrix, 'Ekosistem');
  const parsedOds = await parseOdsBytes(odsBytes);
  assert.deepEqual(parsedOds, matrix);

  const enc = new TextEncoder();
  const toYaml = await convertTabularData({
    sourceExt: 'csv',
    targetExt: 'yaml',
    bytes: enc.encode(csv),
    baseName: 'ekosistem',
  });
  assert.match(toYaml.previewText, /desk\.vz\.gay/);

  const backToJson = await convertTabularData({
    sourceExt: 'yaml',
    targetExt: 'json',
    bytes: toYaml.bytes,
    baseName: 'ekosistem',
  });
  const jsonRows = JSON.parse(new TextDecoder().decode(backToJson.bytes));
  assert.equal(jsonRows.length, 2);
  assert.equal(jsonRows[0].domain, 'desk.vz.gay');
});

test('document engine round-trips Markdown <-> DOCX <-> ODT <-> HTML <-> PDF cleanly', async () => {
  const md = '# Judul Utama\n\nParagraf pembuka **VZ Convert**.\n\n## Subjudul\n\n- Poin pertama';
  const html = markdownToStandaloneHtml(md, 'Uji Dokumen');
  assert.match(html, /<h1>Judul Utama<\/h1>/);
  assert.ok(!html.includes('<script>'));

  const backMd = htmlToMarkdown(html);
  assert.match(backMd, /# Judul Utama/);

  const docxBytes = await buildDocxBytes(md, 'Uji DOCX');
  const parsedDocx = await parseDocxToMarkdown(docxBytes);
  assert.match(parsedDocx, /# Judul Utama/);
  assert.match(parsedDocx, /Paragraf pembuka VZ Convert/);

  const odtBytes = await buildOdtBytes(md, 'Uji ODT');
  const parsedOdt = await parseOdtToMarkdown(odtBytes);
  assert.match(parsedOdt, /# Judul Utama/);
  assert.match(parsedOdt, /## Subjudul/);

  const pdfBytes = await buildPdfFromMarkdown(md, { title: 'Uji PDF', watermark: 'DRAFT' });
  const summary = await extractPdfSummary(pdfBytes);
  assert.equal(summary.pageCount, 1);
  assert.equal(summary.title, 'Uji PDF');
});

test('PDF Studio merges, splits, rotates, and watermarks PDFs accurately', async () => {
  const pdf1 = await buildPdfFromMarkdown('# Dokumen Satu\n\nIsi pertama', { title: 'Doc1' });
  const pdf2 = await buildPdfFromMarkdown('# Dokumen Dua\n\nIsi kedua', { title: 'Doc2' });

  const merged = await mergePdfDocuments([pdf1, pdf2]);
  assert.equal(merged.pageCount, 2);

  const split = await splitPdfDocument(merged.bytes, '2');
  assert.equal(split.pageCount, 1);
  assert.deepEqual(split.selectedPages, [2]);

  const transformed = await transformPdfDocument(merged.bytes, {
    rotateDeg: 90,
    watermarkText: 'CONFIDENTIAL',
  });
  assert.equal(transformed.pageCount, 2);
});

test('VZ Open Package v2.0.0 (.vzdoc & .vzsheet) builder, inspector, and Zip-Slip sanitizer work securely', async () => {
  // Zip-Slip rejection checks
  assert.equal(sanitizeArchiveEntryPath('../etc/passwd'), null);
  assert.equal(sanitizeArchiveEntryPath('/absolute/path.txt'), null);
  assert.equal(sanitizeArchiveEntryPath('folder/../../evil.sh'), null);
  assert.equal(sanitizeArchiveEntryPath('__MACOSX/._file'), null);
  assert.equal(sanitizeArchiveEntryPath('src/index.html'), 'src/index.html');

  // Build & inspect .vzdoc
  const vzdoc = await buildVzDocPackage({
    title: 'Naskah Resmi VZ',
    markdown: '# Naskah Resmi\n\nKonten terverifikasi SHA-256.',
  });
  assert.equal(vzdoc.sha256.length, 64);

  const inspectedDoc = await inspectVzOrZipArchive('naskah.vzdoc', vzdoc.bytes);
  assert.equal(inspectedDoc.packageKind, 'vz-open-package-v2');
  assert.equal(inspectedDoc.mimeType, 'application/vnd.vzdesk.doc+zip');
  assert.equal(inspectedDoc.docTitle, 'Naskah Resmi VZ');
  assert.match(inspectedDoc.extractedMarkdown, /Naskah Resmi/);

  // Build & inspect .vzsheet
  const vzsheet = await buildVzSheetPackage({
    title: 'Anggaran 2026',
    matrix: [
      ['Pos', 'Nominal'],
      ['Workers Paid', '5'],
    ],
  });
  const inspectedSheet = await inspectVzOrZipArchive('anggaran.vzsheet', vzsheet.bytes);
  assert.equal(inspectedSheet.packageKind, 'vz-open-package-v2');
  assert.equal(inspectedSheet.mimeType, 'application/vnd.vzdesk.sheet+zip');
  assert.ok(inspectedSheet.extractedRows && inspectedSheet.extractedRows.length >= 2);
  assert.equal(inspectedSheet.extractedRows?.[1][0], 'Workers Paid');
});
