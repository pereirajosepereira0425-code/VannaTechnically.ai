import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  FileJson,
  Flame,
  Globe,
  Menu,
  MessageSquare,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppView,
  ChatMessage,
  ChatSession,
  ImageAttachment,
  LorebookMemoryEntry,
  ScoutedPage,
  StudioSettings,
  TextFileAttachment,
  WebSource,
} from './types';
import {
  SEEDED_LOREBOOK_ENTRIES,
  extractResearchKeywords,
  mergeMissingSeededLorebookEntries,
  upsertLorebookEntry,
} from './utils/lorebook';
import { buildScreenshotFilename } from './utils/webScout';
import { streamSsePost } from './utils/sse';
import { LogoMark } from './components/LogoMark';
import { ControlsPanel } from './components/ControlsPanel';
import { ChatView } from './components/ChatView';
import { ChubStudioView } from './components/ChubStudioView';
import { LorebookView } from './components/LorebookView';
import { WebScoutView } from './components/WebScoutView';
import { ApiDocsView } from './components/ApiDocsView';

const STORAGE_SESSIONS_KEY = 'vanna_sessions_v1';
const STORAGE_SETTINGS_KEY = 'vanna_settings_v1';
const STORAGE_LOREBOOK_KEY = 'vanna_lorebook_v1';

const DEFAULT_SETTINGS: StudioSettings = {
  filterMode: 'uncensored',
  minChars: 150,
  maxChars: 1600,
  outputMode: 'auto',
  model: 'gemini-3.5-flash-lite',
  thinkingLevel: 'low',
  customPersona: '',
  webSearch: true,
  autoSaveResearch: true,
};

function loadLorebook(): LorebookMemoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOREBOOK_KEY);
    if (!raw) return SEEDED_LOREBOOK_ENTRIES;
    const parsed = JSON.parse(raw) as LorebookMemoryEntry[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return SEEDED_LOREBOOK_ENTRIES;
    }
    return mergeMissingSeededLorebookEntries(parsed);
  } catch {
    return SEEDED_LOREBOOK_ENTRIES;
  }
}

function createSession(title = 'New Chat'): ChatSession {
  const now = Date.now();
  return {
    id: `sess_${now}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function loadSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_SESSIONS_KEY);
    if (!raw) return [createSession()];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [createSession()];
  } catch {
    return [createSession()];
  }
}

export default function App() {
  const [settings, setSettings] = useState<StudioSettings>(loadSettings);
  const [sessions, setSessions] = useState<ChatSession[]>(loadSessions);
  const [lorebook, setLorebook] = useState<LorebookMemoryEntry[]>(loadLorebook);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => loadSessions()[0].id);
  const [activeView, setActiveView] = useState<AppView>('chat');
  const [isLoading, setIsLoading] = useState(false);

  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);
  const [controlsOpenDesktop, setControlsOpenDesktop] = useState(true);
  const [controlsOpenMobile, setControlsOpenMobile] = useState(false);
  const [importedChubJson, setImportedChubJson] = useState<string | null>(null);
  const [pendingScoutUrl, setPendingScoutUrl] = useState<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota failures
    }
  }, [settings]);

  useEffect(() => {
    try {
      // Strip giant base64 image payloads when persisting history to avoid localStorage quota blowups
      const slim = sessions.map((s) => ({
        ...s,
        messages: s.messages.map((m) => ({
          ...m,
          images: undefined,
        })),
      }));
      localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(slim));
    } catch {
      // ignore storage quota failures
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOREBOOK_KEY, JSON.stringify(lorebook));
    } catch {
      // ignore storage quota failures
    }
  }, [lorebook]);

  const handleNewChat = () => {
    const fresh = createSession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setActiveView('chat');
    setSidebarOpenMobile(false);
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createSession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const appendMessage = (sessionId: string, message: ChatMessage) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextTitle =
          s.messages.length === 0 && message.role === 'user'
            ? (message.content || 'Image analysis').slice(0, 38)
            : s.title;
        return {
          ...s,
          title: nextTitle,
          updatedAt: Date.now(),
          messages: [...s.messages, message],
        };
      })
    );
  };

  const patchMessage = (
    sessionId: string,
    messageId: string,
    updater: (msg: ChatMessage) => ChatMessage
  ) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          updatedAt: Date.now(),
          messages: s.messages.map((m) => (m.id === messageId ? updater(m) : m)),
        };
      })
    );
  };

  const handleStopStreaming = () => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
  };

  const handleSendMessage = async ({
    text,
    images,
    files,
    overridePrompt,
  }: {
    text: string;
    images: ImageAttachment[];
    files: TextFileAttachment[];
    overridePrompt?: string;
  }) => {
    const sessionId = activeSession.id;
    const displayContent = text.trim() || (images.length > 0 ? `Analyze ${images.length} attached image(s)` : 'Analyze attached file(s)');

    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: displayContent,
      timestamp: Date.now(),
      images,
      attachedFiles: files,
    };

    const assistantId = `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const streamingMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      filterMode: settings.filterMode,
      model: settings.model,
      isStreaming: true,
    };

    const historyForApi = activeSession.messages
      .filter((m) => !m.error && !m.isStreaming)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    appendMessage(sessionId, userMsg);
    appendMessage(sessionId, streamingMsg);
    setIsLoading(true);

    const controller = new AbortController();
    streamAbortRef.current = controller;

    let receivedError = false;
    let receivedDone = false;
    let accumulated = '';

    try {
      await streamSsePost(
        '/api/v1/chat/stream',
        {
          message: overridePrompt ?? text,
          history: historyForApi,
          images: images.map((img) => ({
            name: img.name,
            mimeType: img.mimeType,
            data: img.data,
          })),
          attachedFiles: files.map((f) => ({
            name: f.name,
            content: f.content,
          })),
          filterMode: settings.filterMode,
          minChars: settings.minChars,
          maxChars: settings.maxChars,
          outputMode: settings.outputMode,
          model: settings.model,
          thinkingLevel: settings.thinkingLevel,
          customPersona: settings.customPersona,
          webSearch: settings.webSearch,
          autoSaveResearch: settings.autoSaveResearch,
          lorebook,
        },
        {
          signal: controller.signal,
          onEvent: (event, payload) => {
            const data = (payload ?? {}) as Record<string, unknown>;

            if (event === 'meta') {
              const recalledLoreNames = Array.isArray(data.recalledLoreNames)
                ? (data.recalledLoreNames as string[])
                : undefined;
              patchMessage(sessionId, assistantId, (m) => ({
                ...m,
                model: typeof data.model === 'string' ? data.model : m.model,
                fallbackFromModel:
                  typeof data.fallbackFromModel === 'string'
                    ? data.fallbackFromModel
                    : m.fallbackFromModel,
                recalledLoreNames,
              }));
            } else if (event === 'delta') {
              const chunk = typeof data.text === 'string' ? data.text : '';
              if (!chunk) return;
              accumulated += chunk;
              patchMessage(sessionId, assistantId, (m) => ({
                ...m,
                content: accumulated,
              }));
            } else if (event === 'done') {
              receivedDone = true;
              const recalledIds: string[] = Array.isArray(data.recalledLoreIds)
                ? (data.recalledLoreIds as string[])
                : [];
              const suggestedLore = data.suggestedLoreEntry as
                | {
                    name: string;
                    keys: string[];
                    content: string;
                    sources?: WebSource[];
                  }
                | null
                | undefined;

              let savedLoreName: string | undefined;
              if (recalledIds.length > 0 || suggestedLore) {
                setLorebook((prev) => {
                  let updated =
                    recalledIds.length > 0
                      ? prev.map((e) =>
                          recalledIds.includes(e.id)
                            ? { ...e, hitCount: (e.hitCount || 0) + 1 }
                            : e
                        )
                      : prev;
                  if (suggestedLore && settings.autoSaveResearch) {
                    updated = upsertLorebookEntry(updated, {
                      name: suggestedLore.name,
                      keys: suggestedLore.keys,
                      content: suggestedLore.content,
                      enabled: true,
                      constant: false,
                      sourceType: 'researched',
                      sources: suggestedLore.sources,
                    });
                  }
                  return updated;
                });
                if (suggestedLore && settings.autoSaveResearch) {
                  savedLoreName = suggestedLore.name;
                }
              }

              const finalText = typeof data.text === 'string' ? data.text : accumulated;
              patchMessage(sessionId, assistantId, (m) => ({
                ...m,
                content: finalText,
                isStreaming: false,
                generatedFiles: data.generatedFiles as ChatMessage['generatedFiles'],
                lengthEval: data.lengthEval as ChatMessage['lengthEval'],
                model: typeof data.model === 'string' ? data.model : m.model,
                fallbackFromModel:
                  typeof data.fallbackFromModel === 'string'
                    ? data.fallbackFromModel
                    : m.fallbackFromModel,
                filterMode:
                  (data.filterMode as ChatMessage['filterMode']) ?? m.filterMode,
                latencyMs:
                  typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
                sources: data.sources as ChatMessage['sources'],
                usedWebSearch: Boolean(data.usedWebSearch),
                recalledLoreNames: Array.isArray(data.recalledLoreNames)
                  ? (data.recalledLoreNames as string[])
                  : m.recalledLoreNames,
                savedLoreName,
              }));
            } else if (event === 'error') {
              receivedError = true;
              const errMsg =
                typeof data.error === 'string'
                  ? data.error
                  : 'Streaming request failed.';
              patchMessage(sessionId, assistantId, (m) => ({
                ...m,
                isStreaming: false,
                ...(accumulated ? {} : { error: errMsg }),
              }));
            }
          },
        }
      );

      if (!receivedDone && !receivedError) {
        patchMessage(sessionId, assistantId, (m) => ({
          ...m,
          isStreaming: false,
        }));
      }
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        // Keep whatever text already streamed live
        patchMessage(sessionId, assistantId, (m) => ({
          ...m,
          isStreaming: false,
          ...(m.content.trim() ? {} : { error: 'Generation stopped before text arrived.' }),
        }));
      } else {
        patchMessage(sessionId, assistantId, (m) => ({
          ...m,
          isStreaming: false,
          error:
            m.content.trim()
              ? undefined
              : err instanceof Error
                ? err.message
                : 'Network error calling VannaTechnically.ai API.',
        }));
      }
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
      }
      setIsLoading(false);
    }
  };

  const handleRegenerateLast = async () => {
    const msgs = activeSession.messages;
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    await handleSendMessage({
      text: lastUser.content,
      images: lastUser.images ?? [],
      files: lastUser.attachedFiles ?? [],
    });
  };

  const handleFitToRange = async (msg: ChatMessage) => {
    const direction =
      msg.lengthEval?.status === 'below_min' ? 'expand and add rich detail to' : 'tighten and trim';
    await handleSendMessage({
      text: `Rewrite the previous answer to fit ${settings.minChars}–${settings.maxChars} characters`,
      images: [],
      files: [],
      overridePrompt: `Please ${direction} the following response so that the final character count lands strictly between ${settings.minChars} and ${settings.maxChars} characters while keeping the same tone and accuracy:\n\n${msg.content}`,
    });
  };

  const handleOpenInChubStudio = (jsonContent: string) => {
    setImportedChubJson(jsonContent);
    setActiveView('chub');
  };

  const handleSaveMessageToLorebook = (msg: ChatMessage, promptHint: string) => {
    const cleanTitle = (promptHint || 'Saved Note')
      .replace(/^(who is|what is|search|google|research|look up|tell me about|explain)\s+/i, '')
      .replace(/[?.!]+$/, '')
      .trim()
      .slice(0, 60) || 'Saved Memory';
    const title = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);

    setLorebook((prev) =>
      upsertLorebookEntry(prev, {
        name: title,
        keys: extractResearchKeywords(title),
        content: msg.content.replace(/```[\s\S]*?```/g, '').trim().slice(0, 1800) || msg.content.slice(0, 1800),
        enabled: true,
        constant: false,
        sourceType: msg.usedWebSearch ? 'researched' : 'manual',
        sources: msg.sources ?? [],
      })
    );

    setSessions((prev) =>
      prev.map((s) =>
        s.id !== activeSession.id
          ? s
          : {
              ...s,
              messages: s.messages.map((m) =>
                m.id === msg.id ? { ...m, savedLoreName: title } : m
              ),
            }
      )
    );
  };

  const handleSwitchToScout = (initialUrl?: string) => {
    if (initialUrl) {
      setPendingScoutUrl(initialUrl);
    }
    setActiveView('scout');
    setSidebarOpenMobile(false);
  };

  const handleSendScoutScreenshotsToChat = async (pages: ScoutedPage[], prompt: string) => {
    const attachments: ImageAttachment[] = pages.slice(0, 20).map((page, i) => ({
      id: `scout_img_${Date.now()}_${i}`,
      name: buildScreenshotFilename(page.url, i),
      mimeType: 'image/png',
      data: page.screenshotBase64,
      previewUrl: page.screenshotDataUrl,
      sizeBytes: Math.round((page.screenshotBase64.length * 3) / 4),
    }));
    setActiveView('chat');
    await handleSendMessage({
      text: prompt,
      images: attachments,
      files: [],
    });
  };

  const handleSaveScoutEntryToLorebook = (entry: {
    name: string;
    keys: string[];
    content: string;
    sources: WebSource[];
  }) => {
    setLorebook((prev) =>
      upsertLorebookEntry(prev, {
        name: entry.name,
        keys: entry.keys,
        content: entry.content,
        enabled: true,
        constant: false,
        sourceType: 'researched',
        sources: entry.sources,
      })
    );
  };

  const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: 'Chat Studio', icon: MessageSquare },
    { id: 'scout', label: 'Web Scout', icon: Camera },
    { id: 'lorebook', label: 'Lorebook Memory', icon: BookOpen },
    { id: 'chub', label: 'Chub.ai Studio', icon: FileJson },
    { id: 'api', label: 'API Docs', icon: Terminal },
  ];

  const isUncensored = settings.filterMode === 'uncensored';

  return (
    <div className="h-full w-full flex overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className="hidden md:flex flex-col w-[248px] shrink-0 bg-[#0d0d0f] border-r border-zinc-800/90"
      >
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-zinc-800/90 shrink-0">
          <LogoMark className="w-7 h-7 shrink-0" />
          <span className="font-display font-bold text-[15px] tracking-tight text-zinc-50 whitespace-nowrap truncate">
            VannaTechnically<span className="text-orange-500">.ai</span>
          </span>
        </div>

        <div className="p-3 space-y-3 shrink-0">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold text-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Chat
          </button>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    active
                      ? 'bg-orange-500/15 text-orange-300 border border-orange-500/30'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1">
          <p className="px-2 pt-2 pb-1 text-[11px] font-medium text-zinc-500">
            Conversations
          </p>
          {sessions.map((s) => {
            const active = activeView === 'chat' && s.id === activeSession.id;
            return (
              <div
                key={s.id}
                className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                  active ? 'bg-zinc-800/90 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setActiveView('chat');
                  }}
                  className="flex-1 text-left text-xs truncate"
                >
                  {s.title}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(s.id)}
                  aria-label={`Delete conversation ${s.title}`}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-zinc-500 hover:text-red-400 transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpenMobile && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setSidebarOpenMobile(false)}
          />
          <aside className="relative z-10 w-[264px] h-full bg-[#0d0d0f] border-r border-zinc-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <LogoMark className="w-6 h-6" />
                <span className="font-display font-bold text-sm text-zinc-50">
                  VannaTechnically<span className="text-orange-500">.ai</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpenMobile(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 space-y-2">
              <button
                type="button"
                onClick={handleNewChat}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-orange-500 text-zinc-950 font-semibold text-xs"
              >
                <Plus className="w-4 h-4" />
                New Chat
              </button>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setSidebarOpenMobile(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      activeView === item.id
                        ? 'bg-orange-500/15 text-orange-300'
                        : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
              <p className="px-2 pt-2 pb-1 text-xs text-zinc-500">Conversations</p>
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setActiveView('chat');
                    setSidebarOpenMobile(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs truncate ${
                    activeSession.id === s.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar */}
        <header className="h-14 shrink-0 border-b border-zinc-800/90 bg-[#0d0d0f] px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpenMobile(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display font-semibold text-sm md:text-base text-zinc-100 truncate">
              {activeView === 'chat'
                ? activeSession.title
                : activeView === 'scout'
                  ? 'Web Scout & Same-Domain Screenshots'
                  : activeView === 'lorebook'
                    ? 'Lorebook Memory & Web Research'
                    : activeView === 'chub'
                      ? 'Chub.ai Character Card V2 Studio'
                      : 'REST API Docs & Tester'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Compact unboxed status readout */}
            <div className="hidden sm:flex items-center gap-2 text-xs font-mono text-zinc-400 tabular-nums whitespace-nowrap">
              <span className={`inline-flex items-center gap-1 ${isUncensored ? 'text-orange-400' : 'text-zinc-300'}`}>
                {isUncensored ? <Flame className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                {isUncensored ? 'Unfiltered' : 'Filtered'}
              </span>
              {settings.webSearch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <Globe className="w-3.5 h-3.5 text-orange-400" />
                    Web
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {settings.minChars}–{settings.maxChars} chars
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setControlsOpenMobile(true);
                } else {
                  setControlsOpenDesktop((p) => !p);
                }
              }}
              aria-label="Toggle API controls panel"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                controlsOpenDesktop
                  ? 'border-orange-500/40 bg-orange-500/12 text-orange-200'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-orange-500/50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Controls
            </button>
          </div>
        </header>

        <main className="flex-1 flex min-h-0 overflow-hidden">
          {activeView === 'chat' && (
            <ChatView
              messages={activeSession.messages}
              settings={settings}
              lorebookCount={lorebook.filter((e) => e.enabled).length}
              isLoading={isLoading}
              onSendMessage={handleSendMessage}
              onStopStreaming={handleStopStreaming}
              onRegenerateLast={handleRegenerateLast}
              onFitToRange={handleFitToRange}
              onSaveToLorebook={handleSaveMessageToLorebook}
              onOpenInChubStudio={handleOpenInChubStudio}
              onSwitchToChub={() => setActiveView('chub')}
              onSwitchToLorebook={() => setActiveView('lorebook')}
              onSwitchToScout={handleSwitchToScout}
            />
          )}

          {activeView === 'scout' && (
            <WebScoutView
              settings={settings}
              pendingUrl={pendingScoutUrl}
              onConsumePendingUrl={() => setPendingScoutUrl(null)}
              onSendScreenshotsToChat={handleSendScoutScreenshotsToChat}
              onSaveToLorebook={handleSaveScoutEntryToLorebook}
            />
          )}

          {activeView === 'lorebook' && (
            <LorebookView
              entries={lorebook}
              settings={settings}
              onChangeEntries={setLorebook}
            />
          )}

          {activeView === 'chub' && (
            <ChubStudioView
              settings={settings}
              lorebook={lorebook}
              importedJson={importedChubJson}
              onConsumeImportedJson={() => setImportedChubJson(null)}
            />
          )}

          {activeView === 'api' && <ApiDocsView settings={settings} />}

          {/* Desktop Right Controls Panel */}
          {controlsOpenDesktop && (
            <div className="hidden lg:flex h-full shrink-0">
              <ControlsPanel
                settings={settings}
                onChange={setSettings}
                onReset={() => setSettings(DEFAULT_SETTINGS)}
              />
            </div>
          )}
        </main>
      </div>

      {/* Mobile Right Controls Drawer */}
      {controlsOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setControlsOpenMobile(false)}
          />
          <div className="relative z-10 w-[304px] max-w-[90vw] h-full">
            <ControlsPanel
              settings={settings}
              onChange={setSettings}
              onReset={() => setSettings(DEFAULT_SETTINGS)}
              onCloseMobile={() => setControlsOpenMobile(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
