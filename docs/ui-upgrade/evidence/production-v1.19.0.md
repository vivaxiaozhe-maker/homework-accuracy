# v1.19.0 生产发布记录

日期：2026-12-02
PR：https://github.com/vivaxiaozhe-maker/homework-accuracy/pull/1
合并提交：`f3e7c01650bf61b9c4ba8ca26a7ddb36631a42ff`
生产：https://xueqing.rocketacademy.com.cn
状态：**v1.19.0 已发布，线上版本生效。**

## 1. 变更与发布方式

PR #1 将 `codex/admin-page-visuals` 合入 `main`，统一数据看板、账号管理、教务管理和操作记录的视觉样式与窄屏适配。候选提交 `8e7cb7c04d2591c6744b034f90a14fd2fb2e4a5b`，开发基线 `7152753`，与任务书一致。仅前端变更，后端未重启，无 schema。

## 2. 合并后验证与备份

- 从 PR 实际合并提交拉取最终 main，三份 HTML 逐字节一致，`git diff --check` 通过。
- 自动回归：smoke 620/620、e2e 183/183、服务端 475/475，合计 1,278 项，0 失败。
- 验收台账 112 项有证据 PASS，空/基础/扩展数据及分页边界夹具通过。
- 备份目录：`/opt/xueqing-backups/20261201T184525Z/`，权限 700；代码/配置、DB 在线备份和附件均完成，敏感文件权限 600。
- 代码包 SHA-256：`398440801fc921114ac852d6292220b06cf0bc219669fe370e46c5d6d16ed6ea`
- DB 备份 SHA-256：`d7888f0c13b8ce62c95016a13b3ab6868c34ea6752a358c98e361dded5f4963d`
- 附件包 SHA-256：`57599454d05e3117866f9c9afda97be27807ac3eb260fb4d858ebea6c3d06b51`
- 备份 DB `integrity_check=ok`；发布前：477 学生、2361 成绩、732 未交、1194 条投递记录。

## 3. 正式发布与线上验证

- 仅替换 HTML、`js/auth.js`、`js/dashboard.js`、`js/data.js` 和 `styles/main.css`，后端进程未重启。
- 首页和中文入口均为 v1.19.0，`Cache-Control: no-store`；新版管理页样式与操作记录代码均已生效，生产登录页显示 v1.19.0。
- 本地与生产 HTML/JS/CSS SHA-256 一致；`/api/health` 正常，pm2 在线。
- 未登录 `/api/state` 返回 401，无效登录探测返回预期 401；`/docs/*`、`/test/*` 仍 404。
- 发布前后 error log 行数 640 → 640，新增 0；数据计数保持 477 学生、2361 成绩、732 未交、1194 条投递记录。
- 未发送真实微信通知，未修改生产业务数据。

## 4. 未覆盖与回滚准备

- 生产已登录四页 Safari 复核、真实外部链路和全角色验收保持 `NOT_RUN`；候选分支的本地验收不能替代生产已登录检查。
- 旧代码包、DB、附件均在上述备份目录；需要回滚时整套恢复 v1.18.0 前端静态文件，后端无需变更或重启。
- 当前未触发回滚。
