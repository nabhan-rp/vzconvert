/**
 * VZ Open Package v2.0.0 (.vz* 17 extensions + .vzcite), .vzdesk Shortcut,
 * .vzbk VZ Builder Backup, and safe .zip archive codec.
 * 100% aligned with desk.vz.gay (VZ_PACKAGE_SCHEMA = 'vz-desk-package-v2')
 * and builder.vz.gay (.vzbk SHA-256 verified backups).
 */
import JSZip from 'jszip';
import { getFormatSpec } from '../data/formats';
import type { VzPackageEntryInfo, VzPackageInspection } from '../types/converter';
import { assertSafeArchiveLimits, sanitizeArchiveEntryPath } from './documentEngine';
import type { TabularMatrix } from './tabularEngine';

export const VZ_PACKAGE_SCHEMA = 'vz-desk-package-v2' as const;
export const VZ_PACKAGE_SCHEMA_VERSION = '2.0.0' as const;

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Packs a Markdown document into an official VZ Open Package v2.0.0 (.vzdoc) ZIP container.
 * Uses STORE compression for `mimetype` (ISO/ODF style) and DEFLATE for manifest + content.
 */
export async function buildVzDocPackage(params: {
  title: string;
  markdown: string;
  author?: string;
}): Promise<{ bytes: Uint8Array; sha256: string }> {
  const zip = new JSZip();
  const mimeType = 'application/vnd.vzdesk.doc+zip';
  const contentPayload = {
    schema: VZ_PACKAGE_SCHEMA,
    docType: 'docs',
    title: params.title || 'Dokumen VZ Convert',
    author: params.author || 'VZ Convert User',
    updatedAt: new Date().toISOString(),
    docsData: {
      markdown: params.markdown,
      fontFamily: 'Plus Jakarta Sans',
    },
  };
  const contentJson = JSON.stringify(contentPayload, null, 2);
  const contentSha = await computeSha256Hex(new TextEncoder().encode(contentJson));

  const manifest = {
    schema: VZ_PACKAGE_SCHEMA,
    schemaVersion: VZ_PACKAGE_SCHEMA_VERSION,
    docType: 'docs',
    extension: '.vzdoc',
    mimeType,
    subdomain: 'docs.vz.gay',
    title: contentPayload.title,
    createdBy: 'VZ Convert (convert.vz.gay)',
    createdAt: contentPayload.updatedAt,
    contentSha256: contentSha,
  };

  zip.file('mimetype', mimeType, { compression: 'STORE' });
  zip.file('manifest.json', JSON.stringify(manifest, null, 2), { compression: 'DEFLATE' });
  zip.file('content.json', contentJson, { compression: 'DEFLATE' });
  zip.file(
    'README.txt',
    `VZ Open Package v2.0.0 (.vzdoc)\nDibuat oleh VZ Convert (convert.vz.gay)\nBuka langsung di https://docs.vz.gay atau https://desk.vz.gay\n`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const sha256 = await computeSha256Hex(bytes);
  return { bytes, sha256 };
}

/**
 * Packs a 2D tabular matrix into an official VZ Open Package v2.0.0 (.vzsheet) container.
 */
export async function buildVzSheetPackage(params: {
  title: string;
  matrix: TabularMatrix;
  author?: string;
}): Promise<{ bytes: Uint8Array; sha256: string }> {
  const zip = new JSZip();
  const mimeType = 'application/vnd.vzdesk.sheet+zip';

  const cells: Record<string, string> = {};
  const colLetters = (index: number) => {
    let n = index + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };

  let maxCols = 1;
  params.matrix.forEach((row, rIdx) => {
    maxCols = Math.max(maxCols, row.length);
    row.forEach((val, cIdx) => {
      if (val !== '') {
        cells[`${colLetters(cIdx)}${rIdx + 1}`] = String(val);
      }
    });
  });

  const contentPayload = {
    schema: VZ_PACKAGE_SCHEMA,
    docType: 'sheets',
    title: params.title || 'Lembar Kerja VZ Convert',
    author: params.author || 'VZ Convert User',
    updatedAt: new Date().toISOString(),
    sheetData: {
      columns: Math.max(maxCols, 6),
      rows: Math.max(params.matrix.length, 10),
      cells,
      freezeHeader: true,
    },
  };
  const contentJson = JSON.stringify(contentPayload, null, 2);
  const contentSha = await computeSha256Hex(new TextEncoder().encode(contentJson));

  const manifest = {
    schema: VZ_PACKAGE_SCHEMA,
    schemaVersion: VZ_PACKAGE_SCHEMA_VERSION,
    docType: 'sheets',
    extension: '.vzsheet',
    mimeType,
    subdomain: 'sheets.vz.gay',
    title: contentPayload.title,
    createdBy: 'VZ Convert (convert.vz.gay)',
    createdAt: contentPayload.updatedAt,
    contentSha256: contentSha,
  };

  zip.file('mimetype', mimeType, { compression: 'STORE' });
  zip.file('manifest.json', JSON.stringify(manifest, null, 2), { compression: 'DEFLATE' });
  zip.file('content.json', contentJson, { compression: 'DEFLATE' });
  zip.file(
    'README.txt',
    `VZ Open Package v2.0.0 (.vzsheet)\nDibuat oleh VZ Convert (convert.vz.gay)\nBuka langsung di https://sheets.vz.gay atau https://desk.vz.gay\n`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const sha256 = await computeSha256Hex(bytes);
  return { bytes, sha256 };
}

function sheetCellsToMatrix(cells: Record<string, string>, maxRows: number, maxCols: number): TabularMatrix {
  const colLettersToIndex = (letters: string) => {
    let res = 0;
    for (let i = 0; i < letters.length; i++) {
      res = res * 26 + (letters.charCodeAt(i) - 64);
    }
    return res - 1;
  };
  let highestRow = 0;
  let highestCol = 0;
  const parsed: Array<{ r: number; c: number; v: string }> = [];
  for (const [ref, val] of Object.entries(cells)) {
    const m = ref.match(/^([A-Z]+)(\d+)$/i);
    if (!m) continue;
    const c = colLettersToIndex(m[1].toUpperCase());
    const r = Number(m[2]) - 1;
    if (r < 0 || c < 0) continue;
    highestRow = Math.max(highestRow, r);
    highestCol = Math.max(highestCol, c);
    parsed.push({ r, c, v: String(val ?? '') });
  }
  const rowsCount = Math.min(Math.max(highestRow + 1, 1), Math.max(maxRows, highestRow + 1));
  const colsCount = Math.min(Math.max(highestCol + 1, 1), Math.max(maxCols, highestCol + 1));
  const matrix: TabularMatrix = Array.from({ length: rowsCount }, () =>
    Array.from({ length: colsCount }, () => '')
  );
  for (const cell of parsed) {
    if (cell.r < rowsCount && cell.c < colsCount) {
      matrix[cell.r][cell.c] = cell.v;
    }
  }
  return matrix;
}

/**
 * Safely inspects a VZ Open Package v2 (.vz*), .vzdesk shortcut, .vzbk backup, or standard .zip archive.
 * Rejects Zip-Slip traversal and enforces size caps.
 */
export async function inspectVzOrZipArchive(
  fileName: string,
  bytes: Uint8Array
): Promise<VzPackageInspection> {
  const lower = fileName.toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop() || 'zip' : 'zip';
  const sha256 = await computeSha256Hex(bytes);
  const spec = getFormatSpec(ext);

  // Handle JSON-based shortcuts (.vzdesk) and VZ Builder backups (.vzbk)
  if (ext === 'vzdesk' || ext === 'vzbk') {
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const isBackup = ext === 'vzbk';
    const title = String(
      parsed.title ||
        parsed.siteName ||
        (parsed.site as Record<string, unknown> | undefined)?.name ||
        fileName
    );
    const url = typeof parsed.url === 'string' ? parsed.url : null;
    const md = isBackup
      ? `# Backup Situs VZ Builder: ${title}\n\n- Format: \`.vzbk\`\n- SHA-256: \`${sha256.slice(0, 16)}...\`\n\n\`\`\`json\n${JSON.stringify(parsed, null, 2).slice(0, 4000)}\n\`\`\``
      : `# Pintasan Cloud VZ Desk: ${title}\n\n- Tautan Subdomain: ${url || 'https://desk.vz.gay'}\n- MIME: \`application/vnd.vzdesk.shortcut+json\`\n`;

    return {
      fileName,
      extension: ext,
      packageKind: isBackup ? 'vz-builder-backup' : 'vz-shortcut-v1',
      mimeType: isBackup
        ? 'application/vnd.vzbuilder.backup+json'
        : 'application/vnd.vzdesk.shortcut+json',
      schemaVersion: String(parsed.schemaVersion || parsed.version || '1.0.0'),
      docTitle: title,
      appName: isBackup ? 'VZ Builder' : 'VZ Desk Shortcut',
      subdomain: isBackup ? 'builder.vz.gay' : url ? new URL(url).hostname : 'desk.vz.gay',
      sha256,
      totalBytes: bytes.byteLength,
      entries: [{ path: fileName, sizeBytes: bytes.byteLength, isDirectory: false }],
      manifestRaw: parsed,
      contentPreview: JSON.stringify(parsed, null, 2).slice(0, 2400),
      extractedMarkdown: md,
      extractedRows: null,
    };
  }

  // Handle ZIP-based containers (.vz* v2 and standard .zip)
  const zip = await JSZip.loadAsync(bytes);
  const entries: VzPackageEntryInfo[] = [];
  let totalUncompressed = 0;

  const rawFiles = Object.values(zip.files);
  assertSafeArchiveLimits(rawFiles.length, 0);

  for (const entry of rawFiles) {
    const safePath = sanitizeArchiveEntryPath(entry.name);
    if (!safePath) continue;
    if (entry.dir) {
      entries.push({ path: `${safePath}/`, sizeBytes: 0, isDirectory: true });
      continue;
    }
    const contentBuf = await entry.async('uint8array');
    totalUncompressed += contentBuf.byteLength;
    assertSafeArchiveLimits(entries.length + 1, totalUncompressed);
    entries.push({
      path: safePath,
      sizeBytes: contentBuf.byteLength,
      isDirectory: false,
    });
  }

  const mimetypeEntry = zip.file('mimetype');
  const manifestEntry = zip.file('manifest.json');
  const contentEntry = zip.file('content.json');

  const detectedMime = mimetypeEntry
    ? (await mimetypeEntry.async('string')).trim()
    : spec?.mimeType || 'application/zip';

  let manifestRaw: Record<string, unknown> | null = null;
  if (manifestEntry) {
    try {
      manifestRaw = JSON.parse(await manifestEntry.async('string')) as Record<string, unknown>;
    } catch {
      manifestRaw = null;
    }
  }

  const isVzV2 = Boolean(
    manifestRaw?.schema === VZ_PACKAGE_SCHEMA ||
      detectedMime.startsWith('application/vnd.vzdesk.')
  );

  let docTitle =
    (typeof manifestRaw?.title === 'string' && manifestRaw.title) ||
    fileName.replace(/\.[^.]+$/, '');
  let extractedMarkdown = `# ${docTitle}\n\n`;
  let extractedRows: TabularMatrix | null = null;
  let contentPreview = '';

  if (contentEntry) {
    const rawContentText = await contentEntry.async('string');
    contentPreview = rawContentText.slice(0, 2400);
    try {
      const contentObj = JSON.parse(rawContentText) as Record<string, unknown>;
      if (typeof contentObj.title === 'string' && contentObj.title.trim()) {
        docTitle = contentObj.title;
      }
      const docsData = contentObj.docsData as { markdown?: string } | undefined;
      const presData = contentObj.presentationData as { markdown?: string } | undefined;
      const sheetData = contentObj.sheetData as
        | { cells?: Record<string, string>; rows?: number; columns?: number }
        | undefined;
      const diaryData = contentObj.diaryData as { entries?: Array<{ title?: string; body?: string; date?: string }> } | undefined;

      if (docsData?.markdown) {
        extractedMarkdown = docsData.markdown;
      } else if (presData?.markdown) {
        extractedMarkdown = presData.markdown;
      } else if (sheetData?.cells) {
        extractedRows = sheetCellsToMatrix(
          sheetData.cells,
          sheetData.rows || 20,
          sheetData.columns || 10
        );
        extractedMarkdown = `# ${docTitle}\n\n${extractedRows
          .map((r) => `| ${r.join(' | ')} |`)
          .join('\n')}`;
      } else if (diaryData?.entries && Array.isArray(diaryData.entries)) {
        extractedMarkdown = diaryData.entries
          .map((e) => `## ${e.title || 'Entri'} (${e.date || '-'})\n\n${e.body || ''}`)
          .join('\n\n---\n\n');
      } else {
        extractedMarkdown = `# ${docTitle}\n\n\`\`\`json\n${rawContentText.slice(0, 4000)}\n\`\`\``;
      }
    } catch {
      extractedMarkdown = rawContentText;
    }
  } else {
    const listLines = entries
      .map((e) => `- \`${e.path}\` (${e.sizeBytes.toLocaleString('en-US')} bytes)`)
      .join('\n');
    extractedMarkdown = `# Arsip ${fileName}\n\nTotal berkas: ${entries.length}\n\n${listLines}`;
    contentPreview = listLines;
  }

  return {
    fileName,
    extension: ext,
    packageKind: isVzV2 ? 'vz-open-package-v2' : 'standard-zip',
    mimeType: detectedMime,
    schemaVersion:
      typeof manifestRaw?.schemaVersion === 'string' ? manifestRaw.schemaVersion : null,
    docTitle,
    appName: spec?.label || (isVzV2 ? 'VZ Desk Package' : 'ZIP Archive'),
    subdomain:
      (typeof manifestRaw?.subdomain === 'string' && manifestRaw.subdomain) ||
      spec?.vzSubdomain ||
      null,
    sha256,
    totalBytes: bytes.byteLength,
    entries,
    manifestRaw,
    contentPreview,
    extractedMarkdown,
    extractedRows,
  };
}

/**
 * Compresses one or more files into a clean PKZIP DEFLATE archive.
 */
export async function packFilesIntoZip(
  files: Array<{ name: string; bytes: Uint8Array }>
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of files) {
    const safeName = sanitizeArchiveEntryPath(f.name) || 'file.bin';
    zip.file(safeName, f.bytes, { compression: 'DEFLATE' });
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
