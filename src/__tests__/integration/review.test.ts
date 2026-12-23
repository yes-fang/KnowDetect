/**
 * 今日待复习 API 集成测试
 *
 * 2026-11-17 物化后：路由改为查 ReviewSchedule 排期表（scheduledFor 升序），
 * 这里 mock 排期表；断言仍覆盖「只返回到期项、最早到期在前、分页与筛选、401/400」。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    reviewSchedule: { findMany: vi.fn(), count: vi.fn() },
    session: { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' } as { user: { id: string; email: string }; expires: string } | null,
}));

vi.mock('@/lib/prisma', () => ({ prisma: { reviewSchedule: mocks.reviewSchedule, user: { findUnique: vi.fn(async () => ({ id: 'user-1', masteryThreshold: 50 })) } } }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

import { GET } from '@/app/api/review/due/route';

const get = (query = '') => GET(new Request(`http://localhost/api/review/due${query}`));

/** 排期行：old 早已到期（做错过一次），new 昨天到期（从未作答）；fresh 未到期，不在表内 */
const rows = [
    {
        scheduledFor: new Date('2026-09-10T16:00:00Z'),
        errorItem: {
            id: 'old',
            createdAt: new Date('2026-09-01T02:00:00Z'),
            masteryProbability: null,
            subject: null,
            tags: [],
            _count: { practiceRecords: 1 },
            practiceRecords: [{ result: 'wrong', createdAt: new Date('2026-09-10T02:00:00Z') }],
        },
    },
    {
        scheduledFor: new Date('2026-10-19T16:00:00Z'),
        errorItem: {
            id: 'new',
            createdAt: new Date('2026-10-18T02:00:00Z'),
            masteryProbability: null,
            subject: null,
            tags: [],
            _count: { practiceRecords: 0 },
            practiceRecords: [],
        },
    },
];

describe('GET /api/review/due', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        // 北京时间 2026-10-20 12:00
        vi.setSystemTime(new Date('2026-10-20T04:00:00Z'));
        mocks.session = { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' };
        // 同一方法两用：带 scheduledFor 的是分页 total，不带的是「是否已有排期」
        mocks.reviewSchedule.count.mockResolvedValue(2);
        mocks.reviewSchedule.findMany.mockImplementation(async (args: { skip?: number; take?: number }) => {
            const start = args?.skip ?? 0;
            const take = args?.take ?? rows.length;
            return rows.slice(start, start + take);
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('只返回到期的错题，最早到期的在前，并附带复习计划', async () => {
        const response = await get();
        expect(response.status).toBe(200);
        const data = await response.json();

        expect(data.total).toBe(2);
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['old', 'new']);
        expect(data.items[0]).toMatchObject({ reviewStage: 0, masteryStatus: 'reviewing', nextReviewAt: '2026-09-10T16:00:00.000Z' });
        expect(data.items[1]).toMatchObject({ reviewStage: 0, masteryStatus: 'new' });
        expect(mocks.reviewSchedule.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { scheduledFor: 'asc' } }));
    });

    it('按错题本筛选并分页', async () => {
        const response = await get('?subjectId=math&page=2&pageSize=1');
        const data = await response.json();

        expect(mocks.reviewSchedule.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({
                errorItem: expect.objectContaining({ userId: 'user-1', subjectId: 'math' }),
            }),
            skip: 1,
            take: 1,
        }));
        expect(data).toMatchObject({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['new']);
    });

    it('未登录时返回 401', async () => {
        mocks.session = null;
        const response = await get();
        expect(response.status).toBe(401);
    });

    it('page 或 pageSize 为非数字时返回 400', async () => {
        for (const query of ['?page=abc', '?pageSize=xyz', '?page=-1', '?pageSize=0']) {
            const response = await get(query);
            expect(response.status).toBe(400);
        }
    });
});