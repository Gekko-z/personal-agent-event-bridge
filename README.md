# Windows 飞书常驻监听 → 私有 ChatGPT Site → Dot

两个独立进程。监听端使用官方飞书 CLI 的长连接（--timeout 0），只将选定会话的新消息索引写到本机。转发端每 3 秒扫描，按消息 ID 核对会话并取原始 body.content，交给私有 Site 分流。只有任务请求触发 feishu.message.received。每个进程每分钟记录心跳。不开机自启，关机、进程退出或订阅失效都会影响可用性。请勿将 Site 设为公开。

## 准备自己的环境

1. 安装 Node.js 22.13+ 和官方飞书 CLI，配置自己的机器人、长连接事件 im.message.receive_v1 和所需的消息读取权限。要接收未 @ 的群消息，需要飞书管理员允许机器人获取相应群消息，并将机器人加入获准的群。程序只能收到平台实际下发的事件。不回扫历史。
2. 在自己的 ChatGPT 账号创建仅所有者可访问的 Site。复制 .openai/hosting.example.json 到 .openai/hosting.json，填项目 ID。配置 D1 绑定 DB，按顺序应用 drizzle 中的三份迁移（已有库仅执行尚未应用的迁移，0002_context.sql 只运行一次）。在 Site 的密钥设置分别注入 PROBE_STORE_KEY（随机 32 字节的 Base64）和 FEISHU_BRIDGE_KEY（另一个随机 32 字节的 Base64）。单独生成该私有 Site 的服务令牌，仅供转发器使用。不要在聊天、Git 或命令参数里粘贴密钥。
3. 在 Site 和两个 Windows 终端设置相同的 FEISHU_BRIDGE_ROUTES，一项对应一个明确授权的会话。以下均为虚构占位符，按需替换。group_all 允许选定群的全部新消息，无需 @。group 只接 @ 机器人的消息，两种群模式都必须在 Site 与两个终端设置相同的 FEISHU_BOT_ID（本机器人在该应用下的 open_id）。direct 只接选定单聊。旧版 group 仍是仅 @ 模式。
4. 在干净的仓库目录运行 npm run build 和 npm run validate，通过 Sites 私有发布 dist。让自己的 Dot 通过该 Site 插件按 conversationId 分别订阅 feishu.message.received。飞书订阅有效期 24 小时，响应在到期前一小时提示刷新，核验客户端是否续订。取消时先取消订阅，再移除两端的路由。模拟订阅仅 15 分钟。

## 接收和执行分流

先迁移数据库、配置 Site 并更新 Worker，再同步升级监听和转发端。旧版 Worker 会将普通群消息发给任务回调，不能混用。切换前停旧进程，隔离旧队列，核对机器人 ID 和会话范围，更新 Dot 订阅的事件说明和处理规则。

- group_all 中的普通消息、@ 别人及正文手打的 @ 只返回 context_stored。Site 不向 Dot 投递这些独立事件，不会因此启动工具或回复。Dot 在后续真正 @ 时才能看到附带的上下文。
- 监听器只比较飞书结构化 mentions[].id 与配置的机器人 ID。转发器发送 mentionedBot 和匹配到的 mentionedBotId。Site 校验路由、标志与本机器人 ID，再自行生成 trigger（bot_mention 或 direct）、mentionedBot 和 context。客户端上报的 trigger 和 context 不参与判断。事件名保持兼容。桥接密钥持有者是受信来源，Site 无法独立证明飞书原始事件，勿共享密钥。
- 上下文以同一订阅为界，在 D1 加密暂存。按 Site 接收顺序附带近 10 分钟内最近 8 条中的完整消息，序列化预算约 12 KB。过期不再附带，下次有效投递清理过期密文，取消订阅时清除对应密文。空闲时密文可能仍在库中。去重标记单独保留。上下文不可授权任务或工具。只需要 @ 消息时使用 group。
- 任务事件只代表可以评估请求。执行、读取文件或对外回复仍受所有者授权约束。监听进程不包含自动回复功能。

## 启动与停止

在两个 PowerShell 终端分别配置，独立机器人配置可另设 LARKSUITE_CLI_CONFIG_DIR。LARK_CLI_BIN 指向官方可执行文件，默认查找全局 npm 安装位置。

~~~powershell
$env:FEISHU_BOT_ID='ou_example'
$env:FEISHU_BRIDGE_ROUTES='{"oc_example":"group_all"}'
~~~

终端一启动监听。

~~~powershell
node scripts/Listen-Feishu-Incoming.cjs
~~~

终端二启动转发，依次在本机隐藏输入服务令牌、桥接密钥。不要输入 Bearer 前缀。

~~~powershell
$env:FEISHU_BRIDGE_SITE='https://YOUR-SITE.chatgpt.site'
.\scripts\Start-Forwarder.ps1
~~~

每个终端只开一份。分别按 Ctrl+C 停止。重启后重新输入密钥。公开版不包含个人凭据库、账号、消息、运行记录或自动回复授权。

## 验收和故障边界

先运行 node scripts/test-probe.mjs 、node scripts/test-feishu.mjs 和 node scripts/test-windows.cjs（模拟环境）。再在 group_all 测试群发普通消息及 @ 他人消息，核对 received、context_stored 和零任务回调。随后通过飞书真正 @ 本机器人，核对 callback_accepted 和 Dot 收到的任务原文与同群上下文，单聊应无群上下文。回调 2xx 只代表平台接收。确认未授权会话不触发。验证超过 10 分钟后仍能接收，再单独验收跨日续订。

本机 %LOCALAPPDATA%\PersonalAgentEventBridge 下的 bridge-status 存轮转日志，incoming 存会话、发送人、引用及消息 ID 和投递标记，不保存正文。这些元数据仍属私人数据，请保护本机账户，停止两端后按需清理已处理的成对文件。只在同一账户使用一套配置。未订阅或禁用时会下次再试，停用前注意积压。原文不可用、回调失败、网络结果未知等会写标记，需核实后人工处理。Site 以订阅 ID 与消息 ID 记录尝试，窗口 7 天，不保证恰好一次或离线补齐。订阅失效不会停止本机监听，撤销采集请先停监听端。

Site 的服务令牌只处理站点网关访问。转发请求另验桥接密钥及路由，管理和 MCP 依赖所有者身份。消息内容不授予任何操作权限。
