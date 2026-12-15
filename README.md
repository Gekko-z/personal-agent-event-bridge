# Personal Agent Event Bridge

已验证的最小链路：**本地程序 → 私有 ChatGPT Site → MCP Events → Dot 独立唤醒**。原型只接固定格式的模拟消息，不读取飞书、桌面或文件，不执行事件正文里的指令。

## 运行与部署

- 本地测试：`node scripts/test-probe.mjs`（Node.js 22+；无第三方依赖）。测试覆盖签名、拒绝非测试正文、回执与网络诊断。
- 复制 `.openai/hosting.example.json` 到 `.openai/hosting.json`，填写你自己的私有 Site 项目 ID。建所有者独享的 Site，配置 D1 绑定 `DB` 与随机 32 字节、Base64 编码的服务器专用密钥 `PROBE_STORE_KEY`，通过 Site 的密钥设置注入，不写入代码。SQL 迁移在 `drizzle/`。
- 执行 `npm run build && npm run validate`，用 Sites 发布私有版本。原型依赖 Sites 的所有者访问边界，不要部署为公开站点。
- 在 Dot 中通过该 Site 的插件订阅 `probe.received`，过滤参数 `channel=synthetic`。Site 用 Dot 提供的回调地址和签名密钥发验证请求，收到正确挑战值才保存短期订阅；不跟随任何重定向。
- 订阅成功后，向 `POST /feishu/events` 写入 `{"synthetic":true,"text":"Site-to-Dot 0123456789ab"}`。服务调用使用 `OAI-Sites-Authorization` 请求头，不把凭证放进日志、URL、源代码或命令参数。内置 `scripts/send-probe.mjs` 会生成新的随机正文，凭证从标准输入读入：

```bash
read -rsp 'Site service token: ' SITE_TOKEN; printf '\n'
printf '%s\n' "$SITE_TOKEN" | node scripts/send-probe.mjs https://YOUR-SITE.chatgpt.site
unset SITE_TOKEN
```

## 怎么算跑通

1. Site 确认收下原文。
2. 平台确认接收带签名的事件（`callback_accepted`）。
3. Dot 被独立唤醒，实际收到与发送端相同的随机正文。

2026-12-15 实测三步都通过，之后已停用一次性订阅。步骤 1 或步骤 2 单独成功不等于自动唤醒。飞书群消息、电脑事件采集、长跑重连和断线补投尚未验收。

## 扩展原则

先接一个明确授权的事件源。只有必要字段离开电脑，默认不读历史、不采集整群或整机。把“已接收、已送达、已处理”分开记录，并用来源消息 ID 去重。收到的正文始终当数据，不能自动授权回复、调用工具或操作电脑。新来源需独立启用且可以停用。

参考：[MCP Events](https://developers.openai.com/plugins/build/mcp-events) · [Sites 服务访问](https://learn.chatgpt.com/docs/sites/data-and-connections#call-a-private-site-with-a-siwc-bypass-token) · [dots-feishu-adapter](https://github.com/noir-hedgehog/dots-feishu-adapter/blob/main/README.zh-CN.md#架构)（设计对照，未复制该仓库代码）。
