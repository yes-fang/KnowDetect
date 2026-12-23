import type { NextConfig } from "next";

/**
 * 所有响应都带的安全头。
 * 不设置 HSTS（局域网常用 HTTP 访问），也不限制脚本来源（GeoGebra、KaTeX 等需要），
 * 只收紧不影响功能的部分：禁止被其他站点嵌入、禁止插件和改写 base/表单目标。
 */
export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // 上传题目需要摄像头和屏幕截图，其余敏感能力一律关闭
  { key: "Permissions-Policy", value: "camera=(self), display-capture=(self), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

/**
 * AI 账户扩展：构建时用环境变量 AI_ACCOUNT_EXTENSION（相对项目根目录的文件路径）替换默认实现，见 doc/FORK_EXTENSION_POINTS.md。
 */
export function aiAccountExtensionPath(value = process.env.AI_ACCOUNT_EXTENSION): string {
  const path = value?.trim();
  if (!path) return './src/lib/ai/account-default.ts';
  return path.startsWith('.') || path.startsWith('/') ? path : `./${path}`;
}

const nextConfig: NextConfig = {
  output: 'standalone',
  // 服务端 PDF 解析需要 pdfjs 的 legacy 构建与字体/CMap 数据；standalone 只追踪 import，
  // 不会带上这些运行时文件（缺了会表现为解析 0 题 / INVALID_PDF）
  outputFileTracingIncludes: {
    '/api/import/pdf-parse': [
      './node_modules/pdfjs-dist/legacy/build/**',
      './node_modules/pdfjs-dist/standard_fonts/**',
      './node_modules/pdfjs-dist/cmaps/**',
    ],
  },
  turbopack: {
    resolveAlias: {
      '@wrong-notebook/ai-account': aiAccountExtensionPath(),
    },
  },
  serverExternalPackages: ['@prisma/client', 'bcryptjs'],
  // 禁止 next dev 自动向 AGENTS.md / CLAUDE.md 写入 agent-rules 段落
  agentRules: false,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
