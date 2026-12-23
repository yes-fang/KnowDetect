import "server-only";

import { AIService } from "./types";
import { GeminiProvider } from "./gemini-provider";
import { OpenAIProvider } from "./openai-provider";
import { AzureOpenAIProvider } from "./azure-provider";
import { AnthropicProvider } from "./anthropic-provider";
import { MiniMaxCodeProvider } from "./minimax-code-provider";
import { WorkBuddyCliProvider } from "./workbuddy-cli-provider";
import { isVendorProvider, resolveVendorConfig, VENDOR_PRESETS } from "./vendor-presets";
import { limitModelConcurrency } from "./concurrency";
import type { CompletionObserver } from "./completion";
import type { AiCallScope } from "./usage";
import type { AiProviderOverride } from "./account";
import { getAiAccountProvider } from "./account-provider";

export * from "./types";
export type { AiCallScope } from "./usage";

import { getAppConfig, getActiveOpenAIConfig } from "../config";
import { createLogger } from "../logger";

const logger = createLogger('ai');

/** 并发限制的分组键：同一渠道、地址和模型共用一组名额 */
function concurrencyKey(provider: string, baseUrl: string | undefined, model: string | undefined): string {
    return [provider, baseUrl || '', model || ''].join('|');
}

/** 能报告每次补全用量的 AI 服务 */
type ObservableAIService = AIService & { observeCompletions(observer: CompletionObserver | undefined): void };

export interface AIServiceOptions {
    /** 临时换型号（沿用当前激活实例的 baseUrl / apiKey / reasoningEffort），用于主模型超时后的备用型号兜底 */
    model?: string;
}

/**
 * 为某个用户的某项操作取得 AI 服务：AI 账户实现可为该用户指定单独的 AI 配置（默认使用全站配置），
 * 每次补全的 token 用量交给 AI 账户实现记录；所有调用受同一模型的并发上限约束。
 */
export async function getAIService(scope: AiCallScope, options?: AIServiceOptions): Promise<AIService> {
    const account = getAiAccountProvider();
    const override = await account.resolveConfig(scope);
    if (override && options?.model) {
        // 用户单独指定了 AI 配置时不套用全站备用型号（那套 baseUrl 上未必有这个型号）
        logger.warn({ userId: scope.userId, kind: scope.kind }, 'Ignoring fallback model for per-user AI config');
    }
    const { service, key, provider } = override ? createOverrideService(override) : createAIService(options?.model);
    service.observeCompletions((event) => account.record(scope, provider, event).catch((error: unknown) => {
        logger.error({ error, userId: scope.userId, kind: scope.kind }, 'AI account failed to record completion');
    }));
    return limitModelConcurrency(service, key);
}

/** 用户单独指定的 OpenAI 兼容配置；并发分组不含 API Key，不同用户共用同一模型的名额 */
function createOverrideService(override: AiProviderOverride): { service: ObservableAIService; key: string; provider: string } {
    const { provider, baseUrl, apiKey, model } = override;
    return {
        service: new OpenAIProvider({ apiKey, baseUrl, model }),
        key: concurrencyKey(provider, baseUrl, model),
        provider,
    };
}

function createAIService(modelOverride?: string): { service: ObservableAIService; key: string; provider: string } {
    const provider = getAppConfig().aiProvider || 'unknown';
    return { ...createProviderService(modelOverride), provider };
}

function createProviderService(modelOverride?: string): { service: ObservableAIService; key: string } {
    // Always get fresh config
    const config = getAppConfig();
    const provider = config.aiProvider;

    if (provider === "openai") {
        const activeConfig = getActiveOpenAIConfig();
        // 备用型号：同实例只换 model，baseUrl / apiKey / reasoningEffort 照旧
        const instance = modelOverride && activeConfig ? { ...activeConfig, model: modelOverride } : activeConfig;
        logger.info({ activeInstance: instance?.name, model: instance?.model, fallbackModel: Boolean(modelOverride) }, 'Using OpenAI Provider');
        return { service: new OpenAIProvider(instance), key: concurrencyKey(provider, instance?.baseUrl, instance?.model) };
    } else if (provider === "azure") {
        logger.info({ deployment: config.azure?.deploymentName }, 'Using Azure OpenAI Provider');
        return { service: new AzureOpenAIProvider(config.azure), key: concurrencyKey(provider, config.azure?.endpoint, config.azure?.deploymentName) };
    } else if (provider === "anthropic") {
        logger.info({ model: config.anthropic?.model }, 'Using Anthropic Provider');
        return { service: new AnthropicProvider(config.anthropic), key: concurrencyKey(provider, config.anthropic?.baseUrl, config.anthropic?.model) };
    } else if (provider === "minimax-code") {
        logger.info({ model: config.minimaxCode?.model }, 'Using MiniMax Code OAuth Provider');
        return { service: new MiniMaxCodeProvider(config.minimaxCode), key: concurrencyKey(provider, undefined, config.minimaxCode?.model) };
    } else if (provider === "workbuddy-cli") {
        logger.info({ path: config.workbuddyCli?.cliPath || 'auto' }, 'Using WorkBuddy CLI Provider');
        return { service: new WorkBuddyCliProvider(config.workbuddyCli), key: concurrencyKey(provider, undefined, config.workbuddyCli?.model) };
    } else if (provider === "gemini") {
        logger.info('Using Gemini Provider');
        return { service: new GeminiProvider(config.gemini), key: concurrencyKey(provider, config.gemini?.baseUrl, config.gemini?.model) };
    } else {
        // 国产大模型官方渠道；未知取值回退到默认的 MiniMax
        const vendor = isVendorProvider(provider) ? provider : 'minimax';
        const vendorConfig = resolveVendorConfig(vendor, config[vendor]);
        logger.info({ vendor: VENDOR_PRESETS[vendor].name, model: vendorConfig.model }, 'Using vendor provider (OpenAI compatible)');
        return { service: new OpenAIProvider(vendorConfig), key: concurrencyKey(vendor, vendorConfig.baseUrl, vendorConfig.model) };
    }
}
