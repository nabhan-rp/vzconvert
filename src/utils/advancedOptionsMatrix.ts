import type { ConversionOptions, OcrLanguageCode } from '../types/converter';

export type AdvancedOptionGroup =
  | 'video'
  | 'audio'
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'archive'
  | 'ebook'
  | 'vz_native'
  | 'none';

export type VideoCodecOption =
  | 'auto'
  | 'h264'
  | 'h265'
  | 'mpeg4'
  | 'mpeg2'
  | 'vp9'
  | 'vp8'
  | 'av1'
  | 'copy';

export type AudioCodecOption =
  | 'auto'
  | 'aac'
  | 'mp3'
  | 'opus'
  | 'flac'
  | 'pcm'
  | 'ac3'
  | 'vorbis'
  | 'copy';

export interface AdvancedOptionsCapabilities {
  hasAdvancedConfigs: boolean;
  group: AdvancedOptionGroup;
  supportsThumbnailPreview: boolean;
  // Video capabilities
  videoCodecs: VideoCodecOption[];
  supportsVideoBitrate: boolean;
  supportsVideoCrf: boolean;
  supportsFps: boolean;
  supportsResolution: boolean;
  supportsVideoMetadata: boolean;
  // Audio capabilities
  audioCodecs: AudioCodecOption[];
  supportsAudioBitrate: boolean;
  supportsAudioCompressionLevel: boolean;
  supportsSampleRate: boolean;
  supportsChannels: boolean;
  supportsAudioMetadata: boolean;
  // Shared visual capabilities
  supportsQuality: boolean;
  supportsAspectRatio: boolean;
  supportsRotate: boolean;
  supportsResizeDimensions: boolean;
  supportsFlattenBackground: boolean;
  supportsExifMetadata: boolean;
  // PDF capabilities
  supportsPdfPageSize: boolean;
  supportsPdfCompression: boolean;
  supportsPdfSecurity: boolean;
  supportsPdfMetadata: boolean;
  // Domain-specific capabilities
  supportsSpreadsheet: boolean;
  supportsArchiveCompression: boolean;
  supportsEbookMetadata: boolean;
  supportsVzMetadata: boolean;
  supportsOcr: boolean;
}

const VIDEO_OUTPUT_CODECS: Record<string, VideoCodecOption[]> = {
  mp4: ['auto', 'h264', 'h265', 'mpeg4', 'av1', 'copy'],
  m4v: ['auto', 'h264', 'h265', 'mpeg4', 'copy'],
  mov: ['auto', 'h264', 'h265', 'mpeg4', 'copy'],
  mkv: ['auto', 'h264', 'h265', 'vp9', 'av1', 'mpeg4', 'copy'],
  webm: ['auto', 'vp9', 'av1', 'vp8'],
  avi: ['auto', 'mpeg4', 'h264', 'mpeg2', 'copy'],
  '3gp': ['auto', 'h264', 'mpeg4'],
  '3g2': ['auto', 'h264', 'mpeg4'],
  flv: ['auto', 'h264', 'mpeg4'],
  ts: ['auto', 'h264', 'h265', 'mpeg2', 'copy'],
  mts: ['auto', 'h264', 'h265', 'mpeg2', 'copy'],
  m2ts: ['auto', 'h264', 'h265', 'mpeg2', 'copy'],
  mpg: ['auto', 'mpeg2', 'mpeg4'],
  mpeg: ['auto', 'mpeg2', 'mpeg4'],
  vob: ['auto', 'mpeg2'],
  ogv: ['auto', 'vp8', 'vp9'],
  wmv: ['auto', 'mpeg4', 'h264'],
  asf: ['auto', 'mpeg4', 'h264'],
  f4v: ['auto', 'h264'],
  mxf: ['auto', 'h264', 'mpeg2'],
  rm: ['auto', 'mpeg4'],
};

const VIDEO_AUDIO_CODECS: Record<string, AudioCodecOption[]> = {
  mp4: ['auto', 'aac', 'mp3', 'opus', 'ac3', 'copy'],
  m4v: ['auto', 'aac', 'ac3', 'copy'],
  mov: ['auto', 'aac', 'pcm', 'mp3', 'copy'],
  mkv: ['auto', 'aac', 'opus', 'flac', 'mp3', 'ac3', 'copy'],
  webm: ['auto', 'opus', 'vorbis'],
  avi: ['auto', 'mp3', 'aac', 'pcm', 'ac3', 'copy'],
  '3gp': ['auto', 'aac'],
  '3g2': ['auto', 'aac'],
  flv: ['auto', 'aac', 'mp3'],
  ts: ['auto', 'aac', 'mp3', 'ac3', 'copy'],
  mts: ['auto', 'aac', 'ac3', 'copy'],
  m2ts: ['auto', 'aac', 'ac3', 'copy'],
  mpg: ['auto', 'mp3', 'ac3'],
  mpeg: ['auto', 'mp3', 'ac3'],
  vob: ['auto', 'ac3', 'mp3'],
  ogv: ['auto', 'vorbis', 'opus'],
  wmv: ['auto', 'aac', 'mp3'],
  asf: ['auto', 'aac', 'mp3'],
  f4v: ['auto', 'aac'],
  mxf: ['auto', 'pcm', 'aac'],
  rm: ['auto', 'aac'],
};

const AUDIO_OUTPUT_EXTS = new Set([
  'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus',
  'wma', 'aiff', 'aif', 'ac3', 'amr', 'mka', 'alac', 'caf', 'mp2', 'wv',
]);

const LOSSLESS_AUDIO_EXTS = new Set(['wav', 'flac', 'aiff', 'aif', 'alac', 'caf', 'wv']);

const IMAGE_OUTPUT_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'avif', 'jxl', 'gif', 'bmp',
  'tiff', 'tif', 'ico', 'heic', 'heif', 'tga', 'jp2', 'ppm', 'pgm', 'pbm', 'qoi',
]);

const LOSSY_QUALITY_IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'webp', 'avif', 'jxl', 'heic', 'heif', 'jp2', 'png', 'tiff', 'tif',
]);

const EXIF_CAPABLE_IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'avif', 'jxl', 'tiff', 'tif', 'heic', 'heif',
]);

const FLATTEN_BG_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'bmp', 'ppm', 'pgm', 'pbm']);

const SPREADSHEET_OUTPUT_EXTS = new Set(['csv', 'tsv', 'xlsx', 'xls', 'ods', 'json']);

const ARCHIVE_OUTPUT_EXTS = new Set(['zip', '7z', 'tar.gz', 'tgz', 'gz', 'tar.bz2', 'bz2', 'tar.xz', 'xz', 'zst']);

const EBOOK_OUTPUT_EXTS = new Set(['epub', 'mobi', 'azw3', 'fb2', 'lit', 'lrf', 'pdb', 'rtf']);

const VZ_NATIVE_OUTPUT_EXTS = new Set(['vzdoc', 'vzsheet', 'vzslide', 'vzpkg', 'vzpack']);

const OCR_SOURCE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tiff', 'tif', 'heic', 'heif']);
const OCR_TARGET_EXTS = new Set(['txt', 'md', 'docx', 'pdf', 'html', 'rtf', 'odt', 'vzdoc']);

const THUMBNAIL_VIDEO_SOURCES = new Set([
  ...Object.keys(VIDEO_OUTPUT_CODECS),
  'gif', 'divx', 'xvid', 'rmvb', 'ogm', 'wtv', 'dvr-ms',
]);

const THUMBNAIL_IMAGE_SOURCES = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'ico', 'svg',
]);

export function normalizeExtLower(ext: string): string {
  return String(ext || '').trim().toLowerCase().replace(/^\.+/, '');
}

/**
 * Output-driven capability matrix:
 * - `sourceExt` determines input filtering & whether thumbnail preview / OCR are applicable.
 * - `targetExt` strictly determines `hasAdvancedConfigs` and which advanced controls appear.
 * If `hasAdvancedConfigs === false`, the UI hides the Advanced Options button & panel completely.
 */
export function getAdvancedOptionsCapabilities(
  sourceExtRaw: string,
  targetExtRaw: string,
): AdvancedOptionsCapabilities {
  const src = normalizeExtLower(sourceExtRaw);
  const dst = normalizeExtLower(targetExtRaw);

  const supportsThumbnailPreview =
    THUMBNAIL_VIDEO_SOURCES.has(src) || THUMBNAIL_IMAGE_SOURCES.has(src);
  const supportsOcr = OCR_SOURCE_EXTS.has(src) && OCR_TARGET_EXTS.has(dst);

  const base: AdvancedOptionsCapabilities = {
    hasAdvancedConfigs: false,
    group: 'none',
    supportsThumbnailPreview,
    videoCodecs: [],
    supportsVideoBitrate: false,
    supportsVideoCrf: false,
    supportsFps: false,
    supportsResolution: false,
    supportsVideoMetadata: false,
    audioCodecs: [],
    supportsAudioBitrate: false,
    supportsAudioCompressionLevel: false,
    supportsSampleRate: false,
    supportsChannels: false,
    supportsAudioMetadata: false,
    supportsQuality: false,
    supportsAspectRatio: false,
    supportsRotate: false,
    supportsResizeDimensions: false,
    supportsFlattenBackground: false,
    supportsExifMetadata: false,
    supportsPdfPageSize: false,
    supportsPdfCompression: false,
    supportsPdfSecurity: false,
    supportsPdfMetadata: false,
    supportsSpreadsheet: false,
    supportsArchiveCompression: false,
    supportsEbookMetadata: false,
    supportsVzMetadata: false,
    supportsOcr,
  };

  if (!dst) {
    return base;
  }

  // 1. Video target formats (or animated GIF produced from a video source)
  if (dst in VIDEO_OUTPUT_CODECS || (dst === 'gif' && THUMBNAIL_VIDEO_SOURCES.has(src) && src !== 'gif')) {
    const isAnimatedGif = dst === 'gif';
    const videoCodecs = isAnimatedGif ? [] : VIDEO_OUTPUT_CODECS[dst] || ['auto', 'h264'];
    const audioCodecs = isAnimatedGif ? [] : VIDEO_AUDIO_CODECS[dst] || ['auto', 'aac'];
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'video',
      videoCodecs,
      audioCodecs,
      supportsVideoBitrate: !isAnimatedGif,
      supportsVideoCrf: !isAnimatedGif,
      supportsFps: true,
      supportsResolution: true,
      supportsAspectRatio: true,
      supportsRotate: true,
      supportsAudioBitrate: !isAnimatedGif,
      supportsSampleRate: !isAnimatedGif,
      supportsChannels: !isAnimatedGif,
      supportsVideoMetadata: !isAnimatedGif,
    };
  }

  // 2. Audio target formats
  if (AUDIO_OUTPUT_EXTS.has(dst)) {
    const isLossless = LOSSLESS_AUDIO_EXTS.has(dst);
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'audio',
      supportsAudioBitrate: !isLossless,
      supportsAudioCompressionLevel: dst === 'flac' || dst === 'mp3' || dst === 'ogg' || dst === 'oga' || dst === 'opus',
      supportsSampleRate: true,
      supportsChannels: true,
      supportsAudioMetadata: dst !== 'amr',
    };
  }

  // 3. PDF target format
  if (dst === 'pdf') {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'pdf',
      supportsPdfPageSize: true,
      supportsPdfCompression: true,
      supportsPdfSecurity: true,
      supportsPdfMetadata: true,
      supportsOcr,
    };
  }

  // 4. Image / Photo target formats
  if (IMAGE_OUTPUT_EXTS.has(dst)) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'image',
      supportsQuality: LOSSY_QUALITY_IMAGE_EXTS.has(dst),
      supportsAspectRatio: dst !== 'ico',
      supportsRotate: true,
      supportsResizeDimensions: true,
      supportsFlattenBackground: FLATTEN_BG_IMAGE_EXTS.has(dst),
      supportsExifMetadata: EXIF_CAPABLE_IMAGE_EXTS.has(dst),
    };
  }

  // 5. Spreadsheet / Tabular data target formats
  if (SPREADSHEET_OUTPUT_EXTS.has(dst)) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'spreadsheet',
      supportsSpreadsheet: true,
    };
  }

  // 6. Archive target formats
  if (ARCHIVE_OUTPUT_EXTS.has(dst)) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'archive',
      supportsArchiveCompression: true,
    };
  }

  // 7. E-book target formats
  if (EBOOK_OUTPUT_EXTS.has(dst)) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'ebook',
      supportsEbookMetadata: true,
    };
  }

  // 8. VZ Native package targets
  if (VZ_NATIVE_OUTPUT_EXTS.has(dst)) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'vz_native',
      supportsVzMetadata: true,
      supportsOcr,
    };
  }

  // 9. OCR-only text targets (e.g. PNG/PDF -> TXT/MD/DOCX)
  if (supportsOcr) {
    return {
      ...base,
      hasAdvancedConfigs: true,
      group: 'none',
      supportsOcr: true,
    };
  }

  return base;
}

const ALLOWED_VIDEO_CODECS = new Set(['auto', 'h264', 'h265', 'mpeg4', 'mpeg2', 'vp9', 'vp8', 'av1', 'copy']);
const ALLOWED_AUDIO_CODECS = new Set(['auto', 'aac', 'mp3', 'opus', 'flac', 'pcm', 'ac3', 'vorbis', 'copy']);
const ALLOWED_VIDEO_BITRATES = new Set(['auto', '500k', '1000k', '1500k', '2500k', '4000k', '6000k', '8000k', '12000k', '20000k']);
const ALLOWED_AUDIO_BITRATES = new Set(['auto', '64k', '96k', '128k', '160k', '192k', '256k', '320k']);
const ALLOWED_FPS = new Set([12, 15, 24, 25, 30, 48, 50, 60]);
const ALLOWED_ASPECT_RATIOS = new Set(['original', '16:9', '9:16', '4:3', '3:4', '1:1', '21:9', '3:2', '4:5']);
const ALLOWED_RESOLUTIONS = new Set(['original', '2160p', '1440p', '1080p', '720p', '480p', '360p']);
const ALLOWED_ROTATE = new Set([0, 90, 180, 270]);
const ALLOWED_SAMPLE_RATES = new Set([16000, 22050, 44100, 48000, 96000]);
const ALLOWED_PAGE_SIZES = new Set(['A4', 'Letter', 'Legal', 'A3', 'A5', 'F4']);
const ALLOWED_ORIENTATIONS = new Set(['auto', 'portrait', 'landscape']);
const ALLOWED_PDF_COMPRESSIONS = new Set(['none', 'screen', 'ebook', 'printer', 'prepress']);
const ALLOWED_DELIMITERS = new Set([',', ';', '\t']);
const ALLOWED_OCR_LANGS = new Set(['ind+eng', 'ind', 'eng', 'jpn', 'ara', 'chi_sim']);

function clampInt(val: unknown, min: number, max: number): number | undefined {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanText(val: unknown, maxLen = 160): string | undefined {
  if (typeof val !== 'string') return undefined;
  // Strip ASCII control characters and null bytes to keep CLI metadata safe
  const cleaned = val.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : undefined;
}

function cleanPassword(val: unknown, maxLen = 64): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Strict allowlist sanitizer for ConversionOptions.
 * Safe to invoke on Browser, Cloudflare Worker, and Container servers.
 */
export function sanitizeConversionOptions(raw: unknown): ConversionOptions {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const out: ConversionOptions = {};

  // Image & shared
  const quality = clampInt(input.quality, 1, 100);
  if (quality !== undefined) out.quality = quality;

  const maxWidth = clampInt(input.maxWidth, 16, 12000);
  if (maxWidth !== undefined) out.maxWidth = maxWidth;

  const maxHeight = clampInt(input.maxHeight, 16, 12000);
  if (maxHeight !== undefined) out.maxHeight = maxHeight;

  if (typeof input.backgroundHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.backgroundHex.trim())) {
    out.backgroundHex = input.backgroundHex.trim().toLowerCase();
  }

  if (typeof input.aspectRatio === 'string' && ALLOWED_ASPECT_RATIOS.has(input.aspectRatio)) {
    out.aspectRatio = input.aspectRatio as ConversionOptions['aspectRatio'];
  }

  const rotateNum = Number(input.rotate);
  if (ALLOWED_ROTATE.has(rotateNum)) {
    out.rotate = rotateNum as 0 | 90 | 180 | 270;
  }

  if (typeof input.stripMetadata === 'boolean') out.stripMetadata = input.stripMetadata;

  // EXIF & general metadata
  const exifArtist = cleanText(input.exifArtist, 120);
  if (exifArtist) out.exifArtist = exifArtist;
  const exifCopyright = cleanText(input.exifCopyright, 160);
  if (exifCopyright) out.exifCopyright = exifCopyright;
  const exifDescription = cleanText(input.exifDescription, 240);
  if (exifDescription) out.exifDescription = exifDescription;

  // Video
  if (typeof input.videoCodec === 'string' && ALLOWED_VIDEO_CODECS.has(input.videoCodec)) {
    out.videoCodec = input.videoCodec as ConversionOptions['videoCodec'];
  }
  if (typeof input.videoBitrate === 'string' && ALLOWED_VIDEO_BITRATES.has(input.videoBitrate)) {
    out.videoBitrate = input.videoBitrate;
  }
  const videoCrf = clampInt(input.videoCrf, 14, 42);
  if (videoCrf !== undefined) out.videoCrf = videoCrf;

  const videoFps = Number(input.videoFps);
  if (ALLOWED_FPS.has(videoFps)) {
    out.videoFps = videoFps;
  }
  if (typeof input.resolution === 'string' && ALLOWED_RESOLUTIONS.has(input.resolution)) {
    out.resolution = input.resolution as ConversionOptions['resolution'];
  }

  // Audio
  if (typeof input.audioCodec === 'string' && ALLOWED_AUDIO_CODECS.has(input.audioCodec)) {
    out.audioCodec = input.audioCodec as ConversionOptions['audioCodec'];
  }
  if (typeof input.audioBitrate === 'string' && ALLOWED_AUDIO_BITRATES.has(input.audioBitrate)) {
    out.audioBitrate = input.audioBitrate;
  }
  const audioComp = clampInt(input.audioCompressionLevel, 0, 12);
  if (audioComp !== undefined) out.audioCompressionLevel = audioComp;

  const sampleRate = Number(input.sampleRate);
  if (ALLOWED_SAMPLE_RATES.has(sampleRate)) {
    out.sampleRate = sampleRate;
  }
  if (typeof input.mono === 'boolean') out.mono = input.mono;
  if (input.audioChannels === 'original' || input.audioChannels === 'stereo' || input.audioChannels === 'mono') {
    out.audioChannels = input.audioChannels;
  }

  // Media metadata
  const metaTitle = cleanText(input.metaTitle, 160);
  if (metaTitle) out.metaTitle = metaTitle;
  const metaArtist = cleanText(input.metaArtist, 160);
  if (metaArtist) out.metaArtist = metaArtist;
  const metaAlbum = cleanText(input.metaAlbum, 160);
  if (metaAlbum) out.metaAlbum = metaAlbum;
  const metaYear = cleanText(input.metaYear, 10);
  if (metaYear && /^\d{4}$/.test(metaYear)) out.metaYear = metaYear;
  const metaGenre = cleanText(input.metaGenre, 80);
  if (metaGenre) out.metaGenre = metaGenre;
  const metaComment = cleanText(input.metaComment, 240);
  if (metaComment) out.metaComment = metaComment;

  // Document & PDF
  const docTitle = cleanText(input.docTitle, 160);
  if (docTitle) out.docTitle = docTitle;
  if (typeof input.pageSize === 'string' && ALLOWED_PAGE_SIZES.has(input.pageSize)) {
    out.pageSize = input.pageSize as ConversionOptions['pageSize'];
  }
  if (typeof input.pageOrientation === 'string' && ALLOWED_ORIENTATIONS.has(input.pageOrientation)) {
    out.pageOrientation = input.pageOrientation as ConversionOptions['pageOrientation'];
  }
  if (typeof input.pdfCompression === 'string' && ALLOWED_PDF_COMPRESSIONS.has(input.pdfCompression)) {
    out.pdfCompression = input.pdfCompression as ConversionOptions['pdfCompression'];
  }
  const pdfUserPassword = cleanPassword(input.pdfUserPassword);
  if (pdfUserPassword) out.pdfUserPassword = pdfUserPassword;
  const pdfOwnerPassword = cleanPassword(input.pdfOwnerPassword);
  if (pdfOwnerPassword) out.pdfOwnerPassword = pdfOwnerPassword;
  const pdfUnlockPassword = cleanPassword(input.pdfUnlockPassword);
  if (pdfUnlockPassword) out.pdfUnlockPassword = pdfUnlockPassword;
  if (typeof input.pdfLockAll === 'boolean') out.pdfLockAll = input.pdfLockAll;
  if (typeof input.pdfAllowPrint === 'boolean') out.pdfAllowPrint = input.pdfAllowPrint;
  if (typeof input.pdfAllowModify === 'boolean') out.pdfAllowModify = input.pdfAllowModify;
  if (typeof input.pdfAllowCopy === 'boolean') out.pdfAllowCopy = input.pdfAllowCopy;

  const pdfAuthor = cleanText(input.pdfAuthor, 160);
  if (pdfAuthor) out.pdfAuthor = pdfAuthor;
  const pdfSubject = cleanText(input.pdfSubject, 200);
  if (pdfSubject) out.pdfSubject = pdfSubject;
  const pdfKeywords = cleanText(input.pdfKeywords, 240);
  if (pdfKeywords) out.pdfKeywords = pdfKeywords;
  const pdfCreator = cleanText(input.pdfCreator, 120);
  if (pdfCreator) out.pdfCreator = pdfCreator;
  const pdfProducer = cleanText(input.pdfProducer, 120);
  if (pdfProducer) out.pdfProducer = pdfProducer;

  // Spreadsheet
  if (typeof input.delimiter === 'string' && ALLOWED_DELIMITERS.has(input.delimiter)) {
    out.delimiter = input.delimiter as ',' | ';' | '\t';
  }
  const sheetName = cleanText(input.sheetName, 31);
  if (sheetName) out.sheetName = sheetName;
  if (typeof input.prettyJson === 'boolean') out.prettyJson = input.prettyJson;

  // Archive
  const archiveLevel = clampInt(input.archiveCompressionLevel, 0, 9);
  if (archiveLevel !== undefined) out.archiveCompressionLevel = archiveLevel;

  // E-book
  const ebookTitle = cleanText(input.ebookTitle, 160);
  if (ebookTitle) out.ebookTitle = ebookTitle;
  const ebookAuthor = cleanText(input.ebookAuthor, 160);
  if (ebookAuthor) out.ebookAuthor = ebookAuthor;
  const ebookLang = cleanText(input.ebookLanguage, 16);
  if (ebookLang && /^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?$/.test(ebookLang)) {
    out.ebookLanguage = ebookLang;
  }

  // OCR
  if (typeof input.enableOcr === 'boolean') out.enableOcr = input.enableOcr;
  if (typeof input.ocrLanguage === 'string' && ALLOWED_OCR_LANGS.has(input.ocrLanguage)) {
    out.ocrLanguage = input.ocrLanguage as OcrLanguageCode;
  }

  return out;
}

const VIDEO_CODEC_TO_FFMPEG: Record<string, string> = {
  h264: 'libx264',
  h265: 'libx265',
  mpeg4: 'mpeg4',
  mpeg2: 'mpeg2video',
  vp9: 'libvpx-vp9',
  vp8: 'libvpx',
  av1: 'libaom-av1',
  copy: 'copy',
};

const AUDIO_CODEC_TO_FFMPEG: Record<string, string> = {
  aac: 'aac',
  mp3: 'libmp3lame',
  opus: 'libopus',
  flac: 'flac',
  pcm: 'pcm_s16le',
  ac3: 'ac3',
  vorbis: 'libvorbis',
  copy: 'copy',
};

const RESOLUTION_HEIGHT: Record<string, number> = {
  '2160p': 2160,
  '1440p': 1440,
  '1080p': 1080,
  '720p': 720,
  '480p': 480,
  '360p': 360,
};

const ASPECT_RATIO_FLOAT: Record<string, string> = {
  '16:9': '16/9',
  '9:16': '9/16',
  '4:3': '4/3',
  '3:4': '3/4',
  '1:1': '1',
  '21:9': '21/9',
  '3:2': '3/2',
  '4:5': '4/5',
};

/**
 * Pure, strictly allowlisted FFmpeg argument builder.
 * Mirrors the exact logic inside `/containers/motion-ffmpeg/Dockerfile`.
 * Ensures format-safe default codecs for `.3gp`, `.avi`, `.mp4`, `.webm`, `.flac`, `.mp3`, etc.
 */
export function buildSafeFfmpegArgs(
  inputPath: string,
  outputPath: string,
  sourceExtRaw: string,
  targetExtRaw: string,
  rawOptions?: ConversionOptions,
): string[] {
  const dst = normalizeExtLower(targetExtRaw);
  const opts = sanitizeConversionOptions(rawOptions);
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath];

  const isAudioOnly = AUDIO_OUTPUT_EXTS.has(dst);
  const isGif = dst === 'gif';

  if (isAudioOnly) {
    // Strip video / attached cover streams cleanly when targeting pure audio containers
    args.push('-vn');

    const codec = opts.audioCodec && opts.audioCodec !== 'auto'
      ? AUDIO_CODEC_TO_FFMPEG[opts.audioCodec]
      : undefined;

    if (codec) {
      args.push('-c:a', codec);
    } else if (dst === 'mp3') {
      args.push('-c:a', 'libmp3lame');
    } else if (dst === 'aac' || dst === 'm4a') {
      args.push('-c:a', 'aac');
    } else if (dst === 'flac') {
      args.push('-c:a', 'flac');
    } else if (dst === 'opus') {
      args.push('-c:a', 'libopus');
    } else if (dst === 'ogg' || dst === 'oga') {
      args.push('-c:a', 'libvorbis');
    } else if (dst === 'wav') {
      args.push('-c:a', 'pcm_s16le');
    } else if (dst === 'ac3') {
      args.push('-c:a', 'ac3');
    } else if (dst === 'amr') {
      args.push('-c:a', 'libopencore_amrnb', '-ar', '8000', '-ac', '1');
    }

    if (opts.audioBitrate && opts.audioBitrate !== 'auto' && !LOSSLESS_AUDIO_EXTS.has(dst) && dst !== 'amr') {
      args.push('-b:a', opts.audioBitrate);
    }
    if (opts.audioCompressionLevel !== undefined) {
      if (dst === 'flac') {
        args.push('-compression_level', String(Math.min(12, opts.audioCompressionLevel)));
      } else if (dst === 'mp3' || dst === 'ogg' || dst === 'oga') {
        args.push('-q:a', String(Math.min(9, opts.audioCompressionLevel)));
      }
    }
    if (opts.sampleRate && dst !== 'amr') {
      args.push('-ar', String(opts.sampleRate));
    }
    if (dst !== 'amr') {
      if (opts.audioChannels === 'mono' || opts.mono) {
        args.push('-ac', '1');
      } else if (opts.audioChannels === 'stereo') {
        args.push('-ac', '2');
      }
    }
  } else {
    // Video or Animated GIF output
    const filters: string[] = [];

    // Rotate
    if (opts.rotate === 90) filters.push('transpose=1');
    else if (opts.rotate === 180) filters.push('transpose=1,transpose=1');
    else if (opts.rotate === 270) filters.push('transpose=2');

    // Aspect ratio center-crop
    if (opts.aspectRatio && opts.aspectRatio !== 'original' && ASPECT_RATIO_FLOAT[opts.aspectRatio]) {
      const ar = ASPECT_RATIO_FLOAT[opts.aspectRatio];
      filters.push(`crop='if(gt(iw/ih,${ar}),trunc(ih*(${ar})/2)*2,trunc(iw/2)*2)':'if(gt(iw/ih,${ar}),trunc(ih/2)*2,trunc(iw/(${ar})/2)*2)'`);
    }

    // Resolution scaling (keep even dimensions for yuv420p)
    if (opts.resolution && opts.resolution !== 'original' && RESOLUTION_HEIGHT[opts.resolution]) {
      const targetH = RESOLUTION_HEIGHT[opts.resolution];
      filters.push(`scale=-2:'min(${targetH},ih)'`);
    } else if (!isGif && (dst === '3gp' || dst === '3g2' || dst === 'mp4' || dst === 'mov' || dst === 'mkv' || dst === 'm4v')) {
      // Ensure even dimensions for H.264/MPEG4 yuv420p compatibility
      filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }

    if (isGif) {
      if (opts.videoFps) filters.push(`fps=${opts.videoFps}`);
      else filters.push('fps=12');
      if (!opts.resolution || opts.resolution === 'original') {
        filters.push('scale=min(640\\,iw):-2:flags=lanczos');
      }
      args.push('-vf', filters.join(','));
      args.push('-loop', '0');
    } else {
      const allowedForDst = VIDEO_OUTPUT_CODECS[dst] || ['auto', 'h264'];
      const requestedCodec = opts.videoCodec && allowedForDst.includes(opts.videoCodec) ? opts.videoCodec : 'auto';
      const wantsCopy = requestedCodec === 'copy' && filters.length === 0 && !opts.videoFps && !opts.videoBitrate && opts.videoCrf === undefined;

      if (wantsCopy) {
        args.push('-c:v', 'copy');
      } else {
        let vEncoder = requestedCodec !== 'auto' && requestedCodec !== 'copy'
          ? VIDEO_CODEC_TO_FFMPEG[requestedCodec]
          : undefined;

        if (!vEncoder) {
          if (dst === 'webm') vEncoder = 'libvpx-vp9';
          else if (dst === 'ogv') vEncoder = 'libvpx';
          else if (dst === 'avi' || dst === 'wmv' || dst === 'asf') vEncoder = 'mpeg4';
          else if (dst === 'mpg' || dst === 'mpeg' || dst === 'vob') vEncoder = 'mpeg2video';
          else vEncoder = 'libx264'; // Safe for .mp4, .mov, .m4v, .mkv, .3gp, .3g2, .flv, .ts, etc.
        }

        args.push('-c:v', vEncoder);

        if (vEncoder === 'libx264' || vEncoder === 'libx265') {
          args.push('-preset', 'veryfast', '-pix_fmt', 'yuv420p');
          if (opts.videoCrf !== undefined && (!opts.videoBitrate || opts.videoBitrate === 'auto')) {
            args.push('-crf', String(opts.videoCrf));
          } else if (!opts.videoBitrate || opts.videoBitrate === 'auto') {
            args.push('-crf', vEncoder === 'libx265' ? '26' : '23');
          }
        } else if (vEncoder === 'mpeg4') {
          args.push('-pix_fmt', 'yuv420p');
          if (!opts.videoBitrate || opts.videoBitrate === 'auto') {
            args.push('-q:v', '5');
          }
        } else if (vEncoder === 'libvpx-vp9') {
          args.push('-b:v', opts.videoBitrate && opts.videoBitrate !== 'auto' ? opts.videoBitrate : '0');
          if (!opts.videoBitrate || opts.videoBitrate === 'auto') {
            args.push('-crf', String(opts.videoCrf ?? 32));
          }
          args.push('-deadline', 'realtime', '-cpu-used', '4');
        }

        if (opts.videoBitrate && opts.videoBitrate !== 'auto' && vEncoder !== 'libvpx-vp9') {
          args.push('-b:v', opts.videoBitrate);
        }

        if (filters.length > 0) {
          args.push('-vf', filters.join(','));
        }
        if (opts.videoFps) {
          args.push('-r', String(opts.videoFps));
        }
      }

      // Audio stream inside video container
      const allowedAudio = VIDEO_AUDIO_CODECS[dst] || ['auto', 'aac'];
      const reqAudio = opts.audioCodec && allowedAudio.includes(opts.audioCodec) ? opts.audioCodec : 'auto';
      let aEncoder = reqAudio !== 'auto' ? AUDIO_CODEC_TO_FFMPEG[reqAudio] : undefined;
      if (!aEncoder) {
        if (dst === 'webm') aEncoder = 'libopus';
        else if (dst === 'ogv') aEncoder = 'libvorbis';
        else if (dst === 'avi') aEncoder = 'libmp3lame';
        else if (dst === 'vob') aEncoder = 'ac3';
        else aEncoder = 'aac';
      }
      args.push('-c:a', aEncoder);

      if (aEncoder !== 'copy') {
        if (opts.audioBitrate && opts.audioBitrate !== 'auto') {
          args.push('-b:a', opts.audioBitrate);
        } else if (dst === '3gp' || dst === '3g2') {
          args.push('-b:a', '128k');
        }
        if (opts.sampleRate) {
          args.push('-ar', String(opts.sampleRate));
        } else if (dst === '3gp' || dst === '3g2') {
          args.push('-ar', '44100');
        }
        if (opts.audioChannels === 'mono' || opts.mono) args.push('-ac', '1');
        else if (opts.audioChannels === 'stereo') args.push('-ac', '2');
      }

      if (dst === 'mp4' || dst === 'mov' || dst === 'm4v' || dst === '3gp' || dst === '3g2') {
        args.push('-movflags', '+faststart');
      }
    }
  }

  // Metadata handling
  if (opts.stripMetadata) {
    args.push('-map_metadata', '-1');
  } else {
    if (opts.metaTitle) args.push('-metadata', `title=${opts.metaTitle}`);
    if (opts.metaArtist) args.push('-metadata', `artist=${opts.metaArtist}`);
    if (opts.metaAlbum) args.push('-metadata', `album=${opts.metaAlbum}`);
    if (opts.metaYear) args.push('-metadata', `date=${opts.metaYear}`);
    if (opts.metaGenre) args.push('-metadata', `genre=${opts.metaGenre}`);
    if (opts.metaComment) args.push('-metadata', `comment=${opts.metaComment}`);
  }

  args.push(outputPath);
  return args;
}

const SCANNER_EXTENSION_RE = /\.(?:php|phtml|php\d|asp|aspx|jsp|cgi|pl|env|sql|bak|old|orig|swp|ini|conf|log|htaccess|htpasswd|DS_Store)$/i;
const SCANNER_PREFIX_RE = /^\/(?:wp-admin|wp-login|wp-content|wp-includes|wordpress|xmlrpc\.php|phpmyadmin|pma|myadmin|mysql|adminer|cgi-bin|\.git|\.env|\.svn|\.hg|\.aws|\.ssh|smtp\/|webmail\/|roundcube|vendor\/phpunit|actuator|server-status|phpinfo|info\.php|config\.php|shell|eval-stdin)/i;

/**
 * Fast-reject automated vulnerability scanner probes (e.g. `/smtp/phpinfo.php`, `/.env`, `/wp-login.php`)
 * so they return a lightweight 404 before touching SPA asset rewriting or D1.
 */
export function isScannerProbePath(pathname: string): boolean {
  const path = String(pathname || '/');
  if (path === '/' || path.startsWith('/api/') || path.startsWith('/assets/')) {
    return false;
  }
  return SCANNER_PREFIX_RE.test(path) || SCANNER_EXTENSION_RE.test(path);
}
