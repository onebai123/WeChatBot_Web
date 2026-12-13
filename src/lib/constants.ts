// API 服务商预设
export const API_PROVIDERS = [
  { value: 'weapi', label: 'WeAPIs (推荐)', url: 'https://vg.v1api.cc/v1' },
  { value: 'deepseek', label: 'DeepSeek 官方', url: 'https://api.deepseek.com' },
  { value: 'siliconflow', label: '硅基流动', url: 'https://api.siliconflow.cn/v1/' },
  { value: 'openai', label: 'OpenAI 官方', url: 'https://api.openai.com/v1' },
  { value: 'custom', label: '自定义', url: '' },
] as const

// WeAPIs 专用模型列表
// 已与 WeChatBot（bot-3.34）的 fixedWeapiModels 同步：顺序、模型名、* 收费标识保持一致。
// 带 * 的模型收费较高；首次使用推荐 gemini-3.8-flash。
export const WEAPI_MODELS = [
  { value: 'deepseek-v4.1-flash', text: 'deepseek-v4.1-flash' },
  { value: 'deepseek-v4-pro', text: 'deepseek-v4-pro' },
  { value: 'gemini-3.1-pro', text: 'gemini-3.1-pro *' },
  { value: 'gemini-3.8-flash', text: 'gemini-3.8-flash (推荐)' },
  { value: 'gemini-4-argon', text: 'gemini-4-argon *' },
  { value: 'gemini-4-carbon', text: 'gemini-4-carbon *' },
  { value: 'gemini-4-hydrogen', text: 'gemini-4-hydrogen *' },
  { value: 'claude-sonnet-5-5', text: 'claude-sonnet-5-5' },
  { value: 'claude-opus-5-5', text: 'claude-opus-5-5 *' },
  { value: 'claude-haiku-4-5', text: 'claude-haiku-4-5' },
  { value: 'gpt-5.6-terra', text: 'gpt-5.6-terra' },
  { value: 'gpt-6.2-sol', text: 'gpt-6.2-sol *' },
  { value: 'gpt-5.4', text: 'gpt-5.4' },
  { value: 'gpt-4.1', text: 'gpt-4.1' },
  // gpt-4o 不在 bot-3.34 的列表里，但网页版一直在用，保留可选
  { value: 'gpt-4o', text: 'gpt-4o *' },
  { value: 'gpt-4o-mini', text: 'gpt-4o-mini' },
  { value: 'doubao-seed-2-0-pro-260215', text: 'doubao-seed-2-0-pro-260215' },
  { value: 'kimi-k3', text: 'kimi-k3 *' },
  { value: 'glm-5.3', text: 'glm-5.3' },
  { value: 'qwen3.8-max', text: 'qwen3.8-max' },
  { value: 'deepseek-r1', text: 'deepseek-r1' },
  { value: 'deepseek-v3-0324', text: 'deepseek-v3-0324' },
] as const

// DeepSeek 官方模型列表
export const DEEPSEEK_MODELS = [
  { value: 'deepseek-chat', text: 'DeepSeek Chat (V3)' },
  { value: 'deepseek-reasoner', text: 'DeepSeek Reasoner (R1)' },
] as const

// 硅基流动模型列表
export const SILICONFLOW_MODELS = [
  { value: 'deepseek-ai/DeepSeek-V3', text: 'DeepSeek V3 (免费额度)' },
  { value: 'deepseek-ai/DeepSeek-R1', text: 'DeepSeek R1 (免费额度)' },
  { value: 'Pro/deepseek-ai/DeepSeek-V3', text: 'DeepSeek V3 Pro (需充值)' },
  { value: 'Pro/deepseek-ai/DeepSeek-R1', text: 'DeepSeek R1 Pro (需充值)' },
  { value: 'Qwen/Qwen2.5-7B-Instruct', text: '通义千问 2.5-7B (免费)' },
] as const

// 根据 API URL 获取对应的模型列表（仅 WeAPIs 有预设模型，其他都让用户自己填写）
export function getModelsForProvider(apiUrl: string): { value: string; text: string }[] {
  if (!apiUrl) return []
  
  // 仅 WeAPIs 返回预设模型列表（支持多个域名）
  if (apiUrl.includes('v1api.cc') || apiUrl.includes('v1chat.cc') || apiUrl.includes('a3e.top') || apiUrl.includes('weapi') || apiUrl.includes('vg.v1chat.cc')) {
    return [...WEAPI_MODELS]
  }
  // 其他服务商都让用户自己填写模型名
  return []
}

// 检测 API URL 对应的服务商
export function detectProvider(apiUrl: string): string {
  if (!apiUrl) return 'custom'
  if (apiUrl.includes('v1api.cc') || apiUrl.includes('v1chat.cc') || apiUrl.includes('a3e.top')) return 'weapi'
  if (apiUrl.includes('api.deepseek.com')) return 'deepseek'
  if (apiUrl.includes('siliconflow.cn')) return 'siliconflow'
  if (apiUrl.includes('api.openai.com')) return 'openai'
  return 'custom'
}

// 模型选项列表 - 统一配置（兼容旧代码）
// 与 WEAPI_MODELS 共用同一份数据，避免两处列表再次各改一套（历史遗留重复）。
export const MODEL_OPTIONS = WEAPI_MODELS

// 默认模型
export const DEFAULT_MODEL = 'gemini-3.8-flash'

// 获取模型显示文本
export const getModelDisplayText = (model: string): string => {
  const found = MODEL_OPTIONS.find(m => m.value === model)
  return found ? found.text : model
}

// 检查是否为预设模型
export const isPresetModel = (model: string): boolean => {
  return MODEL_OPTIONS.some(m => m.value === model)
}
