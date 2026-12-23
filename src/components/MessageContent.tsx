import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FileText,
  Sparkles,
} from 'lucide-react';
import type { GeneratedFile } from '../types';
import { formatBytes, triggerFileDownload } from '../utils/files';

interface MessageContentProps {
  content: string;
  generatedFiles?: GeneratedFile[];
  onOpenInChubStudio?: (jsonContent: string) => void;
}

interface ParsedSegment {
  type: 'text' | 'code';
  content: string;
  lang?: string;
}

function splitMarkdownSegments(raw: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const regex = /```([a-zA-Z0-9_.-]*)(?:\s+filename=[^\n`]+)?\s*\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        content: raw.slice(lastIndex, match.index),
      });
    }
    segments.push({
      type: 'code',
      lang: (match[1] || 'text').toLowerCase(),
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    segments.push({
      type: 'text',
      content: raw.slice(lastIndex),
    });
  }

  return segments;
}

function renderInlineFormatted(text: string, keyPrefix: string) {
  // Safe React-node rendering for **bold**, *italic*, and `inline code`
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-zinc-800/90 text-orange-300 font-mono text-[13px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-zinc-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic text-zinc-200">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function TextBlock({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-zinc-200 break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" aria-hidden="true" />;
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="font-display font-semibold text-base text-zinc-50 pt-1">
              {renderInlineFormatted(trimmed.slice(4), `h3-${idx}`)}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="font-display font-bold text-lg text-zinc-50 pt-2">
              {renderInlineFormatted(trimmed.slice(3), `h2-${idx}`)}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="font-display font-bold text-xl text-orange-400 pt-2">
              {renderInlineFormatted(trimmed.slice(2), `h1-${idx}`)}
            </h2>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex gap-2.5 pl-1">
              <span className="text-orange-400 select-none shrink-0" aria-hidden="true">•</span>
              <p className="min-w-0 flex-1">{renderInlineFormatted(trimmed.slice(2), `li-${idx}`)}</p>
            </div>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInlineFormatted(line, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

function CodeBlock({ lang, content }: { lang: string; content: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-xl border border-zinc-800 bg-[#0d0d0f] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-zinc-800 bg-zinc-900/70">
        <span className="font-mono text-xs text-zinc-400 flex items-center gap-1.5">
          <FileCode2 className="w-3.5 h-3.5 text-orange-400" />
          {lang || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${lang || 'code'} block`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-orange-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto font-mono text-xs leading-relaxed text-zinc-200 max-h-96">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function GeneratedFileCard({
  file,
  onOpenInChubStudio,
}: {
  file: GeneratedFile;
  onOpenInChubStudio?: (jsonContent: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(file.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    triggerFileDownload(file.filename, file.content, file.mimeType);
  };

  const Icon = file.kind === 'txt' ? FileText : FileJson;
  const kindLabel =
    file.kind === 'chub_v2'
      ? 'Chub.ai V2 Card'
      : file.kind === 'json'
        ? 'JSON File'
        : 'TXT File';

  return (
    <div className="rounded-xl border border-orange-500/35 bg-zinc-900/90 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-orange-500/12 border border-orange-500/25 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-orange-400" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-sm font-medium text-zinc-100 truncate">
              {file.filename}
            </p>
            <p className="text-xs text-zinc-400 font-mono tabular-nums">
              {kindLabel} · {formatBytes(file.sizeBytes)}
              {file.kind !== 'txt' && (file.isValidJson ? ' · Valid JSON' : ' · Check JSON syntax')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {file.isChubCard && onOpenInChubStudio && (
            <button
              type="button"
              onClick={() => onOpenInChubStudio(file.content)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-orange-500/15 text-orange-300 border border-orange-500/30 hover:bg-orange-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Open in Chub Studio
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-zinc-800 hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
          >
            {expanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {expanded ? 'Hide' : 'Preview'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-zinc-800 hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-orange-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-orange-500 hover:bg-orange-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
        </div>
      </div>

      {expanded && (
        <pre className="border-t border-zinc-800 bg-[#09090b] p-3.5 font-mono text-xs text-zinc-200 overflow-x-auto max-h-80">
          <code>{file.content}</code>
        </pre>
      )}
    </div>
  );
}

export function MessageContent({
  content,
  generatedFiles,
  onOpenInChubStudio,
}: MessageContentProps) {
  const segments = splitMarkdownSegments(content);

  return (
    <div className="space-y-3">
      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlock key={idx} lang={seg.lang || 'text'} content={seg.content} />
        ) : (
          <TextBlock key={idx} text={seg.content} />
        )
      )}

      {generatedFiles && generatedFiles.length > 0 && (
        <div className="pt-2 space-y-2.5">
          <p className="text-xs font-medium text-zinc-400">
            📦 Generated file{generatedFiles.length > 1 ? 's' : ''} ready to download
          </p>
          {generatedFiles.map((file) => (
            <GeneratedFileCard
              key={file.id}
              file={file}
              onOpenInChubStudio={onOpenInChubStudio}
            />
          ))}
        </div>
      )}
    </div>
  );
}
