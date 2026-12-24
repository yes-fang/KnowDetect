"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { gradesForStage } from "@/lib/grade-options";
import { useMiniMaxCodeAccount } from "@/lib/hooks/use-minimax-code-account";
import { STAGE_SUBJECTS, SUBJECT_DISPLAY_NAMES, type NotebookSubject } from "@/lib/notebook-scope";

interface OnboardingStatus {
    completed: boolean;
    user: { name: string; email: string; educationStage: string; fixedGradeSemester: string; curriculumMode: string };
    notebooks: string[];
}

const STAGES = ["primary", "junior_high", "senior_high", "university"] as const;
const STAGE_LABEL: Record<string, { zh: string; en: string }> = {
    primary: { zh: "小学", en: "Primary" },
    junior_high: { zh: "初中", en: "Junior high" },
    senior_high: { zh: "高中", en: "Senior high" },
    university: { zh: "大学", en: "University" },
};

export default function OnboardingPage() {
    const { language } = useLanguage();
    const zh = language !== "en";
    usePageTitle(zh ? "首次设置" : "Getting started");
    const router = useRouter();
    const [status, setStatus] = useState<OnboardingStatus | null>(null);
    const [name, setName] = useState("");
    const [educationStage, setEducationStage] = useState<string>("primary");
    const [grade, setGrade] = useState("四年级");
    const [semester, setSemester] = useState<"上" | "下">("上");
    const [curriculumMode, setCurriculumMode] = useState<"builtin_4a" | "none">("none");
    const [subjectKeys, setSubjectKeys] = useState<string[]>(["math", "chinese", "english", "science"]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const minimax = useMiniMaxCodeAccount();

    useEffect(() => {
        apiClient.get<OnboardingStatus>("/api/onboarding")
            .then((data) => {
                if (data.completed) {
                    router.replace("/");
                    return;
                }
                setStatus(data);
                setName(data.user.name || "");
                const stage = data.user.educationStage || "primary";
                setEducationStage(stage);
                const grades = gradesForStage(stage);
                const existingGrade = data.user.fixedGradeSemester ? data.user.fixedGradeSemester.slice(0, -1) : "";
                const nextGrade = grades.includes(existingGrade) ? existingGrade : (grades.includes("四年级") ? "四年级" : grades[0] || "");
                setGrade(nextGrade);
                setSemester(data.user.fixedGradeSemester?.endsWith("下") ? "下" : "上");
                setCurriculumMode(data.user.curriculumMode === "builtin_4a" ? "builtin_4a" : "none");
                const allowed = STAGE_SUBJECTS[stage as keyof typeof STAGE_SUBJECTS] ?? [];
                const existing = data.notebooks.filter((key) => allowed.includes(key as NotebookSubject));
                const nextSubjects = existing.length > 0 ? existing : allowed.filter((key) => ["math", "chinese", "english", "science"].includes(key));
                setSubjectKeys(nextSubjects.length > 0 ? nextSubjects : allowed.slice(0, 1));
            })
            .catch((err) => {
                frontendLogger.error("[Onboarding]", "load failed", { error: err });
                setError(zh ? "加载设置失败，请刷新重试" : "Failed to load, please refresh");
            });
    }, [router, zh]);

    const grades = gradesForStage(educationStage);
    const subjects = STAGE_SUBJECTS[educationStage as keyof typeof STAGE_SUBJECTS] ?? [];
    const fixedGradeSemester = `${grade}${semester}`;
    const canUseBuiltin = fixedGradeSemester === "四年级上";

    useEffect(() => {
        if (!canUseBuiltin && curriculumMode === "builtin_4a") setCurriculumMode("none");
    }, [canUseBuiltin, curriculumMode]);

    const handleStageChange = (stage: string) => {
        setEducationStage(stage);
        const nextGrades = gradesForStage(stage);
        setGrade(nextGrades.includes("四年级") ? "四年级" : nextGrades[0] || "");
        setSemester("上");
        const allowed = STAGE_SUBJECTS[stage as keyof typeof STAGE_SUBJECTS] ?? [];
        setSubjectKeys(allowed.filter((key) => ["math", "chinese", "english", "science"].includes(key)).length
            ? allowed.filter((key) => ["math", "chinese", "english", "science"].includes(key))
            : allowed.slice(0, 1));
        setCurriculumMode("none");
    };

    const toggleSubject = (key: string) => {
        setSubjectKeys((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);
    };

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (saving) return;
        if (!name.trim()) { setError(zh ? "请填写姓名" : "Please enter your name"); return; }
        if (subjectKeys.length === 0) { setError(zh ? "至少选择一个错题本学科" : "Select at least one subject notebook"); return; }
        setSaving(true); setError("");
        try {
            await apiClient.post("/api/onboarding", {
                name: name.trim(), educationStage, fixedGradeSemester, curriculumMode,
                subjectKeys,
            });
            router.replace("/");
            router.refresh();
        } catch (err) {
            frontendLogger.error("[Onboarding]", "save failed", { error: err });
            setError(zh ? "保存失败，请检查后重试" : "Save failed, please try again");
            setSaving(false);
        }
    };

    if (!status) {
        return <main className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></main>;
    }

    return (
        <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-10">
            <Card>
                <CardHeader>
                    <CardTitle>{zh ? "欢迎使用 KnowDetect" : "Welcome to KnowDetect"}</CardTitle>
                    <CardDescription>
                        {zh ? `首次使用需要完善孩子/账号信息（${status.user.email}）。完成后才能进入系统。` : `Complete the required setup for ${status.user.email} before continuing.`}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <form onSubmit={submit} className="space-y-6">
                        <section className="space-y-3">
                            <h2 className="text-sm font-semibold">{zh ? "① 基本信息" : "1. Basic info"}</h2>
                            <div className="space-y-2">
                                <Label htmlFor="onboarding-name">{zh ? "姓名/称呼" : "Name"}</Label>
                                <Input id="onboarding-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} required />
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <div className="space-y-2">
                                    <Label htmlFor="onboarding-stage">{zh ? "学段" : "Stage"}</Label>
                                    <select id="onboarding-stage" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={educationStage} onChange={(e) => handleStageChange(e.target.value)}>
                                        {STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_LABEL[stage][zh ? "zh" : "en"]}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onboarding-grade">{zh ? "当前年级" : "Grade"}</Label>
                                    <select id="onboarding-grade" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={grade} onChange={(e) => setGrade(e.target.value)}>
                                        {grades.map((g) => <option key={g} value={g}>{g}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onboarding-semester">{zh ? "学期" : "Semester"}</Label>
                                    <select id="onboarding-semester" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={semester} onChange={(e) => setSemester(e.target.value as "上" | "下")}>
                                        <option value="上">{zh ? "上学期" : "1st"}</option>
                                        <option value="下">{zh ? "下学期" : "2nd"}</option>
                                    </select>
                                </div>
                            </div>
                        </section>

                        <section className="space-y-3">
                            <h2 className="text-sm font-semibold">{zh ? "② 教材范围" : "2. Curriculum scope"}</h2>
                            <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
                                <input type="radio" name="curriculum" checked={curriculumMode === "none"} onChange={() => setCurriculumMode("none")} className="mt-1" />
                                <span>
                                    <span className="font-medium">{zh ? "暂不使用教材大纲（推荐）" : "Do not use a textbook outline (recommended)"}</span>
                                    <span className="block text-xs text-muted-foreground">{zh ? "只按知识点标签复习，不按单元排计划；之后可在设置中补充。" : "Review by knowledge tags only; you can add an outline later."}</span>
                                </span>
                            </label>
                            <label className={`flex items-start gap-2 rounded-md border p-3 text-sm ${canUseBuiltin ? "cursor-pointer" : "opacity-55"}`}>
                                <input type="radio" name="curriculum" disabled={!canUseBuiltin} checked={curriculumMode === "builtin_4a"} onChange={() => setCurriculumMode("builtin_4a")} className="mt-1" />
                                <span>
                                    <span className="font-medium">{zh ? "使用内置教材大纲：四年级上册（4科）" : "Built-in outline: Grade 4 first semester (4 subjects)"}</span>
                                    <span className="block text-xs text-muted-foreground">
                                        {canUseBuiltin
                                            ? (zh ? "内置目录为家长核对中的参考版，可能有修订；仅用于复习计划参考。" : "Reference outline still under parent verification; may be revised.")
                                            : (zh ? "仅内置四年级上册；当前选择的年级/学期不可用，请选择暂不使用。" : "Only available for Grade 4 first semester.")}
                                    </span>
                                </span>
                            </label>
                        </section>

                        <section className="space-y-3">
                            <h2 className="text-sm font-semibold">{zh ? "③ 创建错题本（至少选 1 个）" : "3. Create notebooks (at least 1)"}</h2>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {subjects.map((key) => (
                                    <label key={key} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                                        <input type="checkbox" checked={subjectKeys.includes(key)} onChange={() => toggleSubject(key)} />
                                        {SUBJECT_DISPLAY_NAMES[key]}
                                    </label>
                                ))}
                            </div>
                        </section>

                        <section className="space-y-3">
                            <h2 className="text-sm font-semibold">{zh ? "④ AI 服务（默认 MiniMax Code）" : "4. AI service (MiniMax Code)"}</h2>
                            <div className="rounded-md border bg-muted/30 p-3 text-sm">
                                <p className="text-muted-foreground">
                                    {zh ? "默认使用 MiniMax Code：点一次登录即可，每天签到可领免费积分，不需要 API Key、不需要填 Base URL。"
                                        : "MiniMax Code is the default: sign in once; daily check-in gives free credits. No API key or Base URL needed."}
                                </p>
                                {minimax.status?.login === "active" ? (
                                    <p className="mt-2 text-green-700 dark:text-green-300">
                                        {zh ? `已登录${minimax.status.account?.name ? `：${minimax.status.account.name}` : ""}`
                                            : `Signed in${minimax.status.account?.name ? `: ${minimax.status.account.name}` : ""}`}
                                        {minimax.status.credits ? ` · ${zh ? "剩余积分" : "credits"} ${minimax.status.credits.total}` : ""}
                                    </p>
                                ) : minimax.pending ? (
                                    <div className="mt-2 space-y-1 text-xs">
                                        <p>{zh ? "请在浏览器完成 MiniMax Code 授权：" : "Complete MiniMax Code authorization in your browser:"}</p>
                                        <a href={minimax.pending.url} target="_blank" rel="noopener noreferrer" className="underline">
                                            {zh ? "打开授权页面" : "Open authorization page"}
                                        </a>
                                        {minimax.pending.userCode && <p>{zh ? "授权码" : "Code"}: <span className="font-mono">{minimax.pending.userCode}</span></p>}
                                    </div>
                                ) : (
                                    <Button type="button" className="mt-3" variant="outline" onClick={() => void minimax.login()} disabled={minimax.busy || minimax.loading}>
                                        {minimax.busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                        {zh ? "登录 MiniMax Code（推荐）" : "Sign in to MiniMax Code (recommended)"}
                                    </Button>
                                )}
                                <p className="mt-2 text-xs text-muted-foreground">
                                    {zh ? "也可以先完成设置，之后在「设置 → AI 设置」登录。高级用户可在这里切换其他 AI 渠道。" : "You can finish setup first and sign in later under Settings → AI. Advanced users can switch providers there."}
                                </p>
                            </div>
                        </section>

                        {error && <p className="text-sm text-destructive">{error}</p>}
                        <Button type="submit" className="w-full" disabled={saving}>
                            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            {zh ? "完成并进入系统" : "Finish and continue"}
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </main>
    );
}
