/* 学情跟踪平台后端入口（M1 骨架 + M2 认证与账号 API）
   后续里程碑：M3 业务数据 API、M4 附件上传，按 docs/backend-plan.md 推进 */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { auth } = require('./auth');

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const localHttpPreview = process.env.XUEQING_LOCAL_HTTP_PREVIEW === '1' && app.get('env') !== 'production';

/* 生产 Nginx 仅从 127.0.0.1:3000 转发并写入 X-Forwarded-For。
   只信任 loopback 代理：经本机反代时按真实客户端 IP 限流；外部直连 3000 时忽略伪造 XFF。 */
app.set('trust proxy', 'loopback');

// helmet 安全头（其余默认头如 X-Frame-Options/frameguard、nosniff、Referrer-Policy 等保持 helmet 默认）。
// CSP 说明：前端为单文件零依赖架构（全部 JS/CSS 内联，另按需从 jsdelivr 加载 jsPDF/html2canvas），
// 默认 CSP（script-src 'self'）会禁掉内联脚本导致整页不执行，故对内联脚本/样式放行——这是该架构的必然选择；
// script-src-attr 必须放行 'unsafe-inline'：页面大量交互（科目徽章、账号管理按钮、审批按钮等）使用内联 onclick，
// helmet 默认 'none' 会导致这些按钮全部无响应（生产已踩过）。
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'script-src': ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      'script-src-attr': ["'unsafe-inline'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      // Safari 会把本地 HTTP 预览的样式和脚本也升级成 HTTPS。
      'upgrade-insecure-requests': localHttpPreview ? null : [],
      'img-src': ["'self'", 'data:', 'blob:', 'https://mp.weixin.qq.com']  // mp.weixin.qq.com：家长绑定二维码图片
    }
  }
}));
app.use(express.json({ limit: '10mb' }));

/* 静态托管白名单：仅前端入口文件（此前整库根目录暴露 docs/、test/、server/、.gitignore 等，存在安全隐患）
   中文文件名入口：Express 5 路由对非 ASCII 路径不直接匹配，改为中间件手动解码比较。
   HTML 一律 no-store：微信/浏览器缓存旧版前端会导致"修复了但用户端没生效"（生产已踩过）。
   v1.4.0 前端拆分：/js/* 与 /styles/* 放行（仍限定各自目录内，防路径穿越；同样 no-store 防旧缓存）
   v1.5.2 页头素材：/assets/* 同口径放行（SVG 装饰图） */
const ROOT_DIR = path.join(__dirname, '..');
const sendHtml = (res, file) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(ROOT_DIR, file));
};
app.use((req, res, next) => {
  if(req.method !== 'GET' && req.method !== 'HEAD') return next();
  let p;
  try{ p = decodeURIComponent(req.path); }catch(e){ return next(); }
  if(p === '/' || p === '/index.html') return sendHtml(res, 'index.html');
  if(p === '/学生作业正确率.html') return sendHtml(res, '学生作业正确率.html');
  if(p.startsWith('/js/') || p.startsWith('/styles/') || p.startsWith('/assets/')){
    const sub = p.match(/^\/(js|styles|assets)\//)[1];
    const dir = path.join(ROOT_DIR, sub);
    const fp = path.resolve(dir, p.replace(/^\/(js|styles|assets)\//, ''));
    if(!fp.startsWith(dir + path.sep)) return next();  // 路径穿越（如 /js/../server/db.js）→ 404
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(fp, err => { if(err && !res.headersSent) next(); });  // 文件不存在 → 404
  }
  next();  // 其余路径一律 404（含 /docs/*、/test/*、/server/*、路径穿越尝试——Express 已规范化 .. 段）
});

// 健康检查（公开）
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'xueqing-api' }));  // app 标识：前端探测据此区分真后端与 200 HTML 静态页（v1.8.3 ENG-03）

/* 家长 H5 报告页（公开，/api 全局守卫之外；静态白名单中间件对 /r/* 一律放行到此处）。
   页面零 JS、样式内联，helmet CSP（style-src 含 'unsafe-inline'）天然兼容 */
const reports = require('./routes/reports');
app.get('/r/:token', reports.sharePage);

/* 微信服务器回调（公开，/api 全局守卫之外；安全性靠微信签名验签，配置缺失时 503 不崩溃） */
app.use('/api/wechat', require('./routes/wechat'));

// /api 全局守卫：除登录/健康检查外，一律先过 auth（登录校验 + 挂载 req.user / req.token）
app.use('/api', (req, res, next) => {
  if(req.path === '/login' || req.path === '/health') return next();
  auth(req, res, next);
});

// 路由挂载
app.use('/api', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/state', require('./routes/state'));
app.use('/api/students', require('./routes/students'));
app.use('/api', require('./routes/records'));      // /api/records + /api/missed
app.use('/api', require('./routes/planreq'));      // /api/plan/set + /api/plan-requests
app.use('/api/search', require('./routes/search'));
app.use('/api/audit-logs', require('./routes/audit'));
app.use('/api/files', require('./routes/files'));
app.use('/api/reports', reports.router);  // 分享链接生成/撤销（登录 + 助教/教务）
app.use('/api/subjects', require('./routes/subjects'));  // 科目树（GET 全角色可读，PUT 仅教务）
app.use('/api', require('./routes/settings'));  // 全局作业设置 /api/homework-cycle（GET 全角色，PUT 仅教务）
app.use('/api/unbind-requests', require('./routes/unbind'));  // 解绑申请列表/审批（助教发起走 students 路由）
app.use('/api', require('./routes/push'));  // 推送开关 /api/push-config + 手动推送 /api/push/*
app.use('/api', require('./routes/alerts'));  // 首页待办预警操作 /api/alerts/action

// 未匹配的 /api 路由 → 404 JSON（避免落到静态页）
app.use('/api', (req, res) => res.status(404).json({ ok: false, msg: '接口不存在' }));

/* 首次启动初始化：users 表为空时创建教务管理员账号 */
function initAdmin(){
  const cnt = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if(cnt > 0) return;
  const initPwd = process.env.ADMIN_INIT_PASSWORD;
  if(!initPwd){
    // v1.8.1 ENG-02：生产模式未显式设置初始密码 → 启动明确失败；本地开发保留默认并警告
    if(process.env.NODE_ENV === 'production'){
      console.error('[致命] 生产模式（NODE_ENV=production）必须设置环境变量 ADMIN_INIT_PASSWORD（教务管理员初始密码），拒绝启动。');
      process.exit(1);
    }
    console.warn('[警告] 未设置环境变量 ADMIN_INIT_PASSWORD，本地开发使用默认初始密码 admin123，请尽快修改！生产部署必须显式设置。');
  }
  db.prepare(`INSERT INTO users (id, username, name, role, pass_hash, disabled, must_change_pwd, created_at)
              VALUES (?, ?, '教务管理员', 'admin', ?, 0, 1, ?)`)
    .run('u_' + Date.now().toString(36), 'admin', bcrypt.hashSync(initPwd || 'admin123', 10), new Date().toISOString());
  console.log('[初始化] 已创建教务管理员账号 admin（首登需修改密码）');
}

initAdmin();

/* 加固：过期 session 定期清理（每小时；auth 校验时另有惰性清理兜底） */
const sessionGcTimer = setInterval(() => {
  try{
    const r = db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    if(r.changes) console.log(`[清理] 过期 session ${r.changes} 条`);
  }catch(e){ console.error('[清理] session 清理失败：', e.message); }
}, 60 * 60 * 1000);
sessionGcTimer.unref();  // 不阻止进程退出
process.on('exit', () => clearInterval(sessionGcTimer));

/* 加固：孤儿附件清理（磁盘文件 vs files 表，无库行对应的删除） */
(function cleanOrphanFiles(){
  try{
    const fs = require('fs');
    const dir = path.join(__dirname, 'uploads');
    if(!fs.existsSync(dir)) return;
    const known = new Set(db.prepare('SELECT path FROM files').all().map(r => r.path));
    let removed = 0;
    fs.readdirSync(dir).forEach(f => {
      const p = path.join(dir, f);
      if(!known.has(p)){ fs.unlinkSync(p); removed++; }
    });
    if(removed) console.log(`[清理] 孤儿附件 ${removed} 个`);
  }catch(e){ console.error('[清理] 孤儿附件清理失败：', e.message); }
})();

// 直接运行时启动服务；被测试 require 时只导出 app（测试自行起随机端口）
if(require.main === module){
  app.listen(PORT, () => console.log(`学情跟踪平台后端已启动：http://localhost:${PORT}`));
}

module.exports = { app };
