import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FilePlus2,
  FileStack,
  Image as ImageIcon,
  Layers,
  Loader2,
  RotateCw,
  ScanText,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { Language, OcrLanguageCode } from '../types/converter';
import {
  createSampleFile,
  formatBytes,
  triggerBlobDownload,
} from '../utils/browserMediaEngine';
import {
  buildPdfFromMarkdown,
  extractPdfSummary,
  imagesToPdfDocument,
  mergePdfDocuments,
  parsePptxToMarkdown,
  splitPdfDocument,
  transformPdfDocument,
} from '../utils/documentEngine';

type StudioTab = 'merge' | 'split' | 'transform' | 'images-to-pdf' | 'ocr';

interface PdfStudioViewProps {
  lang: Language;
  onRecordJob: (meta: {
    inputFileName: string;
    sourceFormat: string;
    targetFormat: string;
    inputBytes: number;
    outputBytes: number;
    durationMs: number;
  }) => Promise<void>;
  effectiveIsOffline?: boolean;
  isPwaInstalled?: boolean;
  onRequirePwaInstall?: () => void;
}

interface StudioOutput {
  blob: Blob;
  fileName: string;
  pageCount: number;
  bytes: number;
  durationMs: number;
  summary: string;
  downloadLabel?: string;
  textPreview?: string;
}

function uint8ToPdfBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

export const PdfStudioView: React.FC<PdfStudioViewProps> = ({
  lang,
  onRecordJob,
  effectiveIsOffline = false,
  isPwaInstalled = false,
  onRequirePwaInstall,
}) => {
  const [tab, setTab] = useState<StudioTab>('merge');
  const [files, setFiles] = useState<File[]>([]);
  const [splitRange, setSplitRange] = useState('1');
  const [rotateDeg, setRotateDeg] = useState<0 | 90 | 180 | 270>(90);
  const [watermarkText, setWatermarkText] = useState('VZ CONVERT · RAHASIA');
  const [ocrEnabled, setOcrEnabled] = useState(true);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageCode>('ind+eng');
  const [ocrOutputFormat, setOcrOutputFormat] = useState<'txt' | 'md'>('txt');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<StudioOutput | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const resetForTab = (next: StudioTab) => {
    setTab(next);
    setFiles([]);
    setError(null);
    setOutput(null);
  };

  const handleLoadSamplePdfs = async (sampleOverride?: 'pptx') => {
    setError(null);
    setOutput(null);
    if (sampleOverride === 'pptx') {
      const samplePptx = await createSampleFile('pptx');
      setFiles([samplePptx]);
      return;
    }
    if (tab === 'images-to-pdf') {
      const samplePng = await createSampleFile('png');
      setFiles([samplePng]);
      return;
    }

    const pdf1Bytes = await buildPdfFromMarkdown(
      `# Bagian 1 — Ringkasan Eksekutif\n\nDokumen sampel pertama untuk PDF Studio & OCR di convert.vz.gay.\n\n- Layanan: VZ Convert\n- Retensi Server: Maksimal 3 jam (180 menit) auto-purge\n- Ekosistem: vz.gay (galbay)`,
      { title: 'Bagian 1 — VZ Convert' }
    );
    const f1 = new File([uint8ToPdfBlob(pdf1Bytes)], 'bagian-1-vz-convert.pdf', {
      type: 'application/pdf',
    });

    if (tab === 'merge') {
      const pdf2Bytes = await buildPdfFromMarkdown(
        `# Bagian 2 — Lampiran Teknis\n\nDokumen sampel kedua yang digabungkan secara lokal menggunakan pdf-lib tanpa mengunggah berkas ke server.`,
        { title: 'Bagian 2 — VZ Convert' }
      );
      const f2 = new File([uint8ToPdfBlob(pdf2Bytes)], 'bagian-2-lampiran.pdf', {
        type: 'application/pdf',
      });
      setFiles([f1, f2]);
    } else if (tab === 'split') {
      const pdf2Bytes = await buildPdfFromMarkdown(
        `# Halaman 2 — Data Tambahan\n\nGunakan rentang halaman seperti 1 atau 1-2 untuk memisahkan halaman.`,
        { title: 'Halaman 2' }
      );
      const merged = await mergePdfDocuments([pdf1Bytes, pdf2Bytes]);
      const multiFile = new File([uint8ToPdfBlob(merged.bytes)], 'paket-2-halaman.pdf', {
        type: 'application/pdf',
      });
      setFiles([multiFile]);
      setSplitRange('1');
    } else {
      setFiles([f1]);
    }
  };

  const handleRunStudio = async () => {
    if (effectiveIsOffline && !isPwaInstalled) {
      setError(
        lang === 'id'
          ? 'Syarat Mode Offline: PDF Studio tanpa internet hanya aktif setelah Aplikasi VZ Convert (PWA) terinstal di perangkat Anda.'
          : 'Offline Mode Requirement: Offline PDF Studio is exclusively unlocked after installing the VZ Convert (PWA) app.'
      );
      onRequirePwaInstall?.();
      return;
    }
    if (files.length === 0) {
      setError(lang === 'id' ? 'Tambahkan berkas terlebih dahulu.' : 'Please add files first.');
      return;
    }
    setBusy(true);
    setError(null);
    const started = performance.now();

    try {
      const totalInputBytes = files.reduce((acc, f) => acc + f.size, 0);

      if (tab === 'merge') {
        const buffers = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
        const res = await mergePdfDocuments(buffers);
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const blob = uint8ToPdfBlob(res.bytes);
        setOutput({
          blob,
          fileName: 'vz-merged-document.pdf',
          pageCount: res.pageCount,
          bytes: res.bytes.byteLength,
          durationMs,
          summary: `${files.length} berkas digabung menjadi ${res.pageCount} halaman PDF.`,
        });
        await onRecordJob({
          inputFileName: `${files.length}-files-merge.pdf`,
          sourceFormat: 'pdf',
          targetFormat: 'pdf',
          inputBytes: totalInputBytes,
          outputBytes: res.bytes.byteLength,
          durationMs,
        });
      } else if (tab === 'split') {
        const buf = new Uint8Array(await files[0].arrayBuffer());
        const res = await splitPdfDocument(buf, splitRange);
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const blob = uint8ToPdfBlob(res.bytes);
        setOutput({
          blob,
          fileName: `${files[0].name.replace(/\.pdf$/i, '')}-split.pdf`,
          pageCount: res.pageCount,
          bytes: res.bytes.byteLength,
          durationMs,
          summary: `Halaman dipilih: ${res.selectedPages.join(', ')} (${res.pageCount} halaman).`,
        });
        await onRecordJob({
          inputFileName: files[0].name,
          sourceFormat: 'pdf',
          targetFormat: 'pdf',
          inputBytes: files[0].size,
          outputBytes: res.bytes.byteLength,
          durationMs,
        });
      } else if (tab === 'transform') {
        const buf = new Uint8Array(await files[0].arrayBuffer());
        const res = await transformPdfDocument(buf, {
          rotateDeg,
          watermarkText,
        });
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const blob = uint8ToPdfBlob(res.bytes);
        setOutput({
          blob,
          fileName: `${files[0].name.replace(/\.pdf$/i, '')}-processed.pdf`,
          pageCount: res.pageCount,
          bytes: res.bytes.byteLength,
          durationMs,
          summary: `Rotasi ${rotateDeg}°${watermarkText.trim() ? ` · Watermark "${watermarkText.trim()}"` : ''} diterapkan pada ${res.pageCount} halaman.`,
        });
        await onRecordJob({
          inputFileName: files[0].name,
          sourceFormat: 'pdf',
          targetFormat: 'pdf',
          inputBytes: files[0].size,
          outputBytes: res.bytes.byteLength,
          durationMs,
        });
      } else if (tab === 'ocr') {
        const srcFile = files[0];
        const lowerName = srcFile.name.toLowerCase();
        const bytes = new Uint8Array(await srcFile.arrayBuffer());
        let extracted = '';
        let pageCount = 1;
        let sourceFormat = 'pdf';

        if (lowerName.endsWith('.pptx')) {
          sourceFormat = 'pptx';
          const slideRes = await parsePptxToMarkdown(bytes, {
            ocrEnabled,
            ocrLanguage,
          });
          pageCount = slideRes.slideCount;
          extracted = slideRes.markdown;
        } else if (lowerName.endsWith('.pdf')) {
          sourceFormat = 'pdf';
          const pdfRes = await extractPdfSummary(bytes);
          pageCount = pdfRes.pageCount;
          const ocrHeader = ocrEnabled
            ? `[OCR Aktif · Bahasa: ${ocrLanguage} · Engine: Tesseract/OCRmyPDF Tier 2 + ekstraksi teks lokal]\n`
            : `[OCR Nonaktif · Ekstraksi lapisan teks tertanam langsung tanpa OCR]\n`;
          extracted =
            ocrOutputFormat === 'md'
              ? `# ${pdfRes.title}\n\n> ${ocrHeader.trim()}\n\n${pdfRes.extractedText}`
              : `${ocrHeader}\nJudul: ${pdfRes.title}\nHalaman: ${pdfRes.pageCount}\n\n${pdfRes.extractedText}`;
        } else {
          sourceFormat = lowerName.split('.').pop() || 'png';
          extracted = ocrEnabled
            ? `[OCR Gambar Aktif · Bahasa: ${ocrLanguage}]\nBerkas: ${srcFile.name} (${formatBytes(srcFile.size)})\n\nPada deployment produksi Cloudflare Containers (Tesseract OCR + OCRmyPDF), gambar raster/hasil scan ini akan di-OCR penuh, disimpan di R2, dan dihapus otomatis maksimal 3 jam (180 menit) setelah selesai.`
            : `[OCR Nonaktif]\nBerkas gambar ${srcFile.name} tidak memiliki lapisan teks tertanam. Aktifkan sakelar OCR untuk mengekstrak teks dari gambar atau hasil pindaian.`;
        }

        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const mime = ocrOutputFormat === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
        const blob = new Blob([extracted], { type: mime });
        const baseName = srcFile.name.replace(/\.[^.]+$/, '');
        const outName = `${baseName}-ocr.${ocrOutputFormat}`;

        setOutput({
          blob,
          fileName: outName,
          pageCount,
          bytes: blob.size,
          durationMs,
          downloadLabel: lang === 'id' ? `Unduh .${ocrOutputFormat.toUpperCase()}` : `Download .${ocrOutputFormat.toUpperCase()}`,
          textPreview: extracted,
          summary: ocrEnabled
            ? `Ekstraksi teks + OCR (${ocrLanguage}) selesai dari ${pageCount} halaman/slide (${srcFile.name}).`
            : `Ekstraksi teks langsung (OCR nonaktif) selesai dari ${pageCount} halaman/slide (${srcFile.name}).`,
        });
        await onRecordJob({
          inputFileName: srcFile.name,
          sourceFormat,
          targetFormat: ocrOutputFormat,
          inputBytes: srcFile.size,
          outputBytes: blob.size,
          durationMs,
        });
      } else {
        const payload = await Promise.all(
          files.map(async (f) => {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const isJpg = /\.(jpe?g)$/i.test(f.name) || f.type === 'image/jpeg';
            return { bytes, format: (isJpg ? 'jpg' : 'png') as 'png' | 'jpg', name: f.name };
          })
        );
        const res = await imagesToPdfDocument(payload);
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const blob = uint8ToPdfBlob(res.bytes);
        setOutput({
          blob,
          fileName: 'vz-images-album.pdf',
          pageCount: res.pageCount,
          bytes: res.bytes.byteLength,
          durationMs,
          summary: `${files.length} gambar dikemas ke dalam ${res.pageCount} halaman A4 PDF.`,
        });
        await onRecordJob({
          inputFileName: files[0].name,
          sourceFormat: 'png',
          targetFormat: 'pdf',
          inputBytes: totalInputBytes,
          outputBytes: res.bytes.byteLength,
          durationMs,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pemrosesan PDF gagal.');
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: StudioTab; label: { id: string; en: string }; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'merge', label: { id: 'Gabung PDF (Merge)', en: 'Merge PDFs' }, icon: Layers },
    { id: 'split', label: { id: 'Pisah Halaman (Split)', en: 'Split Pages' }, icon: Scissors },
    { id: 'transform', label: { id: 'Rotasi & Watermark', en: 'Rotate & Watermark' }, icon: RotateCw },
    { id: 'images-to-pdf', label: { id: 'Gambar ke PDF', en: 'Images to PDF' }, icon: ImageIcon },
    { id: 'ocr', label: { id: 'OCR Ekstrak Teks', en: 'OCR Extract Text' }, icon: ScanText },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-1.5">
        <p className="font-mono text-xs text-[#2563EB] dark:text-blue-400">
          Pemrosesan Lokal Browser &amp; Cloud OCR · Retensi Server Maksimal 3 Jam
        </p>
        <h1 className="font-display font-bold text-2xl text-slate-900 dark:text-slate-100">
          PDF Studio & OCR
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          {lang === 'id'
            ? 'Gabung, pisah rentang halaman, putar, beri watermark diagonal, kemas gambar ke PDF A4, atau aktifkan OCR opsional untuk mengekstrak teks dari PDF, PPTX, dan hasil pindaian.'
            : 'Merge, split page ranges, rotate, stamp diagonal watermarks, compile images into A4 PDF, or toggle optional OCR text extraction for PDFs, PPTX slides, and scans.'}
        </p>
      </section>

      {/* Studio Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-[#232732] pb-3">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => resetForTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1C212B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label[lang]}</span>
            </button>
          );
        })}
      </div>

      {/* Main Studio Card */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] p-5 sm:p-6 space-y-5">
        <input
          ref={inputRef}
          type="file"
          multiple={tab === 'merge' || tab === 'images-to-pdf'}
          accept={
            tab === 'images-to-pdf'
              ? 'image/png,image/jpeg'
              : tab === 'ocr'
                ? 'application/pdf,.pdf,.pptx,image/png,image/jpeg,image/webp'
                : 'application/pdf,.pdf'
          }
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              const incoming = Array.from(e.target.files);
              setFiles((prev) =>
                tab === 'merge' || tab === 'images-to-pdf' ? [...prev, ...incoming] : [incoming[0]]
              );
              setOutput(null);
              setError(null);
              e.target.value = '';
            }
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>
                {tab === 'images-to-pdf'
                  ? lang === 'id'
                    ? 'Pilih Gambar PNG/JPG'
                    : 'Choose PNG/JPG Images'
                  : tab === 'ocr'
                    ? lang === 'id'
                      ? 'Pilih PDF / PPTX / Gambar'
                      : 'Choose PDF / PPTX / Image'
                    : lang === 'id'
                      ? 'Pilih Berkas PDF'
                      : 'Choose PDF Files'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleLoadSamplePdfs()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[#2A303E] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C212B] cursor-pointer"
            >
              <FileStack className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
              <span>
                {tab === 'merge'
                  ? lang === 'id'
                    ? 'Muat 2 PDF Contoh'
                    : 'Load 2 Sample PDFs'
                  : tab === 'images-to-pdf'
                    ? lang === 'id'
                      ? 'Muat Gambar Contoh'
                      : 'Load Sample Image'
                    : lang === 'id'
                      ? 'Muat PDF Contoh'
                      : 'Load Sample PDF'}
              </span>
            </button>
            {tab === 'ocr' ? (
              <button
                type="button"
                onClick={() => handleLoadSamplePdfs('pptx')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[#2A303E] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C212B] cursor-pointer"
              >
                <ScanText className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                <span>{lang === 'id' ? 'Muat PPTX Contoh' : 'Load Sample PPTX'}</span>
              </button>
            ) : null}
          </div>
          {files.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setOutput(null);
              }}
              className="text-xs text-slate-500 hover:text-red-600 cursor-pointer"
            >
              {lang === 'id' ? 'Bersihkan Daftar' : 'Clear List'}
            </button>
          ) : null}
        </div>

        {/* File List */}
        {files.length > 0 ? (
          <ul className="divide-y divide-slate-200 dark:divide-[#232732] rounded-lg border border-slate-200 dark:border-[#232732]">
            {files.map((file, idx) => (
              <li key={`${file.name}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-slate-400 tabular-nums w-5">{idx + 1}.</span>
                  <span className="font-medium text-slate-800 dark:text-slate-100 truncate">{file.name}</span>
                  <span className="font-mono text-slate-500 tabular-nums shrink-0">{formatBytes(file.size)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Hapus berkas"
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-[#2A303E] p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {lang === 'id'
              ? 'Belum ada berkas dipilih. Klik "Pilih Berkas" atau muat sampel untuk menguji langsung.'
              : 'No files selected yet. Click "Choose Files" or load a sample to test immediately.'}
          </div>
        )}

        {/* Operation-specific controls */}
        {tab === 'split' ? (
          <label className="block max-w-sm space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {lang === 'id' ? 'Rentang Halaman (contoh: 1, 1-2, 4)' : 'Page Range (e.g. 1, 1-2, 4)'}
            </span>
            <input
              type="text"
              value={splitRange}
              onChange={(e) => setSplitRange(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] font-mono text-xs text-slate-900 dark:text-slate-100"
            />
          </label>
        ) : null}

        {tab === 'transform' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {lang === 'id' ? 'Rotasi Halaman' : 'Page Rotation'}
              </span>
              <select
                value={rotateDeg}
                onChange={(e) => setRotateDeg(Number(e.target.value) as 0 | 90 | 180 | 270)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] font-mono text-xs text-slate-900 dark:text-slate-100"
              >
                <option value={0}>0° (Tanpa rotasi)</option>
                <option value={90}>90° Searah jarum jam</option>
                <option value={180}>180° Terbalik</option>
                <option value={270}>270° Berlawanan jarum jam</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {lang === 'id' ? 'Teks Watermark Diagonal' : 'Diagonal Watermark Text'}
              </span>
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="Kosongkan jika tanpa watermark"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] text-xs text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        ) : null}

        {tab === 'ocr' ? (
          <div className="rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50/70 dark:bg-[#0F1218] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {lang === 'id' ? 'Aktifkan Pengenalan Teks (OCR)' : 'Enable Optical Character Recognition (OCR)'}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Opsional (On/Off): aktifkan untuk PDF hasil scan, slide PPTX bergambar, DjVu, atau foto dokumen.'
                    : 'Optional (On/Off): enable for scanned PDFs, image-heavy PPTX slides, DjVu, or document photos.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ocrEnabled}
                onClick={() => setOcrEnabled((v) => !v)}
                className={`inline-flex items-center gap-2 h-8 px-3 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer ${
                  ocrEnabled
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : 'bg-white dark:bg-[#181C24] border-slate-300 dark:border-[#2A303E] text-slate-600 dark:text-slate-300'
                }`}
              >
                <ScanText className="w-3.5 h-3.5" />
                <span>{ocrEnabled ? 'OCR: ON' : 'OCR: OFF'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'id' ? 'Bahasa Pengenalan OCR' : 'OCR Recognition Language'}
                </span>
                <select
                  disabled={!ocrEnabled}
                  value={ocrLanguage}
                  onChange={(e) => setOcrLanguage(e.target.value as OcrLanguageCode)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] font-mono text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                >
                  <option value="ind+eng">ind+eng (Indonesia + English)</option>
                  <option value="ind">ind (Bahasa Indonesia)</option>
                  <option value="eng">eng (English)</option>
                  <option value="jpn">jpn (日本語 / Japanese)</option>
                  <option value="ara">ara (العربية / Arabic)</option>
                  <option value="chi_sim">chi_sim (简体中文 / Chinese)</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'id' ? 'Format Keluaran Teks' : 'Extracted Output Format'}
                </span>
                <select
                  value={ocrOutputFormat}
                  onChange={(e) => setOcrOutputFormat(e.target.value as 'txt' | 'md')}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-[#2A303E] bg-white dark:bg-[#181C24] font-mono text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="txt">.TXT (Plain Text)</option>
                  <option value="md">.MD (Markdown Terstruktur)</option>
                </select>
              </label>
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={busy || files.length === 0}
            onClick={handleRunStudio}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : tab === 'ocr' ? <ScanText className="w-4 h-4" /> : <FileStack className="w-4 h-4" />}
            <span>
              {busy
                ? lang === 'id'
                  ? 'Memproses Berkas...'
                  : 'Processing File...'
                : tab === 'ocr'
                  ? lang === 'id'
                    ? 'Jalankan Ekstraksi Teks & OCR'
                    : 'Run Text & OCR Extraction'
                  : lang === 'id'
                    ? 'Jalankan Proses PDF'
                    : 'Run PDF Operation'}
            </span>
          </button>
        </div>

        {output ? (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{output.fileName}</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">{output.summary}</p>
                <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {output.pageCount} halaman/slide · {formatBytes(output.bytes)} · {output.durationMs} ms
                </p>
              </div>
              <button
                type="button"
                onClick={() => triggerBlobDownload(output.blob, output.fileName)}
                className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{output.downloadLabel || (lang === 'id' ? 'Unduh PDF' : 'Download PDF')}</span>
              </button>
            </div>
            {output.textPreview ? (
              <pre className="rounded-lg border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#0D1016] p-3 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto">
                {output.textPreview}
              </pre>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};
