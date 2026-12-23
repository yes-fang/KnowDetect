import { NextResponse } from "next/server"
import { withAdmin } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { internalError } from "@/lib/api-errors"
import { countByMasteryStatus } from "@/lib/mastery"
import { createLogger } from "@/lib/logger"
import { getAppTimeZone } from "@/lib/config"
import { formatDateTime, getDayRange } from "@/lib/date-time"

const logger = createLogger('api:admin:dashboard')

/** 不同用户的同名错题本（如都叫「英语」）合并计数，按错题数从多到少排列 */
function mergeSubjectsByName(subjects: { name: string; _count: { errorItems: number } }[]) {
    const counts = new Map<string, number>()
    for (const subject of subjects) {
        counts.set(subject.name, (counts.get(subject.name) || 0) + subject._count.errorItems)
    }
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

export const GET = withAdmin(async () => {
    try {
        // 总用户数
        const totalUsers = await prisma.user.count()

        // 总错题数
        const totalErrorItems = await prisma.errorItem.count()

        // 总练习记录数
        const totalPracticeRecords = await prisma.practiceRecord.count()

        // 在用错题本：只统计真正挂着错题的（Subject 里有大量空壳学科记录，直接 count 会虚高）
        const totalSubjects = await prisma.subject.count({ where: { errorItems: { some: {} } } })

        // 题库概览
        const [bankQuestions, bankImportJobs, questionTaxons, bankTagLinks, gradeGroups] = await Promise.all([
            prisma.bankQuestion.count(),
            prisma.bankImportJob.count(),
            prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "QuestionTaxon"`).then(r => Number(r[0]?.n ?? 0)),
            prisma.bankTagLink.count(),
            prisma.bankQuestion.groupBy({
                by: ['gradeSemester'],
                where: { gradeSemester: { not: null } },
                _count: { id: true },
            }),
        ])
        const gradeDistribution = gradeGroups
            .map(g => ({ name: g.gradeSemester as string, count: g._count.id }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 8)

        // 每个用户的详细统计
        const userStats = await prisma.user.findMany({
            orderBy: {
                createdAt: 'desc'
            },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true,
                createdAt: true,
                educationStage: true,
                enrollmentYear: true,
                _count: {
                    select: {
                        errorItems: true,
                        practiceRecords: true,
                        subjects: true,
                    }
                }
            }
        })

        // 按学科统计错题分布
        const subjectDistribution = await prisma.subject.findMany({
            select: {
                name: true,
                _count: {
                    select: {
                        errorItems: true
                    }
                }
            },
            orderBy: {
                errorItems: {
                    _count: 'desc'
                }
            }
        })

        // 最近 7 天的错题录入趋势
        const now = new Date()
        const timeZone = getAppTimeZone()
        const sevenDaysAgo = getDayRange(now, timeZone, -6).start
        const recentErrorItems = await prisma.errorItem.groupBy({
            by: ['createdAt'],
            where: {
                createdAt: {
                    gte: sevenDaysAgo
                }
            },
            _count: {
                id: true
            }
        })

        // 按日期聚合最近 7 天数据
        const dailyTrend: { date: string; count: number }[] = []
        for (let i = 6; i >= 0; i--) {
            const dateStr = formatDateTime(getDayRange(now, timeZone, -i).start, 'yyyy-MM-dd', timeZone)
            dailyTrend.push({ date: dateStr, count: 0 })
        }
        for (const item of recentErrorItems) {
            const dateStr = formatDateTime(item.createdAt, 'yyyy-MM-dd', timeZone)
            const found = dailyTrend.find(d => d.date === dateStr)
            if (found) {
                found.count += item._count.id
            }
        }

        // 掌握度统计 (全局)
        const masteryDistribution = await countByMasteryStatus()

        return NextResponse.json({
            overview: {
                totalUsers,
                totalErrorItems,
                totalPracticeRecords,
                totalSubjects,
            },
            userStats: userStats.map(u => ({
                id: u.id,
                name: u.name,
                email: u.email,
                role: u.role,
                isActive: u.isActive,
                createdAt: u.createdAt,
                educationStage: u.educationStage,
                enrollmentYear: u.enrollmentYear,
                errorCount: u._count.errorItems,
                practiceCount: u._count.practiceRecords,
                notebookCount: u._count.subjects,
            })),
            subjectDistribution: mergeSubjectsByName(subjectDistribution),
            dailyTrend,
            masteryDistribution,
            bank: {
                questions: bankQuestions,
                importJobs: bankImportJobs,
                taxons: questionTaxons,
                tagLinks: bankTagLinks,
                gradeDistribution,
            },
        })
    } catch (error) {
        logger.error({ error }, 'Error fetching dashboard data');
        return internalError("Failed to fetch dashboard data")
    }
})
