// 不加 server-only：scripts/ 下的种子与维护脚本（Docker、安装包启动时以普通 node 运行）直接导入本模块
import { PrismaClient } from '@prisma/client'

const globalForPrisma = global as unknown as { prisma: PrismaClient; sqlitePragmas?: Promise<void> }

export const prisma =
    globalForPrisma.prisma ||
    new PrismaClient({
        log: process.env.DEBUG_DB === 'true'
            ? ['query', 'error', 'warn']
            : (process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error']),
    })

/**
 * SQLite 并发护栏（2026-11-11 事故后加）：
 * 默认 journal_mode=DELETE + busy_timeout 很短，两页批改并发写时会报
 * `prisma.homeworkItem.findMany(): Operations timed out`，已解出的题直接丢。
 * - WAL：读不阻塞写、写不阻塞读，WAL 是持久属性，设一次即可；
 * - busy_timeout：写锁冲突时等 15s 再报错，而不是立刻失败。
 * 失败只告警不抛：拿不到 PRAGMA 时降级回原行为，不影响启动。
 */
if (!globalForPrisma.sqlitePragmas) {
    globalForPrisma.sqlitePragmas = (async () => {
        try {
            await prisma.$queryRawUnsafe('PRAGMA journal_mode=WAL')
            await prisma.$queryRawUnsafe('PRAGMA busy_timeout=15000')
            await prisma.$queryRawUnsafe('PRAGMA synchronous=NORMAL')
        } catch {
            // 非 SQLite 部署或权限不足：保持默认行为
        }
    })()
}

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
