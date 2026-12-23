import { useRef, useState, useEffect, type DragEvent, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Flame,
  Globe,
  ImagePlus,
  Loader2,
  Paperclip,
  RotateCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ImageAttachment,
  StudioSettings,
  TextFileAttachment,
} from '../types';
import { MAX_IMAGES_PER_MESSAGE, processImageFiles } from '../utils/images';
import { formatBytes, triggerFileDownload } from '../utils/files';
import { isSafeHttpUrl } from '../utils/lorebook';
import { extractFirstUrlFromText } from '../utils/webScout';
import { MessageContent } from './MessageContent';
import { CUSTOM_LOGO_URL } from './LogoMark';

interface ChatViewProps {
  messages: ChatMessage[];
  settings: StudioSettings;
  lorebookCount: number;
  isLoading: boolean;
  onSendMessage: (payload: {
    text: string;
    images: ImageAttachment[];
    files: TextFileAttachment[];
    overridePrompt?: string;
  }) => Promise<void>;
  onStopStreaming: () => void;
  onRegenerateLast: () => void;
  onFitToRange: (message: ChatMessage) => void;
  onSaveToLorebook: (msg: ChatMessage, promptHint: string) => void;
  onOpenInChubStudio: (jsonContent: string) => void;
  onSwitchToChub: () => void;
  onSwitchToLorebook: () => void;
  onSwitchToScout: (initialUrl?: string) => void;
}

const STARTER_PROMPTS = [
  {
    emoji: '🃏',
    title: 'Generate Chub.ai V2 Card',
    desc: 'Build a complete chara_card_v2 JSON with lorebook & alt greetings.',
    prompt:
      'Generate a complete Chub.ai Character Card V2 JSON file (spec "chara_card_v2", spec_version "2.0") for a morally grey cyberpunk bounty hacker named Riven Korr. Include vivid first_mes, two <START> mes_example blocks, two alternate_greetings, tags, and a 2-entry character_book.',
  },
  {
    emoji: '🖼️',
    title: 'Multi-Image Deep Compare',
    desc: 'Attach up to 20 images and compare layout, lore, details, or style.',
    prompt:
      'Examine all attached images closely. Summarize the visual details, compare differences across them, and provide a structured JSON summary wrapped in a downloadable ```json block.',
  },
  {
    emoji: '📄',
    title: 'Export a .TXT File',
    desc: 'Produce a clean formatted plain-text document ready to download.',
    prompt:
      'Write a sharp, well-structured guide on designing memorable fictional antagonists and wrap the entire document in a downloadable ```txt filename=antagonist_guide.txt block.',
  },
  {
    emoji: '📦',
    title: 'Analyze a Chub JSON',
    desc: 'Attach or paste any card JSON to critique pacing, tokens & voice.',
    prompt:
      'Explain how to tighten a Chub.ai V2 character card whose permanent tokens exceed 2000 while keeping its voice sharp, and output a sample optimized lorebook entry inside ```json filename=lorebook_entry.json.',
  },
];

export function ChatView({
  messages,
  settings,
  lorebookCount,
  isLoading,
  onSendMessage,
  onStopStreaming,
  onRegenerateLast,
  onFitToRange,
  onSaveToLorebook,
  onOpenInChubStudio,
  onSwitchToChub,
  onSwitchToLorebook,
  onSwitchToScout,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<TextFileAttachment[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [processingImages, setProcessingImages] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [emblemFailed, setEmblemFailed] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lastMessageContentLen = messages[messages.length - 1]?.content?.length ?? 0;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isLoading ? 'auto' : 'smooth' });
  }, [messages.length, isLoading, lastMessageContentLen]);

  const addImages = async (fileList: File[]) => {
    if (fileList.length === 0) return;
    setProcessingImages(true);
    setWarnings([]);
    const result = await processImageFiles(fileList, images.length);
    if (result.accepted.length > 0) {
      setImages((prev) => [...prev, ...result.accepted].slice(0, MAX_IMAGES_PER_MESSAGE));
    }
    if (result.warnings.length > 0) {
      setWarnings(result.warnings);
    }
    setProcessingImages(false);
  };

  const addTextFiles = async (fileList: File[]) => {
    const accepted: TextFileAttachment[] = [];
    const errs: string[] = [];

    for (const file of fileList.slice(0, 5)) {
      if (file.size > 2_000_000) {
        errs.push(`Skipped "${file.name}" (max 2 MB for text/JSON attachments).`);
        continue;
      }
      try {
        const text = await file.text();
        accepted.push({
          id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          mimeType: file.type || (file.name.endsWith('.json') ? 'application/json' : 'text/plain'),
          content: text,
          sizeBytes: file.size,
        });
      } catch {
        errs.push(`Failed to read "${file.name}".`);
      }
    }

    if (accepted.length > 0) {
      setAttachedFiles((prev) => [...prev, ...accepted].slice(0, 5));
    }
    if (errs.length > 0) {
      setWarnings((prev) => [...prev, ...errs]);
    }
  };

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    await addImages(files);
    e.target.value = '';
  };

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    await addTextFiles(files);
    e.target.value = '';
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    const imgFiles = files.filter((f) => f.type.startsWith('image/'));
    const otherFiles = files.filter(
      (f) => f.name.endsWith('.json') || f.name.endsWith('.txt') || f.type === 'application/json' || f.type === 'text/plain'
    );
    if (imgFiles.length > 0) await addImages(imgFiles);
    if (otherFiles.length > 0) await addTextFiles(otherFiles);
  };

  const handleSubmit = async () => {
    if (isLoading || processingImages) return;
    if (!input.trim() && images.length === 0 && attachedFiles.length === 0) return;

    const currentText = input;
    const currentImages = images;
    const currentFiles = attachedFiles;

    setInput('');
    setImages([]);
    setAttachedFiles([]);
    setWarnings([]);

    await onSendMessage({
      text: currentText,
      images: currentImages,
      files: currentFiles,
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    await navigator.clipboard.writeText(msg.content);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const canSend =
    !isLoading &&
    !processingImages &&
    (input.trim().length > 0 || images.length > 0 || attachedFiles.length > 0);

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 relative ${
        isDragging ? 'ring-2 ring-inset ring-orange-500 bg-orange-500/5' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        {messages.length === 0 ? (
          <div className="max-w-3xl mx-auto py-6 md:py-10 flex flex-col items-center text-center">
            <div className="w-28 h-28 md:w-32 md:h-32 rounded-2xl overflow-hidden border border-orange-500/50 bg-black p-1.5 mb-6 shrink-0">
              {!emblemFailed ? (
                <img
                  src={CUSTOM_LOGO_URL}
                  alt="VannaTechnically.ai logo"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemFailed(true)}
                  className="w-full h-full object-contain [image-rendering:pixelated]"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-900 to-orange-950">
                  <Flame className="w-10 h-10 text-orange-500" />
                </div>
              )}
            </div>

            <h1 className="font-display font-bold text-3xl md:text-4xl text-zinc-50 tracking-tight text-balance">
              VannaTechnically<span className="text-orange-500">.ai</span>
            </h1>
            <p className="text-sm md:text-[15px] text-zinc-400 mt-3 max-w-2xl leading-relaxed text-balance">
              Attach up to <span className="text-zinc-100 font-semibold font-mono tabular-nums">20</span> images per message, toggle unfiltered or filtered mode, dial exact min/max character limits, and export <span className="font-mono text-zinc-200">.txt</span>, <span className="font-mono text-zinc-200">.json</span>, and Chub.ai V2 cards.
            </p>

            <div className="flex items-center gap-3 text-xs text-zinc-400 font-mono mt-4 flex-wrap justify-center">
              <span>{settings.filterMode === 'uncensored' ? '🔥 Unfiltered Mode' : '🛡️ Filtered Mode'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{settings.minChars}–{settings.maxChars} chars</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{lorebookCount} lore entries</span>
              <span aria-hidden="true">·</span>
              <span>{settings.webSearch ? '🌐 Web Search On' : 'Web Search Off'}</span>
              <span aria-hidden="true">·</span>
              <span>{settings.model}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-8 text-left">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter.title}
                  type="button"
                  onClick={() => {
                    setInput(starter.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="group p-4 rounded-xl border border-zinc-800 bg-[#111113] hover:border-orange-500/60 hover:bg-zinc-900/90 transition-colors text-left"
                >
                  <div className="text-sm font-semibold text-zinc-100 group-hover:text-orange-300 transition-colors flex items-center gap-2">
                    <span aria-hidden="true">{starter.emoji}</span>
                    {starter.title}
                  </div>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                    {starter.desc}
                  </p>
                </button>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onSwitchToLorebook}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-orange-300 hover:border-orange-500/50 transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 text-orange-400" />
                Lorebook Memory
              </button>
              <button
                type="button"
                onClick={() => onSwitchToScout()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-orange-300 hover:border-orange-500/50 transition-colors"
              >
                <Camera className="w-3.5 h-3.5 text-orange-400" />
                Web Scout & Screenshots
              </button>
              <button
                type="button"
                onClick={onSwitchToChub}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:text-orange-300 hover:border-orange-500/50 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                Chub.ai V2 Studio
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isLast = idx === messages.length - 1;

              return (
                <article
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 mb-1.5 px-1 text-xs text-zinc-400">
                    <span className="font-semibold text-zinc-200">
                      {isUser ? 'You' : 'VannaTechnically.ai'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {!isUser && msg.filterMode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          {msg.filterMode === 'uncensored' ? (
                            <Flame className="w-3 h-3 text-orange-400" />
                          ) : (
                            <ShieldCheck className="w-3 h-3 text-zinc-400" />
                          )}
                          {msg.filterMode === 'uncensored' ? 'Unfiltered' : 'Filtered'}
                        </span>
                      </>
                    )}
                    {!isUser && msg.isStreaming && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1.5 text-orange-400 font-mono">
                          <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                          Live{msg.model ? ` · ${msg.model}` : ''}
                        </span>
                      </>
                    )}
                    {!isUser && !msg.isStreaming && msg.latencyMs !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {(msg.latencyMs / 1000).toFixed(1)}s
                        </span>
                      </>
                    )}
                    {!isUser && msg.fallbackFromModel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-orange-300">
                          auto-switched from {msg.fallbackFromModel}
                        </span>
                      </>
                    )}
                  </div>

                  <div
                    className={`rounded-2xl px-4 py-3.5 max-w-full ${
                      isUser
                        ? 'bg-zinc-900 border border-zinc-800 text-zinc-100 max-w-[88%]'
                        : msg.error
                          ? 'bg-red-950/35 border border-red-500/40 text-red-100 w-full'
                          : 'bg-[#111113] border border-zinc-800/90 text-zinc-100 w-full'
                    }`}
                  >
                    {/* User image grid (supports up to 20 thumbnails cleanly) */}
                    {msg.images && msg.images.length > 0 && (
                      <div className="mb-3">
                        <p className="text-[11px] font-mono text-orange-400 mb-2 tabular-nums">
                          {msg.images.length} / {MAX_IMAGES_PER_MESSAGE} attached image{msg.images.length > 1 ? 's' : ''}
                        </p>
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                          {msg.images.map((img) => (
                            <div
                              key={img.id}
                              className="aspect-square rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950"
                              title={`${img.name} (${formatBytes(img.sizeBytes)})`}
                            >
                              <img
                                src={img.previewUrl}
                                alt={img.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Attached text / JSON files */}
                    {msg.attachedFiles && msg.attachedFiles.length > 0 && (
                      <div className="mb-3 flex flex-wrap gap-2">
                        {msg.attachedFiles.map((f) => (
                          <div
                            key={f.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-700 bg-zinc-950 text-xs font-mono text-zinc-200"
                          >
                            {f.name.endsWith('.json') ? (
                              <FileJson className="w-3.5 h-3.5 text-orange-400" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-orange-400" />
                            )}
                            <span className="truncate max-w-[180px]">{f.name}</span>
                            <span className="text-zinc-500 tabular-nums">{formatBytes(f.sizeBytes)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.error ? (
                      <div className="flex items-start gap-2.5 text-sm">
                        <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{msg.error}</p>
                      </div>
                    ) : isUser ? (
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                    ) : msg.isStreaming ? (
                      <div className="space-y-1">
                        {msg.content ? (
                          <div className="relative">
                            <MessageContent
                              content={msg.content}
                              generatedFiles={msg.generatedFiles}
                              onOpenInChubStudio={onOpenInChubStudio}
                            />
                            <span
                              aria-label="AI writing live"
                              className="inline-block w-2 h-4 ml-1 bg-orange-400 align-middle animate-pulse rounded-[1px]"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2.5 text-sm text-zinc-300">
                            <Loader2 className="w-4 h-4 text-orange-500 animate-spin shrink-0" />
                            <span>
                              Starting live stream ({settings.minChars}–{settings.maxChars} chars ·{' '}
                              {settings.filterMode === 'uncensored' ? 'Unfiltered' : 'Filtered'})...
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <MessageContent
                        content={msg.content}
                        generatedFiles={msg.generatedFiles}
                        onOpenInChubStudio={onOpenInChubStudio}
                      />
                    )}

                    {/* Lorebook Recall / Auto-save / Grounded Web Sources */}
                    {!isUser && !msg.error && (msg.recalledLoreNames?.length || msg.savedLoreName || msg.sources?.length) ? (
                      <div className="mt-3 pt-2.5 border-t border-zinc-800/80 space-y-2 text-[11px]">
                        {(msg.recalledLoreNames?.length || msg.savedLoreName || msg.usedWebSearch) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-400 font-mono">
                            {msg.recalledLoreNames && msg.recalledLoreNames.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-orange-300">
                                <BookOpen className="w-3 h-3 shrink-0" />
                                Recalled: {msg.recalledLoreNames.join(', ')}
                              </span>
                            )}
                            {msg.usedWebSearch && (
                              <span className="inline-flex items-center gap-1 text-zinc-300">
                                <Globe className="w-3 h-3 text-orange-400 shrink-0" />
                                Grounded with Google Search
                              </span>
                            )}
                            {msg.savedLoreName && (
                              <span className="inline-flex items-center gap-1 text-orange-400">
                                <Check className="w-3 h-3 shrink-0" />
                                Saved &ldquo;{msg.savedLoreName}&rdquo; to Lorebook
                              </span>
                            )}
                          </div>
                        )}

                        {msg.sources && msg.sources.filter((s) => isSafeHttpUrl(s.url)).length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-zinc-500">Sources:</span>
                            {msg.sources
                              .filter((s) => isSafeHttpUrl(s.url))
                              .slice(0, 6)
                              .map((src, sIdx) => (
                                <span key={sIdx} className="inline-flex items-center gap-1">
                                  <a
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline"
                                  >
                                    <span className="max-w-[190px] truncate">{src.title || src.url}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => onSwitchToScout(src.url)}
                                    title={`Screenshot & crawl ${src.url}`}
                                    aria-label={`Screenshot ${src.title || src.url}`}
                                    className="p-0.5 rounded text-zinc-500 hover:text-orange-300"
                                  >
                                    <Camera className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {/* Assistant footer metadata & actions */}
                  {!isUser && !msg.error && msg.isStreaming && (
                    <div className="flex flex-wrap items-center justify-between gap-2 w-full mt-2 px-1 text-xs font-mono tabular-nums text-orange-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                        Writing live · {msg.content.length} chars
                        <span className="text-zinc-500">
                          (target {settings.minChars}–{settings.maxChars})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={onStopStreaming}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-orange-500/40 bg-orange-500/12 text-orange-200 hover:bg-orange-500/20 font-sans font-medium"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        Stop
                      </button>
                    </div>
                  )}

                  {!isUser && !msg.error && !msg.isStreaming && (
                    <div className="flex flex-wrap items-center justify-between gap-2 w-full mt-2 px-1">
                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                        {msg.lengthEval && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              msg.lengthEval.status === 'in_range'
                                ? 'text-zinc-400'
                                : 'text-orange-400'
                            }`}
                          >
                            {msg.lengthEval.status === 'in_range' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-orange-400" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-orange-400" />
                            )}
                            {msg.lengthEval.charCount} chars
                            <span className="text-zinc-600">
                              (target {msg.lengthEval.minChars}–{msg.lengthEval.maxChars})
                            </span>
                            {msg.lengthEval.status === 'below_min' && (
                              <span>· {Math.abs(msg.lengthEval.delta)} under min</span>
                            )}
                            {msg.lengthEval.status === 'above_max' && (
                              <span>· {msg.lengthEval.delta} over max</span>
                            )}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        {msg.lengthEval && msg.lengthEval.status !== 'in_range' && (
                          <button
                            type="button"
                            onClick={() => onFitToRange(msg)}
                            disabled={isLoading}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-orange-300 hover:bg-orange-500/15 transition-colors disabled:opacity-40 whitespace-nowrap"
                          >
                            Fit to range
                          </button>
                        )}
                        {!msg.savedLoreName && (
                          <button
                            type="button"
                            onClick={() => {
                              const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user');
                              onSaveToLorebook(msg, prevUser?.content ?? '');
                            }}
                            aria-label="Save answer to Lorebook"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-400 hover:text-orange-300 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5 text-orange-400" />
                            Save Lore
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          aria-label="Copy response"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-orange-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === msg.id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerFileDownload(
                              `vanna_reply_${msg.id.slice(-5)}.txt`,
                              msg.content,
                              'text/plain'
                            )
                          }
                          aria-label="Download response as text file"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          .TXT
                        </button>
                        {isLast && (
                          <button
                            type="button"
                            onClick={onRegenerateLast}
                            disabled={isLoading}
                            aria-label="Regenerate last response"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors disabled:opacity-40"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}

            {isLoading && !messages.some((m) => m.isStreaming) && (
              <div className="flex items-start flex-col">
                <div className="flex items-center gap-2 mb-1.5 px-1 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">VannaTechnically.ai</span>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-[#111113] px-4 py-3.5 flex items-center gap-3 text-sm text-zinc-300">
                  <Loader2 className="w-4 h-4 text-orange-500 animate-spin" />
                  <span>
                    Generating response ({settings.minChars}–{settings.maxChars} chars ·{' '}
                    {settings.filterMode === 'uncensored' ? 'Unfiltered' : 'Filtered'})...
                  </span>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Drop overlay indicator */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-zinc-950/70 backdrop-blur-xs">
          <div className="rounded-2xl border-2 border-dashed border-orange-500 bg-zinc-900 px-8 py-6 text-center">
            <ImagePlus className="w-10 h-10 text-orange-400 mx-auto mb-2" />
            <p className="font-display font-semibold text-lg text-zinc-100">
              Drop images (up to 20) or .JSON / .TXT files
            </p>
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="shrink-0 border-t border-zinc-800/90 bg-[#0d0d0f] px-4 md:px-8 py-3.5">
        <div className="max-w-3xl mx-auto space-y-2.5">
          {/* Warnings */}
          {warnings.length > 0 && (
            <div className="rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 flex items-start justify-between gap-2 text-xs text-orange-200">
              <div className="space-y-0.5">
                {warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setWarnings([])}
                aria-label="Dismiss warnings"
                className="text-orange-300 hover:text-orange-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Attached Images Strip (up to 20) */}
          {images.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="font-mono text-xs text-orange-400 tabular-nums font-medium">
                  {images.length} / {MAX_IMAGES_PER_MESSAGE} images attached
                </span>
                <button
                  type="button"
                  onClick={() => setImages([])}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear all
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((img) => (
                  <div
                    key={img.id}
                    className="relative group shrink-0 w-14 h-14 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950"
                    title={`${img.name} (${formatBytes(img.sizeBytes)})`}
                  >
                    <img
                      src={img.previewUrl}
                      alt={img.name}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((item) => item.id !== img.id))}
                      aria-label={`Remove image ${img.name}`}
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-zinc-950/90 text-zinc-200 hover:bg-orange-500 hover:text-zinc-950 flex items-center justify-center transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Attached text / JSON files strip */}
          {attachedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachedFiles.map((f) => (
                <div
                  key={f.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-orange-500/30 bg-orange-500/10 text-xs font-mono text-orange-100"
                >
                  {f.name.endsWith('.json') ? (
                    <FileJson className="w-3.5 h-3.5 text-orange-400" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-orange-400" />
                  )}
                  <span className="max-w-[180px] truncate">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachedFiles((prev) => prev.filter((item) => item.id !== f.id))}
                    aria-label={`Remove file ${f.name}`}
                    className="text-orange-300 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Detected URL -> quick Screenshot & Crawl shortcut */}
          {(() => {
            const detectedUrl = extractFirstUrlFromText(input);
            if (!detectedUrl) return null;
            return (
              <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-orange-200 truncate">
                  URL detected: {detectedUrl}
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchToScout(detectedUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3 h-3" />
                  Screenshot & Crawl
                </button>
              </div>
            );
          })()}

          {/* Input Box */}
          <div className="rounded-2xl border border-zinc-800 bg-[#141417] focus-within:border-orange-500/80 transition-colors p-2.5">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                settings.outputMode === 'chub_v2'
                  ? 'Describe a character concept (or attach up to 20 reference images) to generate a Chub.ai V2 JSON card...'
                  : settings.outputMode === 'json'
                    ? 'Describe the JSON structure you want to generate...'
                    : settings.outputMode === 'txt'
                      ? 'Describe the .TXT document you want VannaTechnically.ai to write...'
                      : 'Ask anything, drop up to 20 images, or attach a Chub.ai .json card...'
              }
              aria-label="Message prompt"
              className="w-full bg-transparent text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none px-1.5 max-h-44"
            />

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/70 mt-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  onChange={handleImagePick}
                  className="hidden"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.txt,application/json,text/plain"
                  multiple
                  onChange={handleFilePick}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={images.length >= MAX_IMAGES_PER_MESSAGE || processingImages}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-orange-300 hover:bg-zinc-800/90 transition-colors disabled:opacity-40 whitespace-nowrap"
                >
                  {processingImages ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-orange-400" />
                  )}
                  <span className="font-mono tabular-nums">
                    {images.length}/{MAX_IMAGES_PER_MESSAGE}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-orange-300 hover:bg-zinc-800/90 transition-colors whitespace-nowrap"
                >
                  <Paperclip className="w-3.5 h-3.5 text-zinc-400" />
                  .TXT / .JSON
                </button>

                <span className="hidden sm:inline text-[11px] font-mono text-zinc-500 pl-1 tabular-nums">
                  {settings.outputMode === 'auto'
                    ? 'Auto output'
                    : settings.outputMode === 'chub_v2'
                      ? 'Chub V2 mode'
                      : `${settings.outputMode.toUpperCase()} mode`}
                </span>
              </div>

              {isLoading ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  aria-label="Stop streaming response"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-orange-500/60 bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSend}
                  aria-label="Send message"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
