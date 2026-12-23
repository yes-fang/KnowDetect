# 贡献指南

感谢你愿意改进 KnowDetect！提交问题或代码前，请先阅读以下说明。

## 反馈问题与建议

- 使用本仓库的 Issues 报告 Bug 或提出功能建议，请先搜索是否已有相同的问题。
- 报告 Bug 时请写明版本号、部署方式、使用的 AI 提供商与模型、复现步骤和相关日志。
- 日志、截图和配置中请去掉 API Key、密码、访问地址等敏感信息。
- 安全漏洞请不要公开提交，按 [SECURITY.md](SECURITY.md) 报告。

## 开发环境

需要 Node.js 22 及以上，推荐 24。

```bash
npm ci
npx prisma generate
cp .env.example .env
npx prisma migrate dev
npx prisma db seed
npm run dev
```

## 提交代码

1. Fork 本仓库，从 `main` 创建分支。
2. 保持改动聚焦，补充或更新测试，并确保 `npx tsc --noEmit` 与相关测试通过。
3. 提交 Pull Request 并说明改动内容与验证方式。
