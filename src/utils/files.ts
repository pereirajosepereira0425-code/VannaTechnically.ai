import type { GeneratedFile, OutputFormatMode } from '../types.ts';
import { isLikelyChubCardObject } from './chub.ts';

export function sanitizeFilename(name: string, fallbackExt: 'txt' | 'json'): string {
  const cleaned = name
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^\.+/, '');

  const base = cleaned || `vanna_output_${Date.now()}`;
  if (base.toLowerCase().endsWith('.json') || base.toLowerCase().endsWith('.txt')) {
    return base.slice(0, 80);
  }
  return `${base.slice(0, 74)}.${fallbackExt}`;
}

export function extractGeneratedFiles(
  markdown: string,
  outputMode: OutputFormatMode = 'auto'
): GeneratedFile[] {
  const files: GeneratedFile[] = [];
  const fenceRegex = /```([a-zA-Z0-9_.-]*)(?:\s+filename=([^\n`]+))?\s*\n([\s\S]*?)```/g;

  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    index += 1;
    const rawLang = (match[1] || '').toLowerCase().trim();
    const explicitFilename = match[2]?.trim();
    const content = (match[3] || '').trim();
    if (!content) continue;

    if (rawLang === 'json' || rawLang === 'chub' || rawLang === 'chara_card_v2') {
      let isValidJson = false;
      let isChubCard = false;
      let derivedName = explicitFilename || '';

      try {
        const parsed = JSON.parse(content) as Record<string, unknown>;
        isValidJson = true;
        if (isLikelyChubCardObject(parsed)) {
          isChubCard = true;
          const dataObj = (parsed.data as Record<string, unknown> | undefined) ?? parsed;
          const charName = typeof dataObj.name === 'string' ? dataObj.name : 'character';
          if (!derivedName) {
            derivedName = `${charName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_chub_v2.json`;
          }
        }
      } catch {
        isValidJson = false;
      }

      const filename = sanitizeFilename(
        derivedName || `vanna_data_${index}.json`,
        'json'
      );

      files.push({
        id: `file_${index}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        filename,
        kind: isChubCard ? 'chub_v2' : 'json',
        mimeType: 'application/json',
        content,
        sizeBytes: new Blob([content]).size,
        isValidJson,
        isChubCard,
      });
    } else if (rawLang === 'txt' || rawLang === 'text' || rawLang === 'plain') {
      const filename = sanitizeFilename(
        explicitFilename || `vanna_note_${index}.txt`,
        'txt'
      );

      files.push({
        id: `file_${index}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        filename,
        kind: 'txt',
        mimeType: 'text/plain',
        content,
        sizeBytes: new Blob([content]).size,
      });
    }
  }

  // Fallback when user explicitly forced TXT, JSON, or Chub V2 and model returned bare output
  if (files.length === 0 && markdown.trim().length > 0) {
    if (outputMode === 'json' || outputMode === 'chub_v2') {
      const trimmed = markdown.trim();
      let isValidJson = false;
      let isChubCard = outputMode === 'chub_v2';
      let charSlug = 'vanna_card';

      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        isValidJson = true;
        if (isLikelyChubCardObject(parsed)) {
          isChubCard = true;
          const dataObj = (parsed.data as Record<string, unknown> | undefined) ?? parsed;
          if (typeof dataObj.name === 'string' && dataObj.name.trim()) {
            charSlug = dataObj.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
          }
        }
      } catch {
        isValidJson = false;
      }

      if (isValidJson) {
        files.push({
          id: `file_auto_${Date.now()}`,
          filename: sanitizeFilename(isChubCard ? `${charSlug}_chub_v2.json` : 'vanna_output.json', 'json'),
          kind: isChubCard ? 'chub_v2' : 'json',
          mimeType: 'application/json',
          content: trimmed,
          sizeBytes: new Blob([trimmed]).size,
          isValidJson: true,
          isChubCard,
        });
      }
    } else if (outputMode === 'txt') {
      files.push({
        id: `file_auto_${Date.now()}`,
        filename: sanitizeFilename(`vanna_document_${Date.now()}.txt`, 'txt'),
        kind: 'txt',
        mimeType: 'text/plain',
        content: markdown.trim(),
        sizeBytes: new Blob([markdown.trim()]).size,
      });
    }
  }

  return files;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const safeName = sanitizeFilename(filename, mimeType.includes('json') ? 'json' : 'txt');
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
