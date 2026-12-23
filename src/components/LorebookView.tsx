import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileUp,
  Globe,
  Loader2,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LorebookMemoryEntry, StudioSettings } from '../types';
import {
  SEEDED_LOREBOOK_ENTRIES,
  exportLorebookAsChubBook,
  isSafeHttpUrl,
  upsertLorebookEntry,
} from '../utils/lorebook';
import { triggerFileDownload } from '../utils/files';

interface LorebookViewProps {
  entries: LorebookMemoryEntry[];
  settings: StudioSettings;
  onChangeEntries: (next: LorebookMemoryEntry[]) => void;
}

type SourceFilter = 'all' | 'researched' | 'seeded' | 'manual';

export function LorebookView({
  entries,
  settings,
  onChangeEntries,
}: LorebookViewProps) {
  const [researchTopic, setResearchTopic] = useState('');
  const [researching, setResearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');

  const [showAddForm, setShowAddForm] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftKeys, setDraftKeys] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftConstant, setDraftConstant] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'all' && entry.sourceType !== filter) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.content.toLowerCase().includes(q) ||
        entry.keys.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [entries, filter, searchQuery]);

  const handleResearchAndSave = async () => {
    const topic = researchTopic.trim();
    if (!topic || researching) return;

    setResearching(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/lorebook/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          model: settings.model,
          filterMode: settings.filterMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Research request failed.');
      } else if (data.entry) {
        const next = upsertLorebookEntry(entries, data.entry);
        onChangeEntries(next);
        setResearchTopic('');
        flashNotice(`Learned & saved "${data.entry.name}" permanently into Lorebook.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during research.');
    } finally {
      setResearching(false);
    }
  };

  const handleSaveManual = () => {
    const name = draftName.trim();
    const content = draftContent.trim();
    if (!name || !content) {
      setError('Both entry title and knowledge content are required.');
      return;
    }
    const keys = draftKeys
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    const next = upsertLorebookEntry(entries, {
      ...(editingId ? { id: editingId } : {}),
      name,
      keys: keys.length > 0 ? keys : [name.toLowerCase()],
      content,
      enabled: true,
      constant: draftConstant,
      sourceType: 'manual',
    });

    onChangeEntries(next);
    setDraftName('');
    setDraftKeys('');
    setDraftContent('');
    setDraftConstant(false);
    setEditingId(null);
    setShowAddForm(false);
    setError(null);
    flashNotice(`Saved "${name}" to Lorebook.`);
  };

  const startEdit = (entry: LorebookMemoryEntry) => {
    setEditingId(entry.id);
    setDraftName(entry.name);
    setDraftKeys(entry.keys.join(', '));
    setDraftContent(entry.content);
    setDraftConstant(Boolean(entry.constant));
    setShowAddForm(true);
    setError(null);
  };

  const handleToggleEnabled = (id: string) => {
    onChangeEntries(
      entries.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e))
    );
  };

  const handleToggleConstant = (id: string) => {
    onChangeEntries(
      entries.map((e) => (e.id === id ? { ...e, constant: !e.constant } : e))
    );
  };

  const handleDelete = (id: string) => {
    onChangeEntries(entries.filter((e) => e.id !== id));
  };

  const handleRestoreDefaults = () => {
    let next = [...entries];
    for (const seed of SEEDED_LOREBOOK_ENTRIES) {
      next = upsertLorebookEntry(next, seed);
    }
    onChangeEntries(next);
    flashNotice('Restored built-in knowledge (Pokémon, Burgerkiss, Chub.ai V2).');
  };

  const handleExportChubBook = () => {
    const book = exportLorebookAsChubBook(entries);
    triggerFileDownload(
      'vanna_lorebook_chub_v2.json',
      JSON.stringify(book, null, 2),
      'application/json'
    );
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        entries?: Array<{
          name?: string;
          keys?: string[];
          content?: string;
          enabled?: boolean;
          constant?: boolean;
        }>;
      };
      const rawEntries = Array.isArray(parsed) ? parsed : parsed.entries;
      if (!Array.isArray(rawEntries)) {
        setError('Invalid Lorebook JSON — expected an object with an entries[] array.');
        return;
      }
      let next = [...entries];
      let added = 0;
      for (const item of rawEntries) {
        if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
        const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Imported Entry ${added + 1}`;
        const keys = Array.isArray(item.keys)
          ? item.keys.filter((k: unknown): k is string => typeof k === 'string')
          : [name.toLowerCase()];
        next = upsertLorebookEntry(next, {
          name,
          keys,
          content: item.content.trim(),
          enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
          constant: Boolean(item.constant),
          sourceType: 'manual',
        });
        added += 1;
      }
      onChangeEntries(next);
      flashNotice(`Imported ${added} lorebook entr${added === 1 ? 'y' : 'ies'}.`);
    } catch {
      setError('Could not parse imported Lorebook JSON file.');
    }
    e.target.value = '';
  };

  const totalHits = entries.reduce((sum, e) => sum + (e.hitCount || 0), 0);

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-2xl md:text-3xl text-zinc-50 flex items-center gap-2.5">
              <BookOpen className="w-6 h-6 text-orange-500" />
              Lorebook Memory
            </h1>
            <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">
              Research anything on Google and store it permanently. Whenever a trigger keyword is mentioned in chat, VannaTechnically.ai automatically recalls that knowledge — just like a Chub.ai World Info lorebook.
            </p>
            <div className="flex items-center gap-3 text-xs font-mono text-zinc-400 tabular-nums mt-2.5">
              <span>{entries.length} entries saved</span>
              <span aria-hidden="true">·</span>
              <span>{entries.filter((e) => e.enabled).length} active</span>
              <span aria-hidden="true">·</span>
              <span>{totalHits} total recalls</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-200 hover:border-orange-500/60"
            >
              <FileUp className="w-3.5 h-3.5 text-orange-400" />
              Import
            </button>
            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Restore Defaults
            </button>
            <button
              type="button"
              onClick={handleExportChubBook}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              Export Chub Lorebook
            </button>
          </div>
        </div>

        {/* Google Search Research & Remember Bar */}
        <section className="rounded-2xl border border-orange-500/35 bg-[#111113] p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-orange-400" />
              Research on Google & Save Permanently
            </h2>
            <span className="text-xs font-mono text-zinc-400">
              Uses Google Search grounding
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={researchTopic}
              onChange={(e) => setResearchTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleResearchAndSave();
                }
              }}
              placeholder="e.g. Hollow Knight Silksong, Deltarune Chapter 3, Burgerkiss, Undertale AU lore..."
              aria-label="Topic to research on Google"
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
            />
            <button
              type="button"
              onClick={handleResearchAndSave}
              disabled={researching || !researchTopic.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors"
            >
              {researching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {researching ? 'Researching...' : 'Research & Save'}
            </button>
          </div>
        </section>

        {/* Notices / Errors */}
        {notice && (
          <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 px-3.5 py-2 text-xs text-orange-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Filter & Manual Add Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
            <Search className="w-4 h-4 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, trigger key, or lore..."
              aria-label="Search lorebook entries"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
              {(['all', 'researched', 'seeded', 'manual'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    filter === tab
                      ? 'bg-orange-500 text-zinc-950 font-semibold'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setDraftName('');
                setDraftKeys('');
                setDraftContent('');
                setDraftConstant(false);
                setShowAddForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-200 hover:border-orange-500/60"
            >
              <Plus className="w-3.5 h-3.5 text-orange-400" />
              Add Entry
            </button>
          </div>
        </div>

        {/* Manual Add / Edit Form */}
        {showAddForm && (
          <div className="rounded-xl border border-zinc-700 bg-[#111113] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                {editingId ? 'Edit Lorebook Entry' : 'Add Manual Lorebook Entry'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false);
                  setEditingId(null);
                }}
                aria-label="Close form"
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Title (e.g. Undertale / Sans)"
                aria-label="Entry title"
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-orange-500"
              />
              <input
                type="text"
                value={draftKeys}
                onChange={(e) => setDraftKeys(e.target.value)}
                placeholder="Trigger keys (comma separated)"
                aria-label="Trigger keywords"
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-orange-300 focus:outline-none focus:border-orange-500"
              />
            </div>
            <textarea
              rows={3}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              placeholder="Facts or lore the AI should permanently remember whenever those trigger keys are mentioned..."
              aria-label="Entry knowledge content"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-orange-500"
            />
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConstant}
                  onChange={(e) => setDraftConstant(e.target.checked)}
                  className="accent-orange-500 w-4 h-4 rounded"
                />
                Always active (constant lore — recall on every message)
              </label>
              <button
                type="button"
                onClick={handleSaveManual}
                className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-semibold"
              >
                Save to Lorebook
              </button>
            </div>
          </div>
        )}

        {/* Entries List */}
        <div className="space-y-3">
          {filteredEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
              No lorebook entries match this filter. Research a topic above or click Add Entry.
            </div>
          ) : (
            filteredEntries.map((entry) => (
              <article
                key={entry.id}
                className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                  entry.enabled
                    ? 'border-zinc-800 bg-[#111113]'
                    : 'border-zinc-800/60 bg-zinc-950/60 opacity-65'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display font-semibold text-base text-zinc-100">
                        {entry.name}
                      </h3>
                      <span className="text-[11px] font-mono text-zinc-400">
                        {entry.sourceType === 'researched'
                          ? '🌐 Researched'
                          : entry.sourceType === 'seeded'
                            ? 'Built-in'
                            : 'Manual'}
                        {entry.constant ? ' · Constant' : ''}
                        {' · '}
                        <span className="tabular-nums">{entry.hitCount} recalls</span>
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-orange-400 break-words">
                      Triggers: {entry.keys.join(', ') || '(none)'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleConstant(entry.id)}
                      title="Toggle constant (always recalled)"
                      aria-label={`Toggle constant for ${entry.name}`}
                      className={`p-1.5 rounded-md transition-colors ${
                        entry.constant
                          ? 'bg-orange-500/20 text-orange-400'
                          : 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(entry.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        entry.enabled
                          ? 'border-orange-500/40 bg-orange-500/12 text-orange-200'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {entry.enabled ? 'On' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(entry)}
                      className="px-2.5 py-1 rounded-md text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      aria-label={`Delete lorebook entry ${entry.name}`}
                      className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-xs md:text-sm leading-relaxed text-zinc-300 whitespace-pre-wrap">
                  {entry.content}
                </p>

                {entry.sources && entry.sources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                    <span className="text-zinc-500">Sources:</span>
                    {entry.sources.filter((s) => isSafeHttpUrl(s.url)).map((src, i) => (
                      <a
                        key={i}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 underline-offset-2 hover:underline"
                      >
                        <span className="max-w-[200px] truncate">{src.title || src.url}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
