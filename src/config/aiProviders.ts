export interface AiProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
  keyPlaceholder: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'opencode',
    label: 'OpenCode Go（默认推荐）',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    defaultModel: 'deepseek-v4.1-flash',
    models: ['deepseek-v4.1-flash'],
    keyPlaceholder: '填入 OpenCode Go API Key',
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'dashscope',
    label: '阿里云百炼（通义千问 VL）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-vl-max',
    models: ['qwen-vl-max', 'qwen-vl-plus'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'gemini',
    label: 'Google Gemini（OpenAI 兼容）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIza...',
  },
  {
    id: 'siliconflow',
    label: '硅基流动（SiliconFlow）',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    models: ['Qwen/Qwen2.5-VL-72B-Instruct', 'deepseek-ai/deepseek-vl2'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    models: ['google/gemini-2.5-flash', 'openai/gpt-4o-mini'],
    keyPlaceholder: 'sk-or-...',
  },
  {
    id: 'zhipu',
    label: '智谱清言（GLM-4V）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4v-flash',
    models: ['glm-4v-flash', 'glm-4v-plus'],
    keyPlaceholder: '填入智谱 API Key',
  },
  {
    id: 'custom',
    label: '自定义中转站（仅限 HTTPS）',
    baseUrl: '',
    defaultModel: '',
    models: [],
    keyPlaceholder: '填入对应平台 API Key',
  },
];

export const STORAGE_KEYS = {
  provider: 'pixelhome_api_provider',
  baseUrl: 'pixelhome_api_base',
  model: 'pixelhome_api_model',
  apiKey: 'pixelhome_api_key',
  persistKey: 'pixelhome_api_key_persist',
} as const;

export function resolveProviderById(id: string): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id) || AI_PROVIDER_PRESETS[0];
}

export function detectInitialProviderId(): string {
  const savedProvider = localStorage.getItem(STORAGE_KEYS.provider);
  if (savedProvider && AI_PROVIDER_PRESETS.some((p) => p.id === savedProvider)) {
    return savedProvider;
  }
  const savedBase = (localStorage.getItem(STORAGE_KEYS.baseUrl) || '').trim();
  if (savedBase) {
    const matched = AI_PROVIDER_PRESETS.find(
      (p) => p.baseUrl && p.baseUrl.replace(/\/$/, '') === savedBase.replace(/\/$/, '')
    );
    return matched ? matched.id : 'custom';
  }
  return 'opencode';
}

export function isApiKeyPersistedInLocal(): boolean {
  return localStorage.getItem(STORAGE_KEYS.persistKey) === '1';
}

export function readStoredApiKey(): string {
  const sessionKey = (sessionStorage.getItem(STORAGE_KEYS.apiKey) || '').trim();
  if (sessionKey) return sessionKey;
  if (isApiKeyPersistedInLocal()) {
    return (localStorage.getItem(STORAGE_KEYS.apiKey) || '').trim();
  }
  // Clean up any legacy un-consented localStorage key cleanly by migrating it to sessionStorage once
  const legacyKey = (localStorage.getItem(STORAGE_KEYS.apiKey) || '').trim();
  if (legacyKey) {
    sessionStorage.setItem(STORAGE_KEYS.apiKey, legacyKey);
    localStorage.removeItem(STORAGE_KEYS.apiKey);
    return legacyKey;
  }
  return '';
}

export function clearSavedApiKey(): void {
  sessionStorage.removeItem(STORAGE_KEYS.apiKey);
  localStorage.removeItem(STORAGE_KEYS.apiKey);
  localStorage.removeItem(STORAGE_KEYS.persistKey);
}

export function saveCustomApiConfig(cfg: {
  providerId: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  persistKey?: boolean;
}) {
  localStorage.setItem(STORAGE_KEYS.provider, cfg.providerId);
  localStorage.setItem(STORAGE_KEYS.baseUrl, cfg.baseUrl.trim());
  localStorage.setItem(STORAGE_KEYS.model, cfg.model.trim());

  const cleanKey = cfg.apiKey.trim();
  const shouldPersist = Boolean(cfg.persistKey);
  if (cleanKey) {
    sessionStorage.setItem(STORAGE_KEYS.apiKey, cleanKey);
    if (shouldPersist) {
      localStorage.setItem(STORAGE_KEYS.persistKey, '1');
      localStorage.setItem(STORAGE_KEYS.apiKey, cleanKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.persistKey);
      localStorage.removeItem(STORAGE_KEYS.apiKey);
    }
  } else {
    clearSavedApiKey();
  }
}

export function getSavedCustomApi():
  | { baseUrl: string; apiKey: string; model: string }
  | undefined {
  const apiKey = readStoredApiKey();
  if (!apiKey) return undefined;
  const providerId = detectInitialProviderId();
  const preset = resolveProviderById(providerId);
  const baseUrl =
    (providerId === 'custom'
      ? localStorage.getItem(STORAGE_KEYS.baseUrl)
      : preset.baseUrl) ||
    localStorage.getItem(STORAGE_KEYS.baseUrl) ||
    preset.baseUrl;
  const model =
    (localStorage.getItem(STORAGE_KEYS.model) || '').trim() || preset.defaultModel;
  return { baseUrl: baseUrl.trim(), apiKey, model };
}
