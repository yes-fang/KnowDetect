/**
 * getAIService(scope, { model })：备用型号兜底——同实例只换 model，其余（baseUrl / apiKey / reasoningEffort）沿用激活实例
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    create: vi.fn(),
    getAppConfig: vi.fn(),
    getActiveOpenAIConfig: vi.fn(),
    record: vi.fn(),
}));

vi.mock('openai', async () => {
    const { sdkMethod } = await import('../../helpers/sdk-response');
    return { default: class MockOpenAI { chat = { completions: { create: sdkMethod(mocks.create) } }; } };
});
vi.mock('@/lib/logger', () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), box: vi.fn(), divider: vi.fn() })),
}));
vi.mock('@/lib/config', () => ({ getAppConfig: mocks.getAppConfig, getActiveOpenAIConfig: mocks.getActiveOpenAIConfig }));
vi.mock('@/lib/ai/account-provider', () => ({
    getAiAccountProvider: () => ({
        resolveConfig: vi.fn(async () => null),
        record: mocks.record,
        authorize: vi.fn(async () => null),
        onUserDeleted: vi.fn(async () => {}),
    }),
}));

import { getAIService } from '@/lib/ai';

const activeInstance = {
    id: 'inst-1',
    name: 'Instance 1',
    apiKey: 'sk-test',
    baseUrl: 'http://gateway.local/v1',
    model: 'workbuddy/deepseek-v4.1-flash',
    reasoningEffort: 'none',
};

describe('getAIService 备用型号兜底', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getAppConfig.mockReturnValue({
            aiProvider: 'openai',
            openai: { instances: [activeInstance], activeInstanceId: 'inst-1', fallbackModel: 'auto/deepseek-v4.1-flash' },
            prompts: {},
        });
        mocks.getActiveOpenAIConfig.mockReturnValue(activeInstance);
        mocks.create.mockResolvedValue({
            choices: [{ finish_reason: 'stop', message: { content: '{"correct":true,"reason":"一致"}' } }],
        });
    });

    it('不传 options 时用激活实例的模型', async () => {
        const ai = await getAIService({ userId: 'u1', kind: 'grade' });
        await ai.gradeAnswer({ questionText: '1+1', answerText: '2', userAnswer: '2' });
        expect(mocks.create).toHaveBeenCalled();
        expect(mocks.create.mock.calls[0][0].model).toBe('workbuddy/deepseek-v4.1-flash');
    });

    it('传 options.model 时只换模型名，仍走同一个实例', async () => {
        const ai = await getAIService({ userId: 'u1', kind: 'grade' }, { model: 'auto/deepseek-v4.1-flash' });
        await ai.gradeAnswer({ questionText: '1+1', answerText: '2', userAnswer: '2' });
        expect(mocks.create.mock.calls[0][0].model).toBe('auto/deepseek-v4.1-flash');
        // reasoningEffort 沿用激活实例（reasoning_effort: none）
        expect(mocks.create.mock.calls[0][0].reasoning_effort).toBe('none');
    });
});
