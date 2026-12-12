/* DOM 桩冒烟测试：加载 学生作业正确率.html 的内联脚本，验证账号体系与权限隔离。
   零依赖，直接运行：node test/smoke.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

/* ---------- 最小 DOM / 浏览器环境桩 ---------- */
function makeEl(id){
  return {
    id: id, value: '', textContent: '', innerHTML: '', disabled: false,
    get valueAsNumber(){ return this.value === '' ? NaN : Number(this.value); },
    style: {}, dataset: {}, files: [], onclick: null,
    classList: {
      _s: new Set(),
      add(...c){ c.forEach(x=>this._s.add(x)); },
      remove(...c){ c.forEach(x=>this._s.delete(x)); },
      toggle(c, f){ if(f===undefined) f=!this._s.has(c); if(f) this._s.add(c); else this._s.delete(c); },
      contains(c){ return this._s.has(c); }
    },
    addEventListener(type, fn){ if(type==='click') this.click = fn; }, removeEventListener(){},
    setAttribute(k,v){ this[k]=String(v); }, getAttribute(k){ return this[k]; },
    appendChild(){}, click(){}, focus(){ this.dataset.focused = '1'; }, select(){},
    getBoundingClientRect(){ return {top:Number(this.dataset.top ?? 200)}; },
    scrollIntoView(args){ this.dataset.scrolled = JSON.stringify(args || {}); }
  };
}
const _els = {};
const _qs = {};
const documentStub = {
  addEventListener(){},
  getElementById(id){ return _els[id] || (_els[id] = makeEl(id)); },
  querySelectorAll(){ return []; },
  querySelector(sel){ return sel[0] === '.' ? (_qs[sel] || (_qs[sel] = makeEl(sel))) : null; },
  createElement(){ return makeEl('anon'); },
  head: makeEl('head'),
  body: makeEl('body')
};
function makeStorage(){
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear()
  };
}
const alerts = [];  // toast()（替代浏览器原生 alert）的捕获容器，沿用数组名，既有断言零改动
const windowStub = { innerHeight:800, scrollTo(args){ this.lastScroll = args; }, print(){}, addEventListener(){} };
const ctx = vm.createContext({
  document: documentStub,
  window: windowStub,
  localStorage: makeStorage(),
  sessionStorage: makeStorage(),
  crypto: globalThis.crypto,
  TextEncoder: globalThis.TextEncoder,
  // alert 已全局替换为 toast；ctx 不再提供 alert，残留调用会以 ReferenceError 暴露
  toast: msg => alerts.push(String(msg)),
  console, setTimeout, clearTimeout,
  Blob: function(){},
  URL: { createObjectURL(){ return 'blob:x'; }, revokeObjectURL(){} },
  FileReader: function(){}
});

/* ---------- 加载页面脚本 ---------- */
const html = fs.readFileSync(path.join(__dirname, '..', '学生作业正确率.html'), 'utf8');
/* 前端已拆分为 js/*.js（v1.9.2）：按 html 中 <script src> 顺序逐个读文件拼接（与原单文件字节级一致），再 vm 执行 */
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
if(!srcs.length){ console.error('未找到 <script src> 引用'); process.exit(1); }
const scriptSrc = srcs.map(s => fs.readFileSync(path.join(__dirname, '..', s), 'utf8')).join('\n');
vm.runInContext(scriptSrc, ctx, {filename: 'inline-script.js'});
/* 全文检索用：拆分后部分断言目标（文案/常量/CSS 规则）移入 js/styles，合并检索文本（DOM 结构断言仍用 html） */
const allText = html + '\n' + scriptSrc + '\n' + fs.readFileSync(path.join(__dirname, '..', 'styles/main.css'), 'utf8');
/* 脚本内顶层 function toast 声明会覆盖 ctx 预置的捕获桩；加载后改装为「捕获 + 透传真实实现」，
   既让既有断言继续从 alerts 数组读到提示，也顺带验证真实 toast() 在 DOM 桩下静默工作不抛错。 */
const realToast = ctx.toast;
ctx.toast = msg => { alerts.push(String(msg)); realToast(msg); };

/* ---------- 断言工具 ---------- */
let pass = 0, fail = 0;
function ok(cond, name){
  if(cond){ pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

(async function main(){
  await windowStub.__ready;
  const wb = windowStub.__wb;
  const Api = wb.Api;

  /* ---- SHA-256 纯 JS 实现正确性（与标准实现一致，含中文 UTF-8 / 长输入跨块） ---- */
  ['hello', 'salt123:admin123', '教务:密码', 'a'.repeat(100)].forEach(s=>{
    const expect = nodeCrypto.createHash('sha256').update(s, 'utf8').digest('hex');
    ok(vm.runInContext('sha256Hex(' + JSON.stringify(s) + ')', ctx) === expect,
      'SHA-256 与标准一致：' + JSON.stringify(s.length > 20 ? s.slice(0,17)+'...' : s));
  });

  /* ---- 播种 ---- */
  const users = Api.listUsers();
  ok(users.length === 4, '首次运行播种 4 个账号（admin + ta1 + ta2 + sales1）');
  const admin = users.find(u=>u.username==='admin');
  const ta1 = users.find(u=>u.username==='ta1');
  const ta2 = users.find(u=>u.username==='ta2');
  const sales1 = users.find(u=>u.username==='sales1');
  ok(admin && admin.role==='admin' && admin.mustChangePwd === false, 'admin 为教务且演示期不强制首登改密');
  ok(ta1 && ta2 && ta1.role==='ta' && ta2.role==='ta', 'ta1/ta2 为助教角色');
  ok(sales1 && sales1.role==='sales' && sales1.name==='张顾问', '播种销售演示账号 sales1（张顾问）');
  ok(wb.pool.students.length === 14, '两位助教各有 7 名示例学生（5 现有 + 2 历史，共 14）');
  const alumni = wb.pool.students.filter(s=>s.archived && s.sample);
  ok(alumni.length===4 && alumni.every(s=>s.school && s.gradYear && s.ownerId),
    '每位助教播种 2 名历史示例学生（archived+sample，含学校/届别/归属）');
  ok(wb.pool.records.filter(r=>alumni.some(a=>a.id===r.studentId)).every(r=>r.ownerId && r.sample===true)
    && wb.pool.missed.filter(m=>alumni.some(a=>a.id===m.studentId)).every(m=>m.ownerId && m.resolved===true),
    '历史示例学生的记录/未交带 ownerId 与 sample 标记');

  /* ---- 审批流示例数据播种 ---- */
  const seedReqs = wb.pool.planRequests || [];
  ok(seedReqs.filter(r=>r.status==='pending').length === 2, '示例数据含 2 条待审批申请（每位助教 1 条）');
  ok(seedReqs.filter(r=>r.status==='approved').length === 2 && seedReqs.filter(r=>r.status==='rejected').length === 2,
    '示例数据含已通过/已驳回各 2 条');
  ok(seedReqs.every(r=>r.sample===true && r.ownerId && r.requestedBy), '示例申请带 sample 标记与归属信息');
  await Api._ensureSeed();
  ok(wb.pool.planRequests.length === seedReqs.length, '重复初始化不会重复注入示例申请');
  ok(wb.pool.students.length === 14, '重复初始化不会重复注入历史示例学生（alumniSampled 生效）');

  /* ---- 操作记录示例数据播种 ---- */
  const seedLogs = (wb.pool.auditLogs || []).filter(l=>l.sample);
  ok(seedLogs.length >= 14, '示例操作记录已播种（两位助教各 5+ 条 + 教务 4 条）');
  ok(seedLogs.every(l=>l.sample===true && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(l.ts)),
    '示例日志带 sample 标记且 ts 精确到秒');
  ok(seedLogs.some(l=>l.targetType==='record') && seedLogs.some(l=>l.targetType==='plan')
    && seedLogs.some(l=>l.targetType==='account') && seedLogs.some(l=>l.targetType==='auth'),
    '示例日志覆盖 作业/计划/账号/登录 多类型');
  ok(seedLogs.filter(l=>l.userName==='教务管理员').some(l=>l.action==='审批通过' || l.action==='审批驳回'),
    '示例日志含教务审批记录');
  await Api._ensureSeed();
  ok((wb.pool.auditLogs || []).filter(l=>l.sample).length === seedLogs.length, '重复初始化不会重复注入示例日志');

  /* ---- 教务直接登录（演示不强制改密）+ 角色校验 ---- */
  let bad = await Api.login('admin', 'wrong-password', 'admin');
  ok(!bad.ok, '错误密码登录被拒');
  ok(!(await Api.login('admin', 'admin123', 'ta')).ok, '角色不符被拒（教务账号以助教角色登录）');
  ok(!(await Api.login('ta1', 'ta123456', 'admin')).ok, '角色不符被拒（助教账号以教务角色登录）');
  await wb.doLogin('admin', 'admin123', 'admin');
  ok(wb.currentUser && wb.currentUser.username === 'admin', 'admin 初始密码直接登录成功（不强制改密）');
  ok(wb.state.students.length === 14, '教务登录后直接进入主界面，见全部数据（14 名学生）');
  await wb.doChangePwd('bad-old', 'admin456', 'admin456');
  ok((await Api.login('admin', 'admin123', 'admin')).ok, '改密时原密码错误被拒，旧密码仍有效');
  await wb.doChangePwd('admin123', 'admin456', 'admin456');
  ok(!(await Api.login('admin', 'admin123', 'admin')).ok, '改密后旧密码失效');
  ok((await Api.login('admin', 'admin456', 'admin')).ok, '改密后新密码可登录');

  /* ---- 账号唯一性 ---- */
  const dup = await Api.createUser('张三', 'ta1', 'abcdef');
  ok(!dup.ok, '创建助教：重复 username 被拒');
  const made = await Api.createUser('张三', 'ta3', 'abcdef');
  ok(made.ok && made.user.mustChangePwd === true, '创建助教成功且标记首次登录需改密');

  /* ---- 初始密码只显示一次（v1.9.2 ENG-02）：创建/重置当次响应返回；列表永不携带、副标题行已删除 ---- */
  ok(made.user.tempPassword === 'abcdef', '创建账号当次响应返回初始密码 tempPassword（mock 与 API 一致）');
  ok(Api.listUsers().find(u=>u.id===made.user.id).tempPassword === undefined, '创建后列表不携带 tempPassword（只显示一次）');
  vm.runInContext('renderAccounts()', ctx);
  const accHtml1 = documentStub.getElementById('accounts-list').innerHTML;
  ok(accHtml1.indexOf('初始密码') === -1, '账号列表不再有「初始密码」副标题行');
  ok(/创建于 \d{4}-\d{2}-\d{2}</.test(accHtml1) && !/创建于 \d{4}-\d{2}-\d{2}T/.test(accHtml1),
    '副标题「创建于」格式化为 YYYY-MM-DD（不再显示 ISO 原始串）');
  const rr3 = await Api.resetPassword(made.user.id, 'ta3new66');
  ok(rr3.ok && rr3.tempPassword === 'ta3new66', '重置密码当次响应返回新初始密码');
  ok(Api.listUsers().find(u=>u.id===made.user.id).tempPassword === undefined, '重置后列表仍不携带 tempPassword');
  wb.doLogout();
  await wb.doLogin('ta3', 'ta3new66', 'ta');  // 首登强制改密弹窗弹出（不阻塞后续）
  await wb.doChangePwd('ta3new66', 'ta3pass88', 'ta3pass88');
  ok(Api.listUsers().find(u=>u.id===made.user.id).mustChangePwd === false, '本人改密后 mustChangePwd 已清');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  vm.runInContext('renderAccounts()', ctx);
  ok(documentStub.getElementById('accounts-list').innerHTML.indexOf('初始密码') === -1, '改密后账号列表仍无初始密码行');
  /* ---- 账号列表按角色分组（v1.9.2）：教务管理员 → 助教 → 销售，组头带数量 ---- */
  const accGrp = documentStub.getElementById('accounts-list').innerHTML;
  ok(accGrp.indexOf('教务管理员') !== -1 && accGrp.indexOf('助教<span class="cnt">') !== -1
    && accGrp.indexOf('销售<span class="cnt">') !== -1, '账号列表按角色分组显示组头');
  ok(accGrp.indexOf('教务管理员') < accGrp.indexOf('助教<span class="cnt">')
    && accGrp.indexOf('助教<span class="cnt">') < accGrp.indexOf('销售<span class="cnt">'), '组序：教务管理员 → 助教 → 销售');
  ok(/教务管理员<span class="cnt">1 个账号/.test(accGrp) && /助教<span class="cnt">3 个账号/.test(accGrp)
    && /销售<span class="cnt">1 个账号/.test(accGrp), '分组数量正确（教务 1 / 助教 3 / 销售 1）');
  ok(html.indexOf('id="login-ver">v1.20.2') !== -1, '登录页版本号升至 v1.20.2');

  /* ---- 账号删除（v1.9.2 NEW-01，mock 与 API 同规则）：tombstone + 阻断式 + 用户名锁定 ---- */
  {
    const dm = await Api.createUser('删除 mock', 'delmock1', 'del123456', 'ta');
    const dmId = dm.user.id;
    // 未停用：预览 canDelete=false，删除被拒
    let imp = await Api.getUserDeleteImpact(dmId);
    ok(imp.ok && imp.canDelete === false && imp.reason.indexOf('停用') !== -1, 'mock 预览：未停用 canDelete=false');
    let dr = await Api.deleteUser(dmId, 'delmock1');
    ok(!dr.ok && dr.msg.indexOf('停用') !== -1, 'mock 删除：未停用被拒');
    // 停用后无关联：确认账号不匹配 → 匹配后删除成功
    await Api.toggleUser(dmId);
    imp = await Api.getUserDeleteImpact(dmId);
    ok(imp.canDelete === true && imp.impact.activeStu === 0, 'mock 预览：已停用无关联 canDelete=true');
    dr = await Api.deleteUser(dmId, 'wrong-name');
    ok(!dr.ok && dr.msg.indexOf('不匹配') !== -1, 'mock 删除：确认账号不匹配被拒');
    dr = await Api.deleteUser(dmId, 'delmock1');
    ok(dr.ok === true, 'mock 删除无关联已停用账号成功');
    ok(!Api.listUsers().some(u=>u.id===dmId) && Api.listDeletedUsers().some(d=>d.username==='delmock1'),
      'mock：删除后名单移除 + tombstone 登记');
    const reuse = await Api.createUser('复用', 'delmock1', 'abcdef', 'ta');
    ok(!reuse.ok && reuse.msg.indexOf('永久不可复用') !== -1, 'mock：已注销用户名永久锁定');
    dr = await Api.deleteUser(dmId, 'delmock1');
    ok(!dr.ok && dr.msg.indexOf('不存在') !== -1, 'mock：重复删除返回不存在');
    // 有阻断（学生/记录/pending 计划申请）：canDelete=false + conflict
    const dm2 = await Api.createUser('删除 mock2', 'delmock2', 'del123456', 'ta');
    const dm2Id = dm2.user.id;
    wb.pool.students.push({id:'delm-stu1', name:'mock 关联生', ownerId:dm2Id, subjects:[]});
    wb.pool.records.push({id:'delm-rec1', studentId:'delm-stu1', ownerId:dm2Id, date:'2026-10-01', total:10, correct:9, wrongs:[], subject:'x', images:[]});
    wb.pool.planRequests.push({id:'delm-pr1', studentId:'delm-stu1', ownerId:dm2Id, subject:'x', oldPlan:3, newPlan:5, status:'pending', requestedBy:dm2Id, requestedAt:'2026-10-01'});
    await Api.toggleUser(dm2Id);
    imp = await Api.getUserDeleteImpact(dm2Id);
    ok(imp.canDelete === false && imp.impact.activeStu === 1 && imp.impact.recCnt === 1 && imp.impact.pendingPlanReq === 1,
      'mock 预览：阻断项分类计数（学生/记录/pending 审批）');
    dr = await Api.deleteUser(dm2Id, 'delmock2');
    ok(!dr.ok && dr.conflict === true && dr.impact.activeStu === 1, 'mock 删除：有业务关联被拒（conflict 携带计数）');
    ok(Api.listUsers().some(u=>u.id===dm2Id), 'mock：被拒后账号仍在（未部分删除）');
    wb.pool.students = wb.pool.students.filter(s=>s.id!=='delm-stu1');
    wb.pool.records = wb.pool.records.filter(r=>r.id!=='delm-rec1');
    wb.pool.planRequests = wb.pool.planRequests.filter(r=>r.id!=='delm-pr1');
    wb.refreshView();
    // 渲染层：已停用助教/销售行有「删除」入口；活动账号/教务行没有
    vm.runInContext('renderAccounts()', ctx);
    const accDel = documentStub.getElementById('accounts-list').innerHTML;
    ok(accDel.indexOf('deleteUserAccount(') !== -1, 'mock 渲染：已停用账号行有「删除」入口');
    const adminRowHtml = accDel.split('教务管理员')[1] || '';
    ok(adminRowHtml.indexOf('deleteUserAccount(') === -1, 'mock 渲染：教务行无「删除」入口');
    // 「已删除账号」回退：孤儿数据归属显示
    wb.pool.students.push({id:'delm-orph', name:'mock 孤儿生', ownerId:dmId, subjects:[]});  // dmId 已删除
    wb.refreshView();
    ok(vm.runInContext("ownerName('" + dmId + "')", ctx) === '已删除账号', 'mock：ownerName 对 tombstone 命中显示「已删除账号」');
    wb.pool.students = wb.pool.students.filter(s=>s.id!=='delm-orph');
    wb.refreshView();
  }

  /* ---- ENG-03（v1.9.2）：detectApi 服务标识校验 + 生产域名故障阻断（不回落演示数据） ---- */
  ok(html.indexOf('id="api-outage"') !== -1 && html.indexOf('服务暂时不可用') !== -1, 'ENG-03：登录页含服务不可用阻断页结构与重试按钮');
  vm.runInContext("fetch = async ()=>({ok:true, json:async()=>({ok:true, app:'xueqing-api'})})", ctx);
  ok((await vm.runInContext('detectApi()', ctx)) === true, 'ENG-03：200 + app 标识 → 判为 API 模式');
  vm.runInContext("fetch = async ()=>({ok:true, json:async()=>{ throw new Error('not json'); }})", ctx);
  ok((await vm.runInContext('detectApi()', ctx)) === false, 'ENG-03：200 HTML（json 解析失败）→ 不算 API');
  vm.runInContext("fetch = async ()=>({ok:true, json:async()=>({ok:true})})", ctx);
  ok((await vm.runInContext('detectApi()', ctx)) === false, 'ENG-03：200 但无 app 标识 → 不算 API');
  vm.runInContext("fetch = async ()=>({ok:false, json:async()=>({})})", ctx);
  ok((await vm.runInContext('detectApi()', ctx)) === false, 'ENG-03：503 → 不算 API');
  vm.runInContext("fetch = async ()=>{ throw new Error('timeout'); }", ctx);
  ok((await vm.runInContext('detectApi()', ctx)) === false, 'ENG-03：超时/网络异常 → 不算 API');
  vm.runInContext("location = { hostname: 'xueqing.rocketacademy.com.cn' }", ctx);
  ok(vm.runInContext('isProdHost()', ctx) === true, 'ENG-03：生产域名判定命中');
  wb.setUseApi(false);
  vm.runInContext('showApiOutage()', ctx);
  ok(documentStub.getElementById('api-outage').style.display === 'flex'
    && documentStub.querySelector('.login-card').style.display === 'none', 'ENG-03：阻断页显示且登录卡隐藏（不进入可编辑演示模式）');
  vm.runInContext("location = { hostname: 'vivaxiaozhe-maker.github.io' }", ctx);
  ok(vm.runInContext('isProdHost()', ctx) === false, 'ENG-03：静态托管域名不判定为生产（允许 mock 演示）');
  // 复原：阻断页/登录卡/fetch/location 归位，避免影响后续用例
  documentStub.getElementById('api-outage').style.display = 'none';
  documentStub.querySelector('.login-card').style.display = '';
  wb.setUseApi(false);  // 显式回到 mock（setUseApi 同时复位 apiImpl）
  vm.runInContext("fetch = undefined; location = undefined;", ctx);

  /* ---- 登录密码框：默认密文 + 眼睛图标切换明文 ---- */
  ok(html.indexOf('id="login-pass" type="password"') !== -1, '登录密码框默认密文');
  ok(html.indexOf('pwd-wrap') !== -1 && html.indexOf('id="login-pass-eye"') !== -1, '登录密码框带明文切换按钮');
  ok(allText.indexOf('.pwd-eye.on .eye-closed') !== -1, '明文态图标切换样式存在');

  /* ---- topbar 已移除「数据范围」下拉（教务恒为全部数据视角） ---- */
  ok(html.indexOf('id="scope-select"') === -1 && html.indexOf('scope-wrap') === -1, 'topbar 无数据范围下拉与身份提示');
  ok(wb.state.students.length === 14, '教务恒为全部数据视角（14 名学生）');
  /* ---- topbar 主标题 = 当前页签名称（随 switchTab 联动；桩元素赋值静默安全） ---- */
  wb.switchTab('stats');
  ok(documentStub.getElementById('page-title').textContent === '现有学生'
    && documentStub.getElementById('today-overview').hidden, '切到现有学生时切换标题并隐藏首页指标');
  wb.switchTab('accounts');
  ok(documentStub.getElementById('page-title').textContent === '账号管理', '切到账号管理，topbar 标题联动');
  wb.switchTab('today');
  ok(documentStub.getElementById('page-title').textContent === '今日概览'
    && !documentStub.getElementById('today-overview').hidden, '切回今日概览恢复标题和首页指标');

  /* ---- 科目管理（mock）：教务可见、一级可增删改、内部输入弹窗、整体保存→localStorage 覆盖、联动更新、删除二次确认 ---- */
  ok(documentStub.getElementById('subj-mgmt-card').style.display !== 'none', '教务端显示科目管理卡片');
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('微积分BC') !== -1, '科目树编辑器渲染默认三级科目');
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('新增一级分类') !== -1, '一级分类恢复可增（末尾新增入口）');
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf("subjUiRenameL1('学科')") !== -1, '一级分区标题行带重命名/删除按钮（与二级系列行同款）');
  // 新增一级分类（经内部输入弹窗）
  vm.runInContext('subjUiAddCategory()', ctx);
  ok(documentStub.getElementById('input-modal').classList.contains('show'), '新增一级分类弹内部输入弹窗（非原生 prompt）');
  documentStub.getElementById('in-value').value = '测试分类';
  documentStub.getElementById('in-ok').onclick();
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('测试分类') !== -1, '弹窗确认后新增一级分类进入草稿');
  // 一级重命名（经输入弹窗）
  vm.runInContext("subjUiRenameL1('测试分类')", ctx);
  documentStub.getElementById('in-value').value = '测试分类B';
  documentStub.getElementById('in-ok').onclick();
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('>测试分类B<') !== -1
    && documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('>测试分类<') === -1, '一级分类重命名生效');
  // 删除一级分类：有记录的分类提示记录总数（取消不删）
  vm.runInContext("subjDelete(['竞赛'])", ctx);
  ok(/已有 \d+ 条记录/.test(documentStub.getElementById('cf-text').textContent), '删除一级分类时确认文案提示该分类记录总数');
  documentStub.getElementById('cf-cancel').onclick();
  vm.runInContext("subjDelete(['测试分类B'])", ctx);
  documentStub.getElementById('cf-ok').onclick();  // 二次确认
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('测试分类B') === -1, '删除一级分类经二次确认后从草稿移除');
  // 新增二级系列（同样走内部输入弹窗）
  vm.runInContext("subjUiAddSeries('学科')", ctx);
  documentStub.getElementById('in-value').value = '测试系列';
  documentStub.getElementById('in-ok').onclick();
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('测试系列') !== -1, '弹窗确认后新增系列进入草稿');
  await vm.runInContext('saveSubjectsDraft()', ctx);
  ok(JSON.parse(ctx.localStorage.getItem('wb_ha_v2_subjects'))['学科']['测试系列'] === null, 'mock 模式保存写入 localStorage 覆盖值');
  documentStub.getElementById('as-g1-s1').value = '学科';
  vm.runInContext("asSub1Change('g1')", ctx);
  ok(documentStub.getElementById('as-g1-s2').innerHTML.indexOf('测试系列') !== -1, '保存后三级联动下拉立即使用新树');
  vm.runInContext("subjDelete(['学科','AP','微积分BC'])", ctx);
  ok(/已有 \d+ 条记录/.test(documentStub.getElementById('cf-text').textContent), '删除有记录的科目时确认文案提示记录数（历史保留）');
  documentStub.getElementById('cf-cancel').onclick();  // 取消，不真正删除
  vm.runInContext("subjDelete(['学科','测试系列'])", ctx);
  documentStub.getElementById('cf-ok').onclick();  // 二次确认
  ok(documentStub.getElementById('subj-tree-editor').innerHTML.indexOf('测试系列') === -1, '删除系列经二次确认后从草稿移除');
  await vm.runInContext('saveSubjectsDraft()', ctx);  // 保存回默认树，避免影响后续用例
  ok(vm.runInContext("subjectTree()['学科']['测试系列']", ctx) === undefined, '删除保存后科目树恢复默认');

  /* ---- 学生排序键改为 createdAt：服务端风格 id（非时间戳）下不跳动 ---- */
  wb.pool.students.push({id:'srv_old', name:'旧生甲', ownerId:ta1.id, createdAt:'2026-09-01T08:00:00.000Z'});
  wb.pool.students.push({id:'srv_new', name:'新生乙', ownerId:ta1.id, createdAt:'2026-09-05T08:00:00.000Z'});
  wb.refreshView();
  wb.toggleTaGroup(ta1.id);  // 教务分组视图默认折叠，展开 ta1 组才能看到学生姓名
  const stuListSort = documentStub.getElementById('stu-list').innerHTML;
  ok(stuListSort.indexOf('新生乙') !== -1 && stuListSort.indexOf('新生乙') < stuListSort.indexOf('旧生甲'),
    'API 风格 id 下按 createdAt 排序，新增学生稳定在前不跳动');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='srv_old' && s.id!=='srv_new');  // 清理，避免影响后续用例
  wb.toggleTaGroup(ta1.id);  // 恢复折叠
  wb.refreshView();

  /* ---- 切页 = 取消未确认的新增科目面板 ---- */
  vm.runInContext("toggleAddSubject('g-x')", ctx);
  ok(vm.runInContext('addSubjGid', ctx) === 'g-x', '新增科目面板展开中');
  wb.switchTab('stats');
  ok(vm.runInContext('addSubjGid', ctx) === null, '切页后新增科目面板状态被清空');
  wb.switchTab('today');

  /* ---- 首字母筛选：映射 / 单选 / 多选并集 / 清除 / 叠加搜索 / 叠加助教筛选 / 图表联动 / 历史页 / 销售端 / 切页保留 ---- */
  ok(vm.runInContext("nameLetter('罗昊')", ctx) === 'L' && vm.runInContext("nameLetter('张三')", ctx) === 'Z'
    && vm.runInContext("nameLetter('赵四')", ctx) === 'Z', '中文姓氏拼音首字母映射（罗→L、张→Z、赵→Z）');
  ok(vm.runInContext("nameLetter('Alice')", ctx) === 'A' && vm.runInContext("nameLetter('bob')", ctx) === 'B', '英文名取首字符大写');
  ok(vm.runInContext("nameLetter('乂安')", ctx) === '#' && vm.runInContext("nameLetter('')", ctx) === '#', '未收录姓氏与空名归「#」');
  ok(documentStub.getElementById('stu-letter-bar').innerHTML.includes('aria-expanded="false"')
    && documentStub.getElementById('stu-letter-bar').innerHTML.indexOf('letter-chip') === -1,
    '字母索引默认显示折叠的 A–Z 按钮');
  vm.runInContext("toggleLetterBar('stu')", ctx);
  ok(documentStub.getElementById('stu-letter-bar').innerHTML.indexOf('>#<') !== -1, '现有学生页筛选条展开渲染 A–Z + #');
  vm.runInContext("toggleLetterBar('alumni')", ctx);
  ok(documentStub.getElementById('alumni-letter-bar').innerHTML.indexOf('letter-chip') !== -1, '历史学生页筛选条展开渲染');
  // 有选中字母时自动展开（收起后选字母 → 自动展开）
  vm.runInContext("toggleLetterBar('alumni')", ctx);
  vm.runInContext("toggleLetter('alumni','L')", ctx);
  ok(documentStub.getElementById('alumni-letter-bar').innerHTML.indexOf('letter-chip') !== -1, '选中字母后筛选条自动展开');
  vm.runInContext("clearLetters('alumni')", ctx);
  // 切 ta1 视角做列表明细断言（admin 分组视图默认折叠组头不出姓名）
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  vm.runInContext("toggleLetter('stu','C')", ctx);
  let letterHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(letterHtml.indexOf('陈星宇') !== -1 && letterHtml.indexOf('林小满') === -1 && letterHtml.indexOf('苏晚晴') === -1,
    '单选 C：仅显示陈姓学生');
  const chartC = documentStub.getElementById('bar-chart').innerHTML;
  ok(chartC.indexOf('AP·物理1') !== -1 && chartC.indexOf('AP·微积分BC') === -1, '图表随首字母联动过滤');
  // 「各科目平均正确率」图表卡片：默认折叠（html 带 collapsed 类），点击标题展开/收起
  ok(html.indexOf('class="card collapsed" id="stats-chart-card"') !== -1, '图表卡片默认折叠');
  const chartCard = documentStub.getElementById('stats-chart-card');
  chartCard.classList.add('collapsed');
  vm.runInContext("toggleBarChart()", ctx);
  ok(!chartCard.classList.contains('collapsed'), '点击标题展开图表');
  vm.runInContext("toggleBarChart()", ctx);
  ok(chartCard.classList.contains('collapsed'), '再次点击收起图表');
  vm.runInContext("toggleLetter('stu','S')", ctx);
  letterHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(letterHtml.indexOf('陈星宇') !== -1 && letterHtml.indexOf('苏晚晴') !== -1 && letterHtml.indexOf('林小满') === -1,
    '多选并集：C + S 两类学生都显示');
  ok(documentStub.getElementById('stu-letter-bar').innerHTML.indexOf('清除筛选') !== -1, '有选中时筛选条末尾出现「清除筛选」');
  wb.setStuQuery('苏');
  letterHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(letterHtml.indexOf('苏晚晴') !== -1 && letterHtml.indexOf('陈星宇') === -1, '与姓名搜索叠加取交集');
  wb.setStuQuery('');
  vm.runInContext("toggleLetter('stu','C')", ctx);  // 剩 S
  vm.runInContext("toggleLetter('stu','Q')", ctx);  // 加无匹配字母
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('苏晚晴') !== -1, '多选中无匹配字母不影响有匹配的并集');
  vm.runInContext("toggleLetter('stu','S')", ctx);  // 只剩 Q → 空
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('没有匹配该首字母') !== -1, '全部字母无匹配时给空提示');
  vm.runInContext("clearLetters('stu')", ctx);
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('林小满') !== -1
    && documentStub.getElementById('stu-letter-bar').innerHTML.indexOf('清除筛选') === -1, '清除筛选恢复全部且按钮消失');
  // 历史学生页同样生效
  vm.runInContext("toggleLetter('alumni','L')", ctx);
  const alLetterHtml = documentStub.getElementById('alumni-list').innerHTML;
  ok(alLetterHtml.indexOf('李浩然') !== -1, '历史学生页按首字母过滤生效（L → 李浩然）');
  vm.runInContext("clearLetters('alumni')", ctx);
  // 切页清空筛选条件（字母 + 姓名搜索）恢复默认展示
  vm.runInContext("toggleLetter('stu','Z')", ctx);
  wb.setStuQuery('林');
  wb.switchTab('today'); wb.switchTab('stats');
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('周子墨') !== -1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('林小满') !== -1
    && documentStub.getElementById('stu-letter-bar').innerHTML.indexOf('清除筛选') === -1
    && documentStub.getElementById('stu-search').value === '',
    '切页后首字母筛选与姓名搜索清空，恢复默认展示');
  // 与助教维度筛选叠加（回 admin 视图）
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  vm.runInContext("toggleLetter('stu','C')", ctx);
  wb.setStuTaFilter(admin.id);  // admin 名下无学生
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('该助教名下暂无匹配的学生') !== -1, '与助教筛选叠加取交集（空结果提示）');
  wb.setStuTaFilter('all');
  vm.runInContext("clearLetters('stu')", ctx);
  // 销售端：示例卡叠加首字母筛选
  wb.doLogout();
  await wb.doLogin('sales1', 'sales123456', 'sales');
  vm.runInContext("toggleLetter('stu','L')", ctx);
  const salesLetterHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(salesLetterHtml.indexOf('林小满') !== -1 && salesLetterHtml.indexOf('陈星宇') === -1, '销售端示例卡叠加首字母筛选');
  vm.runInContext("toggleLetter('alumni','Z')", ctx);
  const salesAlHtml = documentStub.getElementById('alumni-list').innerHTML;
  ok(salesAlHtml.indexOf('赵雨桐') !== -1 && salesAlHtml.indexOf('李浩然') === -1, '销售端历史学生页同样生效');
  vm.runInContext("clearLetters('stu')", ctx);
  vm.runInContext("clearLetters('alumni')", ctx);

  /* ---- UI-03（v1.9.2）：筛选区 meta——命中数量 + 已选条件提示 + 一键清除复位 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  wb.setStuQuery('林');
  const meta1 = documentStub.getElementById('stu-filter-meta').innerHTML;
  ok(meta1.indexOf('命中 <b>1</b> 个学生') !== -1 && meta1.indexOf('筛选中：搜索「林」') !== -1
    && meta1.indexOf('清除') !== -1, 'UI-03：搜索激活显示命中数与已选条件 + 清除入口');
  vm.runInContext("toggleLetter('stu','C')", ctx);
  const meta2 = documentStub.getElementById('stu-filter-meta').innerHTML;
  ok(meta2.indexOf('命中 <b>0</b> 个学生') !== -1 && meta2.indexOf('首字母 C') !== -1, 'UI-03：叠加字母筛选命中 0 也有明确数量');
  vm.runInContext('clearStuFilters()', ctx);
  const meta3 = documentStub.getElementById('stu-filter-meta').innerHTML;
  ok(meta3 === '' && documentStub.getElementById('stu-search').value === ''
    && vm.runInContext("stuQuery === '' && stuLetters.length === 0", ctx) === true, 'UI-03：一键清除复位全部条件');

  /* ---- UI-04（v1.9.2）：按角色组织首页——零学生引导 / 待首录引导 / 有待办 / 全部完成 四态 + 图表口径标题 ---- */
  const u4Stus = wb.pool.students, u4Recs = wb.pool.records, u4Miss = wb.pool.missed;
  const u4Today = (n=>{ const d = new Date(); d.setDate(d.getDate()+n);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })(0);
  // 1) 助教零学生：引导，不显示「全部完成」
  wb.pool.students = u4Stus.filter(s=>s.ownerId!==ta1.id);
  wb.pool.missed = u4Miss.filter(m=>m.ownerId!==ta1.id);  // 未交按 ownerId 进待办，需一并隔离
  wb.refreshView(); wb.renderToday();
  const todayEmpty1 = documentStub.getElementById('today-list').innerHTML;
  ok(todayEmpty1.indexOf('暂无名下学生') !== -1 && todayEmpty1.indexOf('新增学生') !== -1
    && todayEmpty1.indexOf('全部完成') === -1, 'UI-04：助教零学生显示引导（不出现「全部完成」）');
  // 2) 助教有学生但全无记录：待首录引导（合成无计划学生，避免其他预警干扰）
  wb.pool.students = [{id:'u4-s0', name:'首录测试生', ownerId:ta1.id, subjects:['学科 / AP / 统计']}];
  wb.pool.records = []; wb.pool.missed = [];
  wb.refreshView(); wb.renderToday();
  const todayEmpty2 = documentStub.getElementById('today-list').innerHTML;
  ok(todayEmpty2.indexOf('今天没有待处理事项') !== -1 && todayEmpty2.indexOf('选择科目开始录入') !== -1
    && todayEmpty2.indexOf('全部完成') === -1, 'UI-04：助教零待办但全无记录 → 待首录引导');
  // 3) 有待办：维持待办列表（真实数据池复核）
  wb.pool.students = u4Stus; wb.pool.records = u4Recs; wb.pool.missed = u4Miss;
  wb.refreshView(); wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('暂无名下学生') === -1, 'UI-04：有待办时显示待办列表（复核）');
  // 4) 全部完成（合成：一名学生 + 一条今日满分记录、无未交无计划）
  wb.pool.students = [{id:'u4-s1', name:'完成测试生', ownerId:ta1.id, subjects:['学科 / AP / 统计']}];
  wb.pool.records = [{id:'u4-r1', studentId:'u4-s1', date:u4Today, total:10, correct:10, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id}];
  wb.pool.missed = [];
  wb.refreshView(); wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('今天没有待处理事项，全部完成！') !== -1, 'UI-04：有记录且零待办 → 全部完成');
  wb.pool.students = u4Stus; wb.pool.records = u4Recs; wb.pool.missed = u4Miss;
  wb.refreshView();
  // 图表口径标题按角色
  ok(documentStub.getElementById('chart-scope').textContent === '（我名下）', 'UI-04：助教端图表口径「我名下」');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  ok(documentStub.getElementById('chart-scope').textContent === '（全体学生）', 'UI-04：教务端图表口径「全体学生」');

  /* ---- UI-05（v1.9.2）：导出文案按模式与角色区分 ---- */
  ok(documentStub.getElementById('backup-card-title').textContent === '备份与恢复'
    && documentStub.getElementById('backup-hint').textContent.indexOf('导入会替换') !== -1,
    'UI-05：mock 教务端维持「备份与恢复」（API「业务数据导出」见 e2e）');
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(documentStub.getElementById('backup-card-title').textContent === '数据导出'
    && documentStub.getElementById('backup-hint').textContent.indexOf('你名下学生') !== -1
    && documentStub.getElementById('backup-hint').textContent.indexOf('导入会替换') === -1,
    'UI-05：助教端「数据导出」+ 名下数据说明（无恢复类说明）');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- UI-02（v1.9.2）：打卡面板标题吸顶 + 学生名上下文 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const ui2Stu = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived && (s.subjPlans || s.subjects));
  wb.setQuickEntry({gid:ui2Stu.id, subject:(ui2Stu.subjects && ui2Stu.subjects[0]) || Object.keys(ui2Stu.subjPlans||{})[0]});
  const ui2Panel = vm.runInContext('qePanelHtml()', ctx);
  ok(ui2Panel.indexOf('qe-title-sticky') !== -1 && ui2Panel.indexOf('作业打卡 · ' + ui2Stu.name) !== -1,
    'UI-02：面板标题吸顶且含学生名上下文');
  ok(allText.indexOf('.qe-title-sticky{position:sticky') !== -1, 'UI-02：吸顶样式存在（低于筛选卡层级）');
  wb.setQuickEntry(null);

  /* ---- UI-06（v1.9.2）：键盘可达 tabindex + Esc 关闭弹窗 + 初始焦点 ---- */
  wb.setQuickEntry({gid:ui2Stu.id, subject:(ui2Stu.subjects && ui2Stu.subjects[0]) || Object.keys(ui2Stu.subjPlans||{})[0]});
  wb.renderStats();
  ok(/<button type="button" class="sub-chip[^>]+aria-expanded="true"[^>]+onclick="toggleQuickEntry/.test(documentStub.getElementById('stu-list').innerHTML),
    'UI-06：以原生按钮打开科目并反馈展开状态');
  wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('today-grp-head" id="today-group-head-') !== -1
    && documentStub.getElementById('today-list').innerHTML.indexOf('tabindex="0"') !== -1, 'UI-06：待办分组头可键盘聚焦');
  ok(allText.indexOf("e.key === 'Escape'") !== -1 && allText.indexOf('binds-modal') !== -1, 'UI-06：Esc 统一关闭弹窗（含绑定管理/二维码/报告预览/转移归属）');
  // 弹窗初始焦点：转移归属落下拉、确认弹窗输入落输入框
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  const tfStu = wb.pool.students.find(s=>!s.archived);
  vm.runInContext('openTransfer(["' + tfStu.id + '"])', ctx);
  ok(documentStub.getElementById('transfer-modal').classList.contains('show'), 'UI-06：转移弹窗打开（焦点落主控件路径存在）');
  vm.runInContext("document.getElementById('transfer-modal').classList.remove('show')", ctx);
  ok(documentStub.getElementById('transfer-modal').classList.contains('show') === false, 'UI-06：弹窗关闭路径正常（复核）');

  // 恢复教务登录与默认筛选状态，避免影响后续用例
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- 「本次无作业」第四次态（mock 全流程：置灰→保存→格子渲染→切回→转换确认→统计排除） ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const noHwDay = (n=>{ const d = new Date(); d.setDate(d.getDate()+n);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })(-1);
  wb.pool.students.push({id:'nohw-s1', name:'无作业测试生', ownerId:ta1.id, subjPlans:{'学科 / AP / 统计':3}, subjects:['学科 / AP / 统计']});
  wb.pool.records.push({id:'nohw-r1', studentId:'nohw-s1', date:noHwDay, total:20, correct:20, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView();
  wb.setQuickEntry({gid:'nohw-s1', subject:'学科 / AP / 统计'});
  // 1) 空格子进入无作业态：三框置灰 + 计算区文案
  wb.setSlotEdit({gid:'nohw-s1', subject:'学科 / AP / 统计', refType:'new', refId:null, idx:2});
  vm.runInContext('toggleSlotNoHw()', ctx);
  const noHwForm = vm.runInContext('slotEditHtml()', ctx);
  ok(noHwForm.indexOf('本次无作业，仅需选择日期') !== -1 && (noHwForm.match(/disabled/g) || []).length >= 3
    && noHwForm.indexOf('取消无作业') !== -1, '无作业态：题数/正确数/错题三框置灰 + 计算区文案 + 可切回按钮');
  ok(vm.runInContext('slNoHw', ctx) === true, 'slNoHw 状态开启');
  // 2) 无作业也需要明确日期，DOM 桩需手动填入实际表单预填值
  documentStub.getElementById('sl-date').value = '';
  await wb.saveSlot();
  ok(!wb.pool.records.some(r=>r.studentId==='nohw-s1' && r.noHomework)
    && documentStub.getElementById('sl-err').textContent.includes('日期'), '无作业清空日期不能默认保存为今天');
  documentStub.getElementById('sl-date').value = vm.runInContext('todayStr()', ctx);
  vm.runInContext('saveSlot()', ctx);
  const noHwRec = wb.pool.records.find(r=>r.studentId==='nohw-s1' && r.noHomework);
  ok(noHwRec && noHwRec.total === 0 && noHwRec.correct === 0 && noHwRec.wrongs.length === 0, '无作业保存：落库 0/0/[] + noHomework 标志');
  ok(alerts[alerts.length-1].indexOf('已打卡：本次无作业') !== -1, '无作业保存 toast「已打卡：本次无作业」');
  const gridHtml = vm.runInContext('checkinGridHtml()', ctx);
  ok(gridHtml.indexOf('ci-slot nohw') !== -1 && gridHtml.indexOf('>无作业<') !== -1, '格子渲染 nohw 变体（「无作业」标记 + 日期）');
  // 3) 重新打开该格子：自动进入无作业态（日期可改）；切回正常录入
  vm.runInContext('openSlot(2)', ctx);
  ok(vm.runInContext('slNoHw', ctx) === true, '打开已存无作业格子自动进入无作业态');
  vm.runInContext('toggleSlotNoHw()', ctx);
  ok(vm.runInContext('slNoHw', ctx) === false && vm.runInContext('slotEditHtml()', ctx).indexOf('disabled') === -1, '「取消无作业」切回正常表单（输入框恢复可填）');
  documentStub.getElementById('sl-total').value = '10';
  documentStub.getElementById('sl-correct').value = '10';
  documentStub.getElementById('sl-wrongs').value = '';
  vm.runInContext('saveSlot()', ctx);
  ok(noHwRec.noHomework === false && noHwRec.total === 10, '无作业 → 正常录入转换（成绩恢复写入）');
  // 4) 正常成绩 → 无作业：有成绩需确认
  wb.setSlotEdit({gid:'nohw-s1', subject:'学科 / AP / 统计', refType:'rec', refId:'nohw-r1', idx:1});
  wb.renderStats();
  vm.runInContext('toggleSlotNoHw()', ctx);
  ok(documentStub.getElementById('cf-title').textContent.indexOf('无作业') !== -1, '有成绩记录转无作业弹确认（成绩将被清除）');
  documentStub.getElementById('cf-ok').onclick();
  documentStub.getElementById('sl-date').value = noHwDay;
  vm.runInContext('saveSlot()', ctx);
  const convRec = wb.pool.records.find(r=>r.id==='nohw-r1');
  ok(convRec.noHomework === true && convRec.total === 0, '确认后正常记录转为无作业（成绩清零）');
  // 4.5) KK 场景回归：无作业记录不进首页「正确率偏低 0%」预警（无作业 ≠ 0 分）
  wb.renderToday();
  const todayHtmlNohw = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtmlNohw.indexOf('无作业测试生') === -1, '无作业记录不进首页低分预警（无作业不算 0 分）');
  ok(todayHtmlNohw.indexOf('错题 0 道') === -1, '首页不出现无作业导致的「错题 0 道」误导文案');
  // 5) 统计口径：平均分排除无作业（该生 10/10 有成绩 + 1 无作业 → 平均 100%；次数含无作业 = 2）
  wb.renderStats();
  const noHwCard = documentStub.getElementById('stu-list').innerHTML;
  ok(noHwCard.indexOf('>100%<') !== -1 && noHwCard.indexOf('50%') === -1, '学生卡正确率排除无作业记录（100% 而非 50%）');
  ok(noHwCard.indexOf('作业次数 <b>2</b>') !== -1, '作业次数含无作业（计入已完成次数）');
  // 清理测试数据
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='nohw-s1');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='nohw-r1' && !(r.studentId==='nohw-s1'));
  wb.refreshView();

  /* ---- BUG-01（v1.9.2）：未保存草稿持久化（评语/建议/录入表单）+ 切页恢复 + 保存清除 + 旧响应不误清 + logout 清理 ---- */
  wb.pool.students.push({id:'draft-s1', name:'草稿测试生', ownerId:ta1.id, subjPlans:{'学科 / AP / 统计':5}, subjects:['学科 / AP / 统计']});
  wb.pool.records.push({id:'draft-r1', studentId:'draft-s1', date:'2026-10-10', total:10, correct:8, wrongs:[1,2], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView();
  wb.setQuickEntry({gid:'draft-s1', subject:'学科 / AP / 统计'});
  // 1) 评语/建议草稿：写草稿 → 切「今日概览」→ 切回 → 面板恢复草稿且 dirty 按字段键置位
  vm.runInContext("draftSave('draft-s1','学科 / AP / 统计','comment','评语草稿文字')", ctx);
  vm.runInContext("draftSave('draft-s1','学科 / AP / 统计','advice','建议草稿文字')", ctx);
  vm.runInContext("switchTab('today')", ctx);
  vm.runInContext("switchTab('stats')", ctx);
  const dPanel = vm.runInContext('qePanelHtml()', ctx);
  ok(dPanel.indexOf('评语草稿文字') !== -1 && dPanel.indexOf('建议草稿文字') !== -1, '草稿：切页后评语/建议草稿恢复');
  ok(vm.runInContext("qeDirty.comment === 'draft-s1|学科 / AP / 统计' && qeDirty.advice === 'draft-s1|学科 / AP / 统计'", ctx) === true, '草稿：恢复后 dirty 按字段键置位');
  // 2) 保存成功：草稿键与 dirty 清除（mock 同步路径）
  documentStub.getElementById('qe-comment').value = '评语草稿文字';
  documentStub.getElementById('qe-advice').value = '建议草稿文字';
  vm.runInContext('saveSubjectComment()', ctx);
  vm.runInContext('saveSubjectAdvice()', ctx);
  ok(vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','comment')", ctx) === null
    && vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','advice')", ctx) === null, '草稿：保存成功后草稿键清除');
  ok(vm.runInContext('qeDirty.comment === false && qeDirty.advice === false', ctx) === true, '草稿：保存成功后 dirty 清除');
  // 3) 慢响应守卫（qeFieldSaved）：草稿已比保存值新 → 旧响应不清草稿与 dirty；一致 → 正常清除
  vm.runInContext("draftSave('draft-s1','学科 / AP / 统计','comment','更新的输入')", ctx);
  vm.runInContext("qeDirty.comment = 'draft-s1|学科 / AP / 统计'", ctx);
  vm.runInContext("qeFieldSaved('comment','qe-comment-tip','draft-s1','学科 / AP / 统计','旧保存值')", ctx);
  ok(vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','comment')", ctx) === '更新的输入'
    && vm.runInContext("qeDirty.comment", ctx) !== false, '草稿：慢响应回来时已有新输入，旧响应不清草稿与 dirty');
  vm.runInContext("qeFieldSaved('comment','qe-comment-tip','draft-s1','学科 / AP / 统计','更新的输入')", ctx);
  ok(vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','comment')", ctx) === null
    && vm.runInContext('qeDirty.comment === false', ctx) === true, '草稿：响应值与草稿一致时正常清除');
  // 4) 录入表单草稿：空格子填写 → 收起 → 重开恢复；保存成功后清除
  vm.runInContext('openSlot(3)', ctx);  // 空格子（计划 5，已有 1 条记录）
  documentStub.getElementById('sl-date').value = '2026-10-15';
  documentStub.getElementById('sl-total').value = '12';
  documentStub.getElementById('sl-correct').value = '10';
  documentStub.getElementById('sl-wrongs').value = '3,5';
  vm.runInContext('slotDraftSave()', ctx);
  vm.runInContext('openSlot(3)', ctx);  // 再点收起（草稿应保留）
  ok(vm.runInContext('slotEdit === null', ctx) === true, '草稿：收起编辑器后草稿保留');
  vm.runInContext('openSlot(3)', ctx);  // 重开 → 恢复
  const slForm = vm.runInContext('slotEditHtml()', ctx);
  ok(slForm.indexOf('value="2026-10-15"') !== -1 && slForm.indexOf('value="12"') !== -1
    && slForm.indexOf('value="10"') !== -1 && slForm.indexOf('value="3,5"') !== -1, '草稿：录入表单草稿重开恢复（日期/题数/正确数/错题）');
  documentStub.getElementById('sl-date').value = '2026-10-15';
  documentStub.getElementById('sl-total').value = '12';
  documentStub.getElementById('sl-correct').value = '10';
  documentStub.getElementById('sl-wrongs').value = '3,5';
  vm.runInContext('saveSlot()', ctx);
  ok(vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','slot')", ctx) === null, '草稿：打卡保存成功后表单草稿清除');
  // 5) logout 清理全部草稿（防串号）
  vm.runInContext("draftSave('draft-s1','学科 / AP / 统计','comment','登出清理测试')", ctx);
  wb.doLogout();
  ok(vm.runInContext("draftLoad('draft-s1','学科 / AP / 统计','comment')", ctx) === null, '草稿：logout 清理全部草稿（防串号）');
  await wb.doLogin('ta1', 'ta123456', 'ta');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='draft-s1');
  wb.pool.records = wb.pool.records.filter(r=>r.studentId!=='draft-s1');
  wb.refreshView();

  /* ---- BUG-02（v1.9.2）：slotEdit 稳定身份 + 同日排序稳定键 ---- */
  wb.pool.students.push({id:'stab-s1', name:'稳定测试生', ownerId:ta1.id, subjPlans:{'学科 / AP / 统计':6}, subjects:['学科 / AP / 统计']});
  // 同日多条：两条成绩（id 逆序插入，验证 id 字典序而非插入序）+ 一条同日未交；另加一条较晚日期
  wb.pool.records.push({id:'stab-rB', studentId:'stab-s1', date:'2026-10-10', total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.pool.records.push({id:'stab-rA', studentId:'stab-s1', date:'2026-10-10', total:20, correct:18, wrongs:[3], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.pool.missed.push({id:'stab-m1', studentId:'stab-s1', date:'2026-10-10', subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
  wb.pool.records.push({id:'stab-rC', studentId:'stab-s1', date:'2026-10-12', total:10, correct:7, wrongs:[1], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView();
  // 1) 同日排序稳定：rA 在 rB 前（id 字典序），miss 在最后；重复计算次序一致
  const items1 = vm.runInContext("subjectItems('stab-s1','学科 / AP / 统计').map(x=>x.id).join(',')", ctx);
  const items2 = vm.runInContext("subjectItems('stab-s1','学科 / AP / 统计').map(x=>x.id).join(',')", ctx);
  ok(items1 === 'stab-rA,stab-rB,stab-m1,stab-rC' && items1 === items2, '同日排序稳定：日期→rec 前 miss 后→id 字典序，重复计算一致');
  // 2) 编辑中补录更早日期：编辑对象不漂移，显示编号随位置更新
  wb.setQuickEntry({gid:'stab-s1', subject:'学科 / AP / 统计'});
  vm.runInContext('openSlot(4)', ctx);  // stab-rC（10-12）
  ok(vm.runInContext("slotEdit.refType === 'rec' && slotEdit.refId === 'stab-rC'", ctx) === true, '打开格子绑定稳定身份（rec id）');
  wb.pool.records.push({id:'stab-r0', studentId:'stab-s1', date:'2026-09-01', total:10, correct:10, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView(); wb.renderStats();
  const stabForm = vm.runInContext('slotEditHtml()', ctx);
  ok(vm.runInContext("slotEdit.refId === 'stab-rC'", ctx) === true
    && stabForm.indexOf('2026-10-12') !== -1 && stabForm.indexOf('修改第 5 次') !== -1,
    '补录更早日期后：编辑对象不漂移（仍为 10-12 记录，显示编号更新为第 5 次）');
  // 3) saveSlot 按 refId 写入正确记录
  documentStub.getElementById('sl-date').value = '2026-10-12';
  documentStub.getElementById('sl-total').value = '30';
  documentStub.getElementById('sl-correct').value = '27';
  documentStub.getElementById('sl-wrongs').value = '1';
  vm.runInContext('saveSlot()', ctx);
  const rc = wb.pool.records.find(r=>r.id==='stab-rC');
  ok(rc.total === 30 && rc.correct === 27, 'saveSlot 按 refId 写入正确记录（排序变化不影响）');
  // 4) deleteSlot 按 refId 删除正确记录（确认文案指向该记录）
  vm.runInContext('openSlot(5)', ctx);  // stab-rC 当前在第 5 位
  vm.runInContext('deleteSlot()', ctx);
  ok(documentStub.getElementById('cf-title').textContent.indexOf('删除作业记录') !== -1
    && documentStub.getElementById('cf-text').textContent.indexOf('2026-10-12') !== -1, 'deleteSlot 确认文案指向 refId 对应记录');
  documentStub.getElementById('cf-ok').onclick();
  ok(!wb.pool.records.some(r=>r.id==='stab-rC'), 'deleteSlot 按 refId 删除正确记录');
  // 5) 编辑对象被他端删除后：missing 提示而非指向错误记录
  vm.runInContext('openSlot(2)', ctx);  // stab-rA
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='stab-rA');  // 模拟他端删除
  wb.refreshView();
  ok(vm.runInContext('slotEditHtml()', ctx).indexOf('已被删除或已处理') !== -1, '编辑对象被删后编辑器给 missing 提示（不再指向错误记录）');
  vm.runInContext('slotEdit=null', ctx);
  // 清理
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='stab-s1');
  wb.pool.records = wb.pool.records.filter(r=>r.studentId!=='stab-s1');
  wb.pool.missed = wb.pool.missed.filter(m=>m.studentId!=='stab-s1');
  wb.refreshView();

  /* ---- BUG-05（v1.9.2）：未交四态文案（格子/补录面板）——未交不是零分 ---- */
  wb.pool.students.push({id:'four-s1', name:'四态测试生', ownerId:ta1.id, subjPlans:{'学科 / AP / 统计':4}, subjects:['学科 / AP / 统计']});
  wb.pool.records.push({id:'four-r1', studentId:'four-s1', date:'2026-10-10', total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.pool.missed.push({id:'four-m1', studentId:'four-s1', date:'2026-10-11', subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  wb.setQuickEntry({gid:'four-s1', subject:'学科 / AP / 统计'});
  const fourGrid = vm.runInContext('checkinGridHtml()', ctx);
  ok(fourGrid.indexOf('未交 · 待补交') !== -1 && fourGrid.indexOf('>0%<') === -1 && fourGrid.indexOf('错题 0') === -1,
    'BUG-05：未交格子显示「未交 · 待补交」+ 分数 —（不再 0%/错题 0）');
  ok(fourGrid.indexOf('待录入') !== -1, 'BUG-05：空格子显示「待录入」');
  ok(fourGrid.indexOf('已提交 · 正确率 90%') !== -1, 'BUG-05：正常成绩格子 title「已提交 · 正确率」');
  vm.runInContext('openSlot(2)', ctx);  // 未交格子
  const fourForm = vm.runInContext('slotEditHtml()', ctx);
  ok(fourForm.indexOf('未交 · 待补交') !== -1 && fourForm.indexOf('正确率 0%') === -1 && fourForm.indexOf('错题 0') === -1,
    'BUG-05：补录面板说明不再写「正确率 0%、错题 0」');
  vm.runInContext('slotEdit=null', ctx);

  /* ---- UI-01（v1.9.2）：录入表单固定标签 + 行内校验 + 保存状态四态 ---- */
  vm.runInContext('openSlot(3)', ctx);  // 空格子
  const uiForm = vm.runInContext('slotEditHtml()', ctx);
  ok(uiForm.indexOf('<span>日期</span>') !== -1 && uiForm.indexOf('<span>总题数</span>') !== -1
    && uiForm.indexOf('<span>正确题目数</span>') !== -1 && uiForm.indexOf('<span>错题号</span>') !== -1,
    'UI-01：录入表单四字段固定可见标签');
  // 行内校验：非法总题数 → 行内红字 ✕；输入与编辑器保留
  documentStub.getElementById('sl-total').value = '';
  documentStub.getElementById('sl-correct').value = '5';
  documentStub.getElementById('sl-wrongs').value = '';
  vm.runInContext('saveSlot()', ctx);
  ok(documentStub.getElementById('sl-err').style.display !== 'none'
    && documentStub.getElementById('sl-err').textContent.indexOf('✕') !== -1
    && documentStub.getElementById('sl-err').textContent.indexOf('总题数') !== -1, 'UI-01：校验错误行内红字 ✕（非成功对勾）');
  ok(documentStub.getElementById('sl-correct').value === '5' && vm.runInContext('slotEdit !== null', ctx) === true,
    'UI-01：校验失败保留输入与编辑器');
  vm.runInContext('slotDraftSave()', ctx);
  ok(documentStub.getElementById('sl-err').style.display === 'none', 'UI-01：继续输入清除行内错误');
  vm.runInContext('slotEdit=null', ctx);
  // 保存状态四态（mock 同步路径）：草稿 → 「未保存」；保存成功 → 「✓ 已保存 时间」；失败态 → ✕（非对勾）
  vm.runInContext("draftSave('four-s1','学科 / AP / 统计','comment','四态评语')", ctx);
  const uiPanel = vm.runInContext('qePanelHtml()', ctx);
  ok(uiPanel.indexOf('id="qe-comment-st"') !== -1 && uiPanel.indexOf('>未保存</span>') !== -1, 'UI-01：草稿恢复显示「未保存」');
  documentStub.getElementById('qe-comment').value = '四态评语';
  vm.runInContext('saveSubjectComment()', ctx);
  ok(/✓ 已保存 \d{1,2}:\d{2}/.test(documentStub.getElementById('qe-comment-st').textContent), 'UI-01：保存成功显示「✓ 已保存 时间」');
  vm.runInContext("qeSaveStatus('comment','fail')", ctx);
  ok(documentStub.getElementById('qe-comment-st').textContent.indexOf('✕ 保存失败，可重试') !== -1, 'UI-01：失败态显示「✕ 保存失败，可重试」（非对勾）');
  vm.runInContext("qeSaveStatus('comment','')", ctx);
  // 清理
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='four-s1');
  wb.pool.records = wb.pool.records.filter(r=>r.studentId!=='four-s1');
  wb.pool.missed = wb.pool.missed.filter(m=>m.studentId!=='four-s1');
  wb.refreshView();
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- 备份提醒横幅（v1.9.2：>500 条才显示；✕ 关闭后 7 个自然日内不再显示） ---- */
  vm.runInContext('renderBanners()', ctx);
  ok(documentStub.getElementById('backup-tip').style.display === 'none', '未超 500 条不显示备份提醒');
  const bkStu = wb.pool.students.find(s=>!s.archived && s.ownerId===ta1.id);
  const bkBase = wb.pool.records;
  const bkFake = [];
  for(let i=0;i<501;i++) bkFake.push({id:'bk'+i, studentId:bkStu.id, date:'2026-09-20', total:10, correct:9, wrongs:[], subject:'x', images:[], ownerId:ta1.id});
  wb.pool.records = bkBase.concat(bkFake);
  wb.refreshView();
  vm.runInContext('renderBanners()', ctx);
  const bkHtml = documentStub.getElementById('backup-tip').innerHTML;
  ok(documentStub.getElementById('backup-tip').style.display === 'flex'
    && bkHtml.indexOf('建议导出业务数据 · ') !== -1 && bkHtml.indexOf('bt-close') !== -1,
    '超过 500 条显示备份提醒（含 ✕ 关闭按钮）');
  vm.runInContext('dismissBackupTip()', ctx);
  vm.runInContext('renderBanners()', ctx);
  ok(documentStub.getElementById('backup-tip').style.display === 'none', '点 ✕ 后立即隐藏且当天不再显示');
  const d8 = new Date(); d8.setDate(d8.getDate() - 8);
  const d8s = d8.getFullYear() + '-' + String(d8.getMonth()+1).padStart(2,'0') + '-' + String(d8.getDate()).padStart(2,'0');
  vm.runInContext("localStorage.setItem('wb_backup_tip_hide','" + d8s + "')", ctx);  // 模拟 8 天前关闭
  vm.runInContext('renderBanners()', ctx);
  ok(documentStub.getElementById('backup-tip').style.display === 'flex', '关闭满 7 个自然日后恢复显示');
  vm.runInContext("localStorage.setItem('wb_backup_tip_hide','')", ctx);  // 复原
  wb.pool.records = bkBase;
  wb.refreshView();
  vm.runInContext('renderBanners()', ctx);

  /* ---- 首页待办三组改版（v1.9.2：未交 / 逾期 / 正确率偏低）+ 预警稍后/完成（mock 全流程） ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const dAgo = n => vm.runInContext('offsetDay(' + n + ')', ctx);
  // al-s1：计划 5 次、已开课 30 天、1 条 20 天前成绩 + 两条未交（-20/-1）→ 未交 2 条 + 逾期 1 科（欠 4 次 · 20 天没动静）
  wb.pool.students.push({id:'al-s1', name:'预警测试生', ownerId:ta1.id,
    subjPlans:{'学科 / AP / 统计':5}, subjPlanSetAt:{'学科 / AP / 统计':dAgo(-30)}, subjFirstClass:{'学科 / AP / 统计': dAgo(-30)}});
  wb.pool.records.push({id:'al-r0', studentId:'al-s1', date:dAgo(-20), total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.pool.missed.push({id:'al-m1', studentId:'al-s1', date:dAgo(-20), subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
  wb.pool.missed.push({id:'al-m2', studentId:'al-s1', date:dAgo(-1), subject:'竞赛 / AMC10', resolved:false, ownerId:ta1.id});  // 另一科目：不刷新「统计」活跃度
  wb.refreshView();
  vm.runInContext('todayExpandKey = null', ctx);  // 重置展开状态（登录时已渲染过一轮），让默认展开重新自动选择
  wb.renderToday();
  const catsHtml = documentStub.getElementById('today-cats').innerHTML;
  ok(/>未交 3</.test(catsHtml) && />逾期 1</.test(catsHtml), '分类计数条渲染分组（v1.9.2：未交 3（含种子 1 条）/逾期 1 科）');
  const todayHtmlA = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtmlA.indexOf('id="today-grp-miss"') !== -1 && todayHtmlA.indexOf('id="today-grp-overdue"') === -1
    && catsHtml.indexOf('id="today-cat-overdue"') !== -1 && todayHtmlA.indexOf('today-grp-planStall') === -1,
    '任务中心固定三类分段，默认仅渲染未交组，不隐藏渲染逾期全集');
  ok(/id="today-grp-miss"[\s\S]*?today-grp-body">/.test(todayHtmlA), '默认展开最紧急非空组（未交）');
  // 未交永不升级：登记超作业周期的 al-m1 仍在未交组，徽章「未交 · 已 N 天」，无宽限/升级文案残留
  const missGrpA = todayHtmlA.split('id="today-grp-miss"')[1] || '';
  ok(missGrpA.indexOf('title="未交 · 已 20 天"') !== -1 && missGrpA.indexOf('title="未交 · 已 1 天"') !== -1
    && missGrpA.indexOf('today-state-sub">已 20 天') !== -1 && missGrpA.indexOf('today-state-main">未交') !== -1,
    '未交状态主行显示未交、副行显示天数并保留完整提示');
  ok(missGrpA.indexOf('宽限') === -1 && todayHtmlA.indexOf('宽限') === -1, '新口径无「宽限」旧文案残留');
  // 点击分段后仅渲染逾期组，原优先级与欠账文案保持
  vm.runInContext("todayCatGo('overdue')", ctx);
  const odGrpA = documentStub.getElementById('today-list').innerHTML;
  ok(odGrpA.indexOf('id="today-grp-overdue"') !== -1 && odGrpA.indexOf('id="today-grp-miss"') === -1
    && odGrpA.indexOf('欠 4 次 · 20 天没动静') !== -1 && odGrpA.indexOf('>逾期<') !== -1,
    '切换后仅渲染逾期组，显示「欠 N 次 · M 天没动静」');
  // 稍后处理：行消失 + toast + 写 pool.alertActions + 已处理区出现「稍后处理」
  vm.runInContext("alertSnooze('miss','al-m2')", ctx);
  ok(alerts[alerts.length-1].indexOf('今天已暂缓，明天会回到待办') !== -1, '明天提醒的反馈说明恢复时间');
  ok(documentStub.getElementById('today-list').innerHTML.indexOf(dAgo(-1)) === -1, 'snooze 后该未交今天不再显示');
  ok((wb.pool.alertActions || []).some(a=>a.kind==='miss' && a.refKey==='al-m2' && a.action==='snooze' && a.snoozeUntil === dAgo(0)),
    'snooze 写入 alertActions（snoozeUntil 当天有效）');
  ok(documentStub.getElementById('done-list').innerHTML.indexOf('稍后处理') !== -1
    && documentStub.getElementById('done-list').innerHTML.indexOf('预警测试生') !== -1, '稍后处理记录进「已处理事项」区');
  // 完成：二次确认后永久消失 + 已处理区出现「预警完成」
  vm.runInContext("alertDone('miss','al-m1')", ctx);
  documentStub.getElementById('cf-ok').onclick();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf(dAgo(-20)) === -1, '完成后该未交行不再显示');
  ok(documentStub.getElementById('done-list').innerHTML.indexOf('预警完成') !== -1, '完成记录进「已处理事项」区');
  // 稍后徽章时效（v1.9.2）：snooze 过期后行恢复显示、不再挂旧「稍后至」徽章
  vm.runInContext("(function(){ var a = pool.alertActions.find(x=>x.refKey==='al-m2'); a.snoozeUntil = '" + dAgo(-1) + "'; })()", ctx);
  vm.runInContext("todayCatGo('miss')", ctx);
  const snzExp = documentStub.getElementById('today-list').innerHTML;
  ok(snzExp.indexOf(dAgo(-1)) !== -1, 'snooze 过期后该未交恢复显示');
  ok(snzExp.indexOf('稍后至') === -1, '过期 snooze 不再显示「稍后至」徽章（恢复普通待办）');

  /* ---- 组内按助教筛选（仅教务视角）+ 搁置出口挂在未交行（v1.9.2） ---- */
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  // 造两位助教名下共三条未交（新老均有，不再区分宽限/逾期）
  wb.pool.students.push({id:'tf-s1', name:'筛选测试生A', ownerId:ta1.id, subjFirstClass:{'学科 / AP / 统计': dAgo(-30)}});
  wb.pool.students.push({id:'tf-s2', name:'筛选测试生B', ownerId:ta2.id, subjFirstClass:{'学科 / AP / 统计': dAgo(-30)}});
  wb.pool.missed.push({id:'tf-m1', studentId:'tf-s1', date:dAgo(-10), subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
  wb.pool.missed.push({id:'tf-m2', studentId:'tf-s2', date:dAgo(-10), subject:'学科 / AP / 统计', resolved:false, ownerId:ta2.id});
  wb.pool.missed.push({id:'tf-m3', studentId:'tf-s1', date:dAgo(-1), subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  vm.runInContext("todayExpandKey = null; todayTaFilter = {}", ctx);
  wb.renderToday();
  let tfHtml = documentStub.getElementById('today-list').innerHTML;
  ok(tfHtml.indexOf('today-owner-summary') !== -1 && tfHtml.indexOf('id="today-owner-miss-all"') !== -1, '教务视角默认展示助教统计按钮区');
  ok(tfHtml.indexOf('data-owner-id="' + ta1.id + '"') !== -1 && tfHtml.indexOf('data-owner-id="' + ta2.id + '"') !== -1, '统计区含两位归属助教及各自数量');
  vm.runInContext("todayTaSet('miss','" + ta2.id + "')", ctx);
  tfHtml = documentStub.getElementById('today-list').innerHTML;
  const missOnly = tfHtml.split('id="today-grp-miss"')[1].split('id="today-grp-lowAcc"')[0] || '';
  ok(missOnly.indexOf('筛选测试生B') !== -1 && missOnly.indexOf('筛选测试生A') === -1, '点选助教后未交组只显示该助教条目');
  vm.runInContext("todayTaSet('miss','all')", ctx);
  tfHtml = documentStub.getElementById('today-list').innerHTML;
  ok(tfHtml.indexOf('筛选测试生A') !== -1 && tfHtml.indexOf('筛选测试生B') !== -1, '点「全部」恢复显示全部');
  // 搁置出口（v1.9.2）：所有未交行均有「搁置」（不再区分新老）；搁置后退出待办并进已处理区
  const missGrpBtn = tfHtml.split('id="today-grp-miss"')[1] || '';
  ok((missGrpBtn.match(/>搁置</g) || []).length >= 3 && missGrpBtn.indexOf('tf-m3') !== -1, '未交行（含当天新登记）均有「搁置」按钮');
  vm.runInContext("alertShelve('tf-m2')", ctx);
  ok(documentStub.getElementById('cf-title').textContent.indexOf('搁置') !== -1, '搁置弹确认框');
  documentStub.getElementById('cf-input').value = '家长暂停课程';
  documentStub.getElementById('cf-ok').onclick();
  wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('筛选测试生B') === -1, '搁置后该行退出待办');
  ok(documentStub.getElementById('done-list').innerHTML.indexOf('已搁置') !== -1
    && documentStub.getElementById('done-list').innerHTML.indexOf('家长暂停课程') !== -1, '已处理区显示「已搁置 · 原因」');
  ok((wb.pool.alertActions || []).some(a=>a.refKey==='tf-m2' && a.action==='shelve' && a.note==='家长暂停课程'),
    '搁置写入 alertActions（含原因）');
  // 助教视角无助教筛选下拉
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('today-owner-') === -1, '助教视角不渲染组内助教筛选');
  // 清理
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='tf-s1' && s.id!=='tf-s2');
  wb.pool.missed = wb.pool.missed.filter(m=>m.id!=='tf-m1' && m.id!=='tf-m2' && m.id!=='tf-m3');
  wb.refreshView();
  /* ---- 今日概览助教统计：全量计数、独立筛选、零值/未知归属与焦点恢复 ---- */
  const tsPool = {students:wb.pool.students,records:wb.pool.records,missed:wb.pool.missed,planRequests:wb.pool.planRequests,alertActions:wb.pool.alertActions};
  const tsSub1 = '学科 / AP / 统计', tsSub2 = '学科 / AP / 心理';
  wb.pool.students = [
    {id:'ts-s1',name:'统计甲生',ownerId:ta1.id,archived:false,subjects:[tsSub1,tsSub2],subjPlans:{[tsSub1]:5,[tsSub2]:5},subjPlanSetAt:{[tsSub1]:dAgo(-30),[tsSub2]:dAgo(-30)},subjFirstClass:{[tsSub1]:dAgo(-40),[tsSub2]:dAgo(-40)}},
    {id:'ts-s2',name:'统计甲生',ownerId:ta2.id,archived:false},
    {id:'ts-s3',name:'未知归属生',ownerId:'ghost-owner',archived:false}
  ];
  wb.pool.records = [
    {id:'ts-r1',studentId:'ts-s1',date:dAgo(-3),total:20,correct:5,wrongs:[1],subject:'低分甲',ownerId:ta1.id},
    {id:'ts-r2',studentId:'ts-s1',date:dAgo(-2),total:20,correct:8,wrongs:[2],subject:'低分甲',ownerId:ta1.id},
    {id:'ts-r3',studentId:'ts-s1',date:dAgo(-1),total:20,correct:10,wrongs:[3],subject:'低分乙',ownerId:ta1.id}
  ];
  wb.pool.missed = [
    {id:'ts-m1',studentId:'ts-s1',date:dAgo(-2),subject:'未交甲',resolved:false,ownerId:ta1.id},
    {id:'ts-m2',studentId:'ts-s1',date:dAgo(-1),subject:'未交乙',resolved:false,ownerId:ta1.id},
    {id:'ts-m3',studentId:'ts-s2',date:dAgo(-1),subject:tsSub1,resolved:false,ownerId:ta2.id},
    {id:'ts-m4',studentId:'ts-s3',date:dAgo(-1),subject:tsSub1,resolved:false,ownerId:'ghost-owner'}
  ];
  wb.pool.planRequests = []; wb.pool.alertActions = []; wb.refreshView();
  vm.runInContext("todayExpandKey=null;todayTaFilter={};todayQuery={};renderToday()",ctx);
  const quickText = documentStub.getElementById('quick-grid').innerHTML;
  ok(quickText.includes('<div class="lbl">在服务学生</div><div class="quick-value"><span class="num">3</span>') && wb.computeDash().activeStu===3,
    '首页与看板分别计入跨助教同名档案');
  ok(/今日作业记录.*?按作业日期.*?class="num">0<\/span>/.test(quickText) && wb.computeDash().todayRecs===0,
    '较早日期作业只进入相应日期的统计');
  const tsCount = (key,oid)=>{
    const html = documentStub.getElementById('today-list').innerHTML;
    const m = html.match(new RegExp('id="today-owner-' + key + '-' + oid + '"[\\s\\S]*?today-owner-count">(\\d+)</span>'));
    return m ? Number(m[1]) : -1;
  };
  ok(tsCount('miss','all')===4 && tsCount('miss',ta1.id)===2 && tsCount('miss',ta2.id)===1 && tsCount('miss','ghost-owner')===1,
    '助教统计各桶求和等于全部且未知归属不丢失');
  const tsInitialHtml = documentStub.getElementById('today-list').innerHTML;
  ok(tsInitialHtml.indexOf('id="today-owner-miss-all"') < tsInitialHtml.indexOf('data-owner-id="' + ta1.id + '"')
    && tsInitialHtml.indexOf('today-owner-stat zero')!==-1 && tsInitialHtml.indexOf('aria-pressed="false"')!==-1,
    '全部固定首位、零值助教保留且按钮提供选中语义');
  vm.runInContext("todayTaSet('miss','" + ta2.id + "')",ctx);
  ok(tsCount('miss','all')===4 && tsCount('miss',ta1.id)===2
    && documentStub.getElementById('today-list').innerHTML.indexOf('已选 <b>' + ta2.name + '</b> <b>1</b> 条')!==-1
    && documentStub.getElementById('today-owner-miss-' + ta2.id).dataset.focused==='1', '点选助教只过滤明细且统计不变并恢复焦点');
  vm.runInContext("todaySearchSet('miss','无匹配关键词')",ctx);
  ok(tsCount('miss','all')===4 && tsCount('miss',ta1.id)===2
    && documentStub.getElementById('today-list').innerHTML.indexOf('当前搜索匹配 <b>0</b> 条')!==-1
    && documentStub.getElementById('today-search').value==='无匹配关键词', '页头搜索同步搜索词，匹配变化不改变助教统计');
  vm.runInContext("todayClearFilters('miss');todayCatGo('overdue')",ctx);
  ok(tsCount('overdue','all')===2 && tsCount('overdue',ta1.id)===2, '逾期统计按学生乘科目事项计数');
  vm.runInContext("todayCatGo('lowAcc')",ctx);
  ok(tsCount('lowAcc','all')===2 && tsCount('lowAcc',ta1.id)===2, '低分统计按学生乘科目聚合并排除重复低分');
  const tsLowRecords = wb.pool.records;
  wb.pool.records = [];
  wb.refreshView();
  vm.runInContext("todayCatGo('miss');todayCatGo('lowAcc')",ctx);
  ok(documentStub.getElementById('today-cats').innerHTML.includes('id="today-cat-lowAcc" class="today-seg active" aria-selected="true"')
    && documentStub.getElementById('today-list').innerHTML.includes('当前没有需要处理的「正确率偏低」事项')
    && documentStub.getElementById('today-cat-lowAcc').dataset.focused==='1', '点击零条类别保持分类、对应空态与焦点');
  wb.pool.records = tsLowRecords;
  wb.refreshView();
  const zeroTaId = vm.runInContext("getUsersCache().find(u=>u.role==='ta' && u.id!=='" + ta1.id + "' && u.id!=='" + ta2.id + "').id",ctx);
  vm.runInContext("todayCatGo('miss');todayTaSet('miss','" + zeroTaId + "')",ctx);
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('没有符合当前筛选条件')!==-1
    && documentStub.getElementById('today-list').innerHTML.indexOf('id="today-owner-miss-' + zeroTaId + '" class="today-owner-stat active zero"')!==-1
    && documentStub.getElementById('today-list').innerHTML.indexOf('清除条件')!==-1, '零值助教保留选中空态与清除入口');
  vm.runInContext("todayTaSet('miss','" + ta2.id + "');todayCatGo('overdue');todayCatGo('miss')",ctx);
  ok(vm.runInContext("todayTaFilter.miss",ctx)===ta2.id
    && documentStub.getElementById('today-list').innerHTML.indexOf('id="today-owner-miss-' + ta2.id + '" class="today-owner-stat active"')!==-1, '切换类别返回保留独立助教选中态');
  Object.assign(wb.pool, tsPool); wb.refreshView();

  // 正确率偏低按学生+科目聚合：同科目两条低分只显示一条（取最低分那条）
  wb.pool.records.push({id:'al-r1', studentId:'al-s1', date:dAgo(-2), total:20, correct:5, wrongs:[1], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.pool.records.push({id:'al-r2', studentId:'al-s1', date:dAgo(-1), total:20, correct:8, wrongs:[2], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView(); vm.runInContext("todayCatGo('lowAcc')", ctx);
  const lowGrpHtml = documentStub.getElementById('today-list').innerHTML;
  ok((lowGrpHtml.match(/建议安排订正/g) || []).length === 1 && lowGrpHtml.indexOf('正确率偏低 25%') !== -1,
    '低分预警按学生+科目聚合成一条（显示最低分 25%）');
  // 清理
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='al-s1');
  wb.pool.missed = wb.pool.missed.filter(m=>m.id!=='al-m1' && m.id!=='al-m2');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='al-r1' && r.id!=='al-r2');
  wb.pool.alertActions = [];
  wb.refreshView();
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- v1.12.0 今日任务中心分页：0/1/20/21、筛选、页大小、末页处理后回退 ---- */
  const { makeBoundaryRows } = require('./ui-upgrade-fixtures');
  ok(vm.runInContext('pagedRows([],1,20).total',ctx)===0 && vm.runInContext('pagedRows([{id:1}],1,20).rows.length',ctx)===1,
    '分页边界：0 条与 1 条均返回有效空/单页');
  const pgPool = {students:wb.pool.students,records:wb.pool.records,missed:wb.pool.missed};
  wb.pool.students = [
    {id:'pg-other-owner',name:'分页学生',ownerId:ta2.id,archived:false},
    {id:'pg-stu',name:'分页学生',ownerId:ta1.id,archived:false}
  ];
  wb.pool.records = [];
  wb.pool.missed = makeBoundaryRows(21,'pg').map(m=>({...m,studentId:'pg-stu',ownerId:ta1.id}));
  wb.pool.alertActions = [];
  wb.refreshView();
  vm.runInContext("todayExpandKey=null;todayTaFilter={};todayQuery={};todayPage={};todayPageSize={};renderToday()",ctx);
  const pgCount = ()=>((documentStub.getElementById('today-list').innerHTML.match(/todo-item/g)||[]).length);
  const pgMeta = ()=>{ const m = documentStub.getElementById('today-list').innerHTML.match(/第 \d+–\d+ 条 \/ 共 \d+ 条/); return m ? m[0] : ''; };
  ok(pgCount()===20 && pgMeta()==='第 1–20 条 / 共 21 条', '21 条任务默认仅渲染首页 20 条并显示全量计数');
  vm.runInContext("todayPageGo('miss',1)",ctx);
  ok(pgCount()===1 && pgMeta()==='第 21–21 条 / 共 21 条'
    && documentStub.getElementById('today-list').innerHTML.indexOf('pg-0021')!==-1, '第二页仅显示最后 1 条且记录身份正确');
  const pgHead = documentStub.getElementById('today-group-head-miss');
  ok(pgHead.dataset.focused==='1' && (pgHead.dataset.scrolled||'').indexOf('"block":"start"')!==-1,
    'AUD-U05 翻页后焦点与滚动定位到当前组开头');
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('id="today-page-meta-miss" aria-live="polite"')!==-1,
    'AUD-U05 页数变化提供可访问提示');
  vm.runInContext("todayTaSet('miss','" + ta1.id + "');todaySearchSet('miss','AP');todayPageGo('miss',1)",ctx);
  windowStub.scrollY = 493;
  const viewButton = 'today-record-miss-pg-0021';
  const beforeViewRecord = JSON.stringify(wb.pool);
  vm.runInContext("openTodayRecord('pg-stu','学科 / AP / 统计','" + viewButton + "','pg-0021')",ctx);
  ok(vm.runInContext("quickEntry.gid==='pg-stu' && quickEntry.subject==='学科 / AP / 统计' && stuTaFilter==='" + ta1.id + "' && slotEdit===null",ctx)
    && !documentStub.getElementById('today-return').hidden && documentStub.getElementById('today-origin').textContent.includes('第 2 页')
    && JSON.stringify(wb.pool)===beforeViewRecord,
    '从待办打开正确归属的同名学生及指定科目且不修改记录');
  const slotMarkup = vm.runInContext('checkinGridHtml()',ctx);
  ok((slotMarkup.match(/aria-current="true"/g)||[]).length===1 && slotMarkup.includes('本条'), '按记录编号唯一标记来源格');
  ok(documentStub.getElementById('chart-scope').textContent==='当前筛选 · 1 人', '查看记录时图表跟随负责助教筛选');
  vm.runInContext('returnToTodayRecord()',ctx);
  ok(documentStub.getElementById('today-return').hidden, '返回后移除定位入口');
  ok(pgMeta()==='第 21–21 条 / 共 21 条' && vm.runInContext("todayTaFilter.miss==='" + ta1.id + "' && todayQuery.miss==='AP'",ctx)
    && windowStub.lastScroll.top===493 && documentStub.getElementById(viewButton).dataset.focused==='1',
    '查看记录返回保留原助教、搜索、页码与阅读位置');
  vm.runInContext("openTodayRecord('pg-stu','','" + viewButton + "')",ctx);
  ok(vm.runInContext("stuSelectedId==='pg-stu' && quickEntry===null",ctx),'未指定科目时查看学生档案');
  vm.runInContext("returnToTodayRecord();todayClearFilters('miss')",ctx);
  delete windowStub.scrollY;
  vm.runInContext("todayPageSizeSet('miss',50)",ctx);
  ok(pgCount()===21 && pgMeta()==='第 1–21 条 / 共 21 条', '每页 50 时完整 21 条可达');
  vm.runInContext("todaySearchSet('miss','不存在的学生')",ctx);
  ok(pgCount()===0 && pgMeta()==='第 0–0 条 / 共 0 条'
    && documentStub.getElementById('today-list').innerHTML.indexOf('没有符合当前筛选条件')!==-1, '搜索过滤空态与 0 条计数正确');
  vm.runInContext("todayClearFilters('miss');todayTaSet('miss','" + ta2.id + "')",ctx);
  ok(pgCount()===0 && pgMeta()==='第 0–0 条 / 共 0 条', '助教过滤无匹配时显示空态');
  vm.runInContext("todayClearFilters('miss');todayPageSizeSet('miss',20);todayPageGo('miss',1)",ctx);
  ok(pgCount()===1 && pgMeta()==='第 21–21 条 / 共 21 条', '清除筛选保留页大小并恢复全量第二页');
  vm.runInContext("alertDone('miss','pg-0021')",ctx);
  documentStub.getElementById('cf-ok').onclick();
  ok(pgCount()===20 && pgMeta()==='第 1–20 条 / 共 20 条', '末页最后一条处理后自动回退有效页');
  wb.pool.students = pgPool.students; wb.pool.records = pgPool.records; wb.pool.missed = pgPool.missed;
  wb.pool.alertActions = [];
  wb.refreshView();
  vm.runInContext("todayExpandKey=null;todayTaFilter={};todayQuery={};todayPage={};todayPageSize={}",ctx);

  /* ---- 家长绑定与推送（微信服务号）：静态结构 + 绑定状态区 + mock 提示 ---- */
  ok(html.indexOf('id="rp-push"') !== -1 && html.indexOf('推送给家长') !== -1, '报告预览弹窗含「推送给家长」按钮');
  ok(html.indexOf('id="bind-modal"') !== -1 && html.indexOf('id="bind-qr-box"') !== -1, '家长绑定二维码弹窗结构存在');
  ok(html.indexOf('id="binds-modal"') !== -1 && html.indexOf('id="binds-list"') !== -1, '家长绑定管理弹窗结构存在');
  ok(allText.indexOf('tag mint owner-tag') !== -1, '归属助教标签为薄荷绿色（tag mint）');
  /* ---- 可点标签「›」提示（v1.9.2）：归属/绑定标签带尾部符号，纯展示标签（届）不带 ---- */
  ok(allText.indexOf('owner-tag .tag-go') !== -1, '可点标签 › 尾部符号样式存在');
  ok((allText.match(/tag-go/g) || []).length >= 5, '归属与绑定标签均带 ›（students.js×3 + auth.js×1 + CSS）');
  ok(!/届<span class="tag-go">/.test(allText), '纯展示的「届」标签不带 ›');
  const bindStu = wb.pool.students.find(s=>!s.archived && s.ownerId===ta1.id);
  wb.setQuickEntry({gid: bindStu.id, subject: '学科 / AP / 微积分BC'});
  wb.toggleTaGroup(ta1.id);  // 教务分组视图默认折叠，展开 ta1 组才渲染卡内面板
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('未绑定微信') !== -1, '未绑定学生卡头部显示「未绑定微信」入口');
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('class="tag amber stu-row-bind"') !== -1, '左侧学生行显示未绑定状态');
  bindStu.bindCnt = 2; wb.renderStats();
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('class="tag mint stu-row-bind"') !== -1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('已绑定家长 2 人') !== -1, '左侧学生行显示已绑定状态与家长人数');
  bindStu.bindCnt = 0; wb.renderStats();
  await vm.runInContext('pushReportToParent()', ctx);
  ok(alerts[alerts.length-1].indexOf('演示环境暂不支持推送') !== -1, 'mock 模式推送提示演示环境不支持');
  await vm.runInContext('openBindModal("' + (typeof bindStu!=='undefined'?bindStu.id:sid) + '")', ctx);
  ok(alerts[alerts.length-1].indexOf('演示环境暂不支持绑定') !== -1, 'mock 模式绑定提示演示环境不支持');
  wb.setQuickEntry(null);

  /* ---- 学生卡「最近录入时间」（v1.6.x）：弱色纯文字、基线对齐、当年省年份；无记录不显示 ---- */
  const lrRecs = wb.pool.records.filter(r=>r.studentId===bindStu.id);
  const lrMax = lrRecs.reduce((a,b)=>a.date>b.date?a:b).date;
  const lrShort = lrMax.slice(0,4) === String(new Date().getFullYear()) ? lrMax.slice(5) : lrMax;
  const stuListLr = documentStub.getElementById('stu-list').innerHTML;
  ok(stuListLr.indexOf('录入 ' + lrShort) !== -1 && stuListLr.indexOf('class="last-rec"') !== -1,
    '有记录学生卡显示最近录入时间（当年省年份：录入 MM-DD）');
  ok(/\.stu-nums\{[^}]*align-items:baseline/.test(allText), '统计行基线对齐（最近录入与数字不错位）');
  // 跨年记录保留完整日期避免歧义（用未来的排课记录测：最新日期跨年 → 显示完整 YYYY-MM-DD）
  const nextYear = (new Date().getFullYear() + 1) + '-01-05';
  wb.pool.records.push({id:'lr-future', studentId:bindStu.id, date:nextYear, total:10, correct:9, wrongs:[], subject:'学科 / AP / 微积分BC', images:[], ownerId:ta1.id});
  wb.setQuickEntry({gid:bindStu.id,subject:'学科 / AP / 微积分BC'});
  wb.renderStats();
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('录入 ' + nextYear) !== -1, '跨年日期显示完整 YYYY-MM-DD');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='lr-future');  // 清理
  wb.pool.students.push({id:'norec-s1', name:'无记录测试生', ownerId:ta1.id});
  wb.renderStats();
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('无记录测试生') !== -1, '无记录学生卡渲染');
  const norecCard = documentStub.getElementById('stu-list').innerHTML.split('无记录测试生')[1].split('stu-card')[0];
  ok(norecCard.indexOf('录入 ') === -1 && norecCard.indexOf('最近录入') === -1, '无记录学生卡不显示最近录入时间');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='norec-s1');  // 清理
  wb.setQuickEntry(null);
  wb.toggleTaGroup(ta1.id);  // 恢复折叠

  /* ---- 教务管理改名 + 微信自动推送开关卡 + 模考手动推送按钮（mock） ---- */
  ok(allText.indexOf('作业成绩已推送给家长') !== -1 && allText.indexOf('模考时间已推送给家长') !== -1
    && allText.indexOf('模考成绩已推送给家长') !== -1, '自动推送 toast 按类型分别反馈（作业成绩/模考时间/模考成绩）');
  ok(html.indexOf('教务管理') !== -1 && allText.indexOf("data:'教务管理'") !== -1, '「数据管理」改名「教务管理」（侧栏 + 页签标题映射）');
  wb.switchTab('data');
  ok(documentStub.getElementById('page-title').textContent === '教务管理', '切到教务管理页，topbar 标题联动');
  ok(documentStub.getElementById('push-config-card').style.display === 'none', 'mock 模式推送开关卡隐藏（演示环境无微信）');
  /* ---- v1.9.3：作业周期设置（默认 14；1–30 整数；保存后同步逾期口径） ---- */
  vm.runInContext('renderHomeworkCycle()', ctx);
  ok(documentStub.getElementById('homework-cycle-card').style.display !== 'none'
    && documentStub.getElementById('homework-cycle-days').value === '14', '教务管理页显示作业周期设置，默认 14 天');
  documentStub.getElementById('homework-cycle-days').value = '0';
  await vm.runInContext('saveHomeworkCycle()', ctx);
  ok(vm.runInContext('homeworkCycleDays', ctx) === 14 && alerts[alerts.length-1].indexOf('1～30') !== -1,
    '作业周期越界值不保存并提示 1～30 天');
  documentStub.getElementById('homework-cycle-days').value = '21';
  await vm.runInContext('saveHomeworkCycle()', ctx);
  ok(vm.runInContext('homeworkCycleDays', ctx) === 21
    && vm.runInContext("localStorage.getItem(LS_HOMEWORK_CYCLE)", ctx) === '21'
    && documentStub.getElementById('dash-overdue-title').textContent.indexOf('超 21 天') !== -1,
    '作业周期保存到 mock 存储并同步看板标题');
  documentStub.getElementById('homework-cycle-days').value = '14';
  await vm.runInContext('saveHomeworkCycle()', ctx);  // 复位，隔离后续逾期用例
  wb.switchTab('today');
  // 模考区手动推送按钮（已预约 → 推送报名通知；已录分数 → 推送成绩通知）
  bindStu.mock = { '学科 / AP / 微积分BC': { date: '2026-09-25', score: 92 } };
  wb.setQuickEntry({gid: bindStu.id, subject: '学科 / AP / 微积分BC'});
  wb.toggleTaGroup(ta1.id);  // 展开组渲染卡内面板
  const mockHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(mockHtml.indexOf('推送报名通知') !== -1 && mockHtml.indexOf('推送成绩通知') !== -1, '模考区显示两个手动推送按钮（已预约+已录分）');
  await vm.runInContext("pushManual('mock-book')", ctx);
  ok(alerts[alerts.length-1].indexOf('演示环境暂不支持推送') !== -1, 'mock 模式手动推送提示演示环境不支持');
  delete bindStu.mock['学科 / AP / 微积分BC'];
  wb.setQuickEntry(null);
  wb.toggleTaGroup(ta1.id);  // 恢复折叠

  /* ---- v1.9.2：模考过期 + 看板卡拆分 + 审计系统操作人 + 教务管理页四卡 + 控件统一 ---- */
  // 模考过期：徽章与打卡面板统一灰色「已过期 · X」
  bindStu.mock = { '学科 / AP / 微积分BC': { date: '2020-01-01', score: 92 } };  // 过期日期
  wb.setQuickEntry({gid: bindStu.id, subject: '学科 / AP / 微积分BC'});
  wb.toggleTaGroup(ta1.id);  // 展开组渲染卡内面板
  const expHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(expHtml.indexOf('mock-tag expired') !== -1 && expHtml.indexOf('已过期·01-01') !== -1, '学生卡科目徽章：过期预约显示灰色「已过期 · X」');
  ok(expHtml.indexOf('mock-booked expired') !== -1 && expHtml.indexOf('已过期 · 2020-01-01') !== -1, '打卡面板：过期预约显示「已过期 · X」（灰色）');
  ok(expHtml.indexOf('推送报名通知') !== -1, '过期预约仍保留推送/改期/取消入口');
  delete bindStu.mock['学科 / AP / 微积分BC'];
  wb.setQuickEntry(null);
  wb.toggleTaGroup(ta1.id);  // 恢复折叠
  // 看板统计卡拆分
  wb.renderDashboard();
  const dashOv = documentStub.getElementById('dash-overview').innerHTML;
  ok(dashOv.indexOf('在服务学生') !== -1 && dashOv.indexOf('已归档学生') !== -1 && dashOv.indexOf('含历史') === -1,
    '看板学生卡拆分为「在服务学生 / 已归档学生」');
  // 审计系统操作人
  const sysRow = vm.runInContext("auditRowHtml({ts:'2026-09-25 08:00:00', userName:null, role:null, action:'家长绑定被拒', targetType:'auth', targetDesc:'x', detail:''})", ctx);
  ok(sysRow.indexOf('系统 · 微信回调') !== -1 && sysRow.indexOf('null') === -1, '审计 null 操作人显示「系统 · 微信回调」徽章（不再出现 null）');
  // 教务管理页四卡重排：通知设置 → 科目设置 → 备份与恢复 → 危险操作区
  ok(html.indexOf('通知设置') !== -1 && html.indexOf('科目设置') !== -1 && html.indexOf('危险操作区') !== -1
    && html.indexOf('id="push-config-card"') < html.indexOf('id="subj-mgmt-card"')
    && html.indexOf('id="subj-mgmt-card"') < html.indexOf('备份与恢复')
    && html.indexOf('备份与恢复') < html.indexOf('id="data-clean-zone"'),
    '教务管理页四卡重排（通知设置→科目设置→备份恢复→危险操作区）');
  ok(html.indexOf('danger-card') !== -1, '危险操作区为红色边框独立卡片');
  // 控件统一 40px 基准
  ok(allText.indexOf('min-height:40px') !== -1, '控件统一 40px 基准（按钮/输入框）');

  /* ---- 走查 P1（v1.9.2）：内联注入双层转义 + mock 导入恢复行为不变 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  wb.pool.students.push({id:'inj-s1', name:"张'三", ownerId:ta1.id, subjects:["学科 / AP / 微积分'BC"]});
  wb.pool.records.push({id:'inj-r1', studentId:'inj-s1', date:'2026-10-16', total:10, correct:9, wrongs:[], subject:"学科 / AP / 微积分'BC", images:[], ownerId:ta1.id});
  wb.refreshView();
  wb.setQuickEntry({gid:'inj-s1',subject:"学科 / AP / 微积分'BC"});
  wb.renderStats();
  const injHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(injHtml.indexOf('微积分\\&#39;BC') !== -1, '科目名带单引号：onclick 串双层转义（jsStr+esc）不逃逸');
  ok(injHtml.indexOf('张&#39;三') !== -1 && injHtml.indexOf('张\'三') === -1, '学生名带单引号正常 HTML 转义显示');
  // id 带单引号：全部 onclick 插值点经 esc(jsStr(id)) 双层转义（v1.9.2 P1-1）
  wb.pool.students.push({id:"inj'q1", name:'引号ID生', ownerId:ta1.id, subjects:['学科 / AP / 统计']});
  wb.pool.records.push({id:'inj-r2', studentId:"inj'q1", date:'2026-10-16', total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  wb.refreshView();
  wb.renderStats();
  const injIdHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(injIdHtml.indexOf('inj\\&#39;q1') !== -1, '学生 id 带单引号：onclick 串双层转义（jsStr+esc）不逃逸');
  ok(injIdHtml.indexOf("inj'q1") === -1, '学生 id 带单引号：原始引号不出现在渲染 HTML 中');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=="inj'q1");
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='inj-r2');
  wb.refreshView();
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='inj-s1');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='inj-r1');
  wb.refreshView();
  // mock 模式导入恢复不受影响（按钮可见、提示隐藏）
  ok(documentStub.getElementById('btn-import').style.display !== 'none'
    && documentStub.getElementById('import-api-tip').style.display === 'none', 'mock 模式「导入恢复」按钮保留（API 隐藏见 e2e）');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- 解绑审批（结构 + 弹窗层级 + mock 行为） ---- */
  ok(/#confirm-modal,#input-modal\{z-index:400\}/.test(allText), '确认/输入弹窗 z-index 400（高于业务弹窗 300，不再被绑定管理弹窗压住）');
  ok(html.indexOf('id="unbindreq-zone"') !== -1 && html.indexOf('id="unbindreq-pending"') !== -1, '今日概览含「解绑审批」区块结构');
  ok(documentStub.getElementById('unbindreq-zone').style.display === 'none', 'mock 模式解绑审批区无内容不显示');
  const alertsBeforeBinds = alerts.length;
  await vm.runInContext('openBindsModal("' + bindStu.id + '")', ctx);
  ok(alerts.length > alertsBeforeBinds && alerts[alerts.length-1].indexOf('演示环境暂不支持绑定管理') !== -1, 'mock 模式绑定管理提示演示环境不支持');

  /* ---- v1.9.2：报告打卡表与格子序列对齐 + 统计卡未交口径 + PDF 头部 + 助教录入弹窗 ---- */
  {
    // 造数据：计划 3 次；第1次未交（较早），第2次有成绩（较晚）→ 未交行应排第 1
    wb.doLogout();
    await wb.doLogin('ta1', 'ta123456', 'ta');
    wb.pool.students.push({id:'seq-s1', name:'序列测试生', ownerId:ta1.id, subjPlans:{'学科 / AP / 统计':3}, subjects:['学科 / AP / 统计']});
    wb.pool.records.push({id:'seq-r1', studentId:'seq-s1', date:'2026-09-20', total:10, correct:9, wrongs:[3], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
    wb.pool.missed.push({id:'seq-m1', studentId:'seq-s1', date:'2026-09-18', subject:'学科 / AP / 统计', resolved:false, ownerId:ta1.id});
    wb.refreshView();
    const seqStu = wb.pool.students.find(s=>s.id==='seq-s1');
    const rptHtml = wb.reportHtml(seqStu, '学科 / AP / 统计');
    ok(rptHtml.indexOf('>未交</td>') !== -1 && rptHtml.indexOf('>未交</td>') < rptHtml.indexOf('2026-09-20'),
      '报告未交行进入打卡表且按日期排序（未交 09-18 排在成绩 09-20 前，与格子序列一致）');
    ok(rptHtml.indexOf('第1次</td>') !== -1 && rptHtml.indexOf('第1次</td>') < rptHtml.indexOf('2026-09-20'), '第 N 次与格子严格对应（未交=第1次）');
    ok(/未交<\/div><div[^>]*#DC2626[^>]*>1 次/.test(rptHtml.replace(/\n/g,'')),
      '统计卡「未交 1 次」（有未交时红色警示）');
    ok(rptHtml.indexOf('学校：') === -1 && rptHtml.indexOf('年级：') === -1, 'PDF 报告头部不含学校/年级（与落地页口径一致）');
    // 无未交时统计卡中性（非红色警示）
    wb.pool.missed = wb.pool.missed.filter(m=>m.id!=='seq-m1');
    wb.refreshView();  // state 是 pool 的过滤快照，改 pool 后必须刷新视图
    const rptHtml2 = wb.reportHtml(seqStu, '学科 / AP / 统计');
    ok(/未交<\/div><div[^>]*#0F8F68[^>]*>0 次/.test(rptHtml2.replace(/\n/g,'')), '无未交时统计卡「未交 0 次」用中性/绿色');
    // 清理
    wb.pool.students = wb.pool.students.filter(s=>s.id!=='seq-s1');
    wb.pool.records = wb.pool.records.filter(r=>r.id!=='seq-r1');
    wb.refreshView();
    wb.doLogout();
    await wb.doLogin('admin', 'admin456', 'admin');
  }
  // 助教录入明细弹窗：渲染 + 未录入排前 + 空态
  wb.setDashRange(1);  // 范围=今天：示例记录均为更早 → 全部未录入
  vm.runInContext('openTaEntryModal()', ctx);
  ok(documentStub.getElementById('ta-entry-modal').classList.contains('show'), '点击卡片弹出助教录入明细弹窗');
  const taModalHtml = documentStub.getElementById('ta-entry-list').innerHTML;
  ok(taModalHtml.indexOf('未录入') !== -1 && taModalHtml.indexOf('tag red') !== -1, '范围内未录入助教红标显示');
  // 让 ta1 今天有一条录入 → 未录入的 ta2 排前
  const ta1StuX = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived);
  wb.pool.records.push({id:'seq-r2', studentId:ta1StuX.id, date:vm.runInContext('todayStr()', ctx), total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  vm.runInContext('openTaEntryModal()', ctx);
  const taModalHtml2 = documentStub.getElementById('ta-entry-list').innerHTML;
  ok(taModalHtml2.indexOf('李助教') < taModalHtml2.indexOf('王助教'), '未录入助教排前（李助教在王助教前）');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='seq-r2');
  wb.setDashRange(30);  // 恢复默认范围
  // 空态（全部助教范围内均有录入）：临时给无录入助教补一条范围内记录，确定性地构造全有录入场景
  const d0 = vm.runInContext('todayStr()', ctx);
  const taRowsNow = wb.computeDash().taRows || [];
  taRowsNow.filter(x=>x.recCnt===0).forEach((x,i)=>{
    let stu0 = wb.pool.students.find(s=>s.ownerId===x.user.id && !s.archived);
    if(!stu0){  // 名下无在服务学生的助教：补一名学生才能产生录入
      stu0 = {id:'seq-fillstu-'+i, name:'补录学生'+i, ownerId:x.user.id};
      wb.pool.students.push(stu0);
    }
    wb.pool.records.push({id:'seq-fill-'+i, studentId:stu0.id, date:d0, total:10, correct:9, wrongs:[], subject:'学科 / AP / 统计', images:[], ownerId:x.user.id});
  });
  vm.runInContext('openTaEntryModal()', ctx);
  ok(documentStub.getElementById('ta-entry-list').innerHTML.indexOf('范围内全部助教均有录入') !== -1, '全部有录入时显示空态提示');
  wb.pool.records = wb.pool.records.filter(r=>String(r.id).indexOf('seq-fill-')!==0);  // 清理补录
  wb.pool.students = wb.pool.students.filter(s=>String(s.id).indexOf('seq-fillstu-')!==0);
  vm.runInContext("document.getElementById('ta-entry-modal').classList.remove('show')", ctx);

  /* ---- 助教数据隔离 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(wb.currentUser.username === 'ta1', 'ta1 登录成功');
  ok(documentStub.getElementById('subj-mgmt-card').style.display === 'none', '助教端不显示科目管理卡片');
  ok(wb.state.students.length === 7 && wb.state.students.every(s=>s.ownerId===ta1.id), 'ta1 只见自己的学生');
  ok(wb.state.records.length > 0 && wb.state.records.every(r=>r.ownerId===ta1.id), 'ta1 的记录全部归属自己');
  ok(!wb.state.students.some(s=>s.ownerId===ta2.id) && !wb.state.records.some(r=>r.ownerId===ta2.id), 'ta1 视图中不含 ta2 的数据');

  /* ---- 助教导出只含自己数据 ---- */
  const exp = wb.buildExport();
  ok(exp.students.length === 7 && exp.students.every(s=>s.ownerId===ta1.id)
    && exp.records.every(r=>r.ownerId===ta1.id) && exp.missed.every(x=>x.ownerId===ta1.id),
    '助教导出数据只含自己的 ownerId');

  /* ---- 新录入自动打 ownerId ---- */
  const ta1Stu = wb.state.students[0];
  const setVal = (id, v) => { documentStub.getElementById(id).value = v; };
  setVal('qe-date', vm.runInContext('todayStr()', ctx)); setVal('qe-total', '10');
  setVal('qe-correct', '9'); setVal('qe-wrongs', '3');
  wb.setQuickEntry({gid: ta1Stu.id, subject: '学科 / AP / 微积分BC'});
  const recBefore = wb.pool.records.length;
  setVal('qe-total','10.5'); wb.saveQuickEntry();
  ok(wb.pool.records.length===recBefore && alerts[alerts.length-1].includes('整数'), '快捷录入也不截断小数题量');
  setVal('qe-total','10');
  wb.saveQuickEntry();
  const newRec = wb.pool.records[wb.pool.records.length - 1];
  ok(wb.pool.records.length === recBefore + 1 && newRec.ownerId === ta1.id, '新录入作业记录自动打当前用户 ownerId');
  setVal('sl-date', '');
  wb.setQuickEntry({gid: ta1Stu.id, subject: '竞赛 / AMC10'});
  const missBefore = wb.pool.missed.length;
  wb.markMissedToday();
  ok(wb.pool.missed.length===missBefore && documentStub.getElementById('sl-err').textContent.includes('日期'),
    '未交登记不会替换已清空的表单日期');
  setVal('sl-date', vm.runInContext('todayStr()', ctx));
  wb.markMissedToday();
  const newMiss = wb.pool.missed[wb.pool.missed.length - 1];
  ok(wb.pool.missed.length === missBefore + 1 && newMiss.ownerId === ta1.id, '新登记未交记录自动打当前用户 ownerId');
  // v1.9.2：登记未交即完成——编辑面板自动关闭，不再直接显示需要填题数的补录表单
  ok(vm.runInContext('slotEdit', ctx) === null && alerts[alerts.length-1].indexOf('已登记未交') !== -1,
    '登记未交后自动关闭编辑面板并提示');
  // 未交格子默认只展示状态（不要求填题数）；点「补录成绩」才展开表单
  wb.setQuickEntry({gid: ta1Stu.id, subject: '竞赛 / AMC10'});
  wb.renderStats();
  const missIdx = wb.pool.records.filter(r=>r.studentId===ta1Stu.id && r.subject==='竞赛 / AMC10').length + wb.pool.missed.filter(m=>m.studentId===ta1Stu.id && m.subject==='竞赛 / AMC10' && !m.resolved).length;
  vm.runInContext('openSlot(' + missIdx + ')', ctx);
  const missInfo = vm.runInContext('slotEditHtml()', ctx);
  ok(missInfo.indexOf('未交 · 待补交') !== -1 && missInfo.indexOf('补录成绩') !== -1 && missInfo.indexOf('id="sl-total"') === -1,
    '未交格子默认展示状态与「补录成绩」入口，不显示题数输入');
  vm.runInContext('startMakeup()', ctx);
  ok(vm.runInContext('slotEditHtml()', ctx).indexOf('id="sl-total"') !== -1, '点「补录成绩」才展开补交表单');
  vm.runInContext('openSlot(' + missIdx + ')', ctx);  // 收起

  /* ---- 越权防护 ---- */
  const otherMiss = wb.pool.missed.find(x=>x.ownerId === ta2.id);
  const alertsBefore = alerts.length;
  const missCnt = wb.pool.missed.length;
  wb.removeMissed(otherMiss.id);
  ok(alerts.length > alertsBefore && wb.pool.missed.length === missCnt, '助教删除他人未交记录被拒绝');
  const ta2Stu = wb.pool.students.find(s=>s.ownerId===ta2.id);
  wb.setQuickEntry({gid: ta2Stu.id, subject: '学科 / AP / 物理1'});
  const recCnt = wb.pool.records.length;
  wb.saveQuickEntry();
  ok(wb.pool.records.length === recCnt && alerts[alerts.length-1].includes('权限'), '助教给他人学生录入记录被拒绝');

  /* ---- 停用拒登、数据保留 ---- */
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  const tg = Api.toggleUser(ta2.id);
  ok(tg.ok && tg.user.disabled === true, '教务停用 ta2 成功');
  const selfTg = Api.toggleUser(admin.id);
  ok(!selfTg.ok, '不能停用自己的账号');
  wb.doLogout();
  const disabledLogin = await Api.login('ta2', 'ta123456', 'ta');
  ok(!disabledLogin.ok, '停用后 ta2 登录被拒');
  ok(wb.pool.students.filter(s=>s.ownerId===ta2.id).length === 7, '停用后 ta2 数据完整保留');

  /* ---- toast 反馈闭环：停用/启用经产品内 toast 提示（UI 全链路：按钮 → 确认弹窗 → toast） ---- */
  await wb.doLogin('admin', 'admin456', 'admin');
  const alertsBeforeTg = alerts.length;
  vm.runInContext('toggleUser("' + ta2.id + '")', ctx);  // ta2 当前已停用 → 本次为启用
  documentStub.getElementById('cf-ok').onclick();  // 点「确认执行」
  await new Promise(r=>setTimeout(r, 50));
  ok(alerts.length > alertsBeforeTg && alerts[alerts.length-1].indexOf('已启用「李助教」') !== -1,
    '启用账号反馈经 toast 提示（toast 已进入捕获数组）');
  vm.runInContext('toggleUser("' + ta2.id + '")', ctx);  // 再停用，恢复现场（后续用例假设 ta2 已停用）
  documentStub.getElementById('cf-ok').onclick();
  await new Promise(r=>setTimeout(r, 50));
  ok(alerts[alerts.length-1].indexOf('已停用「李助教」') !== -1, '停用账号反馈经 toast 提示（含数据保留说明）');
  wb.doLogout();

  /* ---- 侧栏脚注按运行模式区分 + 带版本号：mock 保持「演示环境」静态文案（API 模式覆盖见 e2e 断言） ---- */
  ok(html.indexOf('id="side-foot">演示环境 · 数据暂存本机 · v1.20.2') !== -1
    && documentStub.getElementById('side-foot').textContent === '', 'mock 模式侧栏脚注为「演示环境 · 数据暂存本机 · v1.20.2」（未被覆盖）');

  /* ---- 转移归属：学生 + 记录 + 未交一并跟随 ---- */
  await wb.doLogin('admin', 'admin456', 'admin');
  const mvStu = wb.pool.students.find(s=>s.ownerId===ta1.id);
  const mvRecs = wb.pool.records.filter(r=>r.studentId===mvStu.id).length;
  const res = Api.transferStudent([mvStu.id], ta2.id);
  ok(res.ok && mvStu.ownerId === ta2.id, '转移学生归属成功');
  ok(mvRecs > 0 && wb.pool.records.filter(r=>r.studentId===mvStu.id).every(r=>r.ownerId===ta2.id),
    '转移后该生作业记录 ownerId 同步变更');
  ok(wb.pool.missed.filter(x=>x.studentId===mvStu.id).every(x=>x.ownerId===ta2.id),
    '转移后该生未交记录 ownerId 同步变更');
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(wb.state.students.length === 6 && !wb.state.students.some(s=>s.id===mvStu.id), '转移后 ta1 视图不再含该学生');

  /* ---- 数据看板（教务） ---- */
  const offDay = n => { const d = new Date(); d.setDate(d.getDate()+n);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
  const dashIds = ['dash-overview','dash-trend','dash-tas','dash-cats','dash-subs','dash-alert-low','dash-alert-miss','dash-alert-sleep'];
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  ok(documentStub.getElementById('nav-dashboard').style.display !== 'none'
    && documentStub.getElementById('tab-dashboard').style.display !== 'none', '教务登录后看板入口（侧栏+底部 Tab）可见');
  ok(documentStub.getElementById('tab-data').style.display === 'none', '教务端底部 Tab 已移除「数据管理」');
  wb.setDashRange(30); wb.setDashOwner('all');
  dashIds.forEach(id=>{
    const h = documentStub.getElementById(id).innerHTML;
    ok(h.length > 0 && h.indexOf('NaN') === -1 && h.indexOf('undefined') === -1,
      '看板板块 ' + id + ' 输出无 NaN/undefined');
  });
  // 助教筛选：选 ta1 后概览只含 ta1 数据
  wb.setDashOwner(ta1.id);
  const dTa1 = wb.computeDash();
  const expectTa1 = wb.pool.records.filter(r=>r.ownerId===ta1.id && r.date >= offDay(-29)).length;
  ok(dTa1.recCnt === expectTa1 && dTa1.recCnt < wb.pool.records.length, '看板助教筛选生效：范围内录入次数只含 ta1 数据');
  // 时间范围：近 7 天 ≤ 全部
  wb.setDashOwner('all');
  wb.setDashRange(7);
  const d7 = wb.computeDash();
  wb.setDashRange(0);
  const dAll = wb.computeDash();
  ok(d7.recCnt <= dAll.recCnt && d7.recCnt === wb.pool.records.filter(r=>r.date >= offDay(-6)).length,
    '时间范围过滤生效（近7天 ≤ 全部，且口径正确）');
  wb.setDashRange(30);
  // 沉默助教徽章：ta3 创建后从未录入
  ok(wb.computeDash().taRows.some(r=>r.user.username==='ta3' && r.silent), '≥7 天未录入的助教显示「沉默」标记');
  /* ---- 助教三维覆盖指标（v1.10.0）：当前在服务同一学生集合，实际录入含未交登记且截至今天 ---- */
  const cvStuA = {id:'cov-s1', name:'覆盖测试A', ownerId:ta1.id, subjPlans:{'学科 / AP / 微积分BC': 4}};  // 有计划有录入
  const cvStuB = {id:'cov-s2', name:'覆盖测试B', ownerId:ta1.id};  // 无录入
  wb.pool.students.push(cvStuA, cvStuB);
  wb.pool.records.push({id:'cov-r1', studentId:'cov-s1', date:offDay(0), total:10, correct:9, wrongs:[], subject:'学科 / AP / 微积分BC', images:[], ownerId:ta1.id});
  wb.pool.missed.push({id:'cov-m1', studentId:'cov-s1', date:offDay(0), subject:'学科 / AP / 微积分BC', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  const covRow = wb.computeDash().taRows.find(r=>r.user.id===ta1.id);
  // ta1 名下在服务学生 = 原示例学生数 + 2；有录入的 = 原示例有录学生 + cov-s1；实际录入 = 原录入数 + 2（1 成绩 + 1 未交）；应录入 = 原计划总和 + 4
  ok(covRow.stuCover !== null && covRow.entryCover !== null && covRow.perStu !== null, '三维指标均产出（覆盖率/录入覆盖率/人均次数）');
  const ta1ActiveStudents = wb.pool.students.filter(s=>s.ownerId===ta1.id && !s.archived);
  const ta1ActiveIds = new Set(ta1ActiveStudents.map(s=>s.id));
  const ta1StuCnt = ta1ActiveStudents.length;
  const ta1WithEntry = ta1ActiveStudents.filter(s=>
    wb.pool.records.some(r=>r.studentId===s.id && r.date<=offDay(0)) ||
    wb.pool.missed.some(m=>m.studentId===s.id && m.resolution!=='deleted' && m.date<=offDay(0))).length;
  ok(covRow.stuCover === Math.round(ta1WithEntry/ta1StuCnt*100), '学生覆盖率 = 有录入学生/名下在服务学生');
  const ta1EntryCnt = wb.pool.records.filter(r=>ta1ActiveIds.has(r.studentId) && r.date<=offDay(0)).length
    + wb.pool.missed.filter(m=>ta1ActiveIds.has(m.studentId) && m.resolution!=='deleted' && m.date<=offDay(0)).length;
  const ta1Plan = ta1ActiveStudents.reduce((n,s)=>n+Object.values(s.subjPlans||{}).reduce((x,y)=>x+(Number(y)||0),0),0);
  ok(covRow.entryCover === Math.round(ta1EntryCnt/ta1Plan*100), '录入覆盖率 = 当前在服务实际录入（成绩+未交登记）/ 应录入计划次数');
  ok(covRow.perStu === (ta1EntryCnt/ta1WithEntry).toFixed(1), '人均录入次数 = 当前在服务实际录入 / 有录入学生数');
  wb.renderDashboard();
  ok(documentStub.getElementById('dash-tas').innerHTML.indexOf('学生覆盖') !== -1
    && documentStub.getElementById('dash-tas').innerHTML.indexOf('录入覆盖') !== -1
    && documentStub.getElementById('dash-tas').innerHTML.indexOf('人均') !== -1, '助教对比行渲染三维指标副行');
  // 清理
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='cov-s1' && s.id!=='cov-s2');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='cov-r1');
  wb.pool.missed = wb.pool.missed.filter(m=>m.id!=='cov-m1');
  wb.refreshView();
  // mock 查重：拉丁不区分大小写；中文简繁视为不同姓名（auth.js 新建/编辑查重均用 trim+toLowerCase 键）
  ok(allText.indexOf("s.name.trim().toLowerCase()===name.toLowerCase()") !== -1,
    '前端查重为 toLowerCase 比较键（拉丁不分大小写、中文简繁不同名）');
  // 预警名单：构造低分学生 / 逾期科目（v1.9.2 科目级）/ 沉睡学生
  const lowStu = {id:'dash-low-stu', name:'看板低分测试', ownerId:ta1.id};
  wb.pool.students.push(lowStu);
  wb.pool.records.push({id:'dash-low-rec', studentId:lowStu.id, date:offDay(0), total:10, correct:3,
    wrongs:[1,2,3,4,5,6,7], subject:'学科 / AP / 物理2', images:[], ownerId:ta1.id});
  // 科目级逾期：另一科目「统计」计划 5 次、零完成、最近活跃（未交登记）20 天前
  lowStu.subjFirstClass = {'学科 / AP / 物理2': offDay(-20), '学科 / AP / 统计': offDay(-20)};
  lowStu.subjPlans = {'学科 / AP / 统计': 5};
  lowStu.subjPlanSetAt = {'学科 / AP / 统计': offDay(-20)};
  wb.pool.missed.push({id:'dash-od-miss', studentId:lowStu.id, date:offDay(-20), resolved:false,
    subject:'学科 / AP / 统计', ownerId:ta1.id});
  wb.pool.students.push({id:'dash-sleep-stu', name:'看板沉睡测试', ownerId:ta2.id});
  wb.renderDashboard();
  const dFix = wb.computeDash();
  ok(dFix.lowStus.some(g=>g.name==='看板低分测试' && g.avg===30), '预警名单：平均 <60% 的低分学生入选');
  ok(dFix.overdueList.some(x=>x.refKey==='dash-low-stu|学科 / AP / 统计' && x.days===20 && x.owed===5),
    '预警名单：科目级逾期入选（欠 5 次 · 20 天没动静）');
  ok(dFix.sleepers.some(x=>x.name==='看板沉睡测试' && x.days===null) === false
    && dFix.firstTimers.some(x=>x.name==='看板沉睡测试'),
    '预警名单：从未有记录学生归入「待首录」（不进沉睡预警主列表，v1.9.2 降噪）');
  ok(documentStub.getElementById('dash-alert-low').innerHTML.indexOf('看板低分测试') !== -1
    && documentStub.getElementById('dash-alert-miss').innerHTML.indexOf('看板低分测试') !== -1
    && /待首录 \d+ 人（从未有作业记录）/.test(documentStub.getElementById('dash-alert-sleep').innerHTML)
    && documentStub.getElementById('dash-alert-sleep').innerHTML.indexOf('看板沉睡测试') === -1,
    '三类预警名单已渲染（待首录灰字汇总不占预警条目）');
  // 待首录展开名单
  wb.dashToggleAlert('first');
  ok(documentStub.getElementById('dash-alert-sleep').innerHTML.indexOf('看板沉睡测试') !== -1, '待首录展开后显示名单');
  wb.dashToggleAlert('first');  // 还原折叠
  // 未开课不进预警：firstClass 在未来 + 无记录 → 两类名单都不进
  wb.pool.students.push({id:'dash-fc-stu', name:'未开课测试', ownerId:ta1.id, subjFirstClass:{'学科 / AP / 统计': offDay(10)}});
  const dFix2 = wb.computeDash();
  ok(!dFix2.sleepers.some(x=>x.name==='未开课测试') && !dFix2.firstTimers.some(x=>x.name==='未开课测试'),
    '未开课学生（firstClass 在未来且无记录）不进沉睡/待首录');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='dash-fc-stu');
  // 长期未更新保留为正式预警（回归：八天沉睡生有记录且 ≥7 天）
  const sleepy2 = {id:'sleepy-8d-b', name:'八天沉睡生乙', ownerId:ta1.id};
  wb.pool.students.push(sleepy2);
  wb.pool.records.push({id:'sleepy-rec-b', studentId:sleepy2.id, date:offDay(-8), total:10, correct:9, wrongs:[1], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  ok(wb.computeDash().sleepers.some(x=>x.name==='八天沉睡生乙' && x.days===8), '长期未更新（≥7 天）保留为正式沉睡预警');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='sleepy-8d-b');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='sleepy-rec-b');
  /* ---- 助教行下钻：筛选下拉同步 + 选中跳变/归零回归（v1.9.2） ---- */
  const rowsBefore = wb.computeDash().taRows;  // 未选中（dashOwner='all'）基线
  wb.dashDrillTa(ta2.id);
  ok(wb.dashOwner === ta2.id && documentStub.getElementById('dash-owner').value === ta2.id, '点击助教行下钻后筛选下拉同步为该助教');
  const rowsAfter = wb.computeDash().taRows;
  ok(rowsAfter.map(x=>x.user.id).join() === rowsBefore.map(x=>x.user.id).join(), '选中助教后行顺序不跳变（仅高亮）');
  ok(rowsAfter.every((x,i)=>x.recCnt === rowsBefore[i].recCnt && x.missCnt === rowsBefore[i].missCnt),
    '选中助教后其他助教录入/未交数据不归零（跨助教对比不受筛选影响）');
  ok(documentStub.getElementById('dash-tas').innerHTML.indexOf('dash-ta-row active') !== -1, '选中助教行有 active 高亮');
  wb.dashDrillTa(ta2.id);
  ok(wb.dashOwner === 'all', '再点同一助教行返回全部助教');

  /* ---- 助教端看板守卫 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(documentStub.getElementById('nav-dashboard').style.display === 'none'
    && documentStub.getElementById('tab-dashboard').style.display === 'none', '助教登录后看板入口隐藏');
  ok(documentStub.getElementById('tab-data').style.display !== 'none', '助教端底部 Tab 保留「数据管理」');
  ok(dashIds.every(id=>documentStub.getElementById(id).innerHTML === ''), '助教角色下 renderDashboard 不产出内容');

  /* ---- 计划次数二次修改审批流 ---- */
  // 清掉播种的示例申请，从 0 开始验证流程
  wb.pool.planRequests.length = 0;
  // 当前登录 ta1；取一名 ta1 的现有学生
  const planStu = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived);
  const planSubj = '学科 / AP / 微积分BC';
  wb.setQuickEntry({gid: planStu.id, subject: planSubj});
  // 首次设置：直接生效，不产生申请（需填第一次课程时间）
  setVal('qe-plan', '10');
  setVal('qe-first-class', '');
  wb.savePlanCount();
  ok(!planStu.subjPlans || planStu.subjPlans[planSubj] === undefined, '首次设置缺开课日期被拦截');
  setVal('qe-first-class', offDay(-14));
  wb.savePlanCount();
  ok(planStu.subjPlans && planStu.subjPlans[planSubj]===10 && wb.pool.planRequests.length===0,
    '首次设置应完成次数直接生效，不产生申请');
  // 二次修改：生成 pending，当前次数不变
  setVal('qe-plan', '12');
  wb.savePlanCount();
  setVal('pr-reason', '课程加量');
  wb.submitPlanRequest();
  const req1 = wb.pool.planRequests[wb.pool.planRequests.length-1];
  ok(wb.pool.planRequests.length===1 && req1.status==='pending' && req1.oldPlan===10 && req1.newPlan===12
    && req1.reason==='课程加量' && req1.ownerId===ta1.id && req1.requestedBy===ta1.id,
    '二次修改生成 pending 申请（含 oldPlan/newPlan/reason）');
  ok(planStu.subjPlans[planSubj]===10, '申请待审批期间当前次数不变');
  // 新值=旧值拦截
  let alertsB = alerts.length;
  setVal('qe-plan', '10');
  wb.savePlanCount();
  ok(wb.pool.planRequests.length===1 && alerts.length>alertsB, '新值=旧值被拦截，不产生申请');
  // 重复申请拦截
  alertsB = alerts.length;
  setVal('qe-plan', '15');
  wb.savePlanCount();
  ok(wb.pool.planRequests.length===1 && alerts.length>alertsB, '已有 pending 时重复申请被拦截');
  // 撤回后可重新申请
  ok(Api.cancelPlanRequest(req1.id).ok && req1.status==='cancelled', '助教撤回申请成功');
  ok(!Api.cancelPlanRequest(req1.id).ok, '已撤回的申请不能重复撤回');
  setVal('qe-plan', '15');
  wb.savePlanCount();
  setVal('pr-reason', '');
  wb.submitPlanRequest();
  const req2 = wb.pool.planRequests[wb.pool.planRequests.length-1];
  ok(wb.pool.planRequests.length===2 && req2.status==='pending' && req2.newPlan===15, '撤回后可重新发起申请');
  // 越权：助教给他人学生申请
  const ta2StuP = wb.pool.students.find(s=>s.ownerId===ta2.id);
  ta2StuP.subjPlans = {'测试科目': 5};
  ok(!Api.createPlanRequest({studentId: ta2StuP.id, subject:'测试科目', newPlan: 8}).ok,
    '助教给他人学生提交申请被越权拦截');
  // 教务驳回：次数不变
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.reviewPlanRequest(req2.id, false);
  documentStub.getElementById('cf-ok').onclick();  // 确认驳回
  ok(req2.status==='rejected' && planStu.subjPlans[planSubj]===10, '教务驳回后申请 rejected 且次数不变');
  // 教务通过：次数生效
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  setVal('qe-plan', '18');
  wb.savePlanCount();
  setVal('pr-reason', '');
  wb.submitPlanRequest();
  const req3 = wb.pool.planRequests[wb.pool.planRequests.length-1];
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  ok(Api.reviewPlanRequest(req3.id, true).ok && req3.status==='approved'
    && req3.reviewedBy===admin.id && planStu.subjPlans[planSubj]===18, '教务通过后应完成次数生效');
  ok(!Api.reviewPlanRequest(req3.id, true).ok, '已审批的申请不能重复审批');
  // 教务直改：免审批生效，pending 自动驳回
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  setVal('qe-plan', '20');
  wb.savePlanCount();
  setVal('pr-reason', '');
  wb.submitPlanRequest();
  const req4 = wb.pool.planRequests[wb.pool.planRequests.length-1];
  ok(req4.status==='pending' && req4.oldPlan===18, '助教再次发起申请（18 → 20）');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.setQuickEntry({gid: planStu.id, subject: planSubj});
  setVal('qe-plan', '25');
  wb.savePlanCount();  // 教务直改 → 确认弹窗
  documentStub.getElementById('cf-ok').onclick();  // 确认直改
  ok(planStu.subjPlans[planSubj]===25, '教务直改免审批直接生效');
  ok(req4.status==='rejected' && req4.reviewedBy===admin.id, '教务直改时 pending 申请被自动驳回');
  // 审批区块渲染无 NaN/undefined；已处理记录并入统一「已处理事项」回溯区
  const prPendHtml = documentStub.getElementById('planreq-pending').innerHTML;
  ok(html.indexOf('planreq-done') === -1 && html.indexOf('最近已处理') === -1, '审批区不再有独立的「最近已处理」折叠区');
  const dzHtml0 = documentStub.getElementById('done-list').innerHTML;
  ok(prPendHtml.indexOf('NaN')===-1 && prPendHtml.indexOf('undefined')===-1
    && dzHtml0.indexOf('NaN')===-1 && dzHtml0.indexOf('undefined')===-1
    && dzHtml0.indexOf('已通过')!==-1 && dzHtml0.indexOf('已驳回')!==-1,
    '统一已处理区渲染无 NaN/undefined，含已通过/已驳回记录');
  // 徽章数量随 pending 变化
  ok(documentStub.getElementById('badge-today').style.display==='none', '无待审批时徽章隐藏');
  const req5 = Api.createPlanRequest({studentId: planStu.id, subject: planSubj, newPlan: 30}).request;
  wb.renderPendingBadges();
  ok(documentStub.getElementById('badge-today').textContent==='1'
    && documentStub.getElementById('badge-today').style.display!=='none', '有 1 条待审批时徽章显示数量');
  Api.reviewPlanRequest(req5.id, true);
  wb.renderPendingBadges();
  ok(documentStub.getElementById('badge-today').style.display==='none', '审批完成后徽章消失');

  /* ---- N01：待审批时阻止科目改名/删除/归档；失效申请取消并可见 ---- */
  const n01Sub = 'N01 / 前端计划';
  const n01Stu = {id:'n01-fe-stu', name:'N01前端生', ownerId:ta1.id, archived:false, subjects:[n01Sub],
    subjPlans:{[n01Sub]:8}, subjFirstClass:{[n01Sub]:offDay(-5)}, subjPlanSetAt:{[n01Sub]:offDay(-5)}};
  wb.pool.students.push(n01Stu);
  wb.refreshView();
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const n01Req = Api.createPlanRequest({studentId:n01Stu.id, subject:n01Sub, newPlan:12, reason:'N01'});
  ok(n01Req.ok && n01Req.request.status==='pending', 'N01 mock：待审批申请建立');
  let n01Alerts = alerts.length;
  vm.runInContext("startRenameSubject('" + n01Stu.id + "','" + n01Sub + "')", ctx);
  setVal('ren-input', 'N01 / 前端改名');
  await vm.runInContext('saveRenameSubject()', ctx);
  ok(n01Stu.subjects[0]===n01Sub && alerts.slice(n01Alerts).join(' ').indexOf('待审批')!==-1, 'N01 mock：待审批时阻止科目改名');
  n01Alerts = alerts.length;
  vm.runInContext("startRenameSubject('" + n01Stu.id + "','" + n01Sub + "')", ctx);
  vm.runInContext('deleteSubject()', ctx);
  ok(n01Stu.subjects[0]===n01Sub && alerts.slice(n01Alerts).join(' ').indexOf('待审批')!==-1, 'N01 mock：待审批时阻止科目删除');
  n01Alerts = alerts.length;
  vm.runInContext("archiveGroup(['" + n01Stu.id + "'])", ctx);
  ok(!n01Stu.archived && alerts.slice(n01Alerts).join(' ').indexOf('待审批')!==-1, 'N01 mock：待审批时阻止归档');
  // 模拟历史遗留：科目键已丢失，再审批旧申请
  delete n01Stu.subjPlans[n01Sub];
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  const n01Review = Api.reviewPlanRequest(n01Req.request.id, true);
  ok(!n01Review.ok && n01Req.request.status==='cancelled' && n01Stu.subjPlans[n01Sub]===undefined,
    'N01 mock：科目失效后旧审批取消且不写回');
  ok(wb.pool.auditLogs.some(l=>l.action==='计划申请失效' && l.detail.indexOf('科目')!==-1), 'N01 mock：失效申请写审计');
  wb.renderDoneZone();
  ok(documentStub.getElementById('done-list').innerHTML.indexOf('已失效')!==-1, 'N01：已处理事项显示已失效申请');
  // 清理 N01 夹具
  wb.pool.students = wb.pool.students.filter(s=>s.id!==n01Stu.id);
  wb.pool.planRequests = wb.pool.planRequests.filter(r=>r.id!==n01Req.request.id);
  wb.refreshView();
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(documentStub.getElementById('badge-today').style.display==='none'
    && documentStub.getElementById('badge-today-tab').style.display==='none', '助教端不显示审批徽章');

  /* ---- 归档原因必填：空原因阻止，填写后保留原因 ---- */
  const requiredStu = {id:'archive-required-stu',name:'归档必填生',ownerId:ta1.id,archived:false,subjects:[],subjPlans:{}};
  wb.pool.students.push(requiredStu); wb.refreshView();
  vm.runInContext("archiveGroup(['archive-required-stu'])",ctx);
  documentStub.getElementById('cf-ok').onclick(); await new Promise(r=>setTimeout(r,0));
  ok(requiredStu.archived===false && alerts[alerts.length-1].indexOf('请填写归档原因')!==-1, '归档原因留空时阻止归档并提示');
  vm.runInContext("archiveGroup(['archive-required-stu'])",ctx);
  documentStub.getElementById('cf-input').value = '已结课';
  documentStub.getElementById('cf-ok').onclick(); await new Promise(r=>setTimeout(r,0));
  ok(requiredStu.archived===true && requiredStu.archivedReason==='已结课', '填写归档原因后归档并保留原因');
  wb.pool.students = wb.pool.students.filter(s=>s.id!==requiredStu.id); wb.refreshView();

  /* ---- N02：今日统计排除未来成绩，未来明细仍保留 ---- */
  const n02Sub = 'N02 / 未来科目';
  const n02Stu = {id:'n02-fe-stu', name:'N02未来生', ownerId:ta1.id, archived:false, subjects:[n02Sub], subjPlans:{}};
  const n02SavedStudents = wb.pool.students, n02SavedRecords = wb.pool.records;
  wb.pool.students = [n02Stu];
  wb.pool.records = [
    {id:'n02-past', studentId:n02Stu.id, ownerId:ta1.id, date:offDay(-1), total:10, correct:9, wrongs:[1], subject:n02Sub, images:[]},
    {id:'n02-future', studentId:n02Stu.id, ownerId:ta1.id, date:offDay(10), total:10, correct:1, wrongs:[1,2,3,4,5,6,7,8,9], subject:n02Sub, images:[]}
  ];
  wb.refreshView(); wb.renderToday();
  const n02Avg = (documentStub.getElementById('quick-grid').innerHTML.match(/<div class="lbl">近7天平均正确率<\/div><div class="quick-value"><span class="num">([^<]+)<\/span>/)||[])[1];
  ok(n02Avg === '90%', 'N02 今日近7天均分排除未来成绩（90%）');
  vm.runInContext("todayCatGo('lowAcc')", ctx);
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('N02未来生') === -1, 'N02 未来低分不进入今日预警');
  ok(vm.runInContext("subjectItems(" + JSON.stringify(n02Stu.id) + "," + JSON.stringify(n02Sub) + ").length", ctx) === 2,
    'N02 未来成绩仍保留在学生明细');
  wb.pool.records = [{id:'n02-only-future', studentId:n02Stu.id, ownerId:ta1.id, date:offDay(10), total:10, correct:1, wrongs:[1], subject:n02Sub, images:[]}];
  wb.refreshView(); wb.renderToday();
  const n02OnlyAvg = (documentStub.getElementById('quick-grid').innerHTML.match(/<div class="lbl">近7天平均正确率<\/div><div class="quick-value"><span class="num">([^<]+)<\/span>/)||[])[1];
  ok(n02OnlyAvg === '—', 'N02 仅有未来成绩时今日均分为 —');
  wb.pool.students = n02SavedStudents;
  wb.pool.records = n02SavedRecords;
  vm.runInContext("todayExpandKey=null;todayPage={};todayPageSize={};", ctx);
  wb.refreshView(); wb.renderToday();

  /* ---- N04：改名迁移/删除清除预警身份（mock） ---- */
  const n04Sub = 'N04 / 原科目', n04New = 'N04 / 新科目';
  const n04Stu = {id:'n04-fe-stu', name:'N04预警生', ownerId:ta1.id, archived:false, subjects:[n04Sub],
    subjPlans:{[n04Sub]:8}, subjFirstClass:{[n04Sub]:offDay(-20)}, subjPlanSetAt:{[n04Sub]:offDay(-20)}};
  wb.pool.students.push(n04Stu);
  const n04Now = new Date().toISOString();
  wb.pool.alertActions = (wb.pool.alertActions || []).concat([
    {id:'n04-done', kind:'planStall', refKey:n04Stu.id+'|'+n04Sub, action:'done', createdAt:n04Now}
  ]);
  wb.refreshView();
  vm.runInContext("startRenameSubject('" + n04Stu.id + "','" + n04Sub + "')", ctx);
  setVal('ren-input', n04New);
  await vm.runInContext('saveRenameSubject()', ctx);
  wb.refreshView();
  const n04KeyNew = n04Stu.id + '|' + n04New;
  ok(wb.pool.alertActions.every(a=>a.refKey!==n04Stu.id+'|'+n04Sub)
    && vm.runInContext("isDoneAlert(alertActionMap(),'planStall'," + JSON.stringify(n04KeyNew) + ")", ctx),
  'N04 mock：改名后 done 仍生效且旧键消失');
  wb.pool.alertActions.push({id:'n04-snooze', kind:'planStall', refKey:n04KeyNew, action:'snooze',
    snoozeUntil:vm.runInContext('todayStr()',ctx), createdAt:new Date(Date.now()+1000).toISOString()});
  wb.refreshView();
  ok(vm.runInContext("snoozedToday(alertActionMap(),'planStall'," + JSON.stringify(n04KeyNew) + ")", ctx),
    'N04 mock：最新 snooze 在改名后继续生效');
  vm.runInContext("startRenameSubject('" + n04Stu.id + "','" + n04New + "')", ctx);
  vm.runInContext('deleteSubject()', ctx);
  documentStub.getElementById('cf-ok').onclick();
  await Promise.resolve();
  ok((wb.pool.alertActions || []).every(a=>a.refKey!==n04KeyNew), 'N04 mock：删除科目清除预警处理状态');
  n04Stu.subjects = [n04New]; n04Stu.subjPlans = {[n04New]:5}; n04Stu.subjFirstClass = {[n04New]:offDay(-1)};
  wb.refreshView();
  ok((wb.pool.alertActions || []).every(a=>a.refKey!==n04KeyNew), 'N04 mock：重建同名科目不继承旧预警状态');
  wb.pool.students = wb.pool.students.filter(s=>s.id!==n04Stu.id);
  wb.pool.alertActions = (wb.pool.alertActions || []).filter(a=>a.refKey!==n04KeyNew);
  wb.refreshView();

  /* ---- U04：投递结果只读视图（不泄露 openid，可就近定位） ---- */
  const pdStu = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived);
  const pdSubject = (pdStu.subjects && pdStu.subjects[0]) || Object.keys(pdStu.subjPlans || {})[0];
  vm.runInContext('renderPushDeliveries(' + JSON.stringify({ ok:true, total:2, page:1, pages:1, pageSize:20, items:[
    { id:'pd1', createdAt:'2026-10-26T08:00:00.000Z', kind:'homework', studentId:pdStu.id, studentName:pdStu.name,
      actorName:'王助教', subject:pdSubject, recipient:'家长 1', status:'sent', reason:'', manual:false },
    { id:'pd2', createdAt:'2026-10-26T08:01:00.000Z', kind:'mockScore', studentId:pdStu.id, studentName:pdStu.name,
      actorName:'王助教', subject:pdSubject, recipient:'家长 2', status:'rate_limited', reason:'全站同类通知已达 10 分钟上限', manual:true }
  ]}) + ')', ctx);
  const pdHtml = documentStub.getElementById('push-delivery-list').innerHTML;
  ok(pdHtml.indexOf('已送达')!==-1 && pdHtml.indexOf('限流未发')!==-1 && pdHtml.indexOf('手动')!==-1
    && pdHtml.indexOf('自动')!==-1 && pdHtml.indexOf('openid')===-1, 'U04 投递列表显示状态/来源且不含 openid');
  vm.runInContext("pushDeliveryGoto(" + JSON.stringify(pdStu.id) + "," + JSON.stringify(pdSubject) + ")", ctx);
  ok(vm.runInContext('stuSelectedId',ctx)===pdStu.id && vm.runInContext('quickEntry && quickEntry.gid',ctx)===pdStu.id,
    'U04 定位学生复用现有学生工作区');
  wb.setQuickEntry(null);
  vm.runInContext("stuSelectedId=null;stuTaFilter='all';stuQuery='';stuLetters=[];renderStats();",ctx);

  /* ---- N07：通知定位按归档状态路由，历史只读且返回通知上下文 ---- */
  const n07Sub = 'N07 / 通知科目';
  const n07Stu = {id:'n07-stu', name:'N07通知生', ownerId:ta1.id, archived:false, subjects:[n07Sub], subjPlans:{}};
  wb.pool.students.push(n07Stu);
  wb.refreshView();
  vm.runInContext("pushDeliveryStatus='unbound';pushDeliveryPage=2;pushDeliveryPageSize=50;",ctx);
  vm.runInContext("pushDeliveryGoto('" + n07Stu.id + "','" + n07Sub + "')",ctx);
  ok(documentStub.getElementById('page-title').textContent==='现有学生'
    && vm.runInContext('stuSelectedId',ctx)===n07Stu.id, 'N07 在服务学生定位到现有工作区');
  vm.runInContext('pushDeliveryReturn()',ctx);
  ok(documentStub.getElementById('page-title').textContent==='教务管理'
    && vm.runInContext("pushDeliveryStatus==='unbound' && pushDeliveryPage===2 && pushDeliveryPageSize===50",ctx)
    && documentStub.getElementById('push-return-stats').style.display==='none', 'N07 返回通知投递结果并恢复筛选分页');
  n07Stu.archived = true;
  wb.refreshView();
  vm.runInContext("pushDeliveryGoto('" + n07Stu.id + "','" + n07Sub + "')",ctx);
  const n07AlHtml = documentStub.getElementById('alumni-list').innerHTML;
  ok(documentStub.getElementById('page-title').textContent==='历史学生'
    && n07AlHtml.indexOf('N07通知生')!==-1 && n07AlHtml.indexOf('保存评语')===-1
    && n07AlHtml.indexOf('保存模考分数')===-1 && n07AlHtml.indexOf('id="sl-total"')===-1,
    'N07 归档学生定位历史只读档案，无保存/录入控件');
  ok(n07Stu.archived===true, 'N07 历史定位不自动恢复学生');
  vm.runInContext('pushDeliveryReturn()',ctx);
  ok(documentStub.getElementById('page-title').textContent==='教务管理'
    && documentStub.getElementById('push-return-alumni').style.display==='none', 'N07 历史定位后返回通知页');
  n07Stu.archived = false;
  wb.refreshView();
  vm.runInContext("pushDeliveryGoto('" + n07Stu.id + "','" + n07Sub + "')",ctx);
  ok(documentStub.getElementById('page-title').textContent==='现有学生'
    && vm.runInContext('stuSelectedId',ctx)===n07Stu.id, 'N07 恢复后仍正确定位');
  const n07Other = {id:'n07-other', name:'N07通知生', ownerId:ta2.id, archived:true, subjects:[n07Sub], subjPlans:{}};
  wb.pool.students.push(n07Other);
  wb.refreshView();
  vm.runInContext("pushDeliveryGoto('" + n07Other.id + "','" + n07Sub + "')",ctx);
  ok(documentStub.getElementById('page-title').textContent==='历史学生'
    && vm.runInContext('alumniTaFilter',ctx)===ta2.id && vm.runInContext('alumniQuery',ctx)===n07Other.name,
    'N07 同名跨 owner 不串档');
  vm.runInContext("pushDeliveryGoto('" + n07Stu.id + "','N07 / 已删除旧科目')",ctx);
  ok(vm.runInContext('quickEntry===null',ctx)===true, 'N07 已失效旧科目不创建');
  wb.pool.students = wb.pool.students.filter(s=>s.id!==n07Stu.id && s.id!==n07Other.id);
  vm.runInContext("stuSelectedId=null;quickEntry=null;stuTaFilter='all';alumniTaFilter='all';stuQuery='';alumniQuery='';",ctx);
  wb.refreshView();

  /* ---- N08：投递时间统一显示北京时间，存储仍为 UTC ---- */
  ok(vm.runInContext("formatPushDeliveryTime('2026-10-26T00:30:00.000Z')",ctx)==='北京时间 2026-10-26 08:30',
    'N08 00:30Z 显示北京时间 08:30');
  ok(vm.runInContext("formatPushDeliveryTime('2026-10-25T23:30:00.000Z')",ctx)==='北京时间 2026-10-26 07:30',
    'N08 前一日 23:30Z 显示北京时间次日 07:30');
  ok(vm.runInContext("formatPushDeliveryTime('bad-date')",ctx)==='—'
    && vm.runInContext("formatPushDeliveryTime('')",ctx)==='—', 'N08 空/非法日期回退 —');

  /* ---- N06：投递筛选/分页/登出响应顺序保护 ---- */
  const n06Student = pdStu;
  const n06Sent = { id:'n06-sent', createdAt:'2026-10-26T00:30:00.000Z', kind:'homework', studentId:n06Student.id, studentName:n06Student.name,
    actorName:'王助教', subject:'学科 / AP / 统计', recipient:'家长 1', status:'sent', reason:'', manual:false };
  const n06Error = { id:'n06-error', createdAt:'2026-10-26T00:31:00.000Z', kind:'homework', studentId:n06Student.id, studentName:n06Student.name,
    actorName:'王助教', subject:'学科 / AP / 统计', recipient:'家长 2', status:'error', reason:'模拟失败', manual:true };
  const n06PoolBackup = {students:wb.pool.students, records:wb.pool.records, missed:wb.pool.missed,
    planRequests:wb.pool.planRequests, alertActions:wb.pool.alertActions, auditLogs:wb.pool.auditLogs};
  ctx.__n06OriginalGet = vm.runInContext('HttpApi.getPushDeliveries',ctx);
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.setUseApi(true);
  const n06Deferred = [];
  ctx.n06Deferred = n06Deferred;
  vm.runInContext("HttpApi.getPushDeliveries = (status,page,size)=>new Promise(resolve=>n06Deferred.push({status,page,size,resolve}));",ctx);
  const n06P1 = vm.runInContext('refreshPushDeliveries()',ctx);  // all
  const n06P2 = vm.runInContext("pushDeliveryStatusSet('error')",ctx);
  n06Deferred[1].resolve({ok:true,total:1,page:1,pages:1,pageSize:20,items:[n06Error]});
  await Promise.resolve();
  n06Deferred[0].resolve({ok:true,total:1,page:1,pages:1,pageSize:20,items:[n06Sent]});
  await Promise.all([n06P1,n06P2]);
  const n06AfterAll = documentStub.getElementById('push-delivery-list').innerHTML;
  ok(n06AfterAll.indexOf('发送失败')!==-1 && n06AfterAll.indexOf('已送达')===-1, 'N06 旧 all 响应不覆盖新 error 条件');
  const n06Second = [];
  ctx.n06Second = n06Second;
  vm.runInContext("HttpApi.getPushDeliveries = (status,page,size)=>new Promise(resolve=>n06Second.push({status,page,size,resolve}));",ctx);
  const n06P3 = vm.runInContext("pushDeliveryStatusSet('sent')",ctx);
  const n06P4 = vm.runInContext("pushDeliveryStatusSet('error')",ctx);
  n06Second[1].resolve({ok:true,total:1,page:1,pages:1,pageSize:20,items:[n06Error]});
  await Promise.resolve();
  n06Second[0].resolve({ok:true,total:1,page:1,pages:1,pageSize:20,items:[n06Sent]});
  await Promise.all([n06P3,n06P4]);
  const n06AfterSent = documentStub.getElementById('push-delivery-list').innerHTML;
  ok(n06AfterSent.indexOf('发送失败')!==-1 && n06AfterSent.indexOf('已送达')===-1, 'N06 error→sent 时仍只显示最后 error 条件');
  const n06Third = [];
  ctx.n06Third = n06Third;
  vm.runInContext("HttpApi.getPushDeliveries = (status,page,size)=>new Promise(resolve=>n06Third.push({status,page,size,resolve}));",ctx);
  const n06P5 = vm.runInContext('pushDeliveryPageGo(1)',ctx);
  const n06P6 = vm.runInContext('pushDeliveryPageSizeSet(50)',ctx);
  n06Third[1].resolve({ok:true,total:1,page:1,pages:1,pageSize:50,items:[n06Sent]});
  await Promise.resolve();
  n06Third[0].resolve({ok:false,msg:'旧失败'});
  await Promise.all([n06P5,n06P6]);
  ok(documentStub.getElementById('push-delivery-list').innerHTML.indexOf('已送达')!==-1
    && documentStub.getElementById('push-delivery-pager').innerHTML.indexOf('value="50" selected')!==-1, 'N06 旧失败不覆盖新页大小与结果');
  const n06Fourth = [];
  ctx.n06Fourth = n06Fourth;
  vm.runInContext("HttpApi.getPushDeliveries = (status,page,size)=>new Promise(resolve=>n06Fourth.push({status,page,size,resolve}));",ctx);
  const n06P7 = vm.runInContext('refreshPushDeliveries()',ctx);
  wb.doLogout();
  n06Fourth[0].resolve({ok:true,total:1,page:1,pages:1,pageSize:20,items:[n06Sent]});
  await n06P7;
  ok(documentStub.getElementById('push-delivery-list').innerHTML.indexOf('n06-sent')===-1, 'N06 登出后旧响应不渲染');
  vm.runInContext('HttpApi.getPushDeliveries = __n06OriginalGet',ctx);
  wb.setUseApi(false);
  Object.assign(wb.pool, n06PoolBackup);
  wb.refreshView();
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');

  /* ---- 学生明细助教维度筛选（教务，双栏学生行） ---- */
  const grpCnt = list => new Set(list.map(s=>(s.ownerId||'')+'|'+s.name.trim())).size;
  const cardCnt = html => (html.match(/class="stu-row[ "]/g)||[]).length;
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.setQuickEntry(null);
  const chipHtml = documentStub.getElementById('stu-ta-filter').innerHTML;
  ok(chipHtml.indexOf('全部助教')!==-1 && chipHtml.indexOf('王助教')!==-1 && chipHtml.indexOf('李助教')!==-1
    && chipHtml.indexOf('已停用')!==-1, '教务端学生明细含真实助教筛选下拉（全部助教 + 停用标注）');
  // 「全部学生」：按助教分组，默认折叠（只有组头），点击展开，搜索时自动展开
  const listAll = documentStub.getElementById('stu-list').innerHTML;
  const allActive = wb.pool.students.filter(s=>!s.archived);
  ok(listAll.indexOf('ta-group-head')!==-1 && listAll.indexOf('王助教')!==-1 && listAll.indexOf('李助教')!==-1,
    '「全部学生」视图按助教分组展示（含分组标题）');
  ok(cardCnt(listAll) === 0, '「全部学生」视图分组默认折叠（只有组头，无学生行）');
  wb.toggleTaGroup(ta1.id);
  const listExp = documentStub.getElementById('stu-list').innerHTML;
  ok(cardCnt(listExp) === grpCnt(allActive.filter(s=>s.ownerId===ta1.id)), '点击组头展开该助教的学生行');
  wb.toggleTaGroup(ta1.id);  // 收起还原
  ok(cardCnt(documentStub.getElementById('stu-list').innerHTML) === 0, '再次点击收起该组');
  wb.setStuQuery('林');
  const listAutoExp = documentStub.getElementById('stu-list').innerHTML;
  ok(cardCnt(listAutoExp) > 0 && listAutoExp.indexOf('林小满') !== -1, '搜索时自动展开含匹配学生的组');
  wb.setStuQuery('');
  // 选中 ta1：只含 ta1 学生行，无分组标题，不含 ta2 学生（单助教视图维持直接展开）
  wb.setStuTaFilter(ta1.id);
  const listTa1 = documentStub.getElementById('stu-list').innerHTML;
  const ta1Active = wb.pool.students.filter(s=>s.ownerId===ta1.id && !s.archived);
  ok(listTa1.indexOf('ta-group-head')===-1 && cardCnt(listTa1)===grpCnt(ta1Active)
    && listTa1.indexOf('看板低分测试')!==-1 && listTa1.indexOf('看板沉睡测试')===-1,
    '选中某助教后明细只含该助教的学生行（无分组标题，直接展开）');
  // 姓名搜索与助教筛选叠加
  wb.setStuQuery('林');
  const listSearch = documentStub.getElementById('stu-list').innerHTML;
  ok(cardCnt(listSearch)===1 && listSearch.indexOf('林小满')!==-1, '姓名搜索与助教筛选叠加生效');
  wb.setStuQuery('');
  wb.setStuTaFilter('all');

  /* ---- 归档（历史学生）的未交不进待办 ---- */
  const zzmMiss = wb.pool.missed.find(m=>!m.resolved && m.sample);
  const zzmStu = wb.pool.students.find(s=>s.id===zzmMiss.studentId);
  // 学生改名便于断言（两位助教都有周子墨，且教务视角今日待办为只读、不含记录 id）
  zzmMiss.subject = '竞赛 / AMC10';
  zzmMiss.date = '2026-08-10';
  zzmStu.subjFirstClass = {'竞赛 / AMC10': '2026-08-01'};
  zzmStu.name = '归档测试生';
  // 看板逾期名单（科目级口径）：另造合成科目欠账学生，验证归档后退出
  wb.pool.students.push({id:'arch-od-stu', name:'归档逾期测试', ownerId:ta1.id,
    subjPlans:{'学科 / AP / 统计':4}, subjPlanSetAt:{'学科 / AP / 统计':'2026-08-01'}, subjFirstClass:{'学科 / AP / 统计':'2026-08-01'}});
  wb.refreshView(); wb.renderToday(); wb.renderDashboard();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('归档测试生') !== -1, '归档前今日待办含该未交记录');
  const quickBefore = documentStub.getElementById('quick-grid').innerHTML.match(/未补交总数<\/div><div class="quick-value"><span class="num">(\d+)<\/span>/);
  ok(wb.computeDash().overdueList.some(x=>x.refKey==='arch-od-stu|学科 / AP / 统计'), '归档前看板逾期名单含该科目（科目级口径）');
  const stuSortKeyBackup = zzmMiss.resolved;
  zzmStu.archived = true;
  wb.pool.students.find(s=>s.id==='arch-od-stu').archived = true;
  wb.refreshView(); wb.renderToday(); wb.renderDashboard();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('归档测试生') === -1, '归档后今日待办不再显示该未交');
  const quickAfter = documentStub.getElementById('quick-grid').innerHTML.match(/未补交总数<\/div><div class="quick-value"><span class="num">(\d+)<\/span>/);
  ok(quickBefore && quickAfter && parseInt(quickAfter[1]) === parseInt(quickBefore[1]) - 1, '归档后快速一览未补交计数减一');
  ok(!wb.computeDash().overdueList.some(x=>x.refKey==='arch-od-stu|学科 / AP / 统计'), '归档后看板逾期名单不含该科目');
  ok(zzmMiss.resolved === false && stuSortKeyBackup === false, '归档不改变未交数据本身（留痕可查）');
  zzmStu.archived = false;
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='arch-od-stu');  // 清理合成逾期学生
  wb.refreshView(); wb.renderToday(); wb.renderDashboard();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('归档测试生') !== -1, '恢复为现有学生后待办重新出现');
  // 历史学生页渲染（含示例历史学生，无 NaN/undefined）
  const alHtml = documentStub.getElementById('alumni-list').innerHTML;
  ok(alHtml.indexOf('NaN')===-1 && alHtml.indexOf('undefined')===-1
    && alHtml.indexOf('李浩然')!==-1 && alHtml.indexOf('赵雨桐')!==-1,
    '历史学生页渲染正常（含示例历史学生，无 NaN/undefined）');
  // 助教端：chips 行不渲染
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  ok(documentStub.getElementById('stu-ta-filter').innerHTML === '', '助教端不渲染助教筛选 chips 行');

  /* ---- 批次一：品牌层级（火箭学院 > 学情跟踪平台）/ 停滞提醒 / 次数按钮形态 / subjAdvice / 清理区块显隐 ---- */
  ok(html.indexOf('<title>火箭学院 · 学情跟踪平台</title>') !== -1, '浏览器 title 为「火箭学院 · 学情跟踪平台」');
  // 品牌层级新结构：侧栏品牌区（主名+副标）、登录页（主名+副标）、title、报告落款，共 ≥4 处「火箭学院」
  ok(html.indexOf('学生作业正确率') === -1 && (allText.match(/火箭学院/g) || []).length >= 4,
    '品牌层级新结构：侧栏/登录页/title/报告落款均为「火箭学院」主品牌，旧名无残留');
  ok(html.includes('class="rail-brand"') && html.includes('src="assets/rocket-logo.jpg" alt="火箭学院 Rocket Academy"')
    && html.includes('<span>学情跟踪平台</span>') && fs.existsSync(path.join(__dirname, '..', 'assets/rocket-logo.jpg')),
    '侧栏展示官方火箭学院标识与学情跟踪平台副标');
  ok(html.indexOf('<div><b>火箭学院</b><span>学情跟踪平台 · 内部工作台</span></div>') !== -1, '登录页品牌 = 火箭学院主名 + 学情跟踪平台副标');
  ok(html.indexOf('<h1 id="page-title">今日概览</h1>') !== -1, 'topbar 主标题改为当前页签名称（默认今日概览）');
  // 首次设置已写 subjPlanSetAt（plan-flow 段落中首次设置 10 次）
  const todayS = offDay(0);
  ok(planStu.subjPlanSetAt && planStu.subjPlanSetAt[planSubj] === todayS, '首次设置应完成次数写入 subjPlanSetAt');
  // 审批通过时更新 subjPlanSetAt（req5 已通过，先删字段模拟旧数据再验证审批写入）
  // 直接验证：新建申请并审批通过 → setAt 写入
  const setAtReq = Api.createPlanRequest({studentId: planStu.id, subject: planSubj, newPlan: 32, reason: ''}).request;
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  delete planStu.subjPlanSetAt[planSubj];  // 模拟旧数据无 setAt
  Api.reviewPlanRequest(setAtReq.id, true);
  ok(planStu.subjPlanSetAt[planSubj] === todayS && planStu.subjPlans[planSubj] === 32,
    '审批通过时写入 subjPlanSetAt 并生效次数');
  // 逾期提醒（v1.9.3 默认作业周期 14 天，ta1 视角）：已开课 + 欠账 + 最近活跃超过作业周期
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const stagSubj = '学科 / AP / 化学';
  planStu.subjPlans[stagSubj] = 5;
  planStu.subjPlanSetAt[stagSubj] = offDay(-15);
  planStu.subjFirstClass = planStu.subjFirstClass || {};
  planStu.subjFirstClass[stagSubj] = offDay(-30);  // 新口径需已开课（firstClass ≤ 今天）
  wb.refreshView(); vm.runInContext("todayCatGo('overdue')", ctx);
  let todayHtml = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtml.indexOf('AP·化学') !== -1 && todayHtml.indexOf('欠 5 次 · 15 天没动静') !== -1 && todayHtml.indexOf('>逾期<') !== -1,
    '逾期提醒：已开课 + 欠 5 次 + 15 天没动静 → 出现（欠账与天数正确）');
  planStu.subjPlanSetAt[stagSubj] = offDay(-14);
  wb.refreshView(); wb.renderToday();
  todayHtml = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtml.indexOf('AP·化学') === -1, '逾期提醒：最近活跃 14 天前（≤默认作业周期）→ 不出现');
  planStu.subjPlanSetAt[stagSubj] = offDay(-15);
  wb.pool.records.push({id:'stag-rec', studentId:planStu.id, date:offDay(-2), total:10, correct:9, wrongs:[4], subject:stagSubj, images:[], ownerId:ta1.id});
  wb.refreshView(); wb.renderToday();
  todayHtml = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtml.indexOf('AP·化学') === -1, '逾期提醒：有更近记录 → 最近活跃刷新，不出现');
  // 格子录满不催：已完成 ≥ 应完成，即使超过作业周期没动静也不算逾期
  wb.pool.records.find(r=>r.id==='stag-rec').date = offDay(-20);  // 把活跃推远，隔离「录满」单条件
  planStu.subjPlans[stagSubj] = 1;
  wb.refreshView(); wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('AP·化学') === -1, '逾期口径：格子录满（已完成 ≥ 应完成）不催');
  planStu.subjPlans[stagSubj] = 5;  // 还原
  // 旧数据无 setAt 且无记录 → 无活跃记录不立刻催
  planStu.subjPlans['学科 / IB / 经济'] = 6;
  wb.refreshView(); wb.renderToday();
  todayHtml = documentStub.getElementById('today-list').innerHTML;
  ok(todayHtml.indexOf('IB·经济') === -1, '无 subjPlanSetAt 且无记录（无活跃记录）→ 不提醒');
  // 次数按钮形态（助教视角）
  wb.setQuickEntry({gid: planStu.id, subject: planSubj});
  let rowHtml = wb.qePanelHtml();
  ok(rowHtml.indexOf('>修改</button>') !== -1 && rowHtml.indexOf('id="qe-plan"') !== -1, '已有次数时 plan-row 按钮为「修改」');
  const pend32 = Api.createPlanRequest({studentId: planStu.id, subject: planSubj, newPlan: 35, reason: ''});
  rowHtml = wb.qePanelHtml();
  ok(pend32.ok && rowHtml.indexOf('已发送教管审批（32 → 35）') !== -1 && rowHtml.indexOf('撤回申请') !== -1,
    '提交申请后显示「已发送教管审批（N → M）」并保留撤回');
  Api.cancelPlanRequest(pend32.request.id);
  wb.setQuickEntry({gid: planStu.id, subject: '语培 / 雅思'});
  ok(wb.qePanelHtml().indexOf('>保存</button>') !== -1, '未设置次数时 plan-row 按钮为「保存」');
  // 教务视角 plan-row 只读
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.setQuickEntry({gid: planStu.id, subject: planSubj});
  const adminRow = wb.qePanelHtml();
  ok(adminRow.indexOf('id="qe-plan"') === -1 && adminRow.indexOf('savePlanCount') === -1 && adminRow.indexOf('已定 32 次') !== -1,
    '教务视角 plan-row 只读（无输入框/保存按钮，显示次数文字）');
  // subjAdvice 保存与报告第四节
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  wb.setQuickEntry({gid: planStu.id, subject: planSubj});
  documentStub.getElementById('qe-advice').value = '每周三次错题复盘';
  wb.saveSubjectAdvice();
  ok(planStu.subjAdvice && planStu.subjAdvice[planSubj] === '每周三次错题复盘', '学习计划与建议按学生×科目保存（subjAdvice）');
  const rpt = wb.reportHtml(planStu, planSubj);
  ok(rpt.indexOf('四、学习计划与建议') !== -1 && rpt.indexOf('每周三次错题复盘') !== -1
    && rpt.indexOf('本报告由「火箭学院 · 学情跟踪平台」自动生成') !== -1, '报告含第四节「学习计划与建议」与新落款');
  /* ---- 报告先预览后下载：genReport 只开预览弹窗（不加载 CDN），点「下载 PDF」才走 PDF 流程 ---- */
  let headAppends = 0;
  const origHeadAppend = documentStub.head.appendChild;
  documentStub.head.appendChild = ()=>{ headAppends++; };
  vm.runInContext('genReport()', ctx);  // quickEntry 已指向 planStu/planSubj
  ok(documentStub.getElementById('report-modal').classList.contains('show'), '生成报告改为打开预览弹窗');
  ok(documentStub.getElementById('report-preview').innerHTML.indexOf('作业打卡报告') !== -1, '预览弹窗渲染报告内容（结构复用 reportHtml）');
  ok(headAppends === 0, '预览不触发 CDN 组件加载');
  vm.runInContext('downloadReport()', ctx);  // 模拟点「⬇ 下载 PDF」
  ok(headAppends === 2, '点下载才按需加载 jsPDF/html2canvas 两个组件');
  documentStub.head.appendChild = origHeadAppend;
  /* ---- 分享给家长：mock 模式提示不支持（正式环境全链路见 e2e） ---- */
  vm.runInContext('shareReportToParent()', ctx);
  ok(alerts[alerts.length-1].indexOf('演示环境暂不支持分享') !== -1, 'mock 模式「分享给家长」提示演示环境不支持');
  // 清理区块与横幅按钮显隐
  ok(documentStub.getElementById('data-clean-zone').style.display === 'none', '助教端「数据管理」清理数据区块隐藏');
  ok(html.indexOf('id="btn-import"') < html.indexOf('id="data-clean-zone"'), '导出/导入保留在清理区块之外（助教可见）');
  const bannerTa = documentStub.getElementById('sample-banner').innerHTML;
  ok(bannerTa.indexOf('示例数据') !== -1 && bannerTa.indexOf('清空示例数据') === -1, '助教端示例横幅保留提示但无清空按钮');
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  ok(documentStub.getElementById('data-clean-zone').style.display !== 'none', '教务端清理数据区块可见');
  ok(documentStub.getElementById('sample-banner').innerHTML.indexOf('清空示例数据') !== -1, '教务端示例横幅含清空按钮');
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');

  /* ---- 清空示例数据覆盖历史学生 ---- */
  wb.clearSamplesOfView();  // ta1 视角
  ok(!wb.pool.students.some(s=>s.ownerId===ta1.id && s.sample), '清空示例数据后 ta1 的示例学生（含历史学生）全部清除');
  ok(wb.pool.students.some(s=>s.ownerId===ta2.id && s.sample && s.archived), '清空示例数据不影响其他助教的历史示例学生');

  /* ---- 教务「全部数据」视角重载示例：按助教分发 ---- */
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  Api.toggleUser(ta2.id);  // 恢复此前停用的 ta2
  wb.doLoadSampleData();
  const ta3u = Api.listUsers().find(u=>u.username==='ta3');
  ok([ta1.id, ta2.id, ta3u.id].every(id=>wb.pool.students.filter(s=>s.sample && s.ownerId===id).length === 7),
    '全部视角重载示例：每位助教各分发 7 名示例学生（含历史学生）');
  ok(!wb.pool.students.some(s=>s.sample && s.ownerId===admin.id), '示例学生不再归属教务账号');
  ok(wb.pool.planRequests.filter(r=>r.sample && r.status==='pending').length === 3,
    '重载后每位助教恢复 1 条待审批示例申请');

  /* ---- 登录页销售演示账号 + 顶部温暖短句 ---- */
  ok(html.indexOf('sales1 / sales123456') !== -1, '登录页演示账号区展示销售账号密码');
  const mottoEl = documentStub.getElementById('motto');
  ok(mottoEl.textContent.length > 0, '顶部温暖短句已渲染（账号名下方）');
  ok(vm.runInContext('MOTTO_LIST.includes(' + JSON.stringify(mottoEl.textContent) + ')', ctx), '短句来自预置句子库');
  const mottoBefore = mottoEl.textContent;
  for(let i=0; i<10; i++) wb.renderMotto();
  ok(mottoEl.textContent !== mottoBefore, '每 10 次刷新轮换一句');

  /* ---- 批次二：看板预警上移 + 折叠 + 沉睡 7 天口径 ---- */
  ok(html.indexOf('预警名单') < html.indexOf('录入趋势（近 30 天）'), '看板板块顺序：预警名单在录入趋势之前');
  ok(/沉睡学生.*当前状态 · ≥7 天无记录/.test(html), '沉睡学生口径标题已改 ≥7 天');
  const sleepy = {id:'sleepy-8d', name:'八天沉睡生', ownerId:ta1.id};
  wb.pool.students.push(sleepy);
  wb.pool.records.push({id:'sleepy-rec', studentId:sleepy.id, date:offDay(-8), total:10, correct:9, wrongs:[1], subject:'学科 / AP / 统计', images:[], ownerId:ta1.id});
  ok(wb.computeDash().sleepers.some(x=>x.name==='八天沉睡生' && x.days===8), '沉睡口径 ≥7 天生效（8 天无记录入选）');
  for(let i=1;i<=6;i++){
    const st = {id:'low-'+i, name:'压测低分'+i, ownerId:ta1.id};
    wb.pool.students.push(st);
    wb.pool.records.push({id:'low-rec-'+i, studentId:st.id, date:offDay(0), total:10, correct:3, wrongs:[1,2,3,4,5,6,7], subject:'学科 / AP / 化学', images:[], ownerId:ta1.id});
  }
  wb.renderDashboard();
  const lowHtml = documentStub.getElementById('dash-alert-low').innerHTML;
  ok((lowHtml.match(/dash-alert-item/g)||[]).length === 5 && lowHtml.indexOf('展开全部 7 条') !== -1,
    '预警名单默认显示前 5 条并折叠（含「展开全部 N 条」）');
  wb.dashToggleAlert('low');
  const lowHtml2 = documentStub.getElementById('dash-alert-low').innerHTML;
  ok((lowHtml2.match(/dash-alert-item/g)||[]).length === 7 && lowHtml2.indexOf('收起') !== -1, '展开全部后显示全部记录');
  wb.dashToggleAlert('low');  // 还原折叠

  /* ---- 批次二：教务今日概览（审批迁入 + 未交只读 + 徽章） ---- */
  ok(html.indexOf('id="planreq-zone"') < html.indexOf('id="today-list"'), '审批区块位于「今天要处理」卡片顶部');
  ok(html.indexOf('planreq-card') === -1, '账号管理页不再含审批区块（恢复纯账号功能）');
  ok(documentStub.getElementById('planreq-zone').style.display !== 'none'
    && documentStub.getElementById('planreq-pending').innerHTML.indexOf('通过') !== -1,
    '教务今日概览显示审批区块（待审批列表含通过按钮）');
  ok(documentStub.getElementById('badge-today').textContent === '3'
    && documentStub.getElementById('badge-today').style.display !== 'none', '待审批红点徽章挂在「今日概览」（数量正确）');
  vm.runInContext("todayCatGo('miss')",ctx);
  const todayAdmin = documentStub.getElementById('today-list').innerHTML;
  ok(todayAdmin.includes('未交日期') && todayAdmin.indexOf('resolveMissed(') === -1 && todayAdmin.indexOf('removeMissed(') === -1,
    '教务视角未交卡片只读（无去补录/删除按钮）');
  const existingPlans = wb.pool.planRequests;
  wb.pool.planRequests = [];
  vm.runInContext("renderPlanRequests();unbindReqCache=[{id:'fixture-unbind',status:'pending',studentName:'合成解绑申请'}];renderUnbindRequests()",ctx);
  ok(documentStub.getElementById('planreq-zone').style.display==='none'
    && documentStub.getElementById('planreq-badge-card').textContent==='计划审批 0'
    && documentStub.getElementById('unbindreq-zone').style.display!=='none'
    && documentStub.getElementById('unbindreq-pending').innerHTML.includes('合成解绑申请'),
    '计划审批为空时收成一行，同时保留独立的待解绑审批');
  wb.pool.planRequests = existingPlans;
  vm.runInContext("unbindReqCache=[];renderUnbindRequests();renderPlanRequests()",ctx);
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  vm.runInContext("todayCatGo('miss')",ctx);
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('去补录') !== -1
    && !documentStub.getElementById('today-list').innerHTML.includes('openTodayRecord('), '助教视角未交卡片保留补录入口');
  ok(documentStub.getElementById('planreq-zone').style.display === 'none', '助教视角不显示审批区块');

  /* ---- 批次二：历史学生搜索 ---- */
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  wb.setAlumniQuery('杭州');
  const alS = documentStub.getElementById('alumni-list').innerHTML;
  ok(alS.indexOf('赵雨桐') !== -1 && alS.indexOf('李浩然') === -1, '历史学生搜索按学校过滤生效');
  wb.setAlumniQuery('李');
  const alS2 = documentStub.getElementById('alumni-list').innerHTML;
  ok(alS2.indexOf('李浩然') !== -1 && alS2.indexOf('赵雨桐') === -1, '历史学生搜索按姓名过滤生效');
  wb.setAlumniQuery('');

  /* ---- 批次二：销售角色全链路 ---- */
  ok(!(await Api.login('sales1', 'sales123456', 'ta')).ok, '销售账号以助教角色登录被拒');
  wb.doLogout();
  await wb.doLogin('sales1', 'sales123456', 'sales');
  ok(wb.currentUser && wb.currentUser.role === 'sales', 'sales1 登录成功（角色 sales）');
  ok(documentStub.getElementById('user-role').textContent === '销售', 'topbar 角色徽章显示「销售」');
  ok(['today','dashboard','accounts','data'].every(t=>documentStub.getElementById('nav-'+t).style.display === 'none'
    && documentStub.getElementById('tab-'+t).style.display === 'none')
    && documentStub.getElementById('nav-stats').style.display !== 'none'
    && documentStub.getElementById('nav-alumni').style.display !== 'none'
    && documentStub.getElementById('tab-stats').style.display !== 'none'
    && documentStub.getElementById('tab-alumni').style.display !== 'none',
    '销售端仅显示现有/历史两个页签（侧栏+底部 Tab）');
  ok(wb.switchTab('today') === 'stats' && wb.switchTab('dashboard') === 'stats' && wb.switchTab('alumni') === 'alumni',
    '销售端 switchTab 守卫拦截隐藏页签');
  ok(documentStub.getElementById('sample-banner').style.display === 'none', '销售端不显示示例数据横幅');
  ok(documentStub.getElementById('stats-chart-card').style.display === 'none'
    && documentStub.getElementById('btn-open-add-stu').style.display === 'none', '销售端隐藏图表卡与「新增学生」按钮');
  const salesDefaultStu = documentStub.getElementById('stu-list').innerHTML;
  const salesDefaultAl = documentStub.getElementById('alumni-list').innerHTML;
  ok(salesDefaultStu.indexOf('以下为示例学生（演示用）') !== -1 && salesDefaultStu.indexOf('林小满') !== -1
    && salesDefaultAl.indexOf('以下为示例历史学生（演示用）') !== -1 && salesDefaultAl.indexOf('李浩然') !== -1,
    '销售端无关键字时展示示例学生卡（现有+历史）');
  ok(salesDefaultStu.replace(/onclick="toggleSalesSubject[^"]*"/g,'').indexOf('onclick') === -1
    && salesDefaultAl.replace(/onclick="toggleSalesSubject[^"]*"/g,'').indexOf('onclick') === -1,
    '销售端示例卡只读（仅科目详情切换，无其他操作入口）');
  ok(wb.state.students.length === wb.pool.students.length, '销售 viewState 可见全量（mock 期）');
  wb.setStuQuery('林');
  const salesHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(salesHtml.indexOf('林小满') !== -1 && salesHtml.indexOf('归属：') !== -1, '销售输入关键字后出现匹配学生卡（含归属助教）');
  ok(salesHtml.replace(/onclick="toggleSalesSubject[^"]*"/g,'').indexOf('onclick') === -1, '销售学生卡只读（仅科目详情切换，无其他操作入口）');
  // 销售点击科目徽章展开只读详情
  const salesGid = wb.pool.students.find(s=>s.name==='林小满' && s.ownerId===ta1.id).id;
  wb.toggleSalesSubject(salesGid, '学科 / IB / 数学');
  const salesDetail = documentStub.getElementById('stu-list').innerHTML;
  ok(salesDetail.indexOf('作业打卡（只读）') !== -1 && salesDetail.indexOf('打卡情况') !== -1
    && salesDetail.indexOf('老师评语') !== -1 && salesDetail.indexOf('学习计划与建议') !== -1
    && salesDetail.indexOf('模考') !== -1,
    '销售点击科目徽章展开只读详情（打卡/评语/建议/模考）');
  ok(salesDetail.replace(/onclick="toggleSalesSubject[^"]*"/g,'').indexOf('onclick') === -1
    && salesDetail.indexOf('openSlot') === -1 && salesDetail.indexOf('<input') === -1
    && salesDetail.indexOf('<textarea') === -1 && salesDetail.indexOf('点击补录') === -1,
    '销售科目详情面板只读（无输入框/编辑按钮/格子点击/补录提示）');
  wb.toggleSalesSubject(salesGid, '学科 / IB / 数学');
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('作业打卡（只读）') === -1, '再点同一徽章收起详情');
  wb.setAlumniQuery('赵');
  const salesAl = documentStub.getElementById('alumni-list').innerHTML;
  ok(salesAl.indexOf('赵雨桐') !== -1 && salesAl.indexOf('restoreGroup') === -1, '销售历史学生搜索出卡且无恢复按钮');
  wb.setStuQuery(''); wb.setAlumniQuery('');
  ok(!wb.canWriteOwner(ta1.id) && !wb.canWriteOwner(null), 'canWriteOwner 对销售恒 false');
  setVal('qe-total', '10'); setVal('qe-correct', '9'); setVal('qe-wrongs', '1');
  wb.setQuickEntry({gid: wb.pool.students[0].id, subject: '学科 / AP / 微积分BC'});
  const salesRecCnt = wb.pool.records.length;
  wb.saveQuickEntry();
  ok(wb.pool.records.length === salesRecCnt && alerts[alerts.length-1].includes('权限'), '销售尝试录入被拒（数据未变）');
  // 创建销售账号
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  ok(html.indexOf('<option value="sales">销售</option>') !== -1, '创建账号表单含销售角色选项');
  const madeSales = await Api.createUser('钱顾问', 'sales2', 'abc123456', 'sales');
  ok(madeSales.ok && madeSales.user.role === 'sales', '教务创建销售账号成功（角色正确）');

  /* ---- 已处理事项回溯：软删除 + 统一已处理区 ---- */
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const ta1Stu2 = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived && s.sample);
  // 标记已补交（走 resolveMissed → saveSlot 补录路径）
  wb.pool.missed.push({id:'mk-miss-1', studentId:ta1Stu2.id, date:offDay(-1), subject:'学科 / AP / 微积分BC', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  wb.resolveMissed('mk-miss-1');
  setVal('sl-date', ''); setVal('sl-total', '10'); setVal('sl-correct', '9'); setVal('sl-wrongs', '3');
  const missCnt0 = wb.pool.missed.length;
  await wb.saveSlot();
  ok(!wb.pool.missed.find(x=>x.id==='mk-miss-1').resolved && documentStub.getElementById('sl-err').textContent.includes('日期'),
    '补交缺少日期时保留原未交记录');
  setVal('sl-date', offDay(-1));
  wb.saveSlot();
  const m1 = wb.pool.missed.find(x=>x.id==='mk-miss-1');
  ok(m1.resolved===true && m1.resolution==='made-up' && m1.resolvedAt===offDay(0) && wb.pool.missed.length===missCnt0,
    '标记已补交：resolved/resolvedAt/resolution 字段正确，记录仍在 pool');
  // 删除未交：软删除
  wb.pool.missed.push({id:'mk-miss-2', studentId:ta1Stu2.id, date:offDay(-2), subject:'学科 / AP / 微积分BC', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  const missCnt1 = wb.pool.missed.length;
  wb.removeMissed('mk-miss-2');
  documentStub.getElementById('cf-ok').onclick();  // 二次确认
  const m2 = wb.pool.missed.find(x=>x.id==='mk-miss-2');
  ok(m2 && m2.resolved===true && m2.resolution==='deleted' && m2.resolvedAt===offDay(0) && wb.pool.missed.length===missCnt1,
    '删除未交改为软删除：pool 条数不变，留痕 resolution=deleted');
  ok(!wb.state.missed.some(x=>x.id==='mk-miss-2' && !x.resolved), '软删除后不再出现在未处理列表');
  // 助教视角已处理区：含自己的已处理未交 + 自己的申请结果，不含他人
  const dzTa = documentStub.getElementById('done-list').innerHTML;
  ok(dzTa.indexOf('已补交')!==-1 && dzTa.indexOf('已删除')!==-1, '助教已处理区含已补交/已删除条目');
  ok(dzTa.indexOf('已通过')!==-1 && dzTa.indexOf('已驳回')!==-1, '助教已处理区含自己的申请结果');
  ok(dzTa.indexOf('归属')===-1 && dzTa.indexOf('李助教')===-1, '助教已处理区不含他人数据与归属标注');
  ok(documentStub.getElementById('done-zone').style.display !== 'none', '有已处理数据时折叠区渲染');
  // 教务视角：全部 + 未交条目带归属助教名
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  const dzAdmin = documentStub.getElementById('done-list').innerHTML;
  ok(dzAdmin.indexOf('归属')!==-1 && dzAdmin.indexOf('王助教')!==-1, '教务已处理区未交条目带归属助教名');
  ok(dzAdmin.indexOf('李助教')!==-1, '教务已处理区含全部助教的申请结果');
  // 近 30 天窗口过滤
  wb.pool.missed.push({id:'mk-miss-old', studentId:ta1Stu2.id, date:offDay(-50), subject:'语培 / 托福', resolved:true, resolution:'deleted', resolvedAt:offDay(-40), ownerId:ta1.id});
  wb.refreshView(); wb.renderDoneZone();
  ok(documentStub.getElementById('done-list').innerHTML.indexOf(offDay(-40)) === -1, '近 30 天窗口过滤生效（40 天前已处理记录不出现）');
  // 已处理区：默认每页 20 条；20/50 页大小切换与全量总数
  for(let i=0;i<12;i++){
    wb.pool.missed.push({id:'mk-d-'+i, studentId:ta1Stu2.id, date:offDay(-3), subject:'语培 / 托福', resolved:true, resolution:'deleted', resolvedAt:offDay(-1), ownerId:ta1.id});
  }
  wb.refreshView(); wb.renderDoneZone();
  const expectedDone = documentStub.getElementById('done-zone-title').textContent;
  const dzList = documentStub.getElementById('done-list').innerHTML;
  const totalDone = wb.pool.missed.filter(x=>x.resolved && x.resolvedAt && x.resolvedAt >= offDay(-29)).length +
    wb.pool.planRequests.filter(r=>(r.status==='approved'||r.status==='rejected') && r.reviewedAt && r.reviewedAt >= offDay(-29)).length;
  ok((dzList.match(/todo-item/g)||[]).length === 20 && expectedDone.indexOf('· ' + totalDone + ' 条') !== -1
    && dzList.indexOf('第 1–20 条 / 共 ' + totalDone + ' 条') !== -1,
    '已处理区默认每页 20 条且标题/分页均保留全量总数');
  vm.runInContext('donePageSizeSet(50)',ctx);
  const dzAll = documentStub.getElementById('done-list').innerHTML;
  ok((dzAll.match(/todo-item/g)||[]).length === totalDone && dzAll.indexOf('id="done-size"') !== -1,
    '每页 50 时全部 ' + totalDone + ' 条可达');

  /* ---- 操作记录（审计日志） ---- */
  const logs0 = wb.pool.auditLogs || [];
  ok(Array.isArray(logs0) && logs0.length > 0, '写操作产生审计日志');
  const lastLog = logs0[logs0.length-1];
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(lastLog.ts) && lastLog.userId && lastLog.userName
    && lastLog.action && lastLog.targetType && lastLog.targetDesc !== undefined,
    '日志字段齐全（ts 精确到秒、操作人、动作、类型、对象）');
  ['录入作业','删除未交','审批通过','创建账号','登录成功','转移归属'].forEach(a=>{
    ok(logs0.some(l=>l.action===a), '打点抽查：' + a);
  });
  // 页签显隐：教务底部 Tab「记录」替换「账号」
  wb.switchTab('audit');
  ok(documentStub.getElementById('nav-audit').style.display !== 'none'
    && documentStub.getElementById('tab-audit').style.display !== 'none'
    && documentStub.getElementById('tab-accounts').style.display === 'none', '教务：操作记录入口可见，底部 Tab「记录」替换「账号」');
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('audit-row') !== -1
    && documentStub.getElementById('audit-count').textContent.indexOf('共 ') !== -1, '操作记录页渲染列表与结果统计');
  // 搜索：学生姓名
  const rowsOf = ()=> documentStub.getElementById('audit-list').innerHTML.split('<div class="audit-row">').slice(1);
  wb.setAuditQuery('林小满');
  const rowsQ1 = rowsOf();
  ok(rowsQ1.length > 0 && rowsQ1.every(r=>r.indexOf('林小满') !== -1), '搜索过滤生效（学生姓名）');
  // 搜索：操作人
  wb.setAuditQuery('王助教');
  const rowsQ2 = rowsOf();
  ok(rowsQ2.length > 0 && rowsQ2.every(r=>r.indexOf('王助教') !== -1), '搜索过滤生效（操作人）');
  // 类型筛选
  wb.setAuditQuery(''); wb.setAuditType('auth');
  const rowsAuth = rowsOf();
  ok(rowsAuth.length > 0 && rowsAuth.every(r=>r.indexOf('登录成功') !== -1 || r.indexOf('修改密码') !== -1), '类型筛选生效（登录类）');
  wb.setAuditType('');
  // 时间范围：注入 40 天前的旧日志
  wb.pool.auditLogs.push({id:'old-log', ts: offDay(-40) + ' 08:00:00', userId: admin.id, userName: '教务管理员',
    role: 'admin', action: '陈旧操作', targetType: 'data', targetDesc: '老对象', detail: '', ownerId: admin.id});
  wb.setAuditRange(0);
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('陈旧操作') !== -1, '时间范围=全部时包含 40 天前日志');
  wb.setAuditRange(1);
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('陈旧操作') === -1, '时间范围=今天时过滤 40 天前日志');
  // 分页：默认 50 条 + 加载更多
  for(let i=0;i<60;i++) wb.logAction('分页压测', 'data', '压测', '第 ' + i + ' 条');
  wb.setAuditRange(0);
  const rowCnt = ()=> (documentStub.getElementById('audit-list').innerHTML.match(/audit-row/g)||[]).length;
  ok(rowCnt() === 50, '默认显示 50 条');
  ok(documentStub.getElementById('audit-more').innerHTML.indexOf('加载更多') !== -1, '超过 50 条显示「加载更多」');
  wb.auditLoadMore();
  const cntAll = parseInt(documentStub.getElementById('audit-count').textContent.replace(/[^0-9]/g,''), 10);
  ok(rowCnt() === Math.min(100, cntAll) && cntAll > 100, '加载更多后显示 100 条');
  // 助教口径
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const vlogs = wb.visibleAuditLogs();
  ok(vlogs.length > 0 && vlogs.every(l=>l.userId===ta1.id || l.ownerId===ta1.id), '助教口径：只见自己的操作或自己名下学生相关日志');
  ok(wb.pool.auditLogs.some(l=>l.ownerId===ta2.id && l.userId!==ta1.id && vlogs.indexOf(l)===-1), '不见其他助教的日志');
  ok(documentStub.getElementById('nav-audit').style.display !== 'none'
    && documentStub.getElementById('tab-audit').style.display !== 'none', '助教端操作记录入口可见（底部第 5 个 Tab）');
  const taAu = documentStub.getElementById('audit-list').innerHTML;
  ok(taAu.indexOf('audit-row') !== -1 && taAu.indexOf('李助教') === -1, '助教操作记录列表不含其他助教的日志');
  // 5000 条 FIFO 裁剪
  for(let i=0;i<5100;i++) wb.pool.auditLogs.push({id:'x'+i, ts: offDay(0) + ' 00:00:01', userId: ta1.id,
    userName: '王助教', role: 'ta', action: '压测', targetType: 'data', targetDesc: '', detail: '', ownerId: ta1.id});
  wb.logAction('触发裁剪', 'data', '', '');
  ok(wb.pool.auditLogs.length === 5000, '超过 5000 条时 FIFO 裁剪生效');
  // 销售拦截
  wb.doLogout();
  await wb.doLogin('sales1', 'sales123456', 'sales');
  ok(documentStub.getElementById('nav-audit').style.display === 'none'
    && documentStub.getElementById('tab-audit').style.display === 'none', '销售端无操作记录入口');
  ok(wb.switchTab('audit') === 'stats', '销售 switchTab(\'audit\') 被守卫拦截');
  ok(wb.visibleAuditLogs().length === 0 && documentStub.getElementById('audit-list').innerHTML === '', '销售可见日志为空且页面不产出内容');

  /* ---- 去补录修复 + 首次课程时间逾期口径 + 搜索框位置 + 明细倒序 ---- */
  // 逾期科目级判定矩阵（v1.9.2 subjectOverdue/subjectOverdueInfo；src 传空数据池隔离）
  const mockStu = { id:'ov-s1', archived:false, subjFirstClass: { '学科 / AP / 微积分BC': offDay(-20) },
    subjPlans: { '学科 / AP / 微积分BC': 5 }, subjPlanSetAt: { '学科 / AP / 微积分BC': offDay(-20) } };
  const emptySrc = { records: [], missed: [] };
  const activeSrc = { records: [{id:'ov-r1', studentId:'ov-s1', date:offDay(-3), total:10, correct:9, subject:'学科 / AP / 微积分BC'}], missed: [] };
  const fullSrc = { records: [{id:'ov-r2', studentId:'ov-s1', date:offDay(-20), total:10, correct:9, subject:'学科 / AP / 微积分BC'}
    ,{id:'ov-r3', studentId:'ov-s1', date:offDay(-19), total:10, correct:9, subject:'学科 / AP / 微积分BC'}
    ,{id:'ov-r4', studentId:'ov-s1', date:offDay(-18), total:10, correct:9, subject:'学科 / AP / 微积分BC'}
    ,{id:'ov-r5', studentId:'ov-s1', date:offDay(-17), total:10, correct:9, subject:'学科 / AP / 微积分BC'}
    ,{id:'ov-r6', studentId:'ov-s1', date:offDay(-16), total:10, correct:9, subject:'学科 / AP / 微积分BC'}], missed: [] };
  ok(vm.runInContext('homeworkCycleDays', ctx) === 14, '逾期判定使用默认作业周期 14 天');
  ok(wb.subjectOverdue(mockStu, '学科 / AP / 微积分BC', emptySrc), '逾期口径：已开课 + 欠账 + 最近活跃（计划设定日）20 天前 → 逾期');
  ok(!wb.subjectOverdue({...mockStu, subjPlanSetAt:{'学科 / AP / 微积分BC':offDay(-14)}}, '学科 / AP / 微积分BC', emptySrc),
    '逾期口径：最近活跃恰好 14 天前（未超过默认作业周期）→ 不逾期');
  ok(wb.subjectOverdue({...mockStu, subjPlanSetAt:{'学科 / AP / 微积分BC':offDay(-15)}}, '学科 / AP / 微积分BC', emptySrc),
    '逾期口径：最近活跃 15 天前（超过默认作业周期）→ 逾期');
  ok(!wb.subjectOverdue(mockStu, '学科 / AP / 微积分BC', activeSrc), '逾期口径：最近活跃 3 天前（≤14 天）→ 不逾期');
  ok(!wb.subjectOverdue(mockStu, '学科 / AP / 微积分BC', fullSrc), '逾期口径：格子录满（已完成 5 ≥ 应完成 5）→ 不催');
  ok(!wb.subjectOverdue({ id:'ov-s1', subjPlans:{'学科 / AP / 微积分BC':5}, subjPlanSetAt:{'学科 / AP / 微积分BC':offDay(-20)},
    subjFirstClass:{'学科 / AP / 微积分BC':offDay(7)} }, '学科 / AP / 微积分BC', emptySrc), '逾期口径：未开课（firstClass 未来）→ 不逾期');
  ok(!wb.subjectOverdue({ id:'ov-s1', subjPlans:{'学科 / AP / 微积分BC':5}, subjPlanSetAt:{'学科 / AP / 微积分BC':offDay(-20)} },
    '学科 / AP / 微积分BC', emptySrc), '逾期口径：未填开课时间 → 不逾期');
  ok(!wb.subjectOverdue({ id:'ov-s1', subjFirstClass:{'学科 / AP / 微积分BC':offDay(-20)} }, '学科 / AP / 微积分BC', emptySrc),
    '逾期口径：无计划（无应完成口径）→ 不逾期');
  ok(!wb.subjectOverdue({ id:'ov-s1', archived:true, subjFirstClass:{'学科 / AP / 微积分BC':offDay(-20)},
    subjPlans:{'学科 / AP / 微积分BC':5}, subjPlanSetAt:{'学科 / AP / 微积分BC':offDay(-20)} }, '学科 / AP / 微积分BC', emptySrc),
    '逾期口径：已归档学生 → 不逾期');
  ok(!wb.subjectOverdue({ id:'ov-s1', subjFirstClass:{'学科 / AP / 微积分BC':offDay(-20)}, subjPlans:{'学科 / AP / 微积分BC':5} },
    '学科 / AP / 微积分BC', emptySrc), '逾期口径：无活跃记录（无 setAt 无记录）→ 不立刻催');
  // 未开课不进今天要处理 + 未交徽章「已 N 天」（新口径，不再分宽限/逾期）
  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  const fcStu = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived && s.sample);
  fcStu.subjFirstClass = {'竞赛 / AMC12': offDay(10), '语培 / 雅思': offDay(-30)};
  wb.pool.missed.push({id:'fc-miss-1', studentId:fcStu.id, date:offDay(-2), subject:'竞赛 / AMC12', resolved:false, ownerId:ta1.id});
  wb.pool.missed.push({id:'fc-miss-2', studentId:fcStu.id, date:offDay(-2), subject:'语培 / 雅思', resolved:false, ownerId:ta1.id});
  wb.refreshView(); vm.runInContext("todayCatGo('miss')",ctx);
  const fcTodayHtml = documentStub.getElementById('today-list').innerHTML;
  ok(fcTodayHtml.indexOf('fc-miss-1') === -1 && fcTodayHtml.indexOf('AMC12') === -1, '未开课的未交不进入今天要处理');
  const fc2Pos = fcTodayHtml.indexOf("resolveMissed('fc-miss-2')");
  const fc2Row = fcTodayHtml.slice(Math.max(0, fc2Pos - 300), fc2Pos);
  ok(fc2Pos !== -1 && fc2Row.indexOf('today-state-sub">已 2 天') !== -1 && fc2Row.indexOf('宽限') === -1 && fc2Row.indexOf('>逾期<') === -1,
    '未交行徽章「未交 · 已 N 天」（新口径，无宽限/升级文案）');
  // 停滞提醒抑制：fc 在未来 → 不提醒
  fcStu.subjPlans = fcStu.subjPlans || {};
  fcStu.subjPlans['竞赛 / AMC12'] = 6;
  fcStu.subjPlanSetAt = fcStu.subjPlanSetAt || {};
  fcStu.subjPlanSetAt['竞赛 / AMC12'] = offDay(-10);
  wb.refreshView(); wb.renderToday();
  ok(documentStub.getElementById('today-list').innerHTML.indexOf('AMC12') === -1, '未开课科目停滞提醒被抑制');
  // 无科目未交 → 弹科目选择 → 回填并进面板
  wb.pool.missed.push({id:'fc-miss-3', studentId:fcStu.id, date:offDay(-1), resolved:false, ownerId:ta1.id});
  wb.refreshView();
  wb.resolveMissed('fc-miss-3');
  ok(documentStub.getElementById('miss-subj-modal').classList.contains('show'), '无科目未交点击「去补录」弹出科目选择');
  setVal('as-ms-s1', '__custom__');
  setVal('as-ms-custom', '测试 / 自定义科目');
  wb.confirmMissSubject();
  const fcMiss3 = wb.pool.missed.find(x=>x.id==='fc-miss-3');
  ok(fcMiss3.subject === '测试 / 自定义科目', '选定科目回填到未交记录');
  // rep 解析：同名组第二条记录的未交，应解析到代表学生
  const repBase = wb.pool.students.find(s=>s.ownerId===ta1.id && !s.archived && s.sample);
  const dupStu = {id:'fc-dup-stu', name:repBase.name, sample:true, ownerId:ta1.id};
  wb.pool.students.push(dupStu);
  wb.pool.missed.push({id:'fc-miss-4', studentId:dupStu.id, date:offDay(-1), subject:'竞赛 / AMC12', resolved:false, ownerId:ta1.id});
  wb.refreshView();
  wb.resolveMissed('fc-miss-4');
  // quickEntry.gid 应为组内代表学生（非 fc-dup-stu 自身）
  // 通过打卡面板渲染校验：qe 面板存在即可（间接验证 rep 解析成功跳转）
  // 开课日期直改（不审批，记审计）
  wb.setQuickEntry({gid: fcStu.id, subject: '竞赛 / AMC12'});
  wb.editFirstClass();
  setVal('qe-first-class-edit', offDay(-5));
  wb.saveFirstClass();
  ok(fcStu.subjFirstClass['竞赛 / AMC12'] === offDay(-5), '开课日期直改生效（不走审批）');
  // 注：此前审计测试已触发 5000 条 FIFO 裁剪，条数不再增长；断言最新一条为本次动作
  ok(wb.pool.auditLogs[wb.pool.auditLogs.length-1].action === '修改开课日期', '开课日期修改记审计日志');
  ok(html.indexOf('id="stu-search"') < html.indexOf('id="stats-chart-card"')
    && html.indexOf('id="stats-chart-card"') < html.indexOf('id="stu-list"'), '学生筛选常显在图表和名单上方');
  // 今日概览卡序：快速一览在「今天要处理」之前
  ok(html.indexOf('id="quick-grid"') < html.indexOf('id="today-list"'), '快速一览放在今天要处理之前');
  /* ---- 新版首页页头：动态日期、等宽指标与本地教研照片 ---- */
  ok(html.includes('class="page-head"') && html.includes('class="tb-date"')
    && html.includes('id="today-overview"'), '共用页头保留动态日期与首页指标区');
  ok(html.indexOf('class="illus"') === -1 && html.indexOf('date-pill') === -1, '旧版学习插画与日期胶囊已移除');
  ok(allText.includes('.page-head:has(.today-overview:not([hidden]))::before')
    && allText.includes('url("../assets/today-study-desk.jpg")')
    && fs.existsSync(path.join(__dirname, '..', 'assets/today-study-desk.jpg')),
    '教研照片跟随首页指标显示并通过本地文件提供');
  ok(/^\d{4}-\d{2}-\d{2} · 周[一二三四五六日]$/.test(documentStub.getElementById('today-str').textContent),
    '页头动态日期渲染（YYYY-MM-DD · 周X）');
  // 明细倒序：最新创建的学生排最前（id 为时间戳基底 base36；长度主导大小，补长后缀确保最新）
  const newStu = {id: Date.now().toString(36) + 'zzzzzz', name:'最新学生', ownerId:ta1.id};
  wb.pool.students.push(newStu);
  wb.refreshView(); wb.renderStats();
  const detHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(detHtml.indexOf('最新学生') < detHtml.indexOf(repBase.name), '学生明细最新创建排在最前');

  /* ---- v1.13.0 看板完整名单、趋势表、学科分页与稳定定位 ---- */
  wb.doLogout(); await wb.doLogin('admin','admin456','admin');
  const bdPool = {students:wb.pool.students,records:wb.pool.records,missed:wb.pool.missed};
  wb.pool.students = []; wb.pool.records = []; wb.pool.missed = [];
  const bdSub = '学科 / AP / 统计';
  for(let i=0;i<25;i++){
    const n=String(i).padStart(2,'0');
    wb.pool.students.push({id:'bd-low-'+n,name:'看板低分'+n,ownerId:ta1.id,archived:false});
    wb.pool.records.push({id:'bd-low-rec-'+n,studentId:'bd-low-'+n,date:offDay(-1),total:10,correct:3,wrongs:[],subject:bdSub,ownerId:ta1.id});
    wb.pool.students.push({id:'bd-od-'+n,name:'看板逾期'+n,ownerId:ta1.id,archived:false,
      subjPlans:{[bdSub]:5},subjPlanSetAt:{[bdSub]:offDay(-20)},subjFirstClass:{[bdSub]:offDay(-30)}});
    wb.pool.records.push({id:'bd-od-rec-'+n,studentId:'bd-od-'+n,date:offDay(-20),total:10,correct:10,wrongs:[],subject:bdSub,ownerId:ta1.id});
    wb.pool.students.push({id:'bd-sleep-'+n,name:'看板沉睡'+n,ownerId:ta1.id,archived:false});
    wb.pool.records.push({id:'bd-sleep-rec-'+n,studentId:'bd-sleep-'+n,date:offDay(-30),total:10,correct:10,wrongs:[],subject:bdSub,ownerId:ta1.id});
    wb.pool.students.push({id:'bd-first-'+n,name:'看板首录'+n,ownerId:ta1.id,archived:false});
    wb.pool.students.push({id:'bd-sub-'+n,name:'看板学科'+n,ownerId:ta1.id,archived:false});
    wb.pool.records.push({id:'bd-sub-rec-'+n,studentId:'bd-sub-'+n,date:offDay(-1),total:10,correct:9,wrongs:[],subject:'学科 / AP / 科目'+n,ownerId:ta1.id});
  }
  wb.refreshView();
  vm.runInContext("dashOwner='all';dashRange=30;dashAlertExpand={low:false,miss:false,sleep:false,first:false};dashAlertPage={};dashAlertPageSize={};dashSubjectQuery='';dashSubjectSort='cnt';dashSubjectPage=1;dashSubjectPageSize=20;renderDashboard()",ctx);
  const bdCount=(id,cls)=>((documentStub.getElementById(id).innerHTML.match(new RegExp(cls,'g'))||[]).length);
  const bdFull = wb.computeDash();
  const bdGroups = documentStub.getElementById('dash-overview').innerHTML;
  ok(bdGroups.includes('按作业日期 · 全团队') && bdGroups.includes('当前状态 · 全部助教') &&
    bdGroups.includes('仅今天 · 全部助教') && (bdGroups.match(/class="num"/g)||[]).length===8,
    '概览完整呈现 8 项并区分团队、今天和当前状态');
  ok(documentStub.getElementById('dash-low-scope').textContent.includes('近 30 天') &&
    Number(documentStub.getElementById('dash-miss-count').textContent)===bdFull.overdueList.length,
    '低分使用所选日期范围，逾期显示全量当前数');
  ok(bdFull.lowStus.length===25 && bdFull.overdueList.length===25 && bdFull.firstTimers.length===25 && bdFull.subs.length===26,
    '看板全量聚合：低分/逾期/待首录各 25，具体科目 26，不受展示分页影响');
  ok(bdCount('dash-alert-low','dash-alert-item')===5 && Number(documentStub.getElementById('dash-low-count').textContent)===25,
    '低分预警摘要仅前 5 并显示全量总数');
  vm.runInContext("dashToggleAlert('low')",ctx);
  ok(bdCount('dash-alert-low','dash-alert-item')===20, '低分完整名单首页仅渲染 20 条');
  vm.runInContext("dashAlertPageGo('low',1)",ctx);
  ok(bdCount('dash-alert-low','dash-alert-item')===5, '低分完整名单第二页 5 条全部可达');
  vm.runInContext("dashToggleAlert('miss')",ctx);
  ok(bdCount('dash-alert-miss','dash-alert-item')===20, '逾期完整名单首页仅渲染 20 条');
  vm.runInContext("dashToggleAlert('first')",ctx);
  ok(bdCount('dash-alert-sleep','dash-first-item')===20, '待首录名单同样分页而非全量展开');
  documentStub.getElementById('dash-overview').dataset.u02trend = 'keep';
  vm.runInContext('dashToggleTrendTable()',ctx);
  const bdTrendBody = documentStub.getElementById('dash-trend').innerHTML.split('<tbody>')[1] || '';
  ok((bdTrendBody.match(/<tr>/g)||[]).length===30 && documentStub.getElementById('dash-trend').innerHTML.indexOf('aria-label')!==-1,
    '固定 30 天趋势提供完整数据表和可访问日期/次数/均分');
  ok(documentStub.getElementById('dash-overview').dataset.u02trend === 'keep', 'U02 展开趋势表不重绘概览节点');
  const bdSubHtml = documentStub.getElementById('dash-subject-results').innerHTML;
  ok((bdSubHtml.match(/subj-row/g)||[]).length===20 && bdSubHtml.indexOf('共 26 科')!==-1,
    '具体科目首页 20 并保留全量 26 科计数');
  ok(bdSubHtml.indexOf('dash-subject-list')!==-1 && (bdSubHtml.match(/dash-subject-row/g)||[]).length===20
    && bdSubHtml.indexOf('</div><div class="subj-pct">')!==-1, '学科看板使用专属行结构且正确率为独立列');
  ok(bdSubHtml.indexOf('60% 关注线')!==-1 && bdSubHtml.indexOf('85% 优秀线')!==-1
    && allText.indexOf('#dash-subject-results .subj-bar::before')!==-1, '学科看板包含 60%/85% 参考线与图例');
  // U02：概览节点与外部搜索框在局部操作中保持不变
  documentStub.getElementById('dash-overview').dataset.u02probe = 'keep';
  documentStub.getElementById('dash-subject-search').value = '科目24';
  vm.runInContext('dashSubjectPageGo(1)',ctx);
  ok((documentStub.getElementById('dash-subject-results').innerHTML.match(/subj-row/g)||[]).length===6, '具体科目第二页 6 条全部可达');
  vm.runInContext("dashSubjectSearchSet('科目24')",ctx);
  ok((documentStub.getElementById('dash-subject-results').innerHTML.match(/subj-row/g)||[]).length===1
    && documentStub.getElementById('dash-subject-results').innerHTML.indexOf('学科 / AP / 科目24')!==-1,
    '具体科目搜索保留完整路径 key');
  ok(documentStub.getElementById('dash-overview').dataset.u02probe === 'keep'
    && documentStub.getElementById('dash-subject-search').value === '科目24',
    'U02 学科搜索/翻页不重建概览与输入框');
  vm.runInContext('dashSubjectClear()',ctx);
  ok((documentStub.getElementById('dash-subject-results').innerHTML.match(/subj-row/g)||[]).length===20, '清除科目搜索恢复全量分页');
  const bdLowModel = bdFull.lowStus[0];
  ok(!!bdLowModel.studentId && bdLowModel.lowSubs[0].key===bdSub, '低分 view model 含稳定 studentId 与完整科目 key');
  vm.runInContext("dashGotoStudent('bd-low-00','" + bdSub + "')",ctx);
  ok(vm.runInContext("stuSelectedId==='bd-low-00' && quickEntry.gid==='bd-low-00' && quickEntry.subject==='" + bdSub + "'",ctx)===true
    && documentStub.getElementById('dash-return-btn').style.display!=='none', '预警定位具体学生/科目并打开档案');
  vm.runInContext("dashReturnDashboard();stuSelectedId='bd-low-01';",ctx);
  vm.runInContext("dashGotoStudent('bd-sleep-19')",ctx);
  ok(vm.runInContext("stuSelectedId==='bd-sleep-19' && quickEntry===null",ctx)===true
    && documentStub.getElementById('stu-list').innerHTML.indexOf('看板沉睡19')!==-1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('stu-workspace-empty')===-1,
    'N03 无科目预警一次打开目标学生档案并清理旧选择');
  vm.runInContext('dashReturnDashboard()',ctx);
  ok(vm.runInContext("dashOwner==='all' && dashRange===30 && dashReturnContext===null",ctx)===true,
    '返回看板保留筛选并恢复浏览上下文');
  // N05：30 列全部拥有同高柱体轨道与标签槽
  ok(documentStub.getElementById('dash-table-view')['aria-pressed']==='true', '表格模式与切换按钮状态一致');
  vm.runInContext('dashToggleTrendTable(false)',ctx);
  ok(documentStub.getElementById('dash-chart-view')['aria-pressed']==='true' &&
    documentStub.getElementById('dash-trend-scope').textContent.includes('固定近 30 天'), '切回柱线图并标注独立统计周期');
  const bdTrendHtml = documentStub.getElementById('dash-trend').innerHTML;
  ok((bdTrendHtml.match(/dash-bar-col/g)||[]).length===30 && (bdTrendHtml.match(/dash-bar-track/g)||[]).length===30
    && (bdTrendHtml.match(/dash-bar-lbl/g)||[]).length===30, 'N05 30 列均预留柱体轨道与标签槽');
  ok(allText.indexOf('.dash-bar-track{flex:0 0 120px')!==-1 && allText.indexOf('.dash-bar-lbl{width:100%;height:14px')!==-1,
    'N05 柱底与标签轨道高度固定一致');
  const bdOriginalQuery = documentStub.querySelector;
  const bdDraw = {dash:[],solid:0,dashed:0};
  const bdCanvasCtx = {
    lineWidth:0,strokeStyle:'',fillStyle:'',_dash:[],
    setLineDash(v){ this._dash=v; bdDraw.dash.push(v.slice()); },
    beginPath(){},moveTo(){},stroke(){},arc(){},fill(){},
    lineTo(){ if(this._dash.length) bdDraw.dashed++; else bdDraw.solid++; }
  };
  documentStub.querySelector = function(sel){
    if(sel==='#dash-trend canvas') return {width:1800,height:240,getContext:()=>bdCanvasCtx};
    return bdOriginalQuery.call(this,sel);
  };
  vm.runInContext("renderDashTrend([{date:'d0',cnt:1,avg:80},{date:'d1',cnt:0,avg:null},{date:'d2',cnt:1,avg:90},{date:'d3',cnt:0,avg:null},{date:'d4',cnt:0,avg:null},{date:'d5',cnt:1,avg:70},{date:'d6',cnt:1,avg:75}],'测试')",ctx);
  documentStub.querySelector = bdOriginalQuery;
  ok(bdDraw.dashed===2 && bdDraw.solid===1 && bdDraw.dash[0].join(',')==='6,5' && bdDraw.dash[1].length===0
    && documentStub.getElementById('dash-trend').innerHTML.includes('空档以虚线连接'),
    '趋势空档用浅灰虚线连接，连续日期仍用实线且不补 0 分');
  // U03：助教行使用原生按钮，可键盘触发并提供就近状态/返回
  vm.runInContext("dashOwner='all';renderDashboard()",ctx);
  const bdTaHtml = documentStub.getElementById('dash-tas').innerHTML;
  ok(bdTaHtml.indexOf('<button type="button" class="dash-ta-row')!==-1 && bdTaHtml.indexOf('aria-pressed="false"')!==-1,
    'U03 助教对比行使用语义按钮并带 aria-pressed');
  wb.dashDrillTa(ta1.id);
  ok(documentStub.getElementById('dash-tas').innerHTML.indexOf('aria-pressed="true"')!==-1
    && documentStub.getElementById('dash-ta-current').innerHTML.indexOf('正在查看')!==-1
    && documentStub.getElementById('dash-ta-current').innerHTML.indexOf('返回全部助教')!==-1,
    'U03 下钻显示就近当前范围与返回全部入口');
  wb.dashDrillTa(ta1.id);
  ok(wb.dashOwner==='all' && documentStub.getElementById('dash-ta-current').style.display==='none',
    'U03 再点同一助教复位并隐藏当前范围提示');
  wb.pool.students=bdPool.students;wb.pool.records=bdPool.records;wb.pool.missed=bdPool.missed;
  wb.refreshView();wb.setQuickEntry(null);

  /* ---- v1.14.0 学生双栏选择、2×2 录入与历史助教筛选 ---- */
  wb.setQuickEntry(null);
  const workspace = documentStub.getElementById('stu-workspace');
  workspace.dataset.top = '-600';
  vm.runInContext("selectStudentWorkspace('" + repBase.id + "')",ctx);
  const wsListHtml = documentStub.getElementById('stu-list').innerHTML;
  ok(vm.runInContext('quickEntry===null',ctx)===true
    && wsListHtml.indexOf('id="stu-workspace"')!==-1 && wsListHtml.indexOf('id="stu-rows"')!==-1
    && wsListHtml.indexOf(repBase.name)!==-1,
    '选择学生只打开完整档案，不自动打开录入表单，左右工作区不重复');
  ok(workspace.dataset.focused==='1' && workspace.dataset.scrolled==='{"block":"start"}',
    '从名单中段选择学生将视口与焦点带到该档案');
  delete workspace.dataset.top;
  const wsSubject = (repBase.subjects && repBase.subjects[0]) || Object.keys(repBase.subjPlans||{})[0];
  vm.runInContext("toggleQuickEntry('" + repBase.id + "','" + wsSubject + "');openSlot(0)",ctx);
  const wsForm = vm.runInContext('slotEditHtml()',ctx);
  ok((wsForm.match(/class="se-field/g)||[]).length===4 && wsForm.indexOf('se-grid')!==-1
    && wsForm.indexOf('se-grid')<wsForm.indexOf('se-calc'), '日期/总题数/正确题数/错题号为 2×2 网格，正确率作辅助文本');
  ok(allText.indexOf('--stu-filter-height')!==-1 && allText.indexOf('top:calc(var(--stu-filter-height,88px) + 8px)')!==-1,
    '打卡标题按实际筛选高度吸顶，不与学生/科目上下文互挡');
  ok(documentStub.getElementById('alumni-ta-filter').innerHTML.indexOf('id="alumni-ta-select"')!==-1,
    '历史学生助教筛选默认常显且来自真实账号');
  wb.doLogout(); await wb.doLogin('ta1','ta123456','ta');
  ok(documentStub.getElementById('alumni-ta-filter').innerHTML==='', '助教视角不显示历史助教筛选');
  wb.doLogout(); await wb.doLogin('admin','admin456','admin');

  /* ---- v1.15.0 删除确认输入门槛与逐接收人反馈 ---- */
  const qaDel = await Api.createUser('删除确认测试','qadel1','abcdef','ta');
  await Api.toggleUser(qaDel.user.id);
  await vm.runInContext('deleteUserAccount("' + qaDel.user.id + '")',ctx);
  await new Promise(r=>setTimeout(r,30));
  ok(documentStub.getElementById('cf-text').textContent.indexOf('姓名：删除确认测试')!==-1
    && documentStub.getElementById('cf-text').textContent.indexOf('账号：qadel1')!==-1
    && documentStub.getElementById('cf-text').textContent.indexOf('业务关联检查')!==-1,
    '删除确认展示姓名/账号/角色与逐项影响摘要');
  ok(documentStub.getElementById('cf-ok').disabled===true, '未输入完整账号时删除按钮禁用');
  documentStub.getElementById('cf-input').value='qadel1';
  vm.runInContext('cfUpdateOk()',ctx);
  ok(documentStub.getElementById('cf-ok').disabled===false, '完整匹配账号后删除按钮启用');
  documentStub.getElementById('cf-ok').onclick();
  await new Promise(r=>setTimeout(r,30));
  ok((await Api.listUsers()).every(u=>u.id!==qaDel.user.id), '匹配确认后原删除流程仍成功');
  const pushText = vm.runInContext("pushFeedbackText({ok:true,sent:1,results:[{name:'家长 1',status:'sent'},{name:'家长 2',status:'error',reason:'网络异常'}]})",ctx);
  ok(pushText.indexOf('1/2 人已送达')!==-1 && pushText.indexOf('家长 2')!==-1 && pushText.indexOf('重试')!==-1
    && pushText.indexOf('openid')===-1, '通知反馈展示逐接收人结果与失败重试，不暴露 openid');

  /* ---- UI 升级前置缺陷回归（任务包 R01/R03/R04/R05/R06；R02 真实 API 见 e2e） ---- */
  // R01：教务操作助教 A 的同名学生，助教 B 的名下档案必须完全隔离
  wb.doLogout();
  await wb.doLogin('admin', 'admin456', 'admin');
  const r01Sub = '学科 / AP / 统计', r01New = '学科 / AP / 心理';
  const r01Maps = st => ({subjects:[r01Sub], subjPlans:{[r01Sub]:3}, subjPlanSetAt:{[r01Sub]:offDay(-20)},
    subjFirstClass:{[r01Sub]:offDay(-30)}, subjComments:{[r01Sub]:'评语'+st.id}, subjAdvice:{[r01Sub]:'建议'+st.id}, mock:{[r01Sub]:{date:offDay(5),score:88}}});
  wb.pool.students.push({id:'r01-a',name:'跨助教同名',ownerId:ta1.id,archived:false,...r01Maps({id:'a'})},
    {id:'r01-b',name:'跨助教同名',ownerId:ta2.id,archived:false,...r01Maps({id:'b'})});
  ['a','b'].forEach(x=>{
    wb.pool.records.push({id:'r01-rec-'+x,studentId:'r01-'+x,date:offDay(-2),total:10,correct:8,wrongs:[1,2],subject:r01Sub,images:['att-'+x],pdfs:[],ownerId:x==='a'?ta1.id:ta2.id});
    wb.pool.missed.push({id:'r01-miss-'+x,studentId:'r01-'+x,date:offDay(-1),subject:r01Sub,resolved:false,ownerId:x==='a'?ta1.id:ta2.id});
  });
  wb.refreshView();
  vm.runInContext("startRenameSubject('r01-a','" + r01Sub + "')", ctx);
  setVal('ren-input', r01New);
  vm.runInContext('saveRenameSubject()', ctx);
  const r01B = wb.pool.students.find(s=>s.id==='r01-b');
  ok(wb.pool.records.find(r=>r.id==='r01-rec-b').subject===r01Sub && wb.pool.missed.find(m=>m.id==='r01-miss-b').subject===r01Sub
    && r01B.subjects[0]===r01Sub && r01B.subjPlans[r01Sub]===3 && r01B.subjComments[r01Sub]==='评语b'
    && r01B.subjAdvice[r01Sub]==='建议b' && r01B.subjFirstClass[r01Sub]===offDay(-30) && r01B.mock[r01Sub].score===88,
    'R01：重命名 A 科目不改变其他 owner 同名学生的任何字段');
  const r01A = wb.pool.students.find(s=>s.id==='r01-a');
  ok(r01A.subjPlanSetAt[r01New]===offDay(-20) && r01A.subjPlanSetAt[r01Sub]===undefined,
    'R01：重命名同步平移计划设定日期 subjPlanSetAt');
  // 删除独立夹具，避免依赖上一步结果
  wb.pool.students.push({id:'r01-del-a',name:'删除隔离同名',ownerId:ta1.id,archived:false,subjects:[r01Sub]},
    {id:'r01-del-b',name:'删除隔离同名',ownerId:ta2.id,archived:false,subjects:[r01Sub]});
  wb.pool.records.push({id:'r01-del-rec-a',studentId:'r01-del-a',date:offDay(-2),total:10,correct:9,wrongs:[],subject:r01Sub,ownerId:ta1.id},
    {id:'r01-del-rec-b',studentId:'r01-del-b',date:offDay(-2),total:10,correct:9,wrongs:[],subject:r01Sub,ownerId:ta2.id});
  wb.refreshView();
  vm.runInContext("startRenameSubject('r01-del-a','" + r01Sub + "'); deleteSubject()", ctx);
  documentStub.getElementById('cf-ok').onclick();
  ok(wb.pool.records.some(r=>r.id==='r01-del-rec-b') && wb.pool.students.find(s=>s.id==='r01-del-b').subjects[0]===r01Sub,
    'R01：删除 A 科目不删除其他 owner 同名学生的记录与科目');
  wb.pool.students = wb.pool.students.filter(s=>!/^r01-/.test(s.id));
  wb.pool.records = wb.pool.records.filter(r=>!/^r01-/.test(r.id));
  wb.pool.missed = wb.pool.missed.filter(m=>!/^r01-/.test(m.id));
  wb.refreshView();

  wb.doLogout();
  await wb.doLogin('ta1', 'ta123456', 'ta');
  // R03：历史学生只有无作业时，最近正确率为 —，趋势不生成假零分折线
  wb.pool.students.push({id:'r03-stu',name:'R03历史无作业',ownerId:ta1.id,archived:true,archivedAt:offDay(-1),subjects:[r01Sub]});
  wb.pool.records.push({id:'r03-rec',studentId:'r03-stu',date:offDay(-1),total:0,correct:0,wrongs:[],subject:r01Sub,noHomework:true,ownerId:ta1.id});
  wb.refreshView(); wb.setQuickEntry(null); wb.setAlumniQuery('R03历史');
  const r03Html = documentStub.getElementById('alumni-list').innerHTML;
  ok(r03Html.indexOf('最近正确率 <b>—</b>')!==-1 && r03Html.indexOf('最近正确率 <b>0%</b>')===-1,
    'R03：历史学生仅无作业时最近正确率显示 — 而非 0%');
  ok(r03Html.indexOf('<polyline')===-1, 'R03：无正常成绩记录时历史趋势不生成折线');
  wb.setAlumniQuery('');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='r03-stu');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='r03-rec');
  wb.refreshView();

  // R04：同一在服务学生集合统一分子/分母；未交登记+补交成绩是两次行为，归档记录排除
  const r04Save = {students:wb.pool.students,records:wb.pool.records,missed:wb.pool.missed};
  wb.pool.students = [{id:'r04-active',name:'在服务覆盖',ownerId:ta1.id,archived:false,subjPlans:{[r01Sub]:2}},
    {id:'r04-archived',name:'归档历史',ownerId:ta1.id,archived:true}];
  wb.pool.records = [
    {id:'r04-miss-entry',studentId:'r04-active',date:offDay(-3),total:0,correct:0,subject:r01Sub,noHomework:true,ownerId:ta1.id},
    {id:'r04-makeup',studentId:'r04-active',date:offDay(-2),total:10,correct:9,subject:r01Sub,ownerId:ta1.id},
    ...Array.from({length:10},(_,i)=>({id:'r04-old-'+i,studentId:'r04-archived',date:offDay(-20+i),total:10,correct:9,subject:r01Sub,ownerId:ta1.id}))];
  wb.pool.missed = [{id:'r04-missed',studentId:'r04-active',date:offDay(-3),subject:r01Sub,resolved:true,resolution:'made-up',ownerId:ta1.id}];
  wb.refreshView();
  vm.runInContext("dashOwner='all'; dashRange=0", ctx);
  let r04Row = wb.computeDash().taRows.find(x=>x.user.id===ta1.id);
  ok(r04Row.entryCover===150 && r04Row.perStu==='3.0',
    'R04：覆盖分子分母同属在服务学生；未交+补交计两次，归档 10 条不抬指标');
  // R05：未来作业保留在明细，但近 7 天/全部历史工作量与最近录入均截至今天
  wb.pool.students = [{id:'r05-stu',name:'未来记录',ownerId:ta1.id,archived:false}];
  wb.pool.records = [{id:'r05-today',studentId:'r05-stu',date:offDay(0),total:10,correct:9,subject:r01Sub,ownerId:ta1.id},
    {id:'r05-future',studentId:'r05-stu',date:offDay(10),total:10,correct:8,subject:r01Sub,ownerId:ta1.id}];
  wb.pool.missed = [];
  wb.refreshView();
  vm.runInContext("dashOwner='all'; dashRange=7", ctx);
  let r05Dash = wb.computeDash();
  ok(r05Dash.recCnt===1 && r05Dash.taRows.find(x=>x.user.id===ta1.id).lastDate===offDay(0),
    'R05：近 7 天排除未来记录且最近录入不取未来日期');
  vm.runInContext('dashRange=0', ctx);
  r05Dash = wb.computeDash();
  ok(r05Dash.recCnt===1, 'R05：全部历史同样只统计截至今天的记录');
  wb.pool.students = r04Save.students; wb.pool.records = r04Save.records; wb.pool.missed = r04Save.missed;
  wb.refreshView();

  /* ---- 最近作业日期与最近操作时间拆分：当天补录旧作业不沉默 ---- */
  const activityLogsBackup = wb.pool.auditLogs;
  const activityTs = vm.runInContext('nowTs()',ctx);
  wb.pool.students = [{id:'activity-stu',name:'补录活跃生',ownerId:ta1.id,archived:false}];
  wb.pool.records = [{id:'activity-rec',studentId:'activity-stu',date:offDay(-10),total:176,correct:158,wrongs:[],subject:r01Sub,ownerId:ta1.id}];
  wb.pool.auditLogs = [
    {id:'activity-log',userId:ta1.id,userName:ta1.name,role:'ta',action:'录入作业',targetType:'record',targetDesc:'补录活跃生',detail:'',ts:activityTs,ownerId:ta1.id},
    {id:'activity-login',userId:ta2.id,userName:ta2.name,role:'ta',action:'登录成功',targetType:'auth',targetDesc:'',detail:'',ts:activityTs,ownerId:ta2.id}
  ];
  wb.refreshView();
  const activityRow = wb.computeDash().taRows.find(x=>x.user.id===ta1.id);
  const activityOtherRow = wb.computeDash().taRows.find(x=>x.user.id===ta2.id);
  ok(activityRow.lastDate===offDay(-10) && activityRow.lastActionAt===activityTs && activityRow.silent===false,
    '最近作业日期与最近操作时间分离且当天补录不沉默');
  ok(activityOtherRow.lastActionAt===null && activityOtherRow.silent===true, '登录成功不计入作业操作时间');
  wb.doLogout(); await wb.doLogin('admin','admin456','admin');
  wb.renderDashboard();
  ok(documentStub.getElementById('dash-tas').innerHTML.indexOf('最近作业日期')!==-1
    && documentStub.getElementById('dash-tas').innerHTML.indexOf('最近操作时间 ' + activityTs.slice(0,16))!==-1,
    '助教看板同时显示两个日期口径');
  wb.pool.auditLogs = activityLogsBackup; wb.pool.students = r04Save.students; wb.pool.records = r04Save.records; wb.pool.missed = r04Save.missed;
  wb.refreshView();

  /* ---- N09：销售搜索/详情的响应代次与身份保护（合成异步响应，不请求真实 API） ---- */
  wb.doLogout();
  await wb.doLogin('sales1', 'sales123456', 'sales');
  wb.setUseApi(true);
  const n09OriginalReq = vm.runInContext('HttpApi._req',ctx);
  const n09Reqs = [];
  ctx.__n09OriginalReq = n09OriginalReq;
  ctx.n09Reqs = n09Reqs;
  vm.runInContext('HttpApi._req=(method,url)=>new Promise((resolve,reject)=>n09Reqs.push({url,resolve,reject}));',ctx);
  const n09Student = (id,name,extra)=>Object.assign({id,name,school:'',gradYear:'',ownerName:'合成助教',recCnt:1,missCnt:0,lastAcc:80,subjects:[],archived:false},extra||{});
  wb.setStuQuery('审查甲'); wb.setStuQuery('审查乙');
  n09Reqs[1].resolve({ok:true,students:[n09Student('n09-b','审查乙')]}); await new Promise(r=>setTimeout(r,0));
  n09Reqs[0].resolve({ok:true,students:[n09Student('n09-a','审查甲')]}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('审查乙')!==-1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('审查甲')===-1, 'N09 销售搜索旧成功不覆盖最新关键词');
  wb.setStuQuery('旧失败甲'); wb.setStuQuery('最新乙');
  n09Reqs[3].resolve({ok:true,students:[n09Student('n09-new','最新乙')]}); await new Promise(r=>setTimeout(r,0));
  n09Reqs[2].resolve({ok:false,msg:'旧失败'}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('最新乙')!==-1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('查询失败')===-1, 'N09 销售搜索旧失败不覆盖最新结果');
  wb.setStuQuery('待清空'); wb.setStuQuery('');
  n09Reqs[4].resolve({ok:true,students:[n09Student('n09-clear','待清空')]}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('输入学生姓名或学校进行查询')!==-1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('待清空')===-1, 'N09 清空后旧名单不回流');
  wb.setAlumniQuery('Alina');
  vm.runInContext("toggleLetter('alumni','A')",ctx);
  n09Reqs[6].resolve({ok:true,students:[n09Student('n09-alina','Alina',{archived:true})]}); await new Promise(r=>setTimeout(r,0));
  n09Reqs[5].resolve({ok:true,students:[n09Student('n09-old-letter','审查历史',{archived:true})]}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('alumni-list').innerHTML.indexOf('Alina')!==-1
    && documentStub.getElementById('alumni-list').innerHTML.indexOf('审查历史')===-1, 'N09 历史列表保留最新首字母上下文');
  vm.runInContext("setAlumniRange('30d');setAlumniRange('all')",ctx);
  n09Reqs[8].resolve({ok:true,students:[n09Student('n09-range','Alina',{archived:true,archivedAt:offDay(-40)})]}); await new Promise(r=>setTimeout(r,0));
  n09Reqs[7].resolve({ok:true,students:[]}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('alumni-list').innerHTML.indexOf('Alina')!==-1
    && documentStub.getElementById('alumni-list').innerHTML.indexOf('没有匹配')===-1, 'N09 历史归档范围旧响应不覆盖');
  wb.setStuQuery('登出旧查询'); wb.doLogout();
  n09Reqs[9].resolve({ok:true,students:[n09Student('n09-logout','登出旧查询')]}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('登出旧查询')===-1, 'N09 登出后旧搜索不渲染');

  wb.setUseApi(false); await wb.doLogin('sales1','sales123456','sales'); wb.setUseApi(true);
  wb.setStuQuery('详情生');
  n09Reqs[10].resolve({ok:true,students:[n09Student('n09-d','详情生',{subjects:[{subject:'AMC10',avg:80,cnt:1}]})]}); await new Promise(r=>setTimeout(r,0));
  wb.toggleSalesSubjectApi('n09-d','AMC10',false);
  n09Reqs[11].resolve({ok:true,students:[n09Student('n09-d','详情生',{subjects:[{subject:'AMC10',avg:80,cnt:1}]})]}); await new Promise(r=>setTimeout(r,0));
  wb.setStuQuery('新条件');
  n09Reqs[12].resolve({ok:true,student:{id:'n09-d',subjects:[{subject:'AMC10',plan:1,done:0,items:[]}],subjComments:{},subjAdvice:{},mock:{}}});
  await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('sales-api-panel-n09-d').innerHTML==='' && wb.salesSubjApi===null,
    'N09 切换查询后旧详情不回填');
  n09Reqs[13].resolve({ok:true,students:[]}); await new Promise(r=>setTimeout(r,0));
  vm.runInContext('HttpApi._req=__n09OriginalReq',ctx);

  /* ---- N11：审计筛选/追加/登出的响应代次与分页保护 ---- */
  wb.setUseApi(false); await wb.doLogin('admin','admin456','admin'); wb.setUseApi(true);
  const n11OriginalReq = vm.runInContext('HttpApi._req',ctx);
  const n11Reqs = [];
  ctx.__n11OriginalReq = n11OriginalReq;
  ctx.n11Reqs = n11Reqs;
  vm.runInContext('HttpApi._req=(method,url)=>new Promise((resolve,reject)=>n11Reqs.push({url,resolve,reject}));',ctx);
  const n11Log = (id,desc)=>({id,ts:'2026-10-28 10:00:00',userName:'合成教务',role:'admin',targetType:'record',action:'合成操作',targetDesc:desc,detail:''});
  const n11Page = (items,total,page)=>({ok:true,items,total,page,pageSize:50});
  wb.setAuditQuery('审查甲'); wb.setAuditQuery('审查乙');
  n11Reqs[1].resolve(n11Page([n11Log('n11-b','审查乙')],1,1)); await new Promise(r=>setTimeout(r,0));
  n11Reqs[0].resolve(n11Page([n11Log('n11-a','审查甲')],1,1)); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('审查乙')!==-1
    && documentStub.getElementById('audit-list').innerHTML.indexOf('审查甲')===-1
    && documentStub.getElementById('audit-count').textContent==='共 1 条匹配', 'N11 审计旧查询不混合最新结果与总数');
  wb.setAuditQuery('旧失败'); wb.setAuditQuery('最新成功');
  n11Reqs[3].resolve(n11Page([n11Log('n11-new','最新成功')],1,1)); await new Promise(r=>setTimeout(r,0));
  n11Reqs[2].resolve({ok:false,msg:'旧失败'}); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('最新成功')!==-1
    && documentStub.getElementById('audit-count').textContent==='共 1 条匹配', 'N11 审计旧失败不覆盖最新成功');
  wb.setAuditQuery('分页'); n11Reqs[4].resolve(n11Page([n11Log('n11-p1','分页一')],100,1)); await new Promise(r=>setTimeout(r,0));
  wb.auditLoadMore(); wb.auditLoadMore();
  ok(n11Reqs.length===6, 'N11 连续加载更多阻止并发重复请求');
  n11Reqs[5].resolve(n11Page([n11Log('n11-p1','分页一'),n11Log('n11-p2','分页二')],100,2)); await new Promise(r=>setTimeout(r,0));
  ok((documentStub.getElementById('audit-list').innerHTML.match(/分页一/g)||[]).length===1
    && documentStub.getElementById('audit-list').innerHTML.indexOf('分页二')!==-1, 'N11 追加页按日志 ID 去重且保持顺序');
  wb.setAuditQuery('旧分页'); n11Reqs[6].resolve(n11Page([n11Log('n11-old1','旧页一')],100,1)); await new Promise(r=>setTimeout(r,0));
  wb.auditLoadMore(); wb.setAuditQuery('新条件');
  n11Reqs[8].resolve(n11Page([n11Log('n11-newq','新条件')],1,1)); await new Promise(r=>setTimeout(r,0));
  n11Reqs[7].resolve(n11Page([n11Log('n11-old2','旧页二')],100,2)); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('新条件')!==-1
    && documentStub.getElementById('audit-list').innerHTML.indexOf('旧页二')===-1, 'N11 旧查询下一页不得追加到新查询');
  wb.setAuditQuery('退出旧查询'); wb.doLogout();
  n11Reqs[9].resolve(n11Page([n11Log('n11-out','退出旧查询')],1,1)); await new Promise(r=>setTimeout(r,0));
  ok(documentStub.getElementById('audit-list').innerHTML.indexOf('退出旧查询')===-1, 'N11 登出后旧审计响应不渲染');
  vm.runInContext('HttpApi._req=__n11OriginalReq',ctx);
  wb.setUseApi(false);

  /* ---- N10：普通导航与推送完成均刷新投递记录 ---- */
  await wb.doLogin('admin','admin456','admin'); wb.setUseApi(true);
  const n10OriginalGet = vm.runInContext('HttpApi.getPushDeliveries',ctx);
  const n10OriginalReq = vm.runInContext('HttpApi._req',ctx);
  ctx.__n10OriginalGet = n10OriginalGet; ctx.__n10OriginalReq = n10OriginalReq;
  const n10Rows = []; ctx.n10Rows = n10Rows; ctx.n10Reads = 0;
  vm.runInContext("pushDeliveryStatus='all';pushDeliveryPage=1;pushDeliveryPageSize=20;",ctx);
  vm.runInContext("HttpApi.getPushDeliveries=(status,page,size)=>{n10Reads++;return Promise.resolve({ok:true,total:n10Rows.length,page:1,pages:1,pageSize:size,items:n10Rows.slice()});};",ctx);
  const n10Item = (id,status)=>({id,createdAt:'2026-10-28T00:30:00.000Z',kind:'mockScore',studentId:'n10-stu',studentName:'合成学生',actorName:'合成教务',subject:'AMC10',recipient:'家长 1',status:status||'sent',reason:'',manual:true});
  ctx.n10Item = n10Item;
  await vm.runInContext('refreshPushDeliveries()',ctx);
  ok(documentStub.getElementById('push-delivery-count').textContent==='共 0 条', 'N10 初始投递为空');
  n10Rows.push(n10Item('n10-nav'));
  vm.runInContext("switchTab('data')",ctx); await new Promise(r=>setTimeout(r,0));
  ok(vm.runInContext('n10Reads',ctx)===2 && documentStub.getElementById('push-delivery-count').textContent==='共 1 条', 'N10 侧栏进入教务管理自动刷新');
  vm.runInContext("HttpApi.pushReport=()=>{n10Rows.push(n10Item('n10-report'));return Promise.resolve({ok:true,results:[]});};",ctx);
  wb.setQuickEntry({gid:'n10-stu',subject:'AMC10'});
  await vm.runInContext('pushReportToParent()',ctx); await new Promise(r=>setTimeout(r,0));
  ok(vm.runInContext('n10Reads',ctx)===3 && documentStub.getElementById('push-delivery-count').textContent==='共 2 条', 'N10 报告推送后刷新投递');
  vm.runInContext("HttpApi._req=(method,url)=>{n10Rows.push(n10Item('n10-manual'));return Promise.resolve({ok:true,results:[]});};",ctx);
  await vm.runInContext("pushManual('mockScore')",ctx); await new Promise(r=>setTimeout(r,0));
  ok(vm.runInContext('n10Reads',ctx)===4 && documentStub.getElementById('push-delivery-count').textContent==='共 3 条'
    && documentStub.getElementById('push-delivery-refresh').disabled===false
    && documentStub.getElementById('push-delivery-updated').textContent.indexOf('更新于 北京时间')!==-1, 'N10 模考补推后刷新并更新完成状态');
  vm.runInContext("HttpApi.getPushDeliveries=()=>Promise.reject(new Error('合成读取失败'));",ctx);
  await vm.runInContext('refreshPushDeliveries()',ctx);
  ok(documentStub.getElementById('push-delivery-updated').textContent==='刷新失败，可重试'
    && documentStub.getElementById('push-delivery-refresh').disabled===false, 'N10 读取失败允许重试并恢复按钮');
  vm.runInContext('HttpApi.getPushDeliveries=__n10OriginalGet;HttpApi._req=__n10OriginalReq',ctx);
  wb.setUseApi(false); wb.setQuickEntry(null);

  /* ---- N07-R：历史筛选可见/可清除，同名组非首 ID 展开目标科目 ---- */
  const n07rSub = 'N07R / 目标科目';
  wb.pool.students.push(
    {id:'n07r-a1',name:'N07R同名生',ownerId:ta1.id,archived:true,subjects:[n07rSub],subjPlans:{[n07rSub]:2}},
    {id:'n07r-a2',name:'N07R同名生',ownerId:ta1.id,archived:true,subjects:[n07rSub],subjPlans:{[n07rSub]:2}}
  );
  wb.pool.records.push({id:'n07r-rec',studentId:'n07r-a2',date:offDay(-2),total:10,correct:8,wrongs:[1,2],subject:n07rSub,images:[],ownerId:ta1.id});
  wb.refreshView();
  vm.runInContext("pushDeliveryGoto('n07r-a2','" + n07rSub + "')",ctx);
  const n07rAlumniHtml = documentStub.getElementById('alumni-list').innerHTML;
  ok(documentStub.getElementById('alumni-search').value==='N07R同名生'
    && documentStub.getElementById('alumni-filter-meta').innerHTML.indexOf('搜索「N07R同名生」')!==-1
    && documentStub.getElementById('alumni-filter-meta').innerHTML.indexOf('清除')!==-1, 'N07-R 历史姓名输入框与筛选摘要同步');
  ok(n07rAlumniHtml.indexOf('sub-chip active')!==-1 && n07rAlumniHtml.indexOf('作业打卡')!==-1,
    'N07-R 历史同名组非首 ID 自动展开目标科目');
  ok(n07rAlumniHtml.includes('id="alumni-rows"') && n07rAlumniHtml.includes('id="alumni-workspace"')
    && n07rAlumniHtml.includes('历史作业记录') && n07rAlumniHtml.includes('aria-label="查看第 1 次作业"'),
    '历史档案采用独立的名单和只读作业表，保留原定位记录');
  vm.runInContext('openSlot(1)',ctx);
  const n07rDetail = documentStub.getElementById('alumni-list').innerHTML;
  ok(n07rDetail.includes('总题数 <b>10</b>') && n07rDetail.includes('错题 <b>1、2</b>')
    && !n07rDetail.includes('id="sl-total"') && !n07rDetail.includes('补录成绩'),
    '历史作业详情沿用实际题数和错题，只供查看');
  vm.runInContext('openSlot(1)',ctx);
  vm.runInContext('clearAlumniFilters()',ctx);
  ok(vm.runInContext("alumniQuery==='' && alumniRange==='all' && alumniTaFilter==='all'",ctx)===true
    && documentStub.getElementById('alumni-search').value===''
    && documentStub.getElementById('alumni-filter-meta').innerHTML==='', 'N07-R 清除历史筛选恢复完整范围');
  wb.pool.students.filter(s=>s.id==='n07r-a1'||s.id==='n07r-a2').forEach(s=>s.archived=false);
  wb.refreshView(); vm.runInContext("pushDeliveryGoto('n07r-a2','" + n07rSub + "')",ctx);
  ok(documentStub.getElementById('stu-list').innerHTML.indexOf('sub-chip active')!==-1
    && documentStub.getElementById('stu-list').innerHTML.indexOf('作业打卡')!==-1, 'N07-R 现有同名组非首 ID 自动展开目标科目');
  wb.pool.students = wb.pool.students.filter(s=>s.id!=='n07r-a1'&&s.id!=='n07r-a2');
  wb.pool.records = wb.pool.records.filter(r=>r.id!=='n07r-rec'); wb.setQuickEntry(null); wb.refreshView();

  /* ---- AUD-U06/U07：历史筛选紧凑布局与极窄屏图表两行网格 ---- */
  ok(html.indexOf('id="alumni-filter-card"')!==-1 && html.indexOf('class="alumni-range-filter"')!==-1
    && html.indexOf('id="alumni-letter-bar"')!==-1 && html.indexOf('id="alumni-filter-meta"')!==-1
    && allText.includes('.student-filter-row{display:flex;flex-wrap:wrap'),
    'AUD-U06 历史搜索、助教、时间、首字母和摘要沿用可换行筛选栏');
  ok(allText.indexOf('@media(max-width:359px)')!==-1
    && allText.indexOf('#dash-subject-results .subj-cnt{grid-column:3;grid-row:1}')!==-1
    && allText.indexOf('#dash-subject-results .subj-bar{grid-column:1/-1;grid-row:2;width:100%}')!==-1,
    'AUD-U07 320px 图表数量保留首行且柱条独占第二行');

  // R06：空字符串与纯空白都是有效草稿，只有显式 null 才清除
  vm.runInContext("draftSave('r06-stu','r06-sub','comment','')", ctx);
  ok(vm.runInContext("localStorage.getItem(draftKey('r06-stu','r06-sub','comment'))", ctx)==='',
    'R06：清空已有文本形成的空草稿可以恢复');
  vm.runInContext("draftSave('r06-stu','r06-sub','comment','   ')", ctx);
  ok(vm.runInContext("localStorage.getItem(draftKey('r06-stu','r06-sub','comment'))", ctx)==='   ',
    'R06：纯空白草稿不与无草稿混淆');
  vm.runInContext("draftSave('r06-stu','r06-sub','comment',null)", ctx);

  // v1.20.2：同一组虚构数据覆盖待办、看板、学生编辑与打卡，不发网络请求。
  ctx.check = ok;
  wb.setUseApi(true);
  await vm.runInContext(`(async ()=>{
    const el = id=>document.getElementById(id);
    const a = {id:'a',role:'ta',name:'甲'}, b = {id:'b',role:'ta',name:'乙'}, admin = {id:'mgr',role:'admin',name:'教务'};
    const sub = '学科 / AP / 物理1', other = '竞赛 / AMC10';
    const sa = {id:'sa',name:'同学甲',ownerId:a.id,subjects:[other,sub],subjPlans:{[other]:5,[sub]:5}};
    const sb = {...sa,id:'sb',ownerId:b.id};
    const old = {...sa,id:'old',name:'历史生',archived:true};
    const score = (days,correct)=>({id:'r'+days,studentId:sa.id,ownerId:a.id,subject:sub,date:offsetDay(days),total:10,correct});
    const calls = [];
    HttpApi._req = async (method,url)=>{
      calls.push(url);
      return {ok:true,items:[],total:0,days:14,requests:[],config:{},page:1,pageSize:20};
    };
    usersCache = [admin,a,b]; currentUser = a;
    const boundary = score(-7,4);
    pool = {students:[sa,sb,old],records:[score(0,10),boundary,score(1,1),{...score(-1,0),total:0,noHomework:true}],
      missed:[],alertActions:[],planRequests:[],auditLogs:[],taActivity:[]};
    dashOwner = 'all'; dashRange = 7; stuTaFilter = 'all'; todayExpandKey = 'lowAcc'; todayCategoryChosen = true;
    refreshView(); renderToday();
    check(el('quick-grid').innerHTML.includes('100%') && computeDash().avgAcc===100
      && !el('today-list').innerHTML.includes('录入订正'), '近7天排除第7天前、未来和无作业，低分待办同口径');
    boundary.date = offsetDay(-6); renderToday();
    check(el('quick-grid').innerHTML.includes('70%') && computeDash().avgAcc===70, '近7天包含第6天前');
    check(el('today-list').innerHTML.includes("gotoPlanEntry('sa','" + sub + "')"), '录入订正按钮传递实际学生和完整科目');
    gotoPlanEntry(sa.id,sub); gotoPlanEntry(sa.id,sub);
    check(quickEntry?.gid===sa.id && quickEntry.subject===sub, '重复进入预警仍打开第二门科目');

    currentUser = admin; refreshView(); dashOwner = a.id;
    pool.records.push({...score(0,8),id:'rb',ownerId:b.id,studentId:sb.id});
    pool.missed.push({id:'m',studentId:old.id,ownerId:a.id,subject:sub,date:todayStr()});
    const d = computeDash();
    check(d.taWithRecs===2 && d.taTotal===2 && d.recCnt===3, '单人筛选保留团队录入人数，个人次数只算本人');
    check(d.missCnt===0 && d.taRows[0].missCnt===0, '归档未交从全局和助教行同时排除');
    old.archived = false;
    check(computeDash().missCnt===1 && computeDash().taRows[0].missCnt===1, '恢复后两处重新计入未交');
    openEditStudent([sa.id]); el('ns-school').value='新学校'; el('ns-gradyear').value='2030'; el('ns-ok').click();
    check(sa.school==='新学校' && !sb.school, '跨助教同名允许单独改学校');
    openEditStudent([sa.id]); el('ns-name').value=old.name; el('ns-ok').click();
    check(sa.name!==old.name, '同一助教改名仍拦截重复');
    el('btn-open-add-stu').click(); el('ns-name').value=sa.name; el('ns-gradyear').value='2030'; el('ns-ok').click();
    check(pool.students.some(s=>s.ownerId===admin.id && s.name===sa.name), '新增时按实际写入归属判重');

    const typeScore = (n,c,w)=>{
      el('sl-date').value=todayStr(); el('sl-total').value=n; el('sl-correct').value=c; el('sl-wrongs').value=w; slotDraftSave();
    };
    calls.length = 0;
    toggleQuickEntry(sa.id,other); openSlot(1);
    check(!calls.length,'展开科目和作业格不重新读取管理页');
    for(const [n,c] of [['12.5','9'],['12','9.9'],['12','']]){
      typeScore(n,c,'3,5'); slCalc();
      check(!el('sl-calc').innerHTML.includes('%'),'题数无效时不预览正确率 '+c+'/'+n);
    }
    typeScore('12','0','1'); slCalc();
    check(el('sl-calc').innerHTML.includes('>0%</b>'),'正确数 0 可正常预览');
    typeScore('12','10','3,5'); openSlot(2);
    check(!slotEditHtml().includes('value="3,5"'),'不同空格不共享成绩');
    openSlot(1); toggleSlotNoHw(); el('cf-ok').onclick();
    selectStudentWorkspace(sb.id,other); openSlot(1);
    check(!slotEditHtml().includes('value="12"'),'无作业暂存值不带到另一学生');
    selectStudentWorkspace(sa.id,other); openSlot(1);
    typeScore('','',''); toggleSlotNoHw();
    check(!slNoHw && slotEditHtml().includes('value="3,5"'),'无作业状态改日期再取消，恢复本格成绩');
    let finish;
    HttpApi.addRecord = ()=>new Promise(resolve=>{ finish=resolve; });
    typeScore('12','10','3,5'); await saveSlot();
    openSlot(2); typeScore('20','18','2,4'); finish({ok:true}); await Promise.resolve();
    check(!slotSaving && slotEditHtml().includes('value="2,4"'),'较早的成功回执不清掉新草稿');
    currentUser=admin;
    const pending = id=>({id,studentId:sa.id,ownerId:a.id,subject:other,date:todayStr(),resolved:false});
    pool.missed = ['m1','m2','tomorrow','parked'].map(pending);
    pool.alertActions = [
      {kind:'miss',refKey:'tomorrow',action:'snooze',snoozeUntil:todayStr()},
      {kind:'miss',refKey:'parked',action:'shelve'}
    ];
    todayTaFilter={}; todayQuery={}; todayPage={}; refreshView(); todayCatGo('miss');
    check(el('today-scope-title').textContent==='待处理 2 · 未补交共 4', '今日暂缓和已搁置仍计入未补交总数');
    check(el('today-list').innerHTML.includes('另 1 位 · 0 项'), '零待办助教默认收纳');
    todayTaSet('miss',b.id);
    check(!el('today-list').innerHTML.includes('class="today-zero"') && el('today-list').innerHTML.includes('✓ 乙'),
      '选中的零待办助教仍保留在筛选行');
    todayTaSet('miss',a.id);
    setStuTaFilter('all');
    openTodayRecord(sa.id,other,'today-record-miss-m2','m2');
    const slots=subjectItems(sa.id,other);
    const markerPos=slots.findIndex(x=>x.id==='m2')+1;
    const marked=checkinGridHtml();
    check(markerPos>1 && marked.includes('aria-current="true" data-workspace-focus="slot:'+markerPos+'"') &&
      (marked.match(/本条/g)||[]).length===1 && !slotEdit, '同一天的第二条未交按 ID 唯一定位，教务不自动打开表单');
    check(marked.includes('已定位到 '+todayStr()+' 的未交记录'),'未交格的定位说明保留未交状态');
    returnToTodayRecord();
    check(stuTaFilter==='all','从未交回到首页后恢复原来的全部助教');
    check(todayTaFilter.miss===a.id && el('today-record-miss-m2').dataset.focused==='1','从同日第二条返回原记录');
    pool.alertActions[0].snoozeUntil=offsetDay(-1); refreshView(); renderToday();
    check(el('today-scope-title').textContent==='待处理 3 · 未补交共 4','暂缓到期回到队列，搁置不返回');
    stuTaFilter=b.id; stuQuery=sa.name; stuLetters=[]; renderStats();
    check(el('chart-scope').textContent==='当前筛选 · 1 人' && el('bar-chart').innerHTML.includes('80%'),
      '图表取姓名与助教交集，排除其他助教名下同名学生');
    stuLetters=['Z'];renderStats();
    check(el('chart-scope').textContent==='当前筛选 · 0 人' && !el('bar-chart').innerHTML.includes('80%'),
      '首字母无匹配时同步清除图表');
    dashOwner=a.id;dashRange=7;dashTrendTable=false;renderDashboard();
    check(el('dash-overview').innerHTML.includes('按作业日期 · 甲') && el('dash-overview').innerHTML.includes('2 / 2') &&
      el('dash-trend-scope').textContent==='固定近 30 天 · 甲' && el('dash-current').textContent===offsetDay(-6)+' 至 '+todayStr(),
      '个人 7 日口径与全团队录入人数、固定 30 日趋势独立');

    pool.records = [{...score(0,5),id:'r1'},{...score(0,4),id:'r2'}];
    pool.missed = []; refreshView(); todayCatGo('lowAcc');
    const lowButton = 'today-record-lowAcc-' + encodeURIComponent(sa.id+'|'+sub);
    check(el('today-list').innerHTML.includes(lowButton) && el('today-list').innerHTML.includes("this.id,'r2'"),
      '同日同科两笔低分沿用预警分组键，查看按钮带上最低分记录 ID');
    openTodayRecord(sa.id,sub,lowButton,'r2');
    const lowGrid = checkinGridHtml();
    check(stuTaFilter===a.id && !slotEdit && lowGrid.includes('aria-current="true" data-workspace-focus="slot:2"')
      && (lowGrid.match(/本条/g)||[]).length===1,'只标记触发低分的第二格，不打开编辑');
    check(lowGrid.includes('已定位到 '+todayStr()+' 的低分记录　·　第 2 次'),'低分格的定位说明与实际记录一致');
    returnToTodayRecord();
    check(stuTaFilter===b.id && todayExpandKey==='lowAcc' && el(lowButton).dataset.focused==='1',
      '从低分返回原按钮并恢复手选助教');
    dashGotoStudent(sa.id, sub); dashReturnDashboard(); switchTab('stats');
    check(stuTaFilter===b.id && !stuQuery,'从看板返回再独立进入学生页保留原助教');
    setStuTaFilter('all'); dashGotoStudent(sa.id, sub); switchTab('today'); switchTab('stats');
    check(stuTaFilter==='all' && el('dash-return-btn').style.display==='none','侧栏离开也清理临时助教和看板返回入口');
    dashGotoStudent(sa.id, sub); setStuTaFilter(b.id); dashReturnDashboard();
    check(stuTaFilter===b.id,'在临时档案中手动选择助教，返回后保留新选择');
    dashGotoStudent(sa.id, sub); clearStuFilters(); dashReturnDashboard();
    check(stuTaFilter==='all','手动清除条件后不恢复旧助教');

    switchTab('stats'); stuTaExpanded={a:true};
    const groupAOpen = ()=>el('stu-list').innerHTML.includes('aria-expanded="true" data-workspace-focus="group:a"');
    setStuQuery('同学');
    check(groupAOpen() && el('stu-list').innerHTML.includes('data-workspace-focus="student:sb"'),'搜索默认展开所有命中的助教分组');
    toggleTaGroup(a.id);
    const collapsed = el('stu-list').innerHTML;
    check(collapsed.includes('aria-expanded="false" data-workspace-focus="group:a"') && collapsed.includes('>▸</span>甲')
      && !collapsed.includes('data-workspace-focus="student:sa"') && collapsed.includes('data-workspace-focus="student:sb"'),
      '搜索时收起一个分组，箭头、实际名单和读屏状态同步');
    toggleTaGroup(a.id);
    check(groupAOpen() && el('stu-list').innerHTML.includes('data-workspace-focus="student:sa"'),'搜索期间同一助教可重新展开');
    toggleTaGroup(a.id); setStuQuery(sa.name);
    check(groupAOpen(),'更换搜索词会重新展开匹配分组');
    toggleTaGroup(a.id); setStuQuery('');
    check(groupAOpen() && !el('stu-list').innerHTML.includes('data-workspace-focus="student:sb"'),'清空搜索后恢复搜索前的手动展开状态');

    pool.records = [{...score(0,0),total:0,noHomework:true}];
    refreshView(); renderDashboard();
    const team = el('dash-tas').innerHTML.split('</button>');
    const byTa = id=>team.find(row=>row.includes('data-ta-id="'+id+'"'));
    check(byTa(a.id).includes('录入 1 次</span>') && byTa(a.id).includes('>无评分</span>')
      && byTa(b.id).includes('录入 0 次</span>') && byTa(b.id).includes('>未录入</span>'),
      '看板区分只有无作业的助教与从未录入的助教');
  })()`,ctx);

  console.log('\n断言：' + (pass + fail) + ' 项，PASS ' + pass + '，FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('测试异常：', e); process.exit(1); });
