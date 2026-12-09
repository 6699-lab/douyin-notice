---
name: douyin-notice-cleanup
description: 批量清理抖音「互动消息/通知」——按类型（回复/关注/赞/提及…）、按人（备注名或昵称）、按分组（全部消息 960 / @我的 601）筛选后批量删除，或直接清空。走抖音官方 notice 接口（100ms/条），不是 UI 逐条点。适用于「把某人的相关消息都删了」「清空抖音所有通知」「只留关注类通知」这类请求。不删评论本体，不删作品，不删弹幕。
---

# 抖音通知批量清理

## 它做什么

读 `GET /aweme/v1/web/notice/` 列表（`notice_group=960` 全部消息 / `601` @我的），按 `nid_str` 调 `POST /aweme/v1/web/notice/del/` 删除。实测 200+ 条 / 40 秒，0 失败。

**边界：删的是「通知」，不是评论本体。** 用户自己在别人视频下发的评论要删，得用手机 App（我→☰→我的评论）或另一个技能 `douyin-comment-cleanup`（UI 逐条）。也不动作品、弹幕、点赞。

## 用法

命令都在本仓库目录下（先 `npm install`）：

```bash
node cli/notice.mjs list
node cli/notice.mjs list --group 601
node cli/notice.mjs delete --person 小潘            # 预览
node cli/notice.mjs delete --person 小潘 --yes      # 真删
node cli/notice.mjs delete --keep 33,98,514 --yes   # 除关注/关注请求/赞推荐外全删
node cli/notice.mjs delete --types 41,45 --yes      # 只删「赞了你的评论」和「提及」
node cli/notice.mjs wipe --yes                      # 清空
node cli/notice.mjs whoami
```

若已 `npm link`，把 `node cli/notice.mjs` 换成 `douyin-notice` 即可。

- **默认只预览**，加 `--yes` 才动手。
- `--person` 先匹配 `remark_name`（备注名），再退回 `nickname`（昵称），子串匹配。
- `--group` 默认 `all`（960+601 都扫）。

## 前置

1. `node cli/notice.mjs launch` 起专用 Chrome（9222 没开时任何命令也会自动拉起）。
2. 在该窗口登录一次抖音（cookie 留在 `~/.dsh/douyin-chrome`）。
3. 首次删除前需学习一次删除签名：按提示在面板里手动删任意一条通知，之后缓存在 `cli/cache/urls.json`。

## 坑（踩过）

- **a_bogus 签名**：列表和删除接口都要。做法是抓页面真实请求缓存复用；接口返回 `status_code != 0` 时删掉缓存重跑；删除接口抓不到时跑 `learn-del` 再手动删一条。
- **分组语义**：`960`=全部消息；`601`=@我的（返回 `type=45` 的提及项，发送者在 `at.user_info`）。
- **发送者字段不统一**：`at.user_info` / `digg.from_user[0]` / `digg.comment.user` / `comment.user` 按顺序取；`remark_name` 优先于 `nickname`（面板显示备注名）。
- **分页**：`max_time = 本页最早 create_time - 1`；`count=20` 有效，`count=100` 返回空。
- **每人独立登录**：脚本操作的是 9222 那个 Chrome 里已登录的号，换号必须在该窗口重登。
- 每条间隔 100ms；连续失败 5 次熔断。
