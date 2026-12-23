# 安全策略

## 报告漏洞

请不要通过公开的 Issue、讨论或 Pull Request 报告安全漏洞。请使用本仓库 GitHub 的私密漏洞报告功能（Security → Report a vulnerability），并尽量提供：

- 受影响的版本和部署方式
- 漏洞类型与影响范围
- 复现步骤或概念验证
- 可能的修复建议（可选）

## 部署建议

- 生产环境务必设置随机的 `NEXTAUTH_SECRET`，并修改默认管理员密码。
- 不对外开放注册时，可在设置中关闭注册。
- API Key 保存在 `config/` 和 `.env` 中，备份或反馈问题时注意脱敏。
