import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock 工厂会被提升到文件顶部，不能引用普通顶层变量 → 用 vi.hoisted
const mocks = vi.hoisted(() => ({
    findMany: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
    getAIService: vi.fn(),
    saveAttributions: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        outboxEvent: {
            findMany: mocks.findMany,
            updateMany: mocks.updateMany,
        },
        errorItem: {
            findUnique: mocks.findUnique,
        },
    },
}));

vi.mock('@/lib/logger', () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

vi.mock('@/lib/ai', () => ({
    getAIService: mocks.getAIService,
}));

vi.mock('@/lib/attribution/store', () => ({
    saveAttributions: mocks.saveAttributions,
}));

import { processOnce } from '@/lib/attribution/outbox-consumer';

describe('attribution outbox consumer (v2 P1-6)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.saveAttributions.mockResolvedValue(2);
    });

    it('空白队列直接返回，不调用 AI', async () => {
        mocks.findMany.mockResolvedValue([]);
        await processOnce();
        expect(mocks.getAIService).not.toHaveBeenCalled();
    });

    it('正常消费：事件 → 回查 ErrorItem → 归因 → 标完成', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evt1', userId: 'u1', payload: '{"errorItemId":"ei1"}' },
        ]);
        mocks.findUnique.mockResolvedValue({
            id: 'ei1',
            userId: 'u1',
            questionText: '3. 2+3=？',
            answerText: '5',
            analysis: '直接计算',
            wrongAnswerText: '6',
        });
        mocks.getAIService.mockResolvedValue({
            attributeErrorCauses: vi.fn().mockResolvedValue([
                { behavior: '计算不稳', ecode: 'E5', evidence: '2+3 算成 6', confidence: 0.9 },
            ]),
        });

        await processOnce();

        expect(mocks.getAIService).toHaveBeenCalledWith({ userId: 'u1', kind: 'grade' });
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['evt1'] } },
            data: expect.objectContaining({ processedAt: expect.any(Date) }),
        });
    });

    it('没有学生作答 → 不调用 AI，写待补作答空行并标记完成', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evt-noanswer', userId: 'u1', payload: '{"errorItemId":"ei-noanswer"}' },
        ]);
        mocks.findUnique.mockResolvedValue({
            id: 'ei-noanswer',
            userId: 'u1',
            questionText: '3. 2+3=？',
            answerText: '5',
            analysis: '直接计算',
            wrongAnswerText: '',
        });
        mocks.saveAttributions.mockResolvedValue(1);
        await processOnce();
        expect(mocks.getAIService).not.toHaveBeenCalled();
        expect(mocks.saveAttributions).toHaveBeenCalledWith([
            expect.objectContaining({
                itemId: 'ei-noanswer',
                behavior: null,
                ecode: null,
                evidence: '缺少学生作答，无法归因',
                confidence: 0,
            }),
        ]);
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['evt-noanswer'] } },
            data: expect.objectContaining({ processedAt: expect.any(Date) }),
        });
    });

    it('错题没有题干 → 直接标记完成，不调 AI', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evt2', userId: 'u1', payload: '{"errorItemId":"ei2"}' },
        ]);
        mocks.findUnique.mockResolvedValue({
            id: 'ei2',
            userId: 'u1',
            questionText: '',
            answerText: null,
            analysis: null,
            wrongAnswerText: null,
        });
        await processOnce();
        expect(mocks.getAIService).not.toHaveBeenCalled();
        expect(mocks.updateMany).toHaveBeenCalledWith({
            where: { id: { in: ['evt2'] } },
            data: expect.objectContaining({ processedAt: expect.any(Date) }),
        });
    });

    it('AI 失败 → 不标完成，事件留在池里等下轮重试', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evt3', userId: 'u1', payload: '{"errorItemId":"ei3"}' },
        ]);
        mocks.findUnique.mockResolvedValue({
            id: 'ei3',
            userId: 'u1',
            questionText: '3. 2+3=？',
            answerText: '5',
            analysis: '直接计算',
            wrongAnswerText: '6',
        });
        mocks.getAIService.mockRejectedValue(new Error('model down'));
        await processOnce();
        // 归因失败的事件不该标记完成 → 不应有带 processedAt 的 updateMany（单参数调用）
        const callsWithProcessed = mocks.updateMany.mock.calls.filter(
            (call) => call[0]?.data?.processedAt !== undefined,
        );
        expect(callsWithProcessed.length).toBe(0);
    });

    it('attributeErrorCauses 兜底「归因失败」→ 不算成功，事件留池，不标 done', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evt4', userId: 'u1', payload: '{"errorItemId":"ei4"}' },
        ]);
        mocks.findUnique.mockResolvedValue({
            id: 'ei4',
            userId: 'u1',
            questionText: '3. 2+3=？',
            answerText: '5',
            analysis: '直接计算',
            wrongAnswerText: '6',
        });
        // base-provider 在 401/网关失败时不抛异常，返回「归因失败」兜底
        mocks.getAIService.mockResolvedValue({
            attributeErrorCauses: vi.fn().mockResolvedValue([
                { behavior: null, ecode: null, evidence: '归因失败', confidence: 0 },
            ]),
        });
        await processOnce();
        // 不应当把 evt4 标 done（processedAt 缺失）
        const callsWithProcessed = mocks.updateMany.mock.calls.filter(
            (call) => call[0]?.data?.processedAt !== undefined,
        );
        expect(callsWithProcessed.length).toBe(0);
    });

    it('部分成功：只写成功项、只标成功事件 done，失败项留池', async () => {
        mocks.findMany.mockResolvedValue([
            { id: 'evtA', userId: 'u1', payload: '{"errorItemId":"eiA"}' },
            { id: 'evtB', userId: 'u1', payload: '{"errorItemId":"eiB"}' },
        ]);
        mocks.findUnique.mockImplementation(async ({ where }: any) => {
            if (where.id === 'eiA') return { id: 'eiA', userId: 'u1', questionText: '1. 甲题', answerText: 'AA', analysis: null, wrongAnswerText: 'BB' };
            return { id: 'eiB', userId: 'u1', questionText: '2. 乙题', answerText: 'CC', analysis: null, wrongAnswerText: 'DD' };
        });
        // eiA 成功、eiB 归因失败
        mocks.getAIService.mockResolvedValue({
            attributeErrorCauses: vi.fn().mockResolvedValue([
                { behavior: '计算不稳', ecode: 'E5', evidence: '甲题算错', confidence: 0.8 },
                { behavior: null, ecode: null, evidence: '归因失败', confidence: 0 },
            ]),
        });
        await processOnce();
        // 只存了 1 个成功项
        expect(mocks.saveAttributions).toHaveBeenCalledTimes(1);
        const writtenRows = mocks.saveAttributions.mock.calls[0][0];
        expect(writtenRows.length).toBe(1);
        expect(writtenRows[0].itemId).toBe('eiA');
        // 只把 evtA 标 done；evtB 留池（updateMany 只传一个对象参数，processedAt 在 data 里）
        const processedCalls = mocks.updateMany.mock.calls.filter(
            (call) => call[0]?.data?.processedAt !== undefined,
        );
        expect(processedCalls.length).toBe(1);
        expect(processedCalls[0][0].where).toEqual({ id: { in: ['evtA'] } });
    });
});