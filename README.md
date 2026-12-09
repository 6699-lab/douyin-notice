# douyin-notice

批量清理抖音「互动消息」的命令行工具。不是模拟点击，而是直接调用抖音网页版自带的两个接口：

- `GET /aweme/v1/web/notice/` —— 拉通知列表（分页 `max_time`）
- `POST /aweme/v1/web/notice/del/` —— 按 `notice_id_str` 删除

实测 **200+ 条 / 约 40 秒，0 失败**（每条间隔 100ms，连续失败 5 次自动熔断）。

> 删的是「通知」。你在别人视频下发的那条评论本体不会被删 —— 那只能在手机 App（我 → ☰ → 我的评论）里逐条处理。

## 安装

```bash
git clone https://github.com/<you>/douyin-notice.git
cd douyin-notice
npm install
npm link          # 之后任何目录都能用 douyin-notice
```

要求：macOS + Chrome + Node 18+。

## 第一次使用

```bash
douyin-notice launch     # 起一个专用 Chrome（独立 profile，调试端口 9222）
# 在这个窗口里登录一次抖音，关掉也行，cookie 会留在 ~/.dsh/douyin-chrome
douyin-notice whoami     # 确认当前是哪个号
douyin-notice list       # 只读：按类型 + 按人统计
```

第一次执行删除时，工具需要一次「删除签名」（`a_bogus`）——按屏幕提示，在通知面板里手动删任意一条即可，之后会缓存复用。

## 命令

| 命令 | 说明 |
|---|---|
| `douyin-notice list [--group 960\|601\|all]` | 看通知：按类型、按人统计 |
| `douyin-notice delete --person 小潘` | 按发送者（备注名优先，其次昵称；子串匹配） |
| `douyin-notice delete --types 41,45` | 按通知类型 |
| `douyin-notice delete --keep 33,98,514` | 保留这些类型，其余全删 |
| `douyin-notice delete ... --max 20` | 限量试删 |
| `douyin-notice wipe` | 清空 |
| `douyin-notice learn-del` | 手动触发一次删除，捕获删除接口签名 |
| `douyin-notice whoami` | 当前登录账号 |

**默认只预览不删除**，确认后加 `--yes`。

`--group`：`960` = 全部消息，`601` = @我的，默认 `all`。

类型表：`31` 回复了你的评论 · `33` 关注了你 · `41` 赞了你的评论 · `45` 提及/关注动态 · `98` 关注请求 · `514` 赞了你推荐的作品 · `9002` 也推荐了这个作品。

## 作为 skill 使用（DeepSeek Harness）

```bash
git clone https://github.com/<you>/douyin-notice.git ~/.agents/skills/douyin-notice-cleanup
cd ~/.agents/skills/douyin-notice-cleanup && npm install
```

之后 agent 会自动识别 `SKILL.md`：说「把某某的抖音通知都删了」就会走这套流程。

## 注意

- 只操作你在调试 Chrome 里登录的那个账号，不碰系统默认 Chrome。
- 删除不可逆，抖音没有回收站；工具默认先预览。
- 接口签名会过期，列表接口报 `status_code != 0` 时删掉 `cli/cache/urls.json` 重跑即可重新抓。
