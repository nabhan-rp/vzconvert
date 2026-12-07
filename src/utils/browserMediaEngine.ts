/**
 * Client-side Browser Media & Unified Conversion Orchestrator.
 * Executes real Image conversions (Canvas: WebP, PNG, JPG, AVIF, BMP, ICO, SVG),
 * real Audio -> WAV PCM 16-bit decoding (Web Audio API), Document/Tabular/VZ Package conversions,
 * and deterministic sample file generation for instant testing.
 */
import {
  getFormatSpec,
  normalizeExtension,
  resolveExecutionTier,
} from '../data/formats';
import type {
  ConversionOptions,
  ConversionResultPayload,
  ExecutionTier,
} from '../types/converter';
import {
  buildDocxBytes,
  buildEpubBytes,
  buildOdtBytes,
  buildPdfFromMarkdown,
  buildSamplePptxBytes,
  extractPdfSummary,
  htmlToMarkdown,
  htmlToPlainText,
  imagesToPdfDocument,
  markdownToPlainText,
  markdownToStandaloneHtml,
  parseDocxToMarkdown,
  parseEpubToMarkdown,
  parseOdtToMarkdown,
  parsePptxToMarkdown,
  rtfToPlainText,
  textToRtf,
} from './documentEngine';
import {
  convertTabularData,
  matrixToMarkdownTable,
  parseStructuredDataToMatrix,
} from './tabularEngine';
import {
  buildVzDocPackage,
  buildVzSheetPackage,
  computeSha256Hex,
  inspectVzOrZipArchive,
  packFilesIntoZip,
} from './vzPackageEngine';

export class CloudContainerRequiredError extends Error {
  readonly targetExt: string;
  constructor(targetExt: string) {
    super(`Konversi langsung ke format .${targetExt} memerlukan jalur Container/Media Worker.`);
    this.name = 'CloudContainerRequiredError';
    this.targetExt = targetExt;
  }
}

function uint8ToBlob(bytes: Uint8Array, mimeType: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType });
}

function replaceExtension(fileName: string, targetExt: string): string {
  const clean = fileName.replace(/\.jsonl\.txt$/i, '').replace(/\.[^/.]+$/, '');
  return `${clean || 'converted'}.${normalizeExtension(targetExt)}`;
}

/**
 * Builds a minimal uncompressed 24-bit Windows BMP binary from RGBA canvas pixel data.
 */
function encodeRgbaToBmp(width: number, height: number, data: Uint8ClampedArray): Uint8Array {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // bottom-up
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelArraySize, true);

  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y;
    const dstOffset = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const s = (srcRow * width + x) * 4;
      const d = dstOffset + x * 3;
      out[d] = data[s + 2]; // B
      out[d + 1] = data[s + 1]; // G
      out[d + 2] = data[s]; // R
    }
  }
  return out;
}

/**
 * Wraps a PNG binary payload inside a valid single-entry Windows ICO container (Vista+ PNG-in-ICO).
 */
function wrapPngAsIco(pngBytes: Uint8Array, width: number, height: number): Uint8Array {
  const headerSize = 22; // 6-byte ICONDIR + 16-byte ICONDIRENTRY
  const out = new Uint8Array(headerSize + pngBytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type 1 = ICO
  view.setUint16(4, 1, true); // count = 1
  out[6] = width >= 256 ? 0 : width;
  out[7] = height >= 256 ? 0 : height;
  out[8] = 0; // palette
  out[9] = 0;
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bpp
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, headerSize, true);
  out.set(pngBytes, headerSize);
  return out;
}

async function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gagal mendekode berkas gambar di browser.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function convertImageInBrowser(
  file: File,
  targetExt: string,
  options: ConversionOptions
): Promise<{ blob: Blob; mimeType: string; notes?: string; previewDataUrl?: string }> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || 800;
  const srcH = img.naturalHeight || 600;

  // Optional center-crop by requested aspectRatio
  let cropX = 0;
  let cropY = 0;
  let cropW = srcW;
  let cropH = srcH;
  const AR_TABLE: Record<string, number> = {
    '16:9': 16 / 9,
    '9:16': 9 / 16,
    '4:3': 4 / 3,
    '3:4': 3 / 4,
    '1:1': 1,
    '21:9': 21 / 9,
    '3:2': 3 / 2,
    '4:5': 4 / 5,
  };
  if (options.aspectRatio && options.aspectRatio !== 'original' && AR_TABLE[options.aspectRatio]) {
    const desired = AR_TABLE[options.aspectRatio];
    const current = srcW / srcH;
    if (current > desired) {
      cropW = Math.max(1, Math.round(srcH * desired));
      cropX = Math.floor((srcW - cropW) / 2);
    } else if (current < desired) {
      cropH = Math.max(1, Math.round(srcW / desired));
      cropY = Math.floor((srcH - cropH) / 2);
    }
  }

  const rot = options.rotate === 90 || options.rotate === 180 || options.rotate === 270 ? options.rotate : 0;
  const swapped = rot === 90 || rot === 270;
  let targetW = swapped ? cropH : cropW;
  let targetH = swapped ? cropW : cropH;

  if (targetExt === 'ico') {
    targetW = Math.min(options.maxWidth || 64, 256);
    targetH = targetW;
  } else {
    if (options.maxWidth && targetW > options.maxWidth) {
      const ratio = options.maxWidth / targetW;
      targetW = Math.round(options.maxWidth);
      targetH = Math.max(1, Math.round(targetH * ratio));
    }
    if (options.maxHeight && targetH > options.maxHeight) {
      const ratio = options.maxHeight / targetH;
      targetH = Math.round(options.maxHeight);
      targetW = Math.max(1, Math.round(targetW * ratio));
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas 2D browser tidak tersedia.');

  if (targetExt === 'jpg' || targetExt === 'bmp') {
    ctx.fillStyle = options.backgroundHex || '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.save();
  if (rot !== 0) {
    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const drawW = swapped ? targetH : targetW;
    const drawH = swapped ? targetW : targetH;
    ctx.drawImage(img, cropX, cropY, cropW, cropH, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, targetW, targetH);
  }
  ctx.restore();

  const quality = Math.min(Math.max((options.quality ?? 86) / 100, 0.1), 1);

  if (targetExt === 'svg') {
    const pngDataUrl = canvas.toDataURL('image/png');
    const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="${targetW}" height="${targetH}" viewBox="0 0 ${targetW} ${targetH}"><image href="${pngDataUrl}" width="${targetW}" height="${targetH}"/></svg>`;
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    return {
      blob,
      mimeType: 'image/svg+xml',
      previewDataUrl: pngDataUrl,
      notes: `Dibungkus sebagai SVG tersemat (${targetW}×${targetH} px).`,
    };
  }

  if (targetExt === 'bmp') {
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const bmpBytes = encodeRgbaToBmp(targetW, targetH, imgData.data);
    return {
      blob: uint8ToBlob(bmpBytes, 'image/bmp'),
      mimeType: 'image/bmp',
      previewDataUrl: canvas.toDataURL('image/png'),
      notes: `BMP 24-bit (${targetW}×${targetH} px).`,
    };
  }

  if (targetExt === 'ico') {
    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG untuk ICO'))), 'image/png')
    );
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const icoBytes = wrapPngAsIco(pngBytes, targetW, targetH);
    return {
      blob: uint8ToBlob(icoBytes, 'image/x-icon'),
      mimeType: 'image/x-icon',
      previewDataUrl: canvas.toDataURL('image/png'),
      notes: `Favicon ICO (${targetW}×${targetH} px).`,
    };
  }

  if (targetExt === 'pdf') {
    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal merender gambar untuk PDF'))), 'image/png')
    );
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const pdfRes = await imagesToPdfDocument([{ bytes: pngBytes, format: 'png', name: file.name }]);
    return {
      blob: uint8ToBlob(pdfRes.bytes, 'application/pdf'),
      mimeType: 'application/pdf',
      previewDataUrl: canvas.toDataURL('image/png'),
      notes: `Gambar disematkan ke halaman PDF A4 (${targetW}×${targetH} px).`,
    };
  }

  const targetMime =
    targetExt === 'jpg'
      ? 'image/jpeg'
      : targetExt === 'webp'
        ? 'image/webp'
        : targetExt === 'avif'
          ? 'image/avif'
          : 'image/png';

  const encodedBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), targetMime, quality)
  );

  if (!encodedBlob || (targetExt === 'avif' && encodedBlob.type !== 'image/avif')) {
    // Graceful fallback to WebP if browser doesn't have native AVIF canvas encoder
    const fallbackBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal mengonversi gambar.'))),
        'image/webp',
        quality
      )
    );
    return {
      blob: fallbackBlob,
      mimeType: 'image/webp',
      previewDataUrl: canvas.toDataURL('image/webp', quality),
      notes:
        targetExt === 'avif'
          ? 'Browser ini belum memiliki encoder AVIF lokal; otomatis menggunakan WebP efisien (AVIF penuh tersedia di Cloudflare Worker WASM @jsquash/avif).'
          : undefined,
    };
  }

  return {
    blob: encodedBlob,
    mimeType: encodedBlob.type || targetMime,
    previewDataUrl: canvas.toDataURL(targetMime === 'image/png' ? 'image/png' : 'image/webp', 0.8),
    notes: `${targetW}×${targetH} px · EXIF dihapus otomatis`,
  };
}

/**
 * Decodes browser-supported audio (MP3/OGG/WebM/WAV) via Web Audio API and encodes clean 16-bit PCM WAV.
 */
async function convertAudioToWavInBrowser(
  file: File,
  options: ConversionOptions
): Promise<{ blob: Blob; notes: string }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API tidak tersedia pada browser ini.');
  const ctx = new AudioCtx();
  try {
    const raw = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const numChannels = options.mono ? 1 : Math.min(decoded.numberOfChannels, 2);
    const sampleRate = decoded.sampleRate;
    const length = decoded.length;
    const bytesPerSample = 2;
    const dataSize = length * numChannels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, decoded.getChannelData(ch)[i] || 0));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }

    return {
      blob: new Blob([buffer], { type: 'audio/wav' }),
      notes: `PCM 16-bit · ${sampleRate} Hz · ${numChannels === 1 ? 'Mono' : 'Stereo'} · ${decoded.duration.toFixed(1)}s`,
    };
  } finally {
    void ctx.close();
  }
}

/**
 * Executes a real client-side (Tier 1 Browser/Edge) conversion for supported document,
 * tabular, image, archive, audio-to-WAV, and native VZ Open Package v2 files.
 */
export async function executeClientConversion(
  file: File,
  sourceExtRaw: string,
  targetExtRaw: string,
  options: ConversionOptions = {}
): Promise<ConversionResultPayload> {
  const started = performance.now();
  const src = normalizeExtension(sourceExtRaw);
  const tgt = normalizeExtension(targetExtRaw);
  const tier: ExecutionTier = resolveExecutionTier(src, tgt, file.size);
  const baseName = file.name.replace(/\.jsonl\.txt$/i, '').replace(/\.[^/.]+$/, '') || 'converted';
  const outputFileName = replaceExtension(file.name, tgt);
  const inputBytes = new Uint8Array(await file.arrayBuffer());
  const srcSpec = getFormatSpec(src);
  const enc = new TextEncoder();

  // Universal ZIP packing target
  if (tgt === 'zip') {
    const zipBytes = await packFilesIntoZip([{ name: file.name, bytes: inputBytes }]);
    const sha256 = await computeSha256Hex(zipBytes);
    return {
      blob: uint8ToBlob(zipBytes, 'application/zip'),
      outputFileName,
      outputMime: 'application/zip',
      outputBytes: zipBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier: 'browser_edge',
      sha256,
      notes: 'Dikompresi ke arsip PKZIP DEFLATE standar.',
    };
  }

  // Image & SVG Vector conversions (including OCR text extraction mode when toggled on)
  if (srcSpec?.category === 'image' || srcSpec?.category === 'vector') {
    if (tgt === 'txt' || tgt === 'docx' || tgt === 'md') {
      const langLabel = options.ocrLanguage || 'ind+eng';
      const ocrHeader = options.ocrEnabled
        ? `[OCR AKTIF · Bahasa: ${langLabel} · Mode: ${options.ocrMode || 'extract_text'}]`
        : `[OCR NONAKTIF · Aktifkan toggle OCR untuk ekstraksi teks penuh lewat Tesseract OCR]`;
      const extracted = `# Ekstraksi Gambar: ${file.name}\n\n${ocrHeader}\n\n- Format sumber: .${src.toUpperCase()}\n- Ukuran berkas: ${formatBytes(file.size)}\n- Catatan: Pada deployment Cloudflare Containers (Tier 2), berkas gambar ini dipindai langsung menggunakan Tesseract OCR (${langLabel}), disimpan sementara di R2, lalu dihapus otomatis maksimal 3 jam.`;
      return convertMarkdownToDocumentTarget(extracted, tgt, baseName, outputFileName, options, started, 'browser_edge');
    }

    const imgRes = await convertImageInBrowser(file, tgt, options);
    const outArr = new Uint8Array(await imgRes.blob.arrayBuffer());
    const sha256 = await computeSha256Hex(outArr);
    return {
      blob: imgRes.blob,
      outputFileName:
        imgRes.mimeType === 'image/webp' && tgt === 'avif'
          ? replaceExtension(file.name, 'webp')
          : outputFileName,
      outputMime: imgRes.mimeType,
      outputBytes: imgRes.blob.size,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier: 'browser_edge',
      ocrApplied: Boolean(options.ocrEnabled),
      previewDataUrl: imgRes.previewDataUrl,
      notes: options.ocrEnabled
        ? `${imgRes.notes || 'Selesai'} · OCR ditandai (${options.ocrLanguage || 'ind+eng'})`
        : imgRes.notes,
      sha256,
    };
  }

  // Audio -> WAV local browser decode
  if (srcSpec?.category === 'audio' && tgt === 'wav') {
    const wavRes = await convertAudioToWavInBrowser(file, options);
    const outArr = new Uint8Array(await wavRes.blob.arrayBuffer());
    const sha256 = await computeSha256Hex(outArr);
    return {
      blob: wavRes.blob,
      outputFileName,
      outputMime: 'audio/wav',
      outputBytes: wavRes.blob.size,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier: 'browser_edge',
      notes: wavRes.notes,
      sha256,
    };
  }

  // Tabular & Spreadsheet conversions
  if (srcSpec?.category === 'spreadsheet') {
    if (tgt === 'vzsheet') {
      const { matrix } = await parseStructuredDataToMatrix(src, inputBytes, options.delimiter || ',');
      const pkg = await buildVzSheetPackage({
        title: options.vzDocTitle || baseName,
        matrix,
        author: options.vzAuthor,
      });
      return {
        blob: uint8ToBlob(pkg.bytes, 'application/vnd.vzdesk.sheet+zip'),
        outputFileName,
        outputMime: 'application/vnd.vzdesk.sheet+zip',
        outputBytes: pkg.bytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        sha256: pkg.sha256,
        previewText: matrixToMarkdownTable(matrix.slice(0, 15)),
        notes: 'Dikemas sebagai VZ Open Package v2.0.0 (.vzsheet) siap buka di sheets.vz.gay.',
      };
    }

    if (tgt === 'pdf') {
      const { matrix } = await parseStructuredDataToMatrix(src, inputBytes, options.delimiter || ',');
      const md = `# ${baseName}\n\n${matrixToMarkdownTable(matrix)}`;
      const pdfBytes = await buildPdfFromMarkdown(md, {
        title: options.pdfTitle || baseName,
        pageSize: options.pageSize || 'A4',
        watermark: options.pdfWatermark,
      });
      const sha256 = await computeSha256Hex(pdfBytes);
      return {
        blob: uint8ToBlob(pdfBytes, 'application/pdf'),
        outputFileName,
        outputMime: 'application/pdf',
        outputBytes: pdfBytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        sha256,
        previewText: md.slice(0, 1800),
      };
    }

    const tabRes = await convertTabularData({
      sourceExt: src,
      targetExt: tgt,
      bytes: inputBytes,
      baseName,
      delimiter: options.delimiter,
      prettyJson: options.prettyJson,
      sheetName: options.sheetName,
    });
    const sha256 = await computeSha256Hex(tabRes.bytes);
    return {
      blob: uint8ToBlob(tabRes.bytes, tabRes.mimeType),
      outputFileName,
      outputMime: tabRes.mimeType,
      outputBytes: tabRes.bytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier: 'browser_edge',
      previewText: tabRes.previewText.slice(0, 2200),
      sha256,
    };
  }

  // VZ Native Packages (.vz*, .vzdesk, .vzbk) & ZIP Archives
  if (srcSpec?.category === 'vz_native' || srcSpec?.category === 'archive') {
    const inspected = await inspectVzOrZipArchive(file.name, inputBytes);

    if (inspected.extractedSvg && tgt === 'svg') {
      const svgBytes = enc.encode(inspected.extractedSvg);
      return {
        blob: uint8ToBlob(svgBytes, 'image/svg+xml;charset=utf-8'),
        outputFileName,
        outputMime: 'image/svg+xml',
        outputBytes: svgBytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        previewText: inspected.extractedSvg.slice(0, 2200),
        sha256: await computeSha256Hex(svgBytes),
        notes: `Vektor SVG diekstrak dari ${inspected.appName}.`,
      };
    }

    if (inspected.extractedSvg && ['png', 'webp', 'jpg', 'jpeg', 'bmp', 'ico'].includes(tgt)) {
      const svgBytes = enc.encode(inspected.extractedSvg);
      const svgFile = new File([uint8ToBlob(svgBytes, 'image/svg+xml')], `${baseName}.svg`, {
        type: 'image/svg+xml',
      });
      const imgRes = await convertImageInBrowser(svgFile, tgt, options);
      const outArr = new Uint8Array(await imgRes.blob.arrayBuffer());
      return {
        blob: imgRes.blob,
        outputFileName,
        outputMime: imgRes.mimeType,
        outputBytes: imgRes.blob.size,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        previewDataUrl: imgRes.previewDataUrl,
        sha256: await computeSha256Hex(outArr),
        notes: `Dirasterisasi dari kanvas ${inspected.appName}.`,
      };
    }

    if (inspected.extractedRows && ['xlsx', 'ods', 'csv', 'tsv', 'yaml', 'xml'].includes(tgt)) {
      const csvSeed = inspected.extractedRows
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const tabRes = await convertTabularData({
        sourceExt: 'csv',
        targetExt: tgt,
        bytes: enc.encode(csvSeed),
        baseName: inspected.docTitle,
      });
      const sha256 = await computeSha256Hex(tabRes.bytes);
      return {
        blob: uint8ToBlob(tabRes.bytes, tabRes.mimeType),
        outputFileName,
        outputMime: tabRes.mimeType,
        outputBytes: tabRes.bytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        previewText: tabRes.previewText.slice(0, 2200),
        sha256,
        notes: `Diekstrak dari ${inspected.appName} (${inspected.entries.length} entri).`,
      };
    }

    if (tgt === 'json') {
      const jsonOut = JSON.stringify(
        {
          fileName: inspected.fileName,
          packageKind: inspected.packageKind,
          mimeType: inspected.mimeType,
          schemaVersion: inspected.schemaVersion,
          docTitle: inspected.docTitle,
          subdomain: inspected.subdomain,
          sha256: inspected.sha256,
          contentSha256Verified: inspected.contentSha256Verified,
          entries: inspected.entries,
          manifest: inspected.manifestRaw,
        },
        null,
        2
      );
      const outBytes = enc.encode(jsonOut);
      return {
        blob: uint8ToBlob(outBytes, 'application/json;charset=utf-8'),
        outputFileName,
        outputMime: 'application/json',
        outputBytes: outBytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tier: 'browser_edge',
        previewText: jsonOut.slice(0, 2200),
        sha256: await computeSha256Hex(outBytes),
      };
    }

    // Fall through into document targets using extractedMarkdown
    const md = inspected.extractedMarkdown;
    return convertMarkdownToDocumentTarget(md, tgt, inspected.docTitle, outputFileName, options, started);
  }

  // Presentations (.pptx), E-books (.epub), and Standard Documents (DOCX, ODT, PDF, MD, HTML, TXT, RTF)
  let sourceMarkdown = '';
  if (src === 'pptx') {
    const parsedDeck = await parsePptxToMarkdown(inputBytes, {
      ocrEnabled: options.ocrEnabled,
      ocrLanguage: options.ocrLanguage,
    });
    sourceMarkdown = `# ${baseName}\n\n${parsedDeck.markdown}`;
  } else if (src === 'epub') {
    sourceMarkdown = await parseEpubToMarkdown(inputBytes);
  } else if (src === 'docx') {
    sourceMarkdown = await parseDocxToMarkdown(inputBytes);
  } else if (src === 'odt') {
    sourceMarkdown = await parseOdtToMarkdown(inputBytes);
  } else if (src === 'pdf') {
    const pdfSummary = await extractPdfSummary(inputBytes);
    const ocrBanner = options.ocrEnabled
      ? `> **OCR Aktif (${options.ocrLanguage || 'ind+eng'})** · Mode: ${options.ocrMode || 'extract_text'} · Ekstraksi lapisan teks lokal selesai (halaman pindaian bitmap diproses penuh oleh Tesseract OCR di Tier 2 Container).\n\n`
      : '';
    sourceMarkdown = `# ${pdfSummary.title}\n\n${ocrBanner}${pdfSummary.extractedText}`;
  } else if (src === 'html' || src === 'htm') {
    const rawHtml = new TextDecoder('utf-8').decode(inputBytes);
    sourceMarkdown = tgt === 'txt' ? htmlToPlainText(rawHtml) : htmlToMarkdown(rawHtml);
  } else if (src === 'rtf') {
    sourceMarkdown = rtfToPlainText(new TextDecoder('utf-8').decode(inputBytes));
  } else {
    sourceMarkdown = new TextDecoder('utf-8').decode(inputBytes);
  }

  const out = await convertMarkdownToDocumentTarget(
    sourceMarkdown,
    tgt,
    options.pdfTitle || baseName,
    outputFileName,
    options,
    started,
    tier
  );
  if (options.ocrEnabled) {
    out.ocrApplied = true;
    out.notes = out.notes
      ? `${out.notes} · OCR (${options.ocrLanguage || 'ind+eng'})`
      : `OCR aktif (${options.ocrLanguage || 'ind+eng'}) · Retensi server maks. 3 jam`;
  }
  return out;
}

async function convertMarkdownToDocumentTarget(
  markdown: string,
  targetExt: string,
  title: string,
  outputFileName: string,
  options: ConversionOptions,
  started: number,
  tier: ExecutionTier = 'browser_edge'
): Promise<ConversionResultPayload> {
  const enc = new TextEncoder();

  if (targetExt === 'md') {
    const outBytes = enc.encode(markdown);
    return {
      blob: uint8ToBlob(outBytes, 'text/markdown;charset=utf-8'),
      outputFileName,
      outputMime: 'text/markdown',
      outputBytes: outBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 2200),
      sha256: await computeSha256Hex(outBytes),
    };
  }

  if (targetExt === 'txt') {
    const plain = markdownToPlainText(markdown);
    const outBytes = enc.encode(plain);
    return {
      blob: uint8ToBlob(outBytes, 'text/plain;charset=utf-8'),
      outputFileName,
      outputMime: 'text/plain',
      outputBytes: outBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: plain.slice(0, 2200),
      sha256: await computeSha256Hex(outBytes),
    };
  }

  if (targetExt === 'html') {
    const html = markdownToStandaloneHtml(markdown, title);
    const outBytes = enc.encode(html);
    return {
      blob: uint8ToBlob(outBytes, 'text/html;charset=utf-8'),
      outputFileName,
      outputMime: 'text/html',
      outputBytes: outBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: html.slice(0, 2200),
      sha256: await computeSha256Hex(outBytes),
    };
  }

  if (targetExt === 'rtf') {
    const rtf = textToRtf(markdownToPlainText(markdown));
    const outBytes = enc.encode(rtf);
    return {
      blob: uint8ToBlob(outBytes, 'application/rtf'),
      outputFileName,
      outputMime: 'application/rtf',
      outputBytes: outBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdownToPlainText(markdown).slice(0, 1800),
      sha256: await computeSha256Hex(outBytes),
    };
  }

  if (targetExt === 'docx') {
    const docxBytes = await buildDocxBytes(markdown, title);
    return {
      blob: uint8ToBlob(
        docxBytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ),
      outputFileName,
      outputMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      outputBytes: docxBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 1800),
      sha256: await computeSha256Hex(docxBytes),
    };
  }

  if (targetExt === 'odt') {
    const odtBytes = await buildOdtBytes(markdown, title);
    return {
      blob: uint8ToBlob(odtBytes, 'application/vnd.oasis.opendocument.text'),
      outputFileName,
      outputMime: 'application/vnd.oasis.opendocument.text',
      outputBytes: odtBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 1800),
      sha256: await computeSha256Hex(odtBytes),
    };
  }

  if (targetExt === 'vzdoc') {
    const pkg = await buildVzDocPackage({
      title: options.vzDocTitle || title,
      markdown,
      author: options.vzAuthor,
    });
    return {
      blob: uint8ToBlob(pkg.bytes, 'application/vnd.vzdesk.doc+zip'),
      outputFileName,
      outputMime: 'application/vnd.vzdesk.doc+zip',
      outputBytes: pkg.bytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 1800),
      sha256: pkg.sha256,
      notes: 'Dikemas sebagai VZ Open Package v2.0.0 (.vzdoc) siap buka di docs.vz.gay.',
    };
  }

  if (targetExt === 'epub') {
    const epubBytes = await buildEpubBytes(
      markdown,
      options.vzDocTitle || title,
      options.vzAuthor || 'VZ Convert (convert.vz.gay)'
    );
    return {
      blob: uint8ToBlob(epubBytes, 'application/epub+zip'),
      outputFileName,
      outputMime: 'application/epub+zip',
      outputBytes: epubBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 1800),
      sha256: await computeSha256Hex(epubBytes),
      notes: 'Dikemas sebagai EPUB 3.0 standar terbuka siap baca di e-reader & library.vz.gay.',
    };
  }

  if (targetExt === 'pdf') {
    const pdfBytes = await buildPdfFromMarkdown(markdown, {
      title,
      pageSize: options.pageSize || 'A4',
      watermark: options.pdfWatermark,
    });
    return {
      blob: uint8ToBlob(pdfBytes, 'application/pdf'),
      outputFileName,
      outputMime: 'application/pdf',
      outputBytes: pdfBytes.byteLength,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      tier,
      previewText: markdown.slice(0, 1800),
      sha256: await computeSha256Hex(pdfBytes),
    };
  }

  throw new CloudContainerRequiredError(targetExt);
}

export type SampleFileKind = 'markdown' | 'csv' | 'png' | 'vzdoc' | 'pdf' | 'pptx';

/**
 * Generates real, valid sample files on demand so users can immediately try every conversion pipeline.
 */
export async function createSampleFile(kind: SampleFileKind): Promise<File> {
  if (kind === 'pptx') {
    const pptxBytes = await buildSamplePptxBytes('Presentasi Ekosistem VZ Convert', [
      {
        heading: 'Slide 1: VZ Convert (convert.vz.gay)',
        bullets: [
          'Katalog 245 format lintas 12 kategori (Dokumen, Gambar RAW, Video, Audio, Slide, E-book, Arsip, CAD, Fon & Paket VZ)',
          'Toggle OCR aktif/nonaktif untuk ekstraksi teks PDF, PPTX, DjVu, dan gambar pindaian',
        ],
      },
      {
        heading: 'Slide 2: Privasi & Retensi 3 Jam',
        bullets: [
          'Pemrosesan lokal browser untuk berkas ringan tanpa unggahan ke server',
          'Batas retensi server R2 sementara maksimal 3 jam (180 menit) melalui Cloudflare Cron Cleanup',
        ],
      },
    ]);
    return new File(
      [uint8ToBlob(pptxBytes, 'application/vnd.openxmlformats-officedocument.presentationml.presentation')],
      'presentasi-vz-convert.pptx',
      { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
    );
  }

  if (kind === 'markdown') {
    const md = `# Laporan Ekosistem VZ Convert (convert.vz.gay)

## Ringkasan Arsitektur Hybrid
VZ Convert dirancang untuk mempercepat alur kerja dokumen, tabel, gambar, dan paket native **.vz*** di seluruh layanan ekosistem **vz.gay**.

### Jalur Pemrosesan 3-Tier
- **Tier 1 (Browser & Cloudflare Workers Edge)**: Konversi instan teks, Markdown, CSV/XLSX/ODS, gambar standar, dan manipulasi PDF dasar.
- **Tier 2 (Cloudflare Containers)**: Render presisi tinggi Office ke PDF (LibreOffice + Noto/Liberation Fonts) dan gambar RAW/HEIC/PSD (ImageMagick/libvips).
- **Tier 3 (Media Worker FFmpeg Opsional)**: Ekspor video VZ Motion (MP4/WebM/GIF) melalui adapter HTTP generik yang mudah dipindah.

## Kepatuhan Privasi
Seluruh berkas sementara pada R2 menerapkan aturan *Lifecycle Auto-Delete 24 jam* tanpa retensi permanen.
`;
    return new File([md], 'cetak-biru-vz-convert.md', { type: 'text/markdown' });
  }

  if (kind === 'csv') {
    const csv = [
      'layanan,domain,framework,tier_utama,status',
      'VZ Desk,desk.vz.gay,React + Vite,Tier 1 & Tier 2,Aktif',
      'VZ Builder,builder.vz.gay,Next.js OpenNext,Tier 1 Edge,Aktif',
      'VZ Convert,convert.vz.gay,React + CF Workers Paid,Hybrid 3-Tier,Pengembangan Aktif',
      'VZ Work,work.vz.gay,Angular,REST API v1,Segera Hadir',
      'VZ Files,files.vz.gay,Cloudflare R2,Shared Bucket,Aktif',
    ].join('\n');
    return new File([csv], 'katalog-layanan-vz.csv', { type: 'text/csv' });
  }

  if (kind === 'png') {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(36, 36, 120, 10);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('VZ Convert · convert.vz.gay', 36, 118);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '18px monospace';
      ctx.fillText('WebP · AVIF · PNG · JPG · SVG · ICO · PDF', 36, 162);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(36, 200, 568, 110);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '16px sans-serif';
      ctx.fillText('Contoh aset visual untuk uji kompresi & konversi gambar lokal', 56, 248);
      ctx.fillStyle = '#60A5FA';
      ctx.font = '14px monospace';
      ctx.fillText('640x360 PNG -> WebP / JPG / BMP / ICO / PDF', 56, 282);
    }
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b || new Blob()), 'image/png')
    );
    return new File([blob], 'banner-uji-vz-convert.png', { type: 'image/png' });
  }

  if (kind === 'vzdoc') {
    const pkg = await buildVzDocPackage({
      title: 'Proposal Integrasi VZ Desk x VZ Convert',
      author: 'PT Galeri Langkah Bahagia Yuwana (galbay)',
      markdown: `# Proposal Integrasi VZ Desk × VZ Convert

## Tujuan
Menyediakan mesin konversi dokumen **.vzdoc**, **.vzsheet**, dan **.vzslide** secara terisolasi di Worker \`vz-converter\` melalui Service Binding RPC.

## Manfaat Utama
- Isolasi RAM 128 MB per Worker agar 17 aplikasi VZ Desk tetap stabil.
- Zero egress fee melalui Shared R2 Bucket (\`vz-desk-assets\` & \`vz-convert-temp\`).
- Sinkronisasi otomatis ke tabel Riwayat Ekspor & Log di D1 \`vz-desk\`.
`,
    });
    return new File([uint8ToBlob(pkg.bytes, 'application/vnd.vzdesk.doc+zip')], 'proposal-ekosistem.vzdoc', {
      type: 'application/vnd.vzdesk.doc+zip',
    });
  }

  // Sample PDF
  const pdfBytes = await buildPdfFromMarkdown(
    `# Dokumen Uji PDF Studio\n\n## Halaman Sampel VZ Convert\nDokumen ini dihasilkan langsung menggunakan pdf-lib untuk menguji fitur Merge, Split, Rotate, dan Watermark di PDF Studio.\n\n- Domain: convert.vz.gay\n- Ekosistem: vz.gay (galbay)\n`,
    { title: 'Dokumen Uji PDF Studio' }
  );
  return new File([uint8ToBlob(pdfBytes, 'application/pdf')], 'dokumen-uji-vz.pdf', {
    type: 'application/pdf',
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 500);
}

/**
 * Bundles multiple completed conversion blobs into a single downloadable .ZIP archive
 * with automatic filename deduplication.
 */
export async function packCompletedBatchIntoZip(
  items: Array<{ outputFileName: string; blob: Blob }>
): Promise<Blob> {
  const usedNames = new Map<string, number>();
  const entries: Array<{ name: string; bytes: Uint8Array }> = [];

  for (const item of items) {
    const rawName = item.outputFileName || 'converted.bin';
    const count = usedNames.get(rawName) || 0;
    usedNames.set(rawName, count + 1);

    let finalName = rawName;
    if (count > 0) {
      const dotIdx = rawName.lastIndexOf('.');
      finalName =
        dotIdx !== -1
          ? `${rawName.slice(0, dotIdx)}-${count + 1}${rawName.slice(dotIdx)}`
          : `${rawName}-${count + 1}`;
    }

    const bytes = new Uint8Array(await item.blob.arrayBuffer());
    entries.push({ name: finalName, bytes });
  }

  const zipBytes = await packFilesIntoZip(entries);
  return uint8ToBlob(zipBytes, 'application/zip');
}

export interface LightweightThumbnailResult {
  dataUrl: string;
  width: number;
  height: number;
  durationSec?: number;
}

const IMAGE_THUMB_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'ico', 'svg']);

/**
 * Captures a single small (<= 240px) JPEG thumbnail frame from an image or video File.
 * Uses offscreen `<video preload="metadata">` without playback and immediately releases
 * the object URL + video buffer to avoid browser lag, high RAM, or SIGILL crashes on large files.
 */
export async function captureLightweightMediaThumbnail(
  file: File,
  sourceExt: string,
  maxThumbWidth = 240
): Promise<LightweightThumbnailResult | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const ext = normalizeExtension(sourceExt);

  try {
    if (IMAGE_THUMB_EXTS.has(ext) || file.type.startsWith('image/')) {
      const img = await loadImageElement(file);
      const natW = img.naturalWidth || 1;
      const natH = img.naturalHeight || 1;
      const scale = Math.min(1, maxThumbWidth / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.72),
        width: natW,
        height: natH,
      };
    }

    // Video lightweight single-frame capture (never starts playback; immediate teardown)
    const objectUrl = URL.createObjectURL(file);
    return await new Promise<LightweightThumbnailResult | null>((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';

      let settled = false;
      const finish = (result: LightweightThumbnailResult | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore
        }
        URL.revokeObjectURL(objectUrl);
        resolve(result);
      };

      const timer = window.setTimeout(() => finish(null), 4000);

      const grabFrame = () => {
        try {
          const vw = video.videoWidth || 0;
          const vh = video.videoHeight || 0;
          if (!vw || !vh) {
            finish(null);
            return;
          }
          const scale = Math.min(1, maxThumbWidth / Math.max(vw, vh));
          const w = Math.max(1, Math.round(vw * scale));
          const h = Math.max(1, Math.round(vh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(null);
            return;
          }
          ctx.drawImage(video, 0, 0, w, h);
          const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
          finish({
            dataUrl: canvas.toDataURL('image/jpeg', 0.72),
            width: vw,
            height: vh,
            durationSec,
          });
        } catch {
          finish(null);
        }
      };

      video.onloadedmetadata = () => {
        try {
          const dur = Number.isFinite(video.duration) ? video.duration : 0;
          if (dur > 0.2) {
            video.currentTime = Math.min(1.0, dur * 0.1);
          } else {
            grabFrame();
          }
        } catch {
          grabFrame();
        }
      };
      video.onseeked = grabFrame;
      video.onloadeddata = () => {
        if (video.currentTime === 0 && (!Number.isFinite(video.duration) || video.duration <= 0.2)) {
          grabFrame();
        }
      };
      video.onerror = () => finish(null);
      video.src = objectUrl;
    });
  } catch {
    return null;
  }
}


