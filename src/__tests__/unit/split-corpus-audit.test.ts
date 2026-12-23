import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { splitQuestion } from "@/lib/print/print-question-lines";

/** 语料体检工具：语料文件由导出脚本生成，被 scratch 清理后自动跳过，不拖累 CI */
const CORPUS = "/tmp/render-audit-input.json";

describe.skipIf(!existsSync(CORPUS))("复习打印切分体检", () => {
    it("全库错题跑一遍，找异常切分", () => {
        const rows = JSON.parse(readFileSync("/tmp/render-audit-input.json", "utf8")) as {
            errors: { shortId: string; text: string }[];
        };
        const anomalies: { id: string; kind: string; detail: string }[] = [];
        let withSubs = 0;
        let subCarryingOptions = 0;

        for (const row of rows.errors) {
            const text = row.text ?? "";
            if (!text.trim()) continue;
            const { intro, subs, options } = splitQuestion(text);
            if (subs.length > 0) withSubs += 1;
            if (subs.some((s) => s.options.length > 0)) subCarryingOptions += 1;

            // 异常 1：切分后一个字都没剩下（内容全丢）
            const kept = [...intro, ...subs.flatMap((s) => [s.text, ...s.options]), ...options]
                .join("")
                .replace(/\s/g, "").length;
            const original = text.replace(/\s/g, "").length;
            if (kept < original * 0.8) {
                anomalies.push({ id: row.shortId, kind: "内容丢失", detail: `${original}→${kept}` });
            }
            // 异常 2：小题行超长（>200 字）说明判据把整段题干当小题
            for (const s of subs) {
                if (s.text.length > 200) {
                    anomalies.push({ id: row.shortId, kind: "超长小题", detail: `${s.text.length}字：${s.text.slice(0, 40)}` });
                }
            }
            // 异常 3：同一个选项同时出现在小题和题级（重复渲染）
            const subOpts = subs.flatMap((s) => s.options);
            const dup = subOpts.filter((o) => options.includes(o));
            if (dup.length > 0) {
                anomalies.push({ id: row.shortId, kind: "选项重复", detail: dup.join("|").slice(0, 40) });
            }
        }

        writeFileSync(
            "/tmp/split-audit.json",
            JSON.stringify({ total: rows.errors.length, withSubs, subCarryingOptions, anomalyCount: anomalies.length, anomalies: anomalies.slice(0, 30) }, null, 1),
            "utf8",
        );
    });
});