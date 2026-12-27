import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  CornerDownLeft,
  Download,
  FileJson,
  FileUp,
  ImagePlus,
  Info,
  Loader2,
  MessageSquarePlus,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ChubAIAnalysis,
  ChubCardV2,
  ChubLocalReport,
  ImageAttachment,
  LorebookMemoryEntry,
  StudioSettings,
} from '../types';
import {
  SAMPLE_CHUB_CARD,
  createBlankChubCard,
  ensureCompleteChubCard,
  formatChubCardAsterisks,
  summarizeChubCardChanges,
  validateChubCard,
} from '../utils/chub';
import { triggerFileDownload } from '../utils/files';
import { MAX_IMAGES_PER_MESSAGE, processImageFiles } from '../utils/images';
import { streamSsePost } from '../utils/sse';

const STREAM_TRACKED_FIELDS = [
  'name',
  'description',
  'personality',
  'scenario',
  'first_mes',
  'mes_example',
  'alternate_greetings',
  'tags',
  'character_book',
] as const;

const REVISION_QUICK_FIXES = [
  'Fix *action* asterisks & "dialogue" formatting',
  'More paragraphs in first_mes!',
  'Add a missing character & lorebook entry',
  'Make the dialogue sharper & funnier',
  'Expand description & backstory',
  'Make the tone darker & grittier',
] as const;

interface CardRevisionEntry {
  id: string;
  feedback: string;
  changes: string[];
  previousCard: ChubCardV2;
  timestamp: number;
  model?: string;
}

interface ChubStudioViewProps {
  settings: StudioSettings;
  lorebook?: LorebookMemoryEntry[];
  importedJson?: string | null;
  onConsumeImportedJson?: () => void;
}

type StudioTab = 'builder' | 'json' | 'generate' | 'analysis';

export function ChubStudioView({
  settings,
  lorebook = [],
  importedJson,
  onConsumeImportedJson,
}: ChubStudioViewProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('builder');
  const [card, setCard] = useState<ChubCardV2>(SAMPLE_CHUB_CARD);
  const [rawJson, setRawJson] = useState<string>(() =>
    JSON.stringify(SAMPLE_CHUB_CARD, null, 2)
  );
  const [rawError, setRawError] = useState<string | null>(null);
  const [tagsDraft, setTagsDraft] = useState(SAMPLE_CHUB_CARD.data.tags.join(', '));

  // AI Generator state
  const [concept, setConcept] = useState('');
  const [includeLorebook, setIncludeLorebook] = useState(true);
  const [refImages, setRefImages] = useState<ImageAttachment[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generatingFirstMes, setGeneratingFirstMes] = useState(false);
  const [liveStreamText, setLiveStreamText] = useState('');
  const [liveStreamModel, setLiveStreamModel] = useState<string | null>(null);
  const [liveStreamFallbackFrom, setLiveStreamFallbackFrom] = useState<string | null>(null);
  const [liveStreamStatus, setLiveStreamStatus] = useState<'idle' | 'streaming' | 'stopped' | 'done' | 'error'>('idle');

  // Conversational Reply & Revise state
  const [replyInput, setReplyInput] = useState('');
  const [revising, setRevising] = useState(false);
  const [revisions, setRevisions] = useState<CardRevisionEntry[]>([]);
  const [reviseStreamText, setReviseStreamText] = useState('');
  const [reviseStreamModel, setReviseStreamModel] = useState<string | null>(null);
  const [reviseFallbackFrom, setReviseFallbackFrom] = useState<string | null>(null);

  // AI Analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ChubAIAnalysis | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const jsonUploadRef = useRef<HTMLInputElement>(null);
  const refImgInputRef = useRef<HTMLInputElement>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const firstMesAbortRef = useRef<AbortController | null>(null);
  const reviseAbortRef = useRef<AbortController | null>(null);
  const livePreRef = useRef<HTMLPreElement>(null);
  const revisePreRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (generating && livePreRef.current) {
      livePreRef.current.scrollTop = livePreRef.current.scrollHeight;
    }
  }, [liveStreamText, generating]);

  useEffect(() => {
    if (revising && revisePreRef.current) {
      revisePreRef.current.scrollTop = revisePreRef.current.scrollHeight;
    }
  }, [reviseStreamText, revising]);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), 2600);
  };

  // Accept incoming Chub JSON sent from ChatView
  useEffect(() => {
    if (!importedJson) return;
    const report = validateChubCard(importedJson);
    setRawJson(importedJson);
    if (report.card) {
      setCard(report.card);
      setTagsDraft(report.card.data.tags.join(', '));
      setRawError(null);
      setActiveTab('analysis');
      flashNotice(`Loaded "${report.card.data.name || 'Character'}" from chat.`);
    } else {
      setRawError(report.issues[0]?.message || 'Imported JSON is not a valid Chub card.');
      setActiveTab('json');
    }
    onConsumeImportedJson?.();
  }, [importedJson, onConsumeImportedJson]);

  const localReport: ChubLocalReport = useMemo(() => {
    return validateChubCard(activeTab === 'json' ? rawJson : card);
  }, [activeTab, rawJson, card]);

  const syncCardAndRaw = (next: ChubCardV2) => {
    setCard(next);
    setRawJson(JSON.stringify(next, null, 2));
    setTagsDraft(next.data.tags.join(', '));
    setRawError(null);
  };

  const updateData = <K extends keyof ChubCardV2['data']>(
    field: K,
    value: ChubCardV2['data'][K]
  ) => {
    const next: ChubCardV2 = {
      ...card,
      data: {
        ...card.data,
        [field]: value,
      },
    };
    setCard(next);
    setRawJson(JSON.stringify(next, null, 2));
  };

  const handleUploadJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawJson(text);
      const check = validateChubCard(text);
      if (check.card) {
        syncCardAndRaw(check.card);
        setAnalysis(null);
        flashNotice(`Imported ${file.name} (${check.detectedSpec}).`);
      } else {
        setRawError(check.issues[0]?.message || 'Could not parse card JSON.');
        setActiveTab('json');
      }
    } catch {
      setRawError('Failed to read JSON file.');
    }
    e.target.value = '';
  };

  const handleApplyRawJson = () => {
    const report = validateChubCard(rawJson);
    if (!report.card) {
      setRawError(report.issues[0]?.message || 'Invalid JSON structure.');
      return;
    }
    syncCardAndRaw(report.card);
    flashNotice('Synced raw JSON to Form Builder.');
  };

  const handleAddRefImages = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    const result = await processImageFiles(files, refImages.length);
    if (result.accepted.length > 0) {
      setRefImages((prev) => [...prev, ...result.accepted].slice(0, MAX_IMAGES_PER_MESSAGE));
    }
    if (result.warnings.length > 0) {
      setApiError(result.warnings.join(' '));
    }
    e.target.value = '';
  };

  const handleAnalyzeWithAI = async () => {
    setAnalyzing(true);
    setApiError(null);
    setActiveTab('analysis');
    try {
      const payloadJson = activeTab === 'json' ? rawJson : JSON.stringify(card, null, 2);
      const res = await fetch('/api/v1/chub/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardJson: payloadJson,
          filterMode: settings.filterMode,
          model: settings.model,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setApiError(data.error || 'Analysis request failed.');
      } else {
        setAnalysis(data.analysis as ChubAIAnalysis);
        if (data.localReport?.card) {
          syncCardAndRaw(data.localReport.card);
        }
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Network error analyzing card.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStopGenerating = () => {
    generateAbortRef.current?.abort();
    generateAbortRef.current = null;
  };

  const handleStopFirstMes = () => {
    firstMesAbortRef.current?.abort();
    firstMesAbortRef.current = null;
  };

  const handleStopRevising = () => {
    reviseAbortRef.current?.abort();
    reviseAbortRef.current = null;
  };

  const handleUndoRevision = (entry: CardRevisionEntry) => {
    syncCardAndRaw(entry.previousCard);
    setRevisions((prev) => prev.filter((r) => r.id !== entry.id));
    flashNotice(`Reverted revision: "${entry.feedback.slice(0, 48)}"`);
  };

  const handleReviseCard = async (customFeedback?: string) => {
    const feedback = (customFeedback ?? replyInput).trim();
    if (!feedback) {
      setApiError('Type a fix or reply first (e.g. "add Kaito" or "more paragraphs in first_mes!").');
      return;
    }
    if (revising || generating) return;

    const cardToRevise = activeTab === 'json'
      ? validateChubCard(rawJson).card ?? card
      : card;
    const snapshotBefore = structuredClone(cardToRevise);

    setRevising(true);
    setApiError(null);
    setReviseStreamText('');
    setReviseStreamModel(settings.model);
    setReviseFallbackFrom(null);
    if (!customFeedback) setReplyInput('');

    const controller = new AbortController();
    reviseAbortRef.current = controller;

    let rawStream = '';
    let gotDone = false;
    let gotError = false;

    try {
      await streamSsePost(
        '/api/v1/chub/revise/stream',
        {
          card: cardToRevise,
          feedback,
          history: revisions.slice(-6).map((r) => ({
            feedback: r.feedback,
            changes: r.changes,
          })),
          includeLorebook,
          lorebook,
          filterMode: settings.filterMode,
          model: settings.model,
        },
        {
          signal: controller.signal,
          onEvent: (event, payload) => {
            const data = (payload ?? {}) as Record<string, unknown>;
            if (event === 'meta') {
              if (typeof data.model === 'string') setReviseStreamModel(data.model);
              if (typeof data.fallbackFromModel === 'string') {
                setReviseFallbackFrom(data.fallbackFromModel);
              }
            } else if (event === 'delta') {
              const chunk = typeof data.text === 'string' ? data.text : '';
              if (!chunk) return;
              rawStream += chunk;
              setReviseStreamText(rawStream);
            } else if (event === 'done') {
              gotDone = true;
              const revisedCard = data.card as ChubCardV2 | undefined;
              if (revisedCard) {
                const changes = Array.isArray(data.changes)
                  ? (data.changes as string[])
                  : summarizeChubCardChanges(snapshotBefore, revisedCard);
                syncCardAndRaw(revisedCard);
                setAnalysis(null);
                setReviseStreamText('');
                setRevisions((prev) => [
                  ...prev,
                  {
                    id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    feedback,
                    changes: changes.length > 0 ? changes : ['Refined card JSON'],
                    previousCard: snapshotBefore,
                    timestamp: Date.now(),
                    model: typeof data.model === 'string' ? data.model : undefined,
                  },
                ]);
                if (activeTab === 'generate') setActiveTab('builder');
                const noteParts = [
                  changes.length > 0
                    ? `Applied fix: ${changes.slice(0, 3).join(' · ')}`
                    : `Updated "${revisedCard.data.name || 'Card'}"`,
                ];
                if (typeof data.fallbackFromModel === 'string' && typeof data.model === 'string') {
                  noteParts.push(`(via ${data.model})`);
                }
                flashNotice(noteParts.join(' '));
              }
            } else if (event === 'error') {
              gotError = true;
              setApiError(
                typeof data.error === 'string'
                  ? data.error
                  : 'Failed to apply revision.'
              );
            }
          },
        }
      );

      if (!gotDone && !gotError) {
        setApiError('Revision stream ended before the updated card finished.');
      }
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        flashNotice('Stopped revision — original card kept unchanged.');
        setReviseStreamText('');
      } else {
        setApiError(err instanceof Error ? err.message : 'Network error revising card.');
      }
    } finally {
      if (reviseAbortRef.current === controller) {
        reviseAbortRef.current = null;
      }
      setRevising(false);
    }
  };

  const handleGenerateCard = async () => {
    if (!concept.trim() && refImages.length === 0) {
      setApiError('Enter a character concept or attach reference image(s).');
      return;
    }
    setGenerating(true);
    setApiError(null);
    setLiveStreamText('');
    setLiveStreamModel(settings.model);
    setLiveStreamFallbackFrom(null);
    setLiveStreamStatus('streaming');

    const controller = new AbortController();
    generateAbortRef.current = controller;

    let rawStream = '';
    let gotDone = false;
    let gotError = false;

    try {
      await streamSsePost(
        '/api/v1/chub/generate/stream',
        {
          concept,
          includeLorebook,
          lorebook,
          filterMode: settings.filterMode,
          model: settings.model,
          images: refImages.map((img) => ({
            name: img.name,
            mimeType: img.mimeType,
            data: img.data,
          })),
        },
        {
          signal: controller.signal,
          onEvent: (event, payload) => {
            const data = (payload ?? {}) as Record<string, unknown>;
            if (event === 'meta') {
              if (typeof data.model === 'string') setLiveStreamModel(data.model);
              if (typeof data.fallbackFromModel === 'string') {
                setLiveStreamFallbackFrom(data.fallbackFromModel);
              }
            } else if (event === 'delta') {
              const chunk = typeof data.text === 'string' ? data.text : '';
              if (!chunk) return;
              rawStream += chunk;
              setLiveStreamText(rawStream);
            } else if (event === 'done') {
              gotDone = true;
              setLiveStreamStatus('done');
              const builtCard = data.card as ChubCardV2 | undefined;
              if (builtCard) {
                syncCardAndRaw(builtCard);
                setAnalysis(null);
                setActiveTab('builder');
                const notes: string[] = [
                  `Generated Chub.ai V2 card: "${builtCard.data?.name || 'Character'}"`,
                ];
                if (typeof data.fallbackFromModel === 'string' && typeof data.model === 'string') {
                  notes.push(`(auto-switched from ${data.fallbackFromModel} to ${data.model} to avoid rate limit)`);
                }
                if (Array.isArray(data.guaranteedFields) && data.guaranteedFields.length > 0) {
                  notes.push(`· auto-filled: ${(data.guaranteedFields as string[]).join(', ')}`);
                }
                flashNotice(notes.join(' '));
              }
            } else if (event === 'error') {
              gotError = true;
              setLiveStreamStatus('error');
              setApiError(
                typeof data.error === 'string'
                  ? data.error
                  : 'Failed to generate Chub.ai card.'
              );
            }
          },
        }
      );

      if (!gotDone && !gotError) {
        setLiveStreamStatus('error');
        setApiError('Stream ended before the complete card finished.');
      }
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        setLiveStreamStatus('stopped');
        flashNotice(`Stopped live card generation (${rawStream.length} chars captured).`);
      } else {
        setLiveStreamStatus('error');
        setApiError(err instanceof Error ? err.message : 'Network error generating card.');
      }
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      setGenerating(false);
    }
  };

  const handleGenerateFirstMes = async () => {
    setGeneratingFirstMes(true);
    setApiError(null);
    const controller = new AbortController();
    firstMesAbortRef.current = controller;

    let liveFirstMes = '';
    const applyLiveFirstMes = (val: string) => {
      setCard((prev) => {
        const next: ChubCardV2 = {
          ...prev,
          data: { ...prev.data, first_mes: val },
        };
        setRawJson(JSON.stringify(next, null, 2));
        return next;
      });
    };

    try {
      await streamSsePost(
        '/api/v1/chub/first-mes/stream',
        {
          card,
          filterMode: settings.filterMode,
          model: settings.model,
        },
        {
          signal: controller.signal,
          onEvent: (event, payload) => {
            const data = (payload ?? {}) as Record<string, unknown>;
            if (event === 'delta') {
              const chunk = typeof data.text === 'string' ? data.text : '';
              if (!chunk) return;
              liveFirstMes += chunk;
              applyLiveFirstMes(liveFirstMes);
            } else if (event === 'done') {
              const finalFirstMes =
                typeof data.first_mes === 'string' && data.first_mes.trim()
                  ? data.first_mes.trim()
                  : liveFirstMes.trim();
              if (finalFirstMes) {
                applyLiveFirstMes(finalFirstMes);
                flashNotice(
                  typeof data.fallbackFromModel === 'string'
                    ? `Wrote rich first_mes live via ${String(data.model)} (auto-fallback from ${data.fallbackFromModel}).`
                    : `Wrote rich opening message live (first_mes, ${finalFirstMes.length} chars).`
                );
              }
            } else if (event === 'error') {
              setApiError(
                typeof data.error === 'string'
                  ? data.error
                  : 'Could not generate opening message.'
              );
            }
          },
        }
      );
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        flashNotice('Stopped writing first_mes — kept partial text.');
      } else {
        setApiError(err instanceof Error ? err.message : 'Network error generating first message.');
      }
    } finally {
      if (firstMesAbortRef.current === controller) {
        firstMesAbortRef.current = null;
      }
      setGeneratingFirstMes(false);
    }
  };

  const handleGuaranteeMissingFields = () => {
    const { card: ensured, guaranteedFields } = ensureCompleteChubCard(card, concept);
    syncCardAndRaw(ensured);
    if (guaranteedFields.length > 0) {
      flashNotice(`Guaranteed & filled missing fields: ${guaranteedFields.join(', ')}.`);
    } else {
      flashNotice('All core Chub.ai V2 fields (including first_mes) are already populated!');
    }
  };

  const handleFixAsterisks = () => {
    const targetCard = activeTab === 'json' ? validateChubCard(rawJson).card ?? card : card;
    const { card: cleaned, fixedFields } = formatChubCardAsterisks(targetCard);
    syncCardAndRaw(cleaned);
    if (fixedFields.length > 0) {
      flashNotice(`Fixed *action* asterisks in: ${fixedFields.join(', ')}.`);
    } else {
      flashNotice('Asterisks are already balanced and formatted for Chub.ai!');
    }
  };

  const handleDownloadCard = () => {
    const slug = (card.data.name || 'character')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    triggerFileDownload(
      `${slug || 'character'}_chub_v2.json`,
      JSON.stringify(card, null, 2),
      'application/json'
    );
  };

  const handleCopyCardJson = async () => {
    await navigator.clipboard.writeText(JSON.stringify(card, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const addLorebookEntry = () => {
    const existing = card.data.character_book ?? {
      name: `${card.data.name || 'Character'} Lore`,
      scan_depth: 4,
      token_budget: 512,
      recursive_scanning: false,
      extensions: {},
      entries: [],
    };
    updateData('character_book', {
      ...existing,
      entries: [
        ...existing.entries,
        {
          id: existing.entries.length + 1,
          name: `Entry ${existing.entries.length + 1}`,
          keys: [],
          content: '',
          enabled: true,
          insertion_order: (existing.entries.length + 1) * 10,
          priority: 10,
          case_sensitive: false,
          selective: false,
          secondary_keys: [],
          constant: false,
          position: 'before_char',
          extensions: {},
        },
      ],
    });
  };

  const TABS: Array<{ id: StudioTab; label: string; icon: typeof FileJson }> = [
    { id: 'builder', label: 'Form Builder', icon: FileJson },
    { id: 'json', label: 'Raw JSON', icon: Code2 },
    { id: 'generate', label: 'AI Generator', icon: Wand2 },
    { id: 'analysis', label: 'AI Analysis', icon: Sparkles },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Studio Toolbar */}
      <div className="shrink-0 border-b border-zinc-800/90 bg-[#0d0d0f] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-orange-500 text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            ref={jsonUploadRef}
            type="file"
            accept=".json,application/json"
            onChange={handleUploadJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => jsonUploadRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-200 hover:border-orange-500/60 transition-colors whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5 text-orange-400" />
            Import
          </button>
          <button
            type="button"
            onClick={() => {
              syncCardAndRaw(SAMPLE_CHUB_CARD);
              setAnalysis(null);
              flashNotice('Loaded sample Chub.ai V2 card (Vex Calder).');
            }}
            className="px-2 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Sample
          </button>
          <button
            type="button"
            onClick={() => {
              syncCardAndRaw(createBlankChubCard());
              setAnalysis(null);
            }}
            className="px-2 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            Blank
          </button>
          <button
            type="button"
            onClick={handleAnalyzeWithAI}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-orange-500/40 bg-orange-500/15 text-xs font-semibold text-orange-200 hover:bg-orange-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Analyze
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export .JSON
          </button>
        </div>
      </div>

      {/* Main Split: Editor + Live Local Validation Sidebar */}
      <div className="flex-1 flex flex-col xl:flex-row min-h-0 overflow-hidden">
        {/* Left Workspace Column (scrollable content + pinned Reply & Revise dock) */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5">
          {statusNotice && (
            <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 px-3.5 py-2 text-xs text-orange-200 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              {statusNotice}
            </div>
          )}

          {apiError && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200 flex items-start justify-between gap-2">
              <span>{apiError}</span>
              <button
                type="button"
                onClick={() => setApiError(null)}
                aria-label="Dismiss error"
                className="text-red-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'builder' && (
            <div className="max-w-3xl space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2 space-y-1.5">
                  <label htmlFor="chub-name" className="text-xs font-semibold text-zinc-200 block">
                    Character Name
                  </label>
                  <input
                    id="chub-name"
                    type="text"
                    value={card.data.name}
                    onChange={(e) => updateData('name', e.target.value)}
                    placeholder="e.g. Vex Calder"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="chub-version" className="text-xs font-semibold text-zinc-200 block">
                    Card Version
                  </label>
                  <input
                    id="chub-version"
                    type="text"
                    value={card.data.character_version}
                    onChange={(e) => updateData('character_version', e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <FieldTextarea
                id="chub-desc"
                label="Description (Primary Identity)"
                rows={5}
                value={card.data.description}
                onChange={(v) => updateData('description', v)}
                placeholder="Appearance, backstory, behavior rules, speech style..."
              />

              <FieldTextarea
                id="chub-personality"
                label="Personality Summary"
                rows={2}
                value={card.data.personality}
                onChange={(v) => updateData('personality', v)}
                placeholder="Concise traits or keywords..."
              />

              <FieldTextarea
                id="chub-scenario"
                label="Scenario (Immediate Context)"
                rows={3}
                value={card.data.scenario}
                onChange={(v) => updateData('scenario', v)}
                placeholder="Where and how {{char}} meets {{user}}..."
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label htmlFor="chub-first-mes" className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                    Opening Message (first_mes)
                    <span className={`font-mono text-[10px] ${card.data.first_mes.trim() ? 'text-orange-400' : 'text-red-400'}`}>
                      {card.data.first_mes.trim() ? `${card.data.first_mes.trim().length} chars` : 'REQUIRED'}
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {generatingFirstMes && (
                      <button
                        type="button"
                        onClick={handleStopFirstMes}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-orange-500/50 bg-orange-500/15 text-[11px] font-medium text-orange-200 hover:bg-orange-500/25"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        Stop
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleFixAsterisks}
                      disabled={generatingFirstMes}
                      title="Format *actions* in balanced single asterisks and keep &quot;dialogue&quot; outside"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-700 bg-zinc-900 text-[11px] font-medium text-zinc-200 hover:border-orange-500/50 hover:text-orange-200 disabled:opacity-50"
                    >
                      Fix *Asterisks*
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateFirstMes}
                      disabled={generatingFirstMes}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-orange-500/40 bg-orange-500/12 text-[11px] font-medium text-orange-200 hover:bg-orange-500/20 disabled:opacity-50"
                    >
                      {generatingFirstMes ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wand2 className="w-3 h-3" />
                      )}
                      {generatingFirstMes ? 'Writing live...' : card.data.first_mes.trim() ? 'Rewrite first_mes' : 'Generate first_mes'}
                    </button>
                  </div>
                </div>
                <textarea
                  id="chub-first-mes"
                  rows={6}
                  value={card.data.first_mes}
                  onChange={(e) => updateData('first_mes', e.target.value)}
                  placeholder="The initial greeting that kicks off the chat (2–4 vivid paragraphs with *actions* and &quot;dialogue&quot;)..."
                  className={`w-full rounded-lg border bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-100 focus:outline-none ${
                    generatingFirstMes
                      ? 'border-orange-500/80 ring-1 ring-orange-500/30'
                      : 'border-zinc-800 focus:border-orange-500'
                  }`}
                />
              </div>

              <FieldTextarea
                id="chub-mes-example"
                label="Example Dialogues (mes_example)"
                rows={5}
                value={card.data.mes_example}
                onChange={(v) => updateData('mes_example', v)}
                placeholder={'<START>\n{{user}}: ...\n{{char}}: ...'}
                mono
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FieldTextarea
                  id="chub-system-prompt"
                  label="System Prompt Override"
                  rows={3}
                  value={card.data.system_prompt}
                  onChange={(v) => updateData('system_prompt', v)}
                  placeholder="Optional custom system instruction for this card..."
                />
                <FieldTextarea
                  id="chub-post-history"
                  label="Post-History Instructions"
                  rows={3}
                  value={card.data.post_history_instructions}
                  onChange={(v) => updateData('post_history_instructions', v)}
                  placeholder="Formatting reminder injected at the end of history..."
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="chub-tags" className="text-xs font-semibold text-zinc-200 block">
                    Tags (comma separated)
                  </label>
                  <input
                    id="chub-tags"
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTagsDraft(val);
                      updateData(
                        'tags',
                        val
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      );
                    }}
                    placeholder="sci-fi, noir, slow-burn"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="chub-creator" className="text-xs font-semibold text-zinc-200 block">
                    Creator
                  </label>
                  <input
                    id="chub-creator"
                    type="text"
                    value={card.data.creator}
                    onChange={(e) => updateData('creator', e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <FieldTextarea
                id="chub-notes"
                label="Creator Notes (OOC)"
                rows={2}
                value={card.data.creator_notes}
                onChange={(v) => updateData('creator_notes', v)}
                placeholder="Recommended model notes or usage tips..."
              />

              {/* Alternate Greetings */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Alternate Greetings ({card.data.alternate_greetings.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      updateData('alternate_greetings', [...card.data.alternate_greetings, ''])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-700 text-xs text-zinc-200 hover:border-orange-500"
                  >
                    <Plus className="w-3 h-3" />
                    Add greeting
                  </button>
                </div>
                {card.data.alternate_greetings.map((greeting, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <textarea
                      rows={2}
                      value={greeting}
                      aria-label={`Alternate greeting ${i + 1}`}
                      onChange={(e) => {
                        const next = [...card.data.alternate_greetings];
                        next[i] = e.target.value;
                        updateData('alternate_greetings', next);
                      }}
                      className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateData(
                          'alternate_greetings',
                          card.data.alternate_greetings.filter((_, idx) => idx !== i)
                        )
                      }
                      aria-label={`Delete alternate greeting ${i + 1}`}
                      className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Embedded Character Book / Lorebook */}
              <div className="space-y-3 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-orange-400" />
                    Embedded Lorebook ({card.data.character_book?.entries.length ?? 0})
                  </h3>
                  <button
                    type="button"
                    onClick={addLorebookEntry}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-700 text-xs text-zinc-200 hover:border-orange-500"
                  >
                    <Plus className="w-3 h-3" />
                    Add entry
                  </button>
                </div>

                {(card.data.character_book?.entries ?? []).map((entry, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={entry.name || ''}
                        aria-label={`Lorebook entry ${idx + 1} name`}
                        onChange={(e) => {
                          const book = card.data.character_book!;
                          const entries = [...book.entries];
                          entries[idx] = { ...entries[idx], name: e.target.value };
                          updateData('character_book', { ...book, entries });
                        }}
                        placeholder="Entry name"
                        className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-semibold text-zinc-100 focus:outline-none focus:border-orange-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const book = card.data.character_book!;
                          updateData('character_book', {
                            ...book,
                            entries: book.entries.filter((_, i) => i !== idx),
                          });
                        }}
                        aria-label={`Delete lorebook entry ${idx + 1}`}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-zinc-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={entry.keys.join(', ')}
                      aria-label={`Lorebook entry ${idx + 1} trigger keys`}
                      onChange={(e) => {
                        const book = card.data.character_book!;
                        const entries = [...book.entries];
                        entries[idx] = {
                          ...entries[idx],
                          keys: e.target.value
                            .split(',')
                            .map((k) => k.trim())
                            .filter(Boolean),
                        };
                        updateData('character_book', { ...book, entries });
                      }}
                      placeholder="Trigger keys (comma separated, e.g. sword, tower, vault)"
                      className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-orange-300 focus:outline-none focus:border-orange-500"
                    />
                    <textarea
                      rows={2}
                      value={entry.content}
                      aria-label={`Lorebook entry ${idx + 1} content`}
                      onChange={(e) => {
                        const book = card.data.character_book!;
                        const entries = [...book.entries];
                        entries[idx] = { ...entries[idx], content: e.target.value };
                        updateData('character_book', { ...book, entries });
                      }}
                      placeholder="Lore injected when trigger keys match..."
                      className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'json' && (
            <div className="max-w-4xl space-y-3 h-full flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-zinc-400">
                  Paste any Chub.ai V2 (<code className="font-mono text-orange-300">chara_card_v2</code>) or legacy V1 JSON below. V1 cards auto-upgrade cleanly.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCardJson}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    {copiedJson ? <Check className="w-3.5 h-3.5 text-orange-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedJson ? 'Copied' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyRawJson}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 text-zinc-950 text-xs font-semibold hover:bg-orange-400"
                  >
                    Sync to Builder
                  </button>
                </div>
              </div>
              {rawError && (
                <div className="rounded-lg border border-red-500/40 bg-red-950/35 px-3 py-2 text-xs text-red-200">
                  {rawError}
                </div>
              )}
              <textarea
                aria-label="Raw Chub.ai JSON editor"
                value={rawJson}
                onChange={(e) => {
                  setRawJson(e.target.value);
                  setRawError(null);
                }}
                spellCheck={false}
                className="flex-1 min-h-[460px] w-full rounded-xl border border-zinc-800 bg-[#09090b] p-4 font-mono text-xs leading-relaxed text-zinc-200 focus:outline-none focus:border-orange-500 resize-y"
              />
            </div>
          )}

          {activeTab === 'generate' && (
            <div className="max-w-2xl space-y-5">
              <div>
                <h2 className="font-display font-bold text-xl text-zinc-50">
                  Generate Chub.ai Character Card V2
                </h2>
                <p className="text-sm text-zinc-400 mt-1">
                  Describe your character (and optionally attach up to 20 reference images). Uses your active filter mode ({settings.filterMode === 'uncensored' ? '🔥 Unfiltered' : '🛡️ Filtered'}).
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="chub-concept" className="text-xs font-semibold text-zinc-200 block">
                  Character Concept & Setting
                </label>
                <textarea
                  id="chub-concept"
                  rows={5}
                  value={concept}
                  onChange={(e) => setConcept(e.target.value)}
                  placeholder="Example: A sharp-tongued demon bartender running an underground speakeasy between dimensions. Loves making reckless deals, secretly collects antique pocket watches, slow-burn rivalry with {{user}}."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200">
                    Reference Images ({refImages.length}/{MAX_IMAGES_PER_MESSAGE})
                  </span>
                  <input
                    ref={refImgInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    onChange={handleAddRefImages}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => refImgInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-200 hover:border-orange-500"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-orange-400" />
                    Add reference images
                  </button>
                </div>

                {refImages.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {refImages.map((img) => (
                      <div
                        key={img.id}
                        className="relative w-16 h-16 shrink-0 rounded-lg overflow-hidden border border-zinc-700"
                      >
                        <img src={img.previewUrl} alt={img.name} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setRefImages((p) => p.filter((x) => x.id !== img.id))}
                          aria-label={`Remove ${img.name}`}
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-zinc-950/90 text-white flex items-center justify-center hover:bg-orange-500 hover:text-zinc-950"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLorebook}
                  onChange={(e) => setIncludeLorebook(e.target.checked)}
                  className="accent-orange-500 w-4 h-4 rounded"
                />
                Generate embedded <span className="font-mono text-orange-300">character_book</span> lorebook entries (2–3 trigger-keyed entries)
              </label>

              <div className="rounded-xl border border-orange-500/25 bg-[#111113] p-3.5 space-y-2">
                <p className="text-xs font-semibold text-orange-300">
                  Guaranteed in every generated card (plus auto-fallback on rate limits)
                </p>
                <p className="text-[11px] font-mono text-zinc-300 leading-relaxed">
                  name · description · personality · scenario · <span className="text-orange-400 font-semibold">first_mes</span> · mes_example (&lt;START&gt;) · 2+ alternate_greetings · system_prompt · post_history_instructions · creator_notes · tags{includeLorebook ? ' · character_book' : ''} · <span className="text-orange-300">*proper asterisks*</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleGenerateCard}
                  disabled={generating}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-colors"
                >
                  {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                  {generating ? 'Writing Card Live...' : 'Generate Complete V2 Card'}
                </button>
                {generating && (
                  <button
                    type="button"
                    onClick={handleStopGenerating}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-orange-500/50 bg-orange-500/15 hover:bg-orange-500/25 text-orange-200 font-semibold text-sm transition-colors"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Stop
                  </button>
                )}
              </div>

              {(generating || liveStreamText) && (
                <div className="rounded-xl border border-orange-500/40 bg-[#09090b] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-zinc-800 bg-[#111113] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-mono text-orange-300">
                      {generating ? (
                        <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-orange-400" />
                      )}
                      <span>
                        {generating
                          ? `Writing live via ${liveStreamModel ?? settings.model}...`
                          : liveStreamStatus === 'stopped'
                            ? 'Stream stopped (partial JSON preserved)'
                            : liveStreamStatus === 'error'
                              ? 'Stream interrupted'
                              : 'Live stream complete'}
                      </span>
                      {liveStreamFallbackFrom && (
                        <span className="text-[11px] text-zinc-400">
                          (from {liveStreamFallbackFrom})
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {liveStreamText.length} chars written
                    </span>
                  </div>

                  {/* Live field detection strip */}
                  <div className="px-3.5 py-2 border-b border-zinc-800/80 bg-[#0d0d0f] flex flex-wrap gap-1.5">
                    {STREAM_TRACKED_FIELDS.filter(
                      (field) => includeLorebook || field !== 'character_book'
                    ).map((field) => {
                      const detected = new RegExp(`"${field}"\\s*:`).test(liveStreamText);
                      return (
                        <span
                          key={field}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                            detected
                              ? 'border-orange-500/50 bg-orange-500/15 text-orange-200'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                          }`}
                        >
                          {detected && <Check className="w-2.5 h-2.5 text-orange-400" />}
                          {field}
                        </span>
                      );
                    })}
                  </div>

                  <pre
                    ref={livePreRef}
                    aria-label="Live Chub.ai JSON stream output"
                    className="p-3.5 font-mono text-[11px] leading-relaxed text-zinc-200 whitespace-pre-wrap break-words max-h-72 overflow-y-auto"
                  >
                    <code>
                      {liveStreamText || '// Waiting for first JSON token...'}
                    </code>
                    {generating && (
                      <span className="inline-block w-2 h-3.5 ml-0.5 bg-orange-400 align-middle animate-pulse" />
                    )}
                  </pre>
                </div>
              )}
            </div>
          )}

          {activeTab === 'analysis' && (
            <div className="max-w-3xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-xl text-zinc-50">
                    AI Deep Analysis — {card.data.name || 'Untitled Card'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Critiques pacing, roleplay hook strength, formatting, and token efficiency.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAnalyzeWithAI}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold"
                >
                  {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {analysis ? 'Re-run AI Analysis' : 'Run AI Analysis'}
                </button>
              </div>

              {analyzing && (
                <div className="rounded-xl border border-zinc-800 bg-[#111113] p-6 flex items-center gap-3 text-sm text-zinc-300">
                  <Loader2 className="w-5 h-5 text-orange-400 animate-spin" />
                  <span>Inspecting card structure, voice consistency, and prompt mechanics...</span>
                </div>
              )}

              {!analyzing && !analysis && (
                <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900/40 p-8 text-center space-y-3">
                  <Sparkles className="w-8 h-8 text-orange-400 mx-auto" />
                  <p className="text-sm text-zinc-200 font-medium">
                    Local schema checks are live on the right. Run AI Analysis for deep editorial feedback and rewritten upgrades.
                  </p>
                </div>
              )}

              {!analyzing && analysis && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-orange-500/35 bg-zinc-900/80 p-5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono text-xs text-orange-400">Verdict · {analysis.rating}</span>
                    </div>
                    <p className="text-sm font-medium text-zinc-100 leading-relaxed">{analysis.summary}</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">{analysis.overallVerdict}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-100">✅ Strengths</h3>
                      <ul className="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
                        {analysis.strengths.map((s, i) => (
                          <li key={i} className="flex gap-2">
                            <span className="text-orange-400 shrink-0">•</span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-100">⚠️ Weaknesses & Fixes</h3>
                      <ul className="space-y-1.5 text-xs text-zinc-300 leading-relaxed">
                        {analysis.weaknesses.map((w, i) => (
                          <li key={i} className="flex gap-2">
                            <span className="text-orange-400 shrink-0">•</span>
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                    <h3 className="text-xs font-semibold text-zinc-100">Roleplay Dynamics</h3>
                    <p className="text-xs text-zinc-300 leading-relaxed">{analysis.roleplayDynamics}</p>
                  </div>

                  {(analysis.tokenTips.length > 0 || analysis.formattingIssues.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                        <h3 className="text-xs font-semibold text-zinc-100">Token Optimization</h3>
                        <ul className="space-y-1.5 text-xs text-zinc-300">
                          {analysis.tokenTips.map((t, i) => (
                            <li key={i}>• {t}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                        <h3 className="text-xs font-semibold text-zinc-100">Formatting Notes</h3>
                        <ul className="space-y-1.5 text-xs text-zinc-300">
                          {analysis.formattingIssues.map((f, i) => (
                            <li key={i}>• {f}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* Applyable Upgrades */}
                  {analysis.improvedFirstMes && (
                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-zinc-100">Suggested Upgrade: Opening Message</h3>
                        <button
                          type="button"
                          onClick={() => {
                            updateData('first_mes', analysis.improvedFirstMes);
                            flashNotice('Applied improved first_mes to your card.');
                          }}
                          className="px-2.5 py-1 rounded-md bg-orange-500/20 text-orange-200 border border-orange-500/35 text-xs font-medium hover:bg-orange-500/30"
                        >
                          Apply to first_mes
                        </button>
                      </div>
                      <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed bg-zinc-950 p-3 rounded-lg border border-zinc-800">
                        {analysis.improvedFirstMes}
                      </p>
                    </div>
                  )}

                  {analysis.suggestedAlternateGreeting && (
                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-zinc-100">Suggested Alternate Greeting</h3>
                        <button
                          type="button"
                          onClick={() => {
                            updateData('alternate_greetings', [
                              ...card.data.alternate_greetings,
                              analysis.suggestedAlternateGreeting,
                            ]);
                            flashNotice('Appended new alternate greeting.');
                          }}
                          className="px-2.5 py-1 rounded-md bg-orange-500/20 text-orange-200 border border-orange-500/35 text-xs font-medium hover:bg-orange-500/30"
                        >
                          Append to Card
                        </button>
                      </div>
                      <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed bg-zinc-950 p-3 rounded-lg border border-zinc-800">
                        {analysis.suggestedAlternateGreeting}
                      </p>
                    </div>
                  )}

                  {analysis.suggestedTags.length > 0 && (
                    <div className="rounded-xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-zinc-100">Suggested Tags</h3>
                        <button
                          type="button"
                          onClick={() => {
                            const merged = Array.from(new Set([...card.data.tags, ...analysis.suggestedTags]));
                            updateData('tags', merged);
                            setTagsDraft(merged.join(', '));
                            flashNotice('Merged suggested tags.');
                          }}
                          className="px-2.5 py-1 rounded-md border border-zinc-700 text-xs text-zinc-200 hover:border-orange-500"
                        >
                          Merge Tags
                        </button>
                      </div>
                      <p className="font-mono text-xs text-orange-300">
                        {analysis.suggestedTags.join(' · ')}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Reply & Revise Dock */}
        <div className="shrink-0 border-t border-zinc-800/90 bg-[#0d0d0f] px-4 py-3 space-y-2.5">
          {/* Live revision stream preview */}
          {revising && (
            <div className="rounded-xl border border-orange-500/45 bg-[#09090b] overflow-hidden">
              <div className="px-3 py-2 border-b border-zinc-800 bg-[#111113] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex items-center gap-2 text-orange-300">
                  <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                  <span>
                    Revising live via {reviseStreamModel ?? settings.model}...
                    {reviseFallbackFrom ? ` (from ${reviseFallbackFrom})` : ''}
                  </span>
                </div>
                <span className="text-zinc-400 tabular-nums">
                  {reviseStreamText.length} chars written
                </span>
              </div>
              <div className="px-3 py-1.5 border-b border-zinc-800/80 bg-[#0d0d0f] flex flex-wrap gap-1.5">
                {STREAM_TRACKED_FIELDS.map((field) => {
                  const detected = new RegExp(`"${field}"\\s*:`).test(reviseStreamText);
                  return (
                    <span
                      key={field}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                        detected
                          ? 'border-orange-500/50 bg-orange-500/15 text-orange-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                      }`}
                    >
                      {detected && <Check className="w-2.5 h-2.5 text-orange-400" />}
                      {field}
                    </span>
                  );
                })}
              </div>
              <pre
                ref={revisePreRef}
                aria-label="Live Chub.ai revision JSON output"
                className="px-3 py-2 font-mono text-[10px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words max-h-36 overflow-y-auto"
              >
                <code>{reviseStreamText || '// Reading your reply and updating card JSON...'}</code>
                <span className="inline-block w-1.5 h-3 ml-0.5 bg-orange-400 align-middle animate-pulse" />
              </pre>
            </div>
          )}

          {/* Compact revision history strip with Undo */}
          {revisions.length > 0 && !revising && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {revisions.slice(-3).map((rev, idx, arr) => {
                const isLatest = idx === arr.length - 1;
                return (
                  <div
                    key={rev.id}
                    className="shrink-0 max-w-[340px] rounded-lg border border-zinc-800 bg-[#141417] px-2.5 py-1.5 text-[11px] flex items-center gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-zinc-200 truncate font-medium">
                        &ldquo;{rev.feedback}&rdquo;
                      </p>
                      <p className="text-orange-400/90 font-mono text-[10px] truncate">
                        {rev.changes.slice(0, 2).join(' · ')}
                      </p>
                    </div>
                    {isLatest && (
                      <button
                        type="button"
                        onClick={() => handleUndoRevision(rev)}
                        aria-label={`Undo revision: ${rev.feedback}`}
                        title="Undo last revision"
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-700 text-[10px] text-zinc-300 hover:text-orange-200 hover:border-orange-500/50"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Undo
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick fix chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[11px] text-zinc-500 font-medium inline-flex items-center gap-1 shrink-0 mr-0.5">
              <MessageSquarePlus className="w-3 h-3 text-orange-400" />
              Quick fix:
            </span>
            {REVISION_QUICK_FIXES.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={revising || generating}
                onClick={() => void handleReviseCard(chip)}
                className="shrink-0 px-2.5 py-1 rounded-md border border-zinc-800 bg-zinc-900/90 text-[11px] text-zinc-300 hover:text-orange-200 hover:border-orange-500/50 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Reply input bar */}
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#141417] focus-within:border-orange-500/80 transition-colors p-1.5 pl-3">
            <input
              type="text"
              value={replyInput}
              onChange={(e) => setReplyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleReviseCard();
                }
              }}
              disabled={revising || generating}
              placeholder='Reply to fix this card (e.g. "this doesn&#39;t have Kaito" or "more paragraphs in first_mes!")'
              aria-label="Reply to revise Chub.ai card"
              className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none py-1.5"
            />
            {revising ? (
              <button
                type="button"
                onClick={handleStopRevising}
                aria-label="Stop revising card"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-orange-500/60 bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 font-semibold text-xs whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleReviseCard()}
                disabled={!replyInput.trim() || generating}
                aria-label="Apply reply fix to card"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                Apply Fix
              </button>
            )}
          </div>
        </div>
        </div>

        {/* Right Local Inspector */}
        <aside className="xl:w-[264px] shrink-0 border-t xl:border-t-0 xl:border-l border-zinc-800/90 bg-[#111113] p-4 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-sm text-zinc-100">
              Schema Inspector
            </h3>
            <span
              className={`inline-flex items-center gap-1 text-xs font-mono ${
                localReport.valid ? 'text-orange-400' : 'text-red-400'
              }`}
            >
              {localReport.valid ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              {localReport.valid ? 'Valid' : 'Issues'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-400">Completeness</span>
              <span className="font-mono text-zinc-100 tabular-nums">
                {localReport.stats.completenessPct}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-orange-500 transition-all duration-200"
                style={{ width: `${localReport.stats.completenessPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1 font-mono text-xs tabular-nums">
            <StatCell label="Spec" value={localReport.detectedSpec === 'chara_card_v2' ? 'V2' : localReport.detectedSpec === 'chara_card_v1' ? 'V1→V2' : 'Unknown'} />
            <StatCell label="Est. Tokens" value={`~${localReport.stats.estimatedTokens}`} />
            <StatCell label="Perm Tokens" value={`~${localReport.stats.permanentTokens}`} />
            <StatCell label="Total Chars" value={String(localReport.stats.totalChars)} />
            <StatCell label="Lore Entries" value={String(localReport.stats.lorebookEntryCount)} />
            <StatCell label="Alt Greets" value={String(localReport.stats.alternateGreetingCount)} />
          </div>

          <div className="h-px bg-zinc-800" />

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-200">
              Checks ({localReport.issues.length})
            </h4>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={handleFixAsterisks}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-[11px] font-semibold text-zinc-200 hover:border-orange-500/50 hover:text-orange-200 transition-colors"
              >
                <Sparkles className="w-3 h-3 text-orange-400" />
                Fix *Asterisks* Formatting
              </button>
              {localReport.issues.length > 0 && (
                <button
                  type="button"
                  onClick={handleGuaranteeMissingFields}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-orange-500/40 bg-orange-500/12 text-[11px] font-semibold text-orange-200 hover:bg-orange-500/20"
                >
                  <Wand2 className="w-3 h-3" />
                  Auto-fill Missing Fields
                </button>
              )}
            </div>
            {localReport.issues.length === 0 ? (
              <p className="text-xs text-zinc-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-orange-400" />
                Zero schema warnings. Ready for Chub.ai import.
              </p>
            ) : (
              <div className="space-y-2">
                {localReport.issues.map((issue, idx) => (
                  <div
                    key={idx}
                    className={`rounded-lg border p-2.5 text-[11px] leading-relaxed flex items-start gap-2 ${
                      issue.severity === 'error'
                        ? 'border-red-500/40 bg-red-950/25 text-red-200'
                        : issue.severity === 'warning'
                          ? 'border-orange-500/35 bg-orange-500/10 text-orange-200'
                          : 'border-zinc-800 bg-zinc-900/70 text-zinc-300'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-mono text-[10px] opacity-75 block">{issue.field}</span>
                      {issue.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-2">
      <div className="text-[10px] text-zinc-500 font-sans">{label}</div>
      <div className="text-xs text-zinc-100 font-semibold mt-0.5">{value}</div>
    </div>
  );
}

function FieldTextarea({
  id,
  label,
  value,
  onChange,
  placeholder,
  rows,
  mono = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  rows: number;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-semibold text-zinc-200">
          {label}
        </label>
        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
          {value.length} chars
        </span>
      </div>
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-y ${
          mono ? 'font-mono text-xs leading-relaxed' : 'text-sm leading-relaxed'
        }`}
      />
    </div>
  );
}
