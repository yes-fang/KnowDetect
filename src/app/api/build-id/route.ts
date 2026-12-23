import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

// 每次构建都会生成新的 .next/BUILD_ID；前端轮询它来判断页面是不是旧版
export const dynamic = "force-dynamic";

export async function GET() {
    let id = "unknown";
    try {
        id = fs.readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
    } catch {
        // 读不到就返回 unknown（前端不据此刷新）
    }
    return NextResponse.json({ buildId: id }, { headers: { "Cache-Control": "no-store" } });
}
