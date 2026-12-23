import type { OpenAIInstance } from '../config/types';
import { getAppConfig } from '../config/store';

// 获取当前激活的 OpenAI 实例配置
export function getActiveOpenAIConfig(): OpenAIInstance | undefined {
    const config = getAppConfig();
    const instances = config.openai?.instances || [];
    const activeId = config.openai?.activeInstanceId;

    if (!activeId || instances.length === 0) {
        return undefined;
    }

    return instances.find(i => i.id === activeId);
}

// 最大实例数限制
export const MAX_OPENAI_INSTANCES = 10;

/**
 * 备用型号：配置里 openai.fallbackModel，仅在它与当前激活实例的 model 不同时才生效
 * （相同型号重试没有意义）。未配置返回 undefined。
 */
export function getFallbackOpenAIModel(): string | undefined {
    const config = getAppConfig();
    if ((config.aiProvider || '') !== 'openai') return undefined;
    const fallback = config.openai?.fallbackModel?.trim();
    if (!fallback) return undefined;
    const active = getActiveOpenAIConfig();
    if (active?.model === fallback) return undefined;
    return fallback;
}
