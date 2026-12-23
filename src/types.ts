export type FilterMode = 'censored' | 'uncensored';

export type OutputFormatMode = 'auto' | 'txt' | 'json' | 'chub_v2';

export type AppView = 'chat' | 'scout' | 'lorebook' | 'chub' | 'api';

export type SupportedModel = 'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface WebSource {
  url: string;
  title?: string;
}

export interface LorebookMemoryEntry {
  id: string;
  name: string;
  keys: string[];
  content: string;
  enabled: boolean;
  constant?: boolean;
  sourceType: 'seeded' | 'researched' | 'manual';
  sources?: WebSource[];
  createdAt: number;
  updatedAt: number;
  hitCount: number;
}

export interface ScoutLink {
  url: string;
  label: string;
}

export interface ScoutedPage {
  url: string;
  title: string;
  description: string;
  textSnippet: string;
  screenshotBase64: string;
  screenshotDataUrl: string;
  mimeType: 'image/png';
  links: ScoutLink[];
  latencyMs: number;
}

export interface ScoutResult {
  startUrl: string;
  domain: string;
  pages: ScoutedPage[];
  discoveredLinks: ScoutLink[];
  aiAnalysis?: string;
  suggestedLoreEntry?: {
    name: string;
    keys: string[];
    content: string;
    sources: WebSource[];
    sourceType: 'researched';
  } | null;
  warnings: string[];
  totalLatencyMs: number;
  model?: string;
}

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  data: string; // raw base64 without data: prefix
  previewUrl: string; // data URL for display
  sizeBytes: number;
  width?: number;
  height?: number;
}

export interface TextFileAttachment {
  id: string;
  name: string;
  mimeType: string;
  content: string;
  sizeBytes: number;
}

export interface GeneratedFile {
  id: string;
  filename: string;
  kind: 'txt' | 'json' | 'chub_v2';
  mimeType: 'text/plain' | 'application/json';
  content: string;
  sizeBytes: number;
  isValidJson?: boolean;
  isChubCard?: boolean;
}

export type LengthStatus = 'in_range' | 'below_min' | 'above_max';

export interface LengthEvaluation {
  charCount: number;
  minChars: number;
  maxChars: number;
  status: LengthStatus;
  delta: number; // 0 when in_range, negative when below min, positive when above max
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  images?: ImageAttachment[];
  attachedFiles?: TextFileAttachment[];
  generatedFiles?: GeneratedFile[];
  lengthEval?: LengthEvaluation;
  model?: string;
  filterMode?: FilterMode;
  latencyMs?: number;
  error?: string;
  notice?: string;
  sources?: WebSource[];
  recalledLoreNames?: string[];
  savedLoreName?: string;
  usedWebSearch?: boolean;
  isStreaming?: boolean;
  fallbackFromModel?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface StudioSettings {
  filterMode: FilterMode;
  minChars: number;
  maxChars: number;
  outputMode: OutputFormatMode;
  model: SupportedModel;
  thinkingLevel: ThinkingLevel;
  customPersona: string;
  webSearch: boolean;
  autoSaveResearch: boolean;
}

export interface ChubLorebookEntry {
  keys: string[];
  content: string;
  enabled?: boolean;
  insertion_order?: number;
  case_sensitive?: boolean;
  name?: string;
  priority?: number;
  id?: number;
  comment?: string;
  selective?: boolean;
  secondary_keys?: string[];
  constant?: boolean;
  position?: 'before_char' | 'after_char';
  extensions?: Record<string, unknown>;
}

export interface ChubCharacterBook {
  name?: string;
  description?: string;
  scan_depth?: number;
  token_budget?: number;
  recursive_scanning?: boolean;
  extensions?: Record<string, unknown>;
  entries: ChubLorebookEntry[];
}

export interface ChubCardV2Data {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_mes: string;
  mes_example: string;
  creator_notes: string;
  system_prompt: string;
  post_history_instructions: string;
  alternate_greetings: string[];
  character_book?: ChubCharacterBook;
  tags: string[];
  creator: string;
  character_version: string;
  extensions: Record<string, unknown>;
}

export interface ChubCardV2 {
  spec: 'chara_card_v2';
  spec_version: '2.0';
  data: ChubCardV2Data;
}

export interface ChubValidationIssue {
  severity: 'error' | 'warning' | 'info';
  field: string;
  message: string;
}

export interface ChubLocalReport {
  valid: boolean;
  detectedSpec: 'chara_card_v2' | 'chara_card_v1' | 'unknown';
  card: ChubCardV2 | null;
  issues: ChubValidationIssue[];
  stats: {
    totalChars: number;
    estimatedTokens: number;
    permanentTokens: number;
    alternateGreetingCount: number;
    lorebookEntryCount: number;
    tagCount: number;
    fieldLengths: Record<string, number>;
    completenessPct: number;
  };
}

export interface ChubAIAnalysis {
  summary: string;
  overallVerdict: string;
  rating: 'Needs Work' | 'Solid Draft' | 'Strong Card' | 'Studio Ready';
  strengths: string[];
  weaknesses: string[];
  roleplayDynamics: string;
  formattingIssues: string[];
  tokenTips: string[];
  suggestedTags: string[];
  improvedFirstMes: string;
  improvedDescriptionSnippet: string;
  suggestedAlternateGreeting: string;
}
