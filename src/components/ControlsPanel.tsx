import {
  Flame,
  Globe,
  Info,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  OutputFormatMode,
  StudioSettings,
  SupportedModel,
  ThinkingLevel,
} from '../types';
import {
  LENGTH_PRESETS,
  MAX_CHAR_CEILING,
  MIN_CHAR_FLOOR,
  clampLengthBounds,
} from '../utils/length';

interface ControlsPanelProps {
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
  onReset: () => void;
  onCloseMobile?: () => void;
}

const OUTPUT_MODES: Array<{ id: OutputFormatMode; label: string; desc: string }> = [
  { id: 'auto', label: 'Auto Chat', desc: 'Replies + files' },
  { id: 'txt', label: '.TXT File', desc: 'Plain text' },
  { id: 'json', label: '.JSON File', desc: 'Valid JSON' },
  { id: 'chub_v2', label: 'Chub V2', desc: 'Card V2 JSON' },
];

export function ControlsPanel({
  settings,
  onChange,
  onReset,
  onCloseMobile,
}: ControlsPanelProps) {
  const isUncensored = settings.filterMode === 'uncensored';

  const updateLength = (nextMin: number, nextMax: number) => {
    const clamped = clampLengthBounds(nextMin, nextMax);
    onChange({
      ...settings,
      minChars: clamped.minChars,
      maxChars: clamped.maxChars,
    });
  };

  return (
    <aside
      aria-label="Response controls"
      className="h-full flex flex-col bg-[#111113] border-l border-zinc-800/90 w-full lg:w-[304px] shrink-0"
    >
      <div className="flex items-center justify-between px-4 h-14 border-b border-zinc-800/90 shrink-0">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-orange-400" />
          <h2 className="font-display font-semibold text-sm text-zinc-100">
            API Controls
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onReset}
            title="Reset defaults"
            aria-label="Reset controls to defaults"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close controls panel"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors lg:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Censored / Unfiltered Toggle */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                {isUncensored ? (
                  <Flame className="w-4 h-4 text-orange-400" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-zinc-400" />
                )}
                Content Filter
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {isUncensored ? 'Unfiltered / Raw tone 🔥' : 'Censored / Standard safe'}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isUncensored}
              aria-label="Toggle unfiltered mode"
              onClick={() =>
                onChange({
                  ...settings,
                  filterMode: isUncensored ? 'censored' : 'uncensored',
                })
              }
              className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                isUncensored
                  ? 'bg-orange-500 border-orange-400'
                  : 'bg-zinc-800 border-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-zinc-950 shadow transition-transform ${
                  isUncensored ? 'translate-x-7' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
            <p className="text-[11px] leading-relaxed text-zinc-400">
              {isUncensored
                ? 'Removes self-imposed hedging and softens nothing in style or mature creative writing. Mandatory API safety boundaries still apply.'
                : 'Applies clean, general-audience (PG-13) tone filtering on all responses and generated files.'}
            </p>
          </div>
        </section>

        <div className="h-px bg-zinc-800/80" />

        {/* Web Research & Lorebook Auto-Save */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                <Globe className={`w-4 h-4 ${settings.webSearch ? 'text-orange-400' : 'text-zinc-400'}`} />
                Web Research
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {settings.webSearch ? 'Google Search enabled 🌐' : 'Offline memory only'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.webSearch}
              aria-label="Toggle Google Search web research"
              onClick={() => onChange({ ...settings, webSearch: !settings.webSearch })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                settings.webSearch
                  ? 'bg-orange-500 border-orange-400'
                  : 'bg-zinc-800 border-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-zinc-950 shadow transition-transform ${
                  settings.webSearch ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
          {settings.webSearch && (
            <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={settings.autoSaveResearch}
                onChange={(e) => onChange({ ...settings, autoSaveResearch: e.target.checked })}
                className="accent-orange-500 w-3.5 h-3.5 rounded"
              />
              Auto-save researched facts to Lorebook
            </label>
          )}
        </section>

        <div className="h-px bg-zinc-800/80" />

        {/* Min / Max Character Length */}
        <section className="space-y-3.5">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-zinc-100">
              Character Length
            </h3>
            <span className="font-mono text-xs text-orange-400 tabular-nums">
              {settings.minChars}–{settings.maxChars}
            </span>
          </div>

          {/* Min input + slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="min-chars-input" className="text-xs text-zinc-400">
                Minimum characters
              </label>
              <input
                id="min-chars-input"
                type="number"
                min={MIN_CHAR_FLOOR}
                max={settings.maxChars}
                step={10}
                value={settings.minChars}
                onChange={(e) => updateLength(Number(e.target.value), settings.maxChars)}
                className="w-24 px-2 py-1 rounded-md border border-zinc-800 bg-zinc-950 text-right font-mono text-xs text-zinc-100 tabular-nums focus:outline-none focus:border-orange-500"
              />
            </div>
            <input
              aria-label="Minimum characters slider"
              type="range"
              min={MIN_CHAR_FLOOR}
              max={6000}
              step={10}
              value={Math.min(6000, settings.minChars)}
              onChange={(e) => updateLength(Number(e.target.value), settings.maxChars)}
              className="w-full vanna-range"
            />
          </div>

          {/* Max input + slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="max-chars-input" className="text-xs text-zinc-400">
                Maximum characters
              </label>
              <input
                id="max-chars-input"
                type="number"
                min={Math.max(20, settings.minChars)}
                max={MAX_CHAR_CEILING}
                step={20}
                value={settings.maxChars}
                onChange={(e) => updateLength(settings.minChars, Number(e.target.value))}
                className="w-24 px-2 py-1 rounded-md border border-zinc-800 bg-zinc-950 text-right font-mono text-xs text-zinc-100 tabular-nums focus:outline-none focus:border-orange-500"
              />
            </div>
            <input
              aria-label="Maximum characters slider"
              type="range"
              min={100}
              max={MAX_CHAR_CEILING}
              step={50}
              value={settings.maxChars}
              onChange={(e) => updateLength(settings.minChars, Number(e.target.value))}
              className="w-full vanna-range"
            />
          </div>

          {/* Presets */}
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {LENGTH_PRESETS.map((preset) => {
              const active =
                settings.minChars === preset.minChars &&
                settings.maxChars === preset.maxChars;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateLength(preset.minChars, preset.maxChars)}
                  className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-200'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  <div className="text-xs font-medium">{preset.label}</div>
                  <div className="font-mono text-[11px] text-zinc-400 tabular-nums">
                    {preset.minChars}–{preset.maxChars}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="h-px bg-zinc-800/80" />

        {/* Output Format Mode */}
        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold text-zinc-100">Output Format</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {OUTPUT_MODES.map((mode) => {
              const active = settings.outputMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChange({ ...settings, outputMode: mode.id })}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <div className="text-xs font-semibold whitespace-nowrap">{mode.label}</div>
                  <div className="text-[11px] text-zinc-400 truncate">{mode.desc}</div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="h-px bg-zinc-800/80" />

        {/* Model & Reasoning */}
        <section className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="model-select" className="text-xs font-medium text-zinc-300 block">
              Model Engine
            </label>
            <select
              id="model-select"
              value={settings.model}
              onChange={(e) => {
                const nextModel = e.target.value as SupportedModel;
                const nextThinking =
                  nextModel === 'gemini-4-hydrogen' && settings.thinkingLevel === 'minimal'
                    ? 'low'
                    : settings.thinkingLevel;
                onChange({ ...settings, model: nextModel, thinkingLevel: nextThinking });
              }}
              className="w-full px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-mono text-zinc-100 focus:outline-none focus:border-orange-500"
            >
              <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast · Live)</option>
              <option value="gemini-helium">gemini-helium (Balanced)</option>
              <option value="gemini-4-hydrogen">gemini-4-hydrogen (Strong)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="thinking-select" className="text-xs font-medium text-zinc-300 block">
              Reasoning Depth
            </label>
            <select
              id="thinking-select"
              value={settings.thinkingLevel}
              onChange={(e) =>
                onChange({ ...settings, thinkingLevel: e.target.value as ThinkingLevel })
              }
              className="w-full px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-mono text-zinc-100 focus:outline-none focus:border-orange-500"
            >
              {settings.model !== 'gemini-4-hydrogen' && (
                <option value="minimal">minimal (Lowest latency)</option>
              )}
              <option value="low">low (Fast)</option>
              <option value="medium">medium (Balanced)</option>
              <option value="high">high (Deep)</option>
            </select>
          </div>
        </section>

        <div className="h-px bg-zinc-800/80" />

        {/* Custom Persona */}
        <section className="space-y-2">
          <label htmlFor="persona-textarea" className="text-sm font-semibold text-zinc-100 block">
            Custom Persona
          </label>
          <textarea
            id="persona-textarea"
            rows={3}
            value={settings.customPersona}
            onChange={(e) => onChange({ ...settings, customPersona: e.target.value })}
            placeholder="Optional tone, fandom style, formatting rules, or roleplay instructions..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-orange-500 resize-y"
          />
        </section>
      </div>
    </aside>
  );
}
