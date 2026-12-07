import React, { useEffect, useState } from 'react';
import {
  Camera,
  Film,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  Music,
  RefreshCw,
  RotateCw,
  ScanText,
  Sliders,
} from 'lucide-react';
import type { ConversionOptions, ConversionQueueItem, Language, OcrLanguageCode } from '../types/converter';
import type { AdvancedOptionsCapabilities, AudioCodecOption, VideoCodecOption } from '../utils/advancedOptionsMatrix';
import { captureLightweightMediaThumbnail, type LightweightThumbnailResult } from '../utils/browserMediaEngine';

interface FileAdvancedOptionsPanelProps {
  item: ConversionQueueItem;
  lang: Language;
  capabilities: AdvancedOptionsCapabilities;
  onUpdateOptions: (id: string, patch: Partial<ConversionOptions>) => void;
}

const VIDEO_CODEC_LABELS: Record<VideoCodecOption, string> = {
  auto: 'Otomatis (Rekomendasi)',
  h264: 'H.264 / AVC (Kompatibel Luas)',
  h265: 'H.265 / HEVC (Hemat Ukuran)',
  mpeg4: 'MPEG-4 (DivX / Legacy)',
  mpeg2: 'MPEG-2 (DVD / Broadcast)',
  vp9: 'VP9 (WebM Modern)',
  vp8: 'VP8 (WebM Klasik)',
  av1: 'AV1 (Kompresi Maksimal)',
  copy: 'Stream Copy (Tanpa Re-encode)',
};

const AUDIO_CODEC_LABELS: Record<AudioCodecOption, string> = {
  auto: 'Otomatis',
  aac: 'AAC',
  mp3: 'MP3 (LAME)',
  opus: 'Opus',
  flac: 'FLAC (Lossless)',
  pcm: 'PCM (WAV Uncompressed)',
  ac3: 'AC3 (Dolby)',
  vorbis: 'Vorbis (OGG)',
  copy: 'Stream Copy',
};

const inputCls =
  'w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#13161C] border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40';

const labelCls = 'block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-1';

export const FileAdvancedOptionsPanel: React.FC<FileAdvancedOptionsPanelProps> = ({
  item,
  lang,
  capabilities,
  onUpdateOptions,
}) => {
  const isId = lang === 'id';
  const opts = item.options || {};
  const [thumb, setThumb] = useState<LightweightThumbnailResult | null>(null);
  const [thumbLoading, setThumbLoading] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  const loadThumbnail = async () => {
    if (!capabilities.supportsThumbnailPreview) return;
    setThumbLoading(true);
    setThumbFailed(false);
    try {
      const captured = await captureLightweightMediaThumbnail(item.file, item.sourceExt);
      if (captured) {
        setThumb(captured);
      } else {
        setThumbFailed(true);
      }
    } catch {
      setThumbFailed(true);
    } finally {
      setThumbLoading(false);
    }
  };

  // Lazily capture 1 lightweight 240px frame only when the user actually expands Advanced Options
  useEffect(() => {
    let active = true;
    if (!capabilities.supportsThumbnailPreview || thumb || thumbFailed) return;
    setThumbLoading(true);
    captureLightweightMediaThumbnail(item.file, item.sourceExt)
      .then((res) => {
        if (!active) return;
        if (res) setThumb(res);
        else setThumbFailed(true);
      })
      .catch(() => {
        if (active) setThumbFailed(true);
      })
      .finally(() => {
        if (active) setThumbLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, capabilities.supportsThumbnailPreview]);

  const rotationPreviewStyle: React.CSSProperties =
    opts.rotate
      ? { transform: `rotate(${opts.rotate}deg)` }
      : {};

  const groupHeading = () => {
    switch (capabilities.group) {
      case 'video':
        return {
          icon: <Film className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Lanjutan Video (.${item.targetExt.toUpperCase()})`
            : `Video Advanced Options (.${item.targetExt.toUpperCase()})`,
        };
      case 'audio':
        return {
          icon: <Music className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Lanjutan Audio (.${item.targetExt.toUpperCase()})`
            : `Audio Advanced Options (.${item.targetExt.toUpperCase()})`,
        };
      case 'image':
        return {
          icon: <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Lanjutan Foto & Gambar (.${item.targetExt.toUpperCase()})`
            : `Photo & Image Advanced Options (.${item.targetExt.toUpperCase()})`,
        };
      case 'pdf':
        return {
          icon: <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? 'Opsi Lanjutan PDF (Kompresi, Ukuran, Kunci & Metadata)'
            : 'PDF Advanced Options (Compress, Page Size, Lock & Metadata)',
        };
      case 'spreadsheet':
        return {
          icon: <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Data & Spreadsheet (.${item.targetExt.toUpperCase()})`
            : `Spreadsheet & Data Options (.${item.targetExt.toUpperCase()})`,
        };
      case 'archive':
        return {
          icon: <FileArchive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Kompresi Arsip (.${item.targetExt.toUpperCase()})`
            : `Archive Compression Options (.${item.targetExt.toUpperCase()})`,
        };
      default:
        return {
          icon: <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
          title: isId
            ? `Opsi Lanjutan (.${item.targetExt.toUpperCase()})`
            : `Advanced Options (.${item.targetExt.toUpperCase()})`,
        };
    }
  };

  const heading = groupHeading();

  return (
    <div
      className="mt-3 p-3.5 rounded-lg bg-gray-50 dark:bg-[#0D1016] border border-gray-200 dark:border-gray-800 space-y-3.5"
      data-testid={`advanced-options-panel-${item.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-200 dark:border-gray-800">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-gray-200">
          {heading.icon}
          <span>{heading.title}</span>
        </div>
        <button
          type="button"
          onClick={() => onUpdateOptions(item.id, {
            videoCodec: undefined,
            videoBitrate: undefined,
            videoCrf: undefined,
            videoFps: undefined,
            resolution: undefined,
            aspectRatio: undefined,
            rotate: undefined,
            audioCodec: undefined,
            audioBitrate: undefined,
            audioCompressionLevel: undefined,
            sampleRate: undefined,
            audioChannels: undefined,
            mono: undefined,
            quality: undefined,
            maxWidth: undefined,
            maxHeight: undefined,
            stripMetadata: undefined,
            exifArtist: undefined,
            exifCopyright: undefined,
            exifDescription: undefined,
            metaTitle: undefined,
            metaArtist: undefined,
            metaAlbum: undefined,
            metaYear: undefined,
            metaGenre: undefined,
            metaComment: undefined,
            pdfCompression: undefined,
            pageSize: undefined,
            pageOrientation: undefined,
            pdfUserPassword: undefined,
            pdfOwnerPassword: undefined,
            pdfLockAll: undefined,
            pdfAllowPrint: undefined,
            pdfAllowModify: undefined,
            pdfAllowCopy: undefined,
            pdfUnlockPassword: undefined,
            pdfTitle: undefined,
            pdfAuthor: undefined,
            pdfSubject: undefined,
            pdfKeywords: undefined,
            pdfCreator: undefined,
            pdfProducer: undefined,
            archiveCompressionLevel: undefined,
            ebookTitle: undefined,
            ebookAuthor: undefined,
            ebookLanguage: undefined,
          })}
          className="text-[11px] font-medium text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 inline-flex items-center gap-1"
        >
          <RefreshCw className="w-3 h-3" />
          {isId ? 'Reset Default' : 'Reset Defaults'}
        </button>
      </div>

      {/* Lightweight single-frame thumbnail preview (zero video decoding playback, prevents lag/SIGILL) */}
      {capabilities.supportsThumbnailPreview && (
        <div className="flex items-center gap-3 p-2.5 rounded-md bg-white dark:bg-[#13161C] border border-gray-200 dark:border-gray-800">
          <div className="w-24 h-16 shrink-0 rounded bg-gray-100 dark:bg-[#0B0D12] border border-gray-200 dark:border-gray-800 overflow-hidden flex items-center justify-center">
            {thumb ? (
              <img
                src={thumb.dataUrl}
                alt={item.file.name}
                style={rotationPreviewStyle}
                className="max-w-full max-h-full object-contain transition-transform duration-150"
              />
            ) : (
              <Camera className="w-4 h-4 text-gray-400" />
            )}
          </div>
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-medium text-gray-800 dark:text-gray-200 flex items-center gap-2">
              <span>{isId ? 'Pratinjau Frame Ringan' : 'Lightweight Frame Preview'}</span>
              {opts.rotate ? (
                <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                  {opts.rotate}°
                </span>
              ) : null}
              {opts.aspectRatio && opts.aspectRatio !== 'original' ? (
                <span className="text-[11px] font-mono text-gray-500 dark:text-gray-400">
                  · {opts.aspectRatio}
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 tabular-nums">
              {thumbLoading
                ? isId
                  ? 'Mengambil 1 cuplikan frame ringan...'
                  : 'Capturing 1 lightweight frame...'
                : thumb
                  ? `${thumb.width} × ${thumb.height} px${
                      typeof thumb.durationSec === 'number'
                        ? ` · ${Math.floor(thumb.durationSec / 60)}m ${Math.round(thumb.durationSec % 60)}s`
                        : ''
                    } · ${isId ? 'Mode screenshot ringan (hemat RAM/CPU)' : 'Screenshot mode (low RAM/CPU)'}`
                  : isId
                    ? 'Pratinjau codec sumber tidak didukung oleh browser, konversi tetap berjalan di server.'
                    : 'Source codec preview not decoded by browser; server conversion still works normally.'}
            </p>
          </div>
          {!thumb && !thumbLoading && (
            <button
              type="button"
              onClick={() => void loadThumbnail()}
              className="shrink-0 px-2.5 py-1 text-[11px] font-medium rounded border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              {isId ? 'Ambil Frame' : 'Capture Frame'}
            </button>
          )}
        </div>
      )}

      {/* 1. VIDEO CONTROLS */}
      {capabilities.group === 'video' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {capabilities.videoCodecs.length > 0 && (
              <div>
                <label className={labelCls} htmlFor={`vcodec-${item.id}`}>
                  {isId ? 'Codec Video' : 'Video Codec'}
                </label>
                <select
                  id={`vcodec-${item.id}`}
                  aria-label={isId ? 'Codec Video' : 'Video Codec'}
                  value={opts.videoCodec || 'auto'}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      videoCodec: e.target.value as ConversionOptions['videoCodec'],
                    })
                  }
                  className={inputCls}
                >
                  {capabilities.videoCodecs.map((c) => (
                    <option key={c} value={c}>
                      {VIDEO_CODEC_LABELS[c] || c.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {capabilities.supportsVideoBitrate && (
              <div>
                <label className={labelCls} htmlFor={`vbr-${item.id}`}>
                  {isId ? 'Bitrate Video' : 'Video Bitrate'}
                </label>
                <select
                  id={`vbr-${item.id}`}
                  aria-label={isId ? 'Bitrate Video' : 'Video Bitrate'}
                  value={opts.videoBitrate || 'auto'}
                  onChange={(e) => onUpdateOptions(item.id, { videoBitrate: e.target.value })}
                  className={inputCls}
                >
                  <option value="auto">{isId ? 'Otomatis (CRF Adaptif)' : 'Auto (Adaptive CRF)'}</option>
                  <option value="500k">500 kbps (Sangat Ringan)</option>
                  <option value="1000k">1 Mbps (480p / Hemat)</option>
                  <option value="2500k">2.5 Mbps (720p Web)</option>
                  <option value="4000k">4 Mbps (1080p Standar)</option>
                  <option value="8000k">8 Mbps (1080p Tinggi)</option>
                  <option value="12000k">12 Mbps (1440p / Detail)</option>
                  <option value="20000k">20 Mbps (4K / Master)</option>
                </select>
              </div>
            )}

            {capabilities.supportsFps && (
              <div>
                <label className={labelCls} htmlFor={`fps-${item.id}`}>
                  {isId ? 'Frame Rate (FPS)' : 'Frame Rate (FPS)'}
                </label>
                <select
                  id={`fps-${item.id}`}
                  aria-label="Frame Rate (FPS)"
                  value={opts.videoFps ? String(opts.videoFps) : ''}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      videoFps: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className={inputCls}
                >
                  <option value="">{isId ? 'Asli (Original)' : 'Original'}</option>
                  <option value="15">15 FPS</option>
                  <option value="24">24 FPS (Sinema)</option>
                  <option value="25">25 FPS (PAL)</option>
                  <option value="30">30 FPS (Standar)</option>
                  <option value="50">50 FPS</option>
                  <option value="60">60 FPS (Halus)</option>
                </select>
              </div>
            )}

            {capabilities.supportsResolution && (
              <div>
                <label className={labelCls} htmlFor={`res-${item.id}`}>
                  {isId ? 'Resolusi Maksimal' : 'Max Resolution'}
                </label>
                <select
                  id={`res-${item.id}`}
                  aria-label={isId ? 'Resolusi Maksimal' : 'Max Resolution'}
                  value={opts.resolution || 'original'}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      resolution: e.target.value as ConversionOptions['resolution'],
                    })
                  }
                  className={inputCls}
                >
                  <option value="original">{isId ? 'Asli (Original)' : 'Original'}</option>
                  <option value="2160p">2160p (4K UHD)</option>
                  <option value="1440p">1440p (2K QHD)</option>
                  <option value="1080p">1080p (Full HD)</option>
                  <option value="720p">720p (HD)</option>
                  <option value="480p">480p (SD)</option>
                  <option value="360p">360p (Mobile Ringan)</option>
                </select>
              </div>
            )}

            {capabilities.supportsAspectRatio && (
              <div>
                <label className={labelCls} htmlFor={`ar-${item.id}`}>
                  {isId ? 'Rasio Aspek (Crop Tengah)' : 'Aspect Ratio (Center Crop)'}
                </label>
                <select
                  id={`ar-${item.id}`}
                  aria-label={isId ? 'Rasio Aspek' : 'Aspect Ratio'}
                  value={opts.aspectRatio || 'original'}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      aspectRatio: e.target.value as ConversionOptions['aspectRatio'],
                    })
                  }
                  className={inputCls}
                >
                  <option value="original">{isId ? 'Asli (Original)' : 'Original'}</option>
                  <option value="16:9">16:9 (Widescreen / YouTube)</option>
                  <option value="9:16">9:16 (Vertikal / Reels / Shorts)</option>
                  <option value="4:3">4:3 (Klasik)</option>
                  <option value="1:1">1:1 (Persegi / Feed)</option>
                  <option value="21:9">21:9 (Ultrawide)</option>
                </select>
              </div>
            )}

            {capabilities.supportsRotate && (
              <div>
                <label className={labelCls} htmlFor={`rot-${item.id}`}>
                  {isId ? 'Rotasi Video' : 'Rotate Video'}
                </label>
                <select
                  id={`rot-${item.id}`}
                  aria-label={isId ? 'Rotasi Video' : 'Rotate Video'}
                  value={String(opts.rotate || 0)}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      rotate: Number(e.target.value) as 0 | 90 | 180 | 270,
                    })
                  }
                  className={inputCls}
                >
                  <option value="0">0° ({isId ? 'Normal' : 'Normal'})</option>
                  <option value="90">90° ({isId ? 'Searah Jarum Jam' : 'Clockwise'})</option>
                  <option value="180">180° ({isId ? 'Terbalik' : 'Upside Down'})</option>
                  <option value="270">270° ({isId ? 'Berlawanan Jarum Jam' : 'Counter-Clockwise'})</option>
                </select>
              </div>
            )}

            {capabilities.supportsVideoCrf && (!opts.videoBitrate || opts.videoBitrate === 'auto') && (
              <div>
                <label className={labelCls} htmlFor={`crf-${item.id}`}>
                  {isId ? 'Kompresi / CRF' : 'Compression / CRF'} ({opts.videoCrf ?? 23})
                </label>
                <input
                  id={`crf-${item.id}`}
                  type="range"
                  min={16}
                  max={38}
                  value={opts.videoCrf ?? 23}
                  onChange={(e) => onUpdateOptions(item.id, { videoCrf: Number(e.target.value) })}
                  className="w-full accent-blue-600"
                />
                <div className="flex justify-between text-[10px] text-gray-500">
                  <span>{isId ? 'Kualitas Tinggi (16)' : 'High Quality (16)'}</span>
                  <span>{isId ? 'Ukuran Kecil (38)' : 'Small Size (38)'}</span>
                </div>
              </div>
            )}

            {capabilities.audioCodecs.length > 0 && (
              <div>
                <label className={labelCls} htmlFor={`vacodec-${item.id}`}>
                  {isId ? 'Codec Audio' : 'Audio Codec'}
                </label>
                <select
                  id={`vacodec-${item.id}`}
                  value={opts.audioCodec || 'auto'}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      audioCodec: e.target.value as ConversionOptions['audioCodec'],
                    })
                  }
                  className={inputCls}
                >
                  {capabilities.audioCodecs.map((ac) => (
                    <option key={ac} value={ac}>
                      {AUDIO_CODEC_LABELS[ac] || ac.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {capabilities.supportsAudioBitrate && (
              <div>
                <label className={labelCls} htmlFor={`vabr-${item.id}`}>
                  {isId ? 'Bitrate Audio' : 'Audio Bitrate'}
                </label>
                <select
                  id={`vabr-${item.id}`}
                  value={opts.audioBitrate || 'auto'}
                  onChange={(e) => onUpdateOptions(item.id, { audioBitrate: e.target.value })}
                  className={inputCls}
                >
                  <option value="auto">{isId ? 'Otomatis' : 'Auto'}</option>
                  <option value="96k">96 kbps</option>
                  <option value="128k">128 kbps</option>
                  <option value="192k">192 kbps</option>
                  <option value="256k">256 kbps</option>
                  <option value="320k">320 kbps</option>
                </select>
              </div>
            )}
          </div>

          {capabilities.supportsVideoMetadata && (
            <div className="pt-2 border-t border-gray-200 dark:border-gray-800 space-y-2">
              <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(opts.stripMetadata)}
                  onChange={(e) => onUpdateOptions(item.id, { stripMetadata: e.target.checked })}
                  className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                />
                <span>{isId ? 'Hapus semua metadata video (privasi)' : 'Strip all video metadata (privacy)'}</span>
              </label>
              {!opts.stripMetadata && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={opts.metaTitle || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaTitle: e.target.value })}
                    placeholder={isId ? 'Judul Video (Title)' : 'Video Title'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaArtist || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaArtist: e.target.value })}
                    placeholder={isId ? 'Pembuat / Artis' : 'Author / Artist'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaComment || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaComment: e.target.value })}
                    placeholder={isId ? 'Komentar / Catatan' : 'Comment'}
                    className={inputCls}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. AUDIO CONTROLS */}
      {capabilities.group === 'audio' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {capabilities.supportsAudioBitrate && (
              <div>
                <label className={labelCls} htmlFor={`abr-${item.id}`}>
                  {isId ? 'Bitrate Audio' : 'Audio Bitrate'}
                </label>
                <select
                  id={`abr-${item.id}`}
                  aria-label={isId ? 'Bitrate Audio' : 'Audio Bitrate'}
                  value={opts.audioBitrate || 'auto'}
                  onChange={(e) => onUpdateOptions(item.id, { audioBitrate: e.target.value })}
                  className={inputCls}
                >
                  <option value="auto">{isId ? 'Otomatis' : 'Auto'}</option>
                  <option value="64k">64 kbps (Suara / Podcast)</option>
                  <option value="96k">96 kbps</option>
                  <option value="128k">128 kbps (Standar)</option>
                  <option value="160k">160 kbps</option>
                  <option value="192k">192 kbps (Tinggi)</option>
                  <option value="256k">256 kbps</option>
                  <option value="320k">320 kbps (Maksimal)</option>
                </select>
              </div>
            )}

            {capabilities.supportsAudioCompressionLevel && (
              <div>
                <label className={labelCls} htmlFor={`acomp-${item.id}`}>
                  {isId ? 'Level Kompresi' : 'Compression Level'} ({opts.audioCompressionLevel ?? 5})
                </label>
                <input
                  id={`acomp-${item.id}`}
                  type="range"
                  min={0}
                  max={item.targetExt.toLowerCase() === 'flac' ? 12 : 9}
                  value={opts.audioCompressionLevel ?? 5}
                  onChange={(e) =>
                    onUpdateOptions(item.id, { audioCompressionLevel: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </div>
            )}

            {capabilities.supportsSampleRate && (
              <div>
                <label className={labelCls} htmlFor={`sr-${item.id}`}>
                  Sample Rate
                </label>
                <select
                  id={`sr-${item.id}`}
                  aria-label="Sample Rate"
                  value={opts.sampleRate ? String(opts.sampleRate) : ''}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      sampleRate: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className={inputCls}
                >
                  <option value="">{isId ? 'Asli (Original)' : 'Original'}</option>
                  <option value="22050">22.05 kHz</option>
                  <option value="44100">44.1 kHz (CD)</option>
                  <option value="48000">48 kHz (Studio / Video)</option>
                  <option value="96000">96 kHz (Hi-Res)</option>
                </select>
              </div>
            )}

            {capabilities.supportsChannels && (
              <div>
                <label className={labelCls} htmlFor={`ch-${item.id}`}>
                  {isId ? 'Kanal Audio' : 'Audio Channels'}
                </label>
                <select
                  id={`ch-${item.id}`}
                  aria-label={isId ? 'Kanal Audio' : 'Audio Channels'}
                  value={opts.audioChannels || (opts.mono ? 'mono' : 'original')}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      audioChannels: e.target.value as 'original' | 'stereo' | 'mono',
                      mono: e.target.value === 'mono',
                    })
                  }
                  className={inputCls}
                >
                  <option value="original">{isId ? 'Asli' : 'Original'}</option>
                  <option value="stereo">Stereo (2.0)</option>
                  <option value="mono">Mono (1.0)</option>
                </select>
              </div>
            )}
          </div>

          {capabilities.supportsAudioMetadata && (
            <div className="pt-2 border-t border-gray-200 dark:border-gray-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-gray-700 dark:text-gray-300">
                  {isId ? 'Metadata Audio (ID3 / Vorbis / Tag)' : 'Audio Metadata Tags'}
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(opts.stripMetadata)}
                    onChange={(e) => onUpdateOptions(item.id, { stripMetadata: e.target.checked })}
                    className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                  />
                  <span>{isId ? 'Hapus semua tag' : 'Strip all tags'}</span>
                </label>
              </div>
              {!opts.stripMetadata && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={opts.metaTitle || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaTitle: e.target.value })}
                    placeholder={isId ? 'Judul Lagu (Title)' : 'Track Title'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaArtist || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaArtist: e.target.value })}
                    placeholder={isId ? 'Artis (Artist)' : 'Artist'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaAlbum || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaAlbum: e.target.value })}
                    placeholder="Album"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    maxLength={4}
                    value={opts.metaYear || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaYear: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                    placeholder={isId ? 'Tahun (mis. 2026)' : 'Year (e.g. 2026)'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaGenre || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaGenre: e.target.value })}
                    placeholder="Genre"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.metaComment || ''}
                    onChange={(e) => onUpdateOptions(item.id, { metaComment: e.target.value })}
                    placeholder={isId ? 'Komentar' : 'Comment'}
                    className={inputCls}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. IMAGE / PHOTO CONTROLS */}
      {capabilities.group === 'image' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {capabilities.supportsQuality && (
              <div>
                <label className={labelCls} htmlFor={`imgq-${item.id}`}>
                  {isId ? 'Kualitas / Kompresi' : 'Quality / Compression'} ({opts.quality ?? 90}%)
                </label>
                <input
                  id={`imgq-${item.id}`}
                  aria-label={isId ? 'Kualitas Gambar' : 'Image Quality'}
                  type="range"
                  min={10}
                  max={100}
                  value={opts.quality ?? 90}
                  onChange={(e) => onUpdateOptions(item.id, { quality: Number(e.target.value) })}
                  className="w-full accent-blue-600"
                />
              </div>
            )}

            {capabilities.supportsAspectRatio && (
              <div>
                <label className={labelCls} htmlFor={`imgar-${item.id}`}>
                  {isId ? 'Rasio Aspek' : 'Aspect Ratio'}
                </label>
                <select
                  id={`imgar-${item.id}`}
                  aria-label={isId ? 'Rasio Aspek Gambar' : 'Image Aspect Ratio'}
                  value={opts.aspectRatio || 'original'}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      aspectRatio: e.target.value as ConversionOptions['aspectRatio'],
                    })
                  }
                  className={inputCls}
                >
                  <option value="original">{isId ? 'Asli (Original)' : 'Original'}</option>
                  <option value="1:1">1:1 (Persegi)</option>
                  <option value="4:3">4:3</option>
                  <option value="3:4">3:4 (Potret)</option>
                  <option value="16:9">16:9 (Lanskap)</option>
                  <option value="9:16">9:16 (Story)</option>
                  <option value="3:2">3:2 (DSLR)</option>
                  <option value="4:5">4:5 (Feed)</option>
                </select>
              </div>
            )}

            {capabilities.supportsRotate && (
              <div>
                <label className={labelCls} htmlFor={`imgrot-${item.id}`}>
                  <span className="inline-flex items-center gap-1">
                    <RotateCw className="w-3 h-3" />
                    {isId ? 'Rotasi' : 'Rotate'}
                  </span>
                </label>
                <select
                  id={`imgrot-${item.id}`}
                  aria-label={isId ? 'Rotasi Gambar' : 'Rotate Image'}
                  value={String(opts.rotate || 0)}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      rotate: Number(e.target.value) as 0 | 90 | 180 | 270,
                    })
                  }
                  className={inputCls}
                >
                  <option value="0">0°</option>
                  <option value="90">90°</option>
                  <option value="180">180°</option>
                  <option value="270">270°</option>
                </select>
              </div>
            )}

            {capabilities.supportsResizeDimensions && (
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className={labelCls} htmlFor={`imgw-${item.id}`}>
                    {isId ? 'Maks Lebar' : 'Max Width'}
                  </label>
                  <input
                    id={`imgw-${item.id}`}
                    type="number"
                    min={16}
                    max={12000}
                    placeholder="px"
                    value={opts.maxWidth || ''}
                    onChange={(e) =>
                      onUpdateOptions(item.id, {
                        maxWidth: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor={`imgh-${item.id}`}>
                    {isId ? 'Maks Tinggi' : 'Max Height'}
                  </label>
                  <input
                    id={`imgh-${item.id}`}
                    type="number"
                    min={16}
                    max={12000}
                    placeholder="px"
                    value={opts.maxHeight || ''}
                    onChange={(e) =>
                      onUpdateOptions(item.id, {
                        maxHeight: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className={inputCls}
                  />
                </div>
              </div>
            )}
          </div>

          {capabilities.supportsExifMetadata && (
            <div className="pt-2 border-t border-gray-200 dark:border-gray-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-gray-700 dark:text-gray-300">
                  {isId ? 'Metadata EXIF & Privasi Foto' : 'EXIF Metadata & Photo Privacy'}
                </span>
                <div className="flex items-center gap-4">
                  {capabilities.supportsFlattenBackground && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400">
                      <span>{isId ? 'Latar belakang:' : 'Background:'}</span>
                      <input
                        type="color"
                        value={opts.backgroundHex || '#ffffff'}
                        onChange={(e) => onUpdateOptions(item.id, { backgroundHex: e.target.value })}
                        className="w-5 h-5 rounded border border-gray-300 dark:border-gray-700 cursor-pointer"
                      />
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(opts.stripMetadata)}
                      onChange={(e) => onUpdateOptions(item.id, { stripMetadata: e.target.checked })}
                      className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                    />
                    <span>{isId ? 'Hapus EXIF / Lokasi GPS' : 'Strip EXIF / GPS'}</span>
                  </label>
                </div>
              </div>
              {!opts.stripMetadata && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={opts.exifArtist || ''}
                    onChange={(e) => onUpdateOptions(item.id, { exifArtist: e.target.value })}
                    placeholder={isId ? 'Fotografer / Artist' : 'Photographer / Artist'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.exifCopyright || ''}
                    onChange={(e) => onUpdateOptions(item.id, { exifCopyright: e.target.value })}
                    placeholder={isId ? 'Hak Cipta (Copyright)' : 'Copyright'}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={opts.exifDescription || ''}
                    onChange={(e) => onUpdateOptions(item.id, { exifDescription: e.target.value })}
                    placeholder={isId ? 'Deskripsi / Komentar EXIF' : 'EXIF Description'}
                    className={inputCls}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. PDF CONTROLS (Compression, Page Size, Security Lock, Classic PDF Metadata) */}
      {capabilities.group === 'pdf' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls} htmlFor={`pdfsize-${item.id}`}>
                {isId ? 'Ukuran Halaman' : 'Page Size'}
              </label>
              <select
                id={`pdfsize-${item.id}`}
                aria-label={isId ? 'Ukuran Halaman PDF' : 'PDF Page Size'}
                value={opts.pageSize || 'A4'}
                onChange={(e) =>
                  onUpdateOptions(item.id, {
                    pageSize: e.target.value as ConversionOptions['pageSize'],
                  })
                }
                className={inputCls}
              >
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="Letter">Letter (8.5 × 11 in)</option>
                <option value="Legal">Legal (8.5 × 14 in)</option>
                <option value="F4">F4 / Folio (215 × 330 mm)</option>
                <option value="A3">A3 (297 × 420 mm)</option>
                <option value="A5">A5 (148 × 210 mm)</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor={`pdforient-${item.id}`}>
                {isId ? 'Orientasi' : 'Orientation'}
              </label>
              <select
                id={`pdforient-${item.id}`}
                value={opts.pageOrientation || 'auto'}
                onChange={(e) =>
                  onUpdateOptions(item.id, {
                    pageOrientation: e.target.value as ConversionOptions['pageOrientation'],
                  })
                }
                className={inputCls}
              >
                <option value="auto">{isId ? 'Otomatis' : 'Auto'}</option>
                <option value="portrait">{isId ? 'Potret (Vertikal)' : 'Portrait'}</option>
                <option value="landscape">{isId ? 'Lanskap (Horizontal)' : 'Landscape'}</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor={`pdfcomp-${item.id}`}>
                {isId ? 'Kompresi PDF' : 'PDF Compression'}
              </label>
              <select
                id={`pdfcomp-${item.id}`}
                aria-label={isId ? 'Kompresi PDF' : 'PDF Compression'}
                value={opts.pdfCompression || 'none'}
                onChange={(e) =>
                  onUpdateOptions(item.id, {
                    pdfCompression: e.target.value as ConversionOptions['pdfCompression'],
                  })
                }
                className={inputCls}
              >
                <option value="none">{isId ? 'Asli (Tanpa Kompresi)' : 'None (Original)'}</option>
                <option value="screen">{isId ? 'Maksimal / Layar (72 DPI)' : 'Extreme / Screen (72 DPI)'}</option>
                <option value="ebook">{isId ? 'Rekomendasi / E-book (150 DPI)' : 'Recommended / Ebook (150 DPI)'}</option>
                <option value="printer">{isId ? 'Cetak / Kualitas Tinggi (300 DPI)' : 'Printer / High Quality (300 DPI)'}</option>
                <option value="prepress">{isId ? 'Prepress / Arsip Warna' : 'Prepress / Color Preserved'}</option>
              </select>
            </div>
          </div>

          {/* PDF Security Lock (Open, Write/Modify, Print, Copy, Lock All) */}
          <div className="pt-2 border-t border-gray-200 dark:border-gray-800 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 dark:text-gray-300">
              <Lock className="w-3.5 h-3.5 text-amber-500" />
              <span>{isId ? 'Keamanan & Kunci PDF (Enkripsi AES-256)' : 'PDF Security & Locks (AES-256)'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="password"
                autoComplete="new-password"
                value={opts.pdfUserPassword || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfUserPassword: e.target.value })}
                placeholder={isId ? 'Kata sandi buka berkas (Lock Open)' : 'Open password (User)'}
                className={inputCls}
              />
              <input
                type="password"
                autoComplete="new-password"
                value={opts.pdfOwnerPassword || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfOwnerPassword: e.target.value })}
                placeholder={isId ? 'Kata sandi izin / pemilik (Owner)' : 'Permissions password (Owner)'}
                className={inputCls}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-gray-700 dark:text-gray-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={Boolean(opts.pdfLockAll)}
                  onChange={(e) =>
                    onUpdateOptions(item.id, {
                      pdfLockAll: e.target.checked,
                      pdfAllowPrint: !e.target.checked,
                      pdfAllowModify: !e.target.checked,
                      pdfAllowCopy: !e.target.checked,
                    })
                  }
                  className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                />
                <span>{isId ? 'Kunci Semua (Lock All)' : 'Lock All'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opts.pdfLockAll ? true : opts.pdfAllowPrint === false}
                  disabled={Boolean(opts.pdfLockAll)}
                  onChange={(e) => onUpdateOptions(item.id, { pdfAllowPrint: !e.target.checked })}
                  className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                />
                <span>{isId ? 'Kunci Cetak (Lock Print)' : 'Lock Print'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opts.pdfLockAll ? true : opts.pdfAllowModify === false}
                  disabled={Boolean(opts.pdfLockAll)}
                  onChange={(e) => onUpdateOptions(item.id, { pdfAllowModify: !e.target.checked })}
                  className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                />
                <span>{isId ? 'Kunci Edit / Tulis (Lock Write)' : 'Lock Write/Modify'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opts.pdfLockAll ? true : opts.pdfAllowCopy === false}
                  disabled={Boolean(opts.pdfLockAll)}
                  onChange={(e) => onUpdateOptions(item.id, { pdfAllowCopy: !e.target.checked })}
                  className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
                />
                <span>{isId ? 'Kunci Salin Teks (Lock Copy)' : 'Lock Copy'}</span>
              </label>
            </div>
          </div>

          {/* Classic PDF Metadata Info Dictionary */}
          <div className="pt-2 border-t border-gray-200 dark:border-gray-800 space-y-2">
            <span className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300">
              {isId ? 'Metadata PDF Klasik (Info Dictionary)' : 'Classic PDF Metadata (Info Dictionary)'}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={opts.pdfTitle || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfTitle: e.target.value })}
                placeholder={isId ? 'Judul (Title)' : 'Title'}
                className={inputCls}
              />
              <input
                type="text"
                value={opts.pdfAuthor || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfAuthor: e.target.value })}
                placeholder={isId ? 'Penulis (Author)' : 'Author'}
                className={inputCls}
              />
              <input
                type="text"
                value={opts.pdfSubject || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfSubject: e.target.value })}
                placeholder={isId ? 'Subjek (Subject)' : 'Subject'}
                className={inputCls}
              />
              <input
                type="text"
                value={opts.pdfKeywords || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfKeywords: e.target.value })}
                placeholder={isId ? 'Kata Kunci (Keywords)' : 'Keywords'}
                className={inputCls}
              />
              <input
                type="text"
                value={opts.pdfCreator || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfCreator: e.target.value })}
                placeholder={isId ? 'Aplikasi Pembuat (Creator)' : 'Creator'}
                className={inputCls}
              />
              <input
                type="text"
                value={opts.pdfProducer || ''}
                onChange={(e) => onUpdateOptions(item.id, { pdfProducer: e.target.value })}
                placeholder={isId ? 'Produser PDF (Producer)' : 'Producer'}
                className={inputCls}
              />
            </div>
          </div>
        </div>
      )}

      {/* 5. SPREADSHEET CONTROLS */}
      {capabilities.group === 'spreadsheet' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelCls} htmlFor={`delim-${item.id}`}>
              {isId ? 'Pemisah Kolom (Delimiter)' : 'Delimiter'}
            </label>
            <select
              id={`delim-${item.id}`}
              value={opts.delimiter || ','}
              onChange={(e) =>
                onUpdateOptions(item.id, { delimiter: e.target.value as ',' | ';' | '\t' })
              }
              className={inputCls}
            >
              <option value=",">Koma (,)</option>
              <option value=";">Titik koma (;)</option>
              <option value={'\t'}>Tab (TSV)</option>
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor={`sheet-${item.id}`}>
              {isId ? 'Nama Lembar (Sheet)' : 'Sheet Name'}
            </label>
            <input
              id={`sheet-${item.id}`}
              type="text"
              maxLength={31}
              value={opts.sheetName || ''}
              onChange={(e) => onUpdateOptions(item.id, { sheetName: e.target.value })}
              placeholder="Sheet1"
              className={inputCls}
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={opts.prettyJson !== false}
                onChange={(e) => onUpdateOptions(item.id, { prettyJson: e.target.checked })}
                className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
              />
              <span>{isId ? 'Format JSON Rapi (Pretty)' : 'Pretty JSON output'}</span>
            </label>
          </div>
        </div>
      )}

      {/* 6. ARCHIVE CONTROLS */}
      {capabilities.group === 'archive' && (
        <div className="max-w-sm">
          <label className={labelCls} htmlFor={`archlvl-${item.id}`}>
            {isId ? 'Tingkat Kompresi Arsip' : 'Archive Compression Level'} ({opts.archiveCompressionLevel ?? 5} / 9)
          </label>
          <input
            id={`archlvl-${item.id}`}
            type="range"
            min={0}
            max={9}
            value={opts.archiveCompressionLevel ?? 5}
            onChange={(e) =>
              onUpdateOptions(item.id, { archiveCompressionLevel: Number(e.target.value) })
            }
            className="w-full accent-blue-600"
          />
          <div className="flex justify-between text-[10px] text-gray-500">
            <span>{isId ? '0 · Tanpa Kompresi (Cepat)' : '0 · Store (Fast)'}</span>
            <span>{isId ? '9 · Ultra (Ukuran Terkecil)' : '9 · Ultra (Smallest)'}</span>
          </div>
        </div>
      )}

      {/* 7. E-BOOK CONTROLS */}
      {capabilities.group === 'ebook' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className={labelCls}>{isId ? 'Judul Buku' : 'Book Title'}</label>
            <input
              type="text"
              value={opts.ebookTitle || ''}
              onChange={(e) => onUpdateOptions(item.id, { ebookTitle: e.target.value })}
              placeholder={isId ? 'Judul E-book' : 'E-book Title'}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{isId ? 'Penulis' : 'Author'}</label>
            <input
              type="text"
              value={opts.ebookAuthor || ''}
              onChange={(e) => onUpdateOptions(item.id, { ebookAuthor: e.target.value })}
              placeholder={isId ? 'Nama Penulis' : 'Author Name'}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{isId ? 'Bahasa (ISO)' : 'Language (ISO)'}</label>
            <select
              value={opts.ebookLanguage || ''}
              onChange={(e) => onUpdateOptions(item.id, { ebookLanguage: e.target.value })}
              className={inputCls}
            >
              <option value="">{isId ? 'Otomatis' : 'Auto'}</option>
              <option value="id">Indonesia (id)</option>
              <option value="en">English (en)</option>
              <option value="ja">Japanese (ja)</option>
              <option value="ar">Arabic (ar)</option>
            </select>
          </div>
        </div>
      )}

      {/* 8. VZ NATIVE PACKAGE CONTROLS */}
      {capabilities.group === 'vz_native' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className={labelCls}>{isId ? 'Judul Dokumen VZ' : 'VZ Document Title'}</label>
            <input
              type="text"
              value={opts.vzDocTitle || ''}
              onChange={(e) => onUpdateOptions(item.id, { vzDocTitle: e.target.value })}
              placeholder={item.file.name.replace(/\.[^.]+$/, '')}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{isId ? 'Penulis / Organisasi' : 'Author / Organization'}</label>
            <input
              type="text"
              value={opts.vzAuthor || ''}
              onChange={(e) => onUpdateOptions(item.id, { vzAuthor: e.target.value })}
              placeholder="VZ Desk / VZ Library"
              className={inputCls}
            />
          </div>
        </div>
      )}

      {/* OCR Toggle when eligible */}
      {capabilities.supportsOcr && (
        <div className="pt-2 border-t border-gray-200 dark:border-gray-800 flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-gray-800 dark:text-gray-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(opts.ocrEnabled)}
              onChange={(e) => onUpdateOptions(item.id, { ocrEnabled: e.target.checked })}
              className="rounded border-gray-300 dark:border-gray-700 text-blue-600"
            />
            <ScanText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{isId ? 'Aktifkan OCR (Ekstrak Teks Pindaian)' : 'Enable OCR (Scanned Text Extraction)'}</span>
          </label>
          {opts.ocrEnabled && (
            <select
              value={opts.ocrLanguage || 'ind+eng'}
              onChange={(e) =>
                onUpdateOptions(item.id, { ocrLanguage: e.target.value as OcrLanguageCode })
              }
              aria-label={isId ? 'Bahasa OCR' : 'OCR Language'}
              className="px-2.5 py-1 text-xs rounded-md bg-white dark:bg-[#13161C] border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100"
            >
              <option value="ind+eng">Indonesia + Inggris</option>
              <option value="ind">Indonesia</option>
              <option value="eng">English</option>
              <option value="jpn">Jepang</option>
              <option value="ara">Arab</option>
              <option value="chi_sim">Mandarin (Simplified)</option>
            </select>
          )}
        </div>
      )}
    </div>
  );
};
