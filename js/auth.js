/* 账号与权限管理：科目管理/推送开关（教务设置）、科目重命名、学生弹窗与历史学生、登录会话、账号管理、解绑审批、审计页 */
/* ================= 科目管理（教务；数据管理页） =================
   一级分类可增删改（分区卡片标题行右侧按钮）；管理集中在三个级别。
   编辑在内存草稿 subjTreeDraft 上进行，「保存科目树」整体提交（API：PUT /api/subjects；mock：localStorage 覆盖值）。
   删除保护：该路径下已有作业记录时确认文案提示数量，删除仅移出菜单、历史数据保留。 */
let subjTreeDraft = null;
function renderSubjectMgmt(){
  const card = document.getElementById('subj-mgmt-card');
  if(!card) return;
  if(!isAdminView()){ card.style.display = 'none'; return; }
  card.style.display = '';
  if(!subjTreeDraft) subjTreeDraft = JSON.parse(JSON.stringify(subjectTree()));
  let html = '';
  Object.keys(subjTreeDraft).forEach(l1=>{
    // 一级：分区卡片，标题行右侧操作按钮（重命名/删除，与二级系列行同款排布）
    // 分类/系列/科目名为用户可控文本：onclick 里一律 esc(jsStr(x)) 双层转义（防单引号断开 JS 串）
    html += '<div class="st-cat"><div class="st-l1row"><b>' + esc(l1) + '</b><span class="st-ops">' +
      '<button class="btn ghost sm st-edit" onclick="subjUiRenameL1(\'' + esc(jsStr(l1)) + '\')">重命名</button>' +
      '<button class="btn danger sm" onclick="subjDelete([\'' + esc(jsStr(l1)) + '\'])">删除</button></span></div>';
    Object.keys(subjTreeDraft[l1]).forEach(l2=>{
      const kids = subjTreeDraft[l1][l2];
      // 二级：一行一个系列——名居左，操作按钮右对齐同行
      html += '<div class="st-l2"><b>' + esc(l2) + '</b><span class="st-ops">' +
        '<button class="btn ghost sm" onclick="subjUiAddSubject(\'' + esc(jsStr(l1)) + '\',\'' + esc(jsStr(l2)) + '\')">+ 科目</button>' +
        '<button class="btn ghost sm st-edit" onclick="subjUiRenameSeries(\'' + esc(jsStr(l1)) + '\',\'' + esc(jsStr(l2)) + '\')">重命名</button>' +
        '<button class="btn danger sm" onclick="subjDelete([\'' + esc(jsStr(l1)) + '\',\'' + esc(jsStr(l2)) + '\'])">删除</button></span></div>';
      // 三级：标签流（仅名称 + 小 ×），自动换行
      if(kids && kids.length){
        html += '<div class="st-l3s">' + kids.map(l3=>
          '<span class="tag sample">' + esc(l3) +
          ' <i class="st-x" onclick="subjDelete([\'' + esc(jsStr(l1)) + '\',\'' + esc(jsStr(l2)) + '\',\'' + esc(jsStr(l3)) + '\'])">✕</i></span>').join('') + '</div>';
      }
    });
    // 每个一级分区底部「+ 系列」
    html += '<div class="st-add"><button class="btn ghost sm" onclick="subjUiAddSeries(\'' + esc(jsStr(l1)) + '\')">+ 系列</button></div></div>';
  });
  html += '<div style="margin-top:4px"><button class="btn ghost sm" onclick="subjUiAddCategory()">+ 新增一级分类</button></div>';
  document.getElementById('subj-tree-editor').innerHTML = html;
}
/* 该路径（前缀）下已有作业记录数：删除保护用 */
function subjRefCount(prefix){
  return pool.records.filter(r=>r.subject===prefix || (r.subject||'').indexOf(prefix + ' / ')===0).length;
}
/* ---- 增（UI 走统一输入弹窗 askInput；逻辑函数可被测试直接调用） ---- */
function subjAddL1(name){
  name = (name||'').trim();
  if(!name){ toast('请输入分类名称'); return; }
  if(subjTreeDraft[name]){ toast('该分类已存在'); return; }
  subjTreeDraft[name] = {};
  renderSubjectMgmt();
}
function subjAddL2(l1, name){
  name = (name||'').trim();
  if(!name){ toast('请输入系列名称'); return; }
  if(!subjTreeDraft[l1]) return;
  if(subjTreeDraft[l1][name] !== undefined){ toast('该系列已存在'); return; }
  subjTreeDraft[l1][name] = null;  // 无三级科目的系列为 null
  renderSubjectMgmt();
}
function subjAddL3(l1, l2, name){
  name = (name||'').trim();
  if(!name){ toast('请输入科目名称'); return; }
  if(!subjTreeDraft[l1] || subjTreeDraft[l1][l2] === undefined) return;
  if(subjTreeDraft[l1][l2] === null) subjTreeDraft[l1][l2] = [];
  if(subjTreeDraft[l1][l2].indexOf(name) !== -1){ toast('该科目已存在'); return; }
  subjTreeDraft[l1][l2].push(name);
  renderSubjectMgmt();
}
function subjUiAddSeries(l1){
  askInput('在「' + l1 + '」下新增系列', '', name=>subjAddL2(l1, name));
}
function subjUiAddSubject(l1, l2){
  askInput('在「' + l2 + '」下新增科目', '', name=>subjAddL3(l1, l2, name));
}
function subjUiAddCategory(){
  askInput('新增一级分类', '', name=>subjAddL1(name));
}
/* ---- 重命名（一级分类/二级系列；保持顺序） ---- */
function subjRenameL1(l1, nn){
  nn = (nn||'').trim();
  if(!nn || nn===l1){ if(!nn) toast('名称不能为空'); return; }
  if(subjTreeDraft[nn]){ toast('该名称已存在'); return; }
  const rebuilt = {};
  Object.keys(subjTreeDraft).forEach(k=>{ rebuilt[k===l1 ? nn : k] = subjTreeDraft[k]; });  // 保持顺序
  subjTreeDraft = rebuilt;
  renderSubjectMgmt();
}
function subjRenameL2(l1, l2, nn){
  nn = (nn||'').trim();
  if(!nn || nn===l2){ if(!nn) toast('名称不能为空'); return; }
  if(subjTreeDraft[l1][nn] !== undefined){ toast('该名称已存在'); return; }
  const rebuilt = {};
  Object.keys(subjTreeDraft[l1]).forEach(k=>{ rebuilt[k===l2 ? nn : k] = subjTreeDraft[l1][k]; });
  subjTreeDraft[l1] = rebuilt;
  renderSubjectMgmt();
}
function subjUiRenameSeries(l1, l2){
  askInput('重命名系列「' + l2 + '」', l2, nn=>subjRenameL2(l1, l2, nn));
}
function subjUiRenameL1(l1){
  askInput('重命名分类「' + l1 + '」', l1, nn=>subjRenameL1(l1, nn));
}
/* ---- 删（二次确认；已有记录时提示数量，历史数据保留） ---- */
function subjDelete(path){
  const prefix = path.join(' / ');
  const n = subjRefCount(prefix);
  const label = path.length===1 ? '分类' : (path.length===2 ? '系列' : '科目');
  askConfirm('删除' + label,
    '确定删除「' + prefix + '」吗？' +
    (n > 0 ? '该科目已有 ' + n + ' 条记录，删除后仅不再出现在菜单，历史数据保留。' : '删除后不再出现在科目菜单。'),
    ()=>{
      if(path.length===1) delete subjTreeDraft[path[0]];
      else if(path.length===2) delete subjTreeDraft[path[0]][path[1]];
      else { const arr = subjTreeDraft[path[0]][path[1]]; const i = arr.indexOf(path[2]); if(i>=0) arr.splice(i,1); }
      renderSubjectMgmt();
    });
}
/* ---- 保存：整体提交；成功后缓存更新，三级联动/图表/看板立即用新树 ---- */
async function saveSubjectsDraft(){
  const tree = subjTreeDraft || subjectTree();
  const r = await Api.saveSubjects(tree);  // mock 同步返回、API 异步，await 兼容
  if(r && r.ok === false){ toast(r.msg || '保存失败'); return; }
  subjectTreeCache = JSON.parse(JSON.stringify(tree));  // API 模式缓存立即生效
  subjTreeDraft = JSON.parse(JSON.stringify(tree));
  toast('科目树已保存，录入与统计即时生效');
  renderAll();
}
document.getElementById('btn-subj-save').addEventListener('click', ()=>{ saveSubjectsDraft(); });
document.getElementById('btn-subj-reset').addEventListener('click', ()=>{
  askConfirm('恢复默认科目树', '确定恢复为内置默认科目树吗？自定义的分类/系列/科目将被移除（历史数据保留）。', async ()=>{
    subjTreeDraft = JSON.parse(JSON.stringify(SUBJECT_TREE));
    await saveSubjectsDraft();
  });
});

/* ================= 微信自动推送开关（教务管理页，仅教务可改；mock 隐藏） ================= */
/* ================= 微信自动推送开关（教务管理页，仅教务可改；mock 隐藏） ================= */
/* 配置结构：{homework:{enabled:false,max:3}, ...}；老布尔格式（{homework:false}）读入时归一化 */
const PUSH_CFG_DEFAULT = { homework:{enabled:false,max:3}, mockBook:{enabled:false,max:3}, mockScore:{enabled:false,max:3} };
function normalizePushCfg(raw){
  const out = {};
  ['homework','mockBook','mockScore'].forEach(k=>{
    const v = raw && raw[k];
    if(v && typeof v === 'object') out[k] = { enabled: !!v.enabled, max: Math.min(10, Math.max(1, parseInt(v.max, 10) || 3)) };
    else out[k] = { enabled: !!v, max: 3 };  // 旧布尔格式兼容
  });
  return out;
}
let pushConfigCache = normalizePushCfg(null);
async function refreshPushConfig(){
  const card = document.getElementById('push-config-card');
  if(!card) return;
  card.style.display = (isAdminView() && USE_API) ? '' : 'none';  // mock 演示环境无微信，隐藏
  const deliveryCard = document.getElementById('push-delivery-card');
  if(deliveryCard) deliveryCard.style.display = (isAdminView() && USE_API) ? '' : 'none';
  if(!USE_API) return;
  const r = await HttpApi._req('GET', '/api/push-config');
  pushConfigCache = (r && r.ok && r.config) ? normalizePushCfg(r.config) : normalizePushCfg(null);
  renderPushConfig();
  refreshPushDeliveries();
}
/* ================= 通知投递结果（只读；不泄露 openid） ================= */
let pushDeliveryStatus = 'all', pushDeliveryPage = 1, pushDeliveryPageSize = 20, pushDeliveryReqSeq = 0;
const PUSH_DELIVERY_LABEL = { sent:'已送达', unbound:'未绑定', unsubscribed:'已取关', rate_limited:'限流未发', error:'发送失败' };
const PUSH_DELIVERY_KIND = { homework:'作业成绩', mockBook:'模考预约', mockScore:'模考成绩' };
function pushDeliveryRoleKey(){ return currentUser ? currentUser.id + ':' + currentUser.role : 'anonymous'; }
function pushDeliveryResponseIsCurrent(seq, ctx){
  return seq === pushDeliveryReqSeq && ctx.status === pushDeliveryStatus && ctx.page === pushDeliveryPage
    && ctx.pageSize === pushDeliveryPageSize && ctx.roleKey === pushDeliveryRoleKey();
}
async function refreshPushDeliveries(){
  const card = document.getElementById('push-delivery-card');
  const list = document.getElementById('push-delivery-list');
  const btn = document.getElementById('push-delivery-refresh');
  const updated = document.getElementById('push-delivery-updated');
  const seq = ++pushDeliveryReqSeq;
  const ctx = { status:pushDeliveryStatus, page:pushDeliveryPage, pageSize:pushDeliveryPageSize, roleKey:pushDeliveryRoleKey() };
  if(!card) return;
  if(!isAdminView() || !USE_API){ card.style.display = 'none'; return; }
  card.style.display = '';
  if(list) list.dataset.busy = '1';
  if(btn){ btn.disabled = true; btn.textContent = '刷新中…'; }
  try{
    const r = await HttpApi.getPushDeliveries(ctx.status, ctx.page, ctx.pageSize);
    if(!pushDeliveryResponseIsCurrent(seq, ctx)) return;
    renderPushDeliveries(r);
    if(updated) updated.textContent = '更新于 ' + formatPushDeliveryTime(new Date().toISOString());
  }catch(e){
    if(!pushDeliveryResponseIsCurrent(seq, ctx)) return;
    renderPushDeliveries(null);
    if(updated) updated.textContent = '刷新失败，可重试';
  }finally{
    // 旧请求不得清除新请求的 loading 状态；真正最新的一次才允许结束 loading
    if(seq === pushDeliveryReqSeq){
      if(list) delete list.dataset.busy;
      if(btn){ btn.disabled = false; btn.textContent = '刷新'; }
    }
  }
}
function pushDeliveryStatusSet(v){
  pushDeliveryStatus = v || 'all'; pushDeliveryPage = 1; refreshPushDeliveries();
}
function pushDeliveryPageGo(delta){
  pushDeliveryPage = Math.max(1, pushDeliveryPage + delta); refreshPushDeliveries();
}
function pushDeliveryPageSizeSet(v){
  pushDeliveryPageSize = parseInt(v, 10) === 50 ? 50 : 20; pushDeliveryPage = 1; refreshPushDeliveries();
}
// 存储保留 ISO/UTC，展示统一为 Asia/Shanghai 本地可读时间，并显式标注时区
function formatPushDeliveryTime(value){
  if(!value) return '—';
  const d = new Date(value);
  if(Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('zh-CN', { timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).formatToParts(d);
  const get = type => (parts.find(p=>p.type===type) || {}).value;
  return '北京时间 ' + get('year') + '-' + get('month') + '-' + get('day') + ' ' + get('hour') + ':' + get('minute');
}
function renderPushDeliveries(r){
  const list = document.getElementById('push-delivery-list');
  const pager = document.getElementById('push-delivery-pager');
  const count = document.getElementById('push-delivery-count');
  if(!list || !pager) return;
  if(!r || !r.ok){
    if(count) count.textContent = '';
    list.innerHTML = '<p class="hint">投递记录加载失败，请稍后重试。</p>';
    pager.innerHTML = '';
    return;
  }
  const items = Array.isArray(r.items) ? r.items : [];
  pushDeliveryPage = r.page || 1; pushDeliveryPageSize = r.pageSize || 20;
  if(count) count.textContent = '共 ' + (r.total || 0) + ' 条';
  if(!items.length){
    list.innerHTML = '<p class="hint">暂无符合条件的新投递记录。</p>';
    pager.innerHTML = '';
    return;
  }
  list.innerHTML = items.map(it=>{
    const statusText = PUSH_DELIVERY_LABEL[it.status] || it.status;
    const kindText = PUSH_DELIVERY_KIND[it.kind] || it.kind;
    const cls = it.status === 'sent' ? 'mint' : (it.status === 'error' ? 'red' : 'amber');
    return '<div class="push-delivery-item"><div class="grow">' +
      '<span class="tag ' + cls + '">' + esc(statusText) + '</span>' +
      '<b>' + esc(it.studentName) + '</b> ' +
      (it.subject ? '<span class="tag mint">' + esc(shortSubject(it.subject)) + '</span>' : '') +
      '<span class="tag sample">' + (it.manual ? '手动' : '自动') + '</span>' +
      '<div class="hint">' + esc(kindText) + ' · ' + esc(it.recipient || '—') + ' · ' + esc(formatPushDeliveryTime(it.createdAt)) +
      ' · 操作人 ' + esc(it.actorName || '系统') + (it.reason ? ' · ' + esc(it.reason) : '') + '</div></div>' +
      '<button type="button" class="btn ghost sm" onclick="pushDeliveryGoto(\'' + esc(jsStr(it.studentId)) + '\',\'' + esc(jsStr(it.subject || '')) + '\')">定位学生</button></div>';
  }).join('');
  const pages = r.pages || 1;
  pager.className = 'today-pager';
  pager.innerHTML = '<span class="pager-meta">第 ' + (r.page || 1) + ' / ' + pages + ' 页</span>' +
    '<label>每页 <select id="push-delivery-size" onchange="pushDeliveryPageSizeSet(this.value)">' +
    '<option value="20"' + (pushDeliveryPageSize===20?' selected':'') + '>20</option><option value="50"' + (pushDeliveryPageSize===50?' selected':'') + '>50</option></select> 条</label>' +
    '<button type="button" class="btn ghost sm" onclick="pushDeliveryPageGo(-1)"' + ((r.page||1)<=1?' disabled':'') + '>上一页</button>' +
    '<button type="button" class="btn ghost sm" onclick="pushDeliveryPageGo(1)"' + ((r.page||1)>=pages?' disabled':'') + '>下一页</button>';
}
let pushDeliveryReturnContext = null;
function pushDeliverySubjectExists(st, subject){
  if(!subject) return true;
  if(Array.isArray(st.subjects) && st.subjects.includes(subject)) return true;
  if(st.subjPlans && Object.prototype.hasOwnProperty.call(st.subjPlans, subject)) return true;
  return pool.records.some(r=>r.studentId===st.id && r.subject===subject)
    || pool.missed.some(m=>m.studentId===st.id && m.subject===subject);
}
function pushDeliveryGoto(studentId, subject){
  const st = pool.students.find(s=>s.id===studentId);
  if(!st){ toast('该学生已不在当前数据范围，无法定位'); return; }
  const validSubject = pushDeliverySubjectExists(st, subject);
  if(!validSubject) toast('该投递对应的科目已改名或删除，仅打开学生档案，不重建原科目');
  // 通知页与看板分别记录返回上下文；绝不跳回数据看板或自动恢复历史学生
  pushDeliveryReturnContext = { status:pushDeliveryStatus, page:pushDeliveryPage, pageSize:pushDeliveryPageSize,
    scrollY:typeof window.scrollY==='number' ? window.scrollY : 0 };
  dashReturnContext = null;
  const dashBtn = document.getElementById('dash-return-btn'); if(dashBtn) dashBtn.style.display = 'none';
  const returnBtn = document.getElementById(st.archived ? 'push-return-alumni' : 'push-return-stats');
  if(returnBtn) returnBtn.style.display = '';
  slotEdit = null; mockEdit = null; addSubjGid = null;
  quickEntry = validSubject && subject ? {gid:st.id, subject:subject} : null;
  if(st.archived){
    alumniSelectedId = st.id;
    switchTab('alumni');
    alumniRange = 'all'; alumniQuery = st.name; alumniTaFilter = st.ownerId; alumniLetters = [];
    const inp = document.getElementById('alumni-search'); if(inp) inp.value = st.name;
    renderAlumni();
    revealStudentWorkspace('alumni');
    return;
  }
  stuSelectedId = st.id;
  quickEntry = validSubject && subject ? {gid:st.id, subject:subject} : null;
  switchTab('stats');
  stuQuery = st.name; stuTaFilter = st.ownerId;
  const inp = document.getElementById('stu-search'); if(inp) inp.value = st.name;
  renderStats();
  revealStudentWorkspace();
}
function pushDeliveryReturn(){
  const ctx = pushDeliveryReturnContext;
  if(!ctx) return;
  pushDeliveryReturnContext = null;
  switchTab('data');
  refreshPushDeliveries();
  ['push-return-stats','push-return-alumni'].forEach(id=>{
    const btn = document.getElementById(id); if(btn) btn.style.display = 'none';
  });
  const restore = ()=>window.scrollTo({top:ctx.scrollY,behavior:'auto'});
  if(typeof requestAnimationFrame==='function') requestAnimationFrame(restore); else restore();
}
function renderPushConfig(){
  ['homework','mockBook','mockScore'].forEach(k=>{
    const b = document.getElementById('push-cfg-' + k);
    if(b) b.classList.toggle('on', pushConfigCache[k].enabled);  // classList.toggle(c,f) 桩兼容
    const n = document.getElementById('push-max-' + k);
    if(n) n.textContent = String(pushConfigCache[k].max);  // textContent 数字在桩里不自动转字符串，显式 String()
  });
}
async function savePushConfigPatch(patch){
  const r = await HttpApi._req('PUT', '/api/push-config', { config: patch });
  if(!r.ok){ toast(r.msg || '保存失败'); return false; }
  pushConfigCache = normalizePushCfg(r.config);
  renderPushConfig();
  return true;
}
async function togglePushConfig(k){
  if(!isAdminView()) return;
  if(!USE_API){ toast('演示环境暂不支持'); return; }
  const ok = await savePushConfigPatch({ [k]: { enabled: !pushConfigCache[k].enabled } });
  if(ok) toast(pushConfigCache[k].enabled ? '已开启自动推送' : '已关闭自动推送');
}
/* 每 10 分钟最大推送次数步进（1–10），即改即存 */
async function pushMaxStep(k, d){
  if(!isAdminView()) return;
  if(!USE_API){ toast('演示环境暂不支持'); return; }
  const cur = pushConfigCache[k].max;
  const next = Math.min(10, Math.max(1, cur + d));
  if(next === cur) return;
  const ok = await savePushConfigPatch({ [k]: { max: next } });
  if(ok) toast('已设为每 10 分钟最多 ' + next + ' 次');
}

/* ================= 作业周期（教务管理页；全系统共享，默认 14 天） ================= */
function renderHomeworkCycle(){
  const card = document.getElementById('homework-cycle-card');
  if(card) card.style.display = isAdminView() ? '' : 'none';
  const input = document.getElementById('homework-cycle-days');
  if(input) input.value = String(homeworkCycleDays);
  const title = document.getElementById('dash-overdue-title');
  if(title) title.textContent = '逾期科目（已开课有欠账 · 超 ' + homeworkCycleDays + ' 天没动静）';
}
async function refreshHomeworkCycle(){
  const r = await Api.getHomeworkCycle();
  if(r && r.ok) homeworkCycleDays = normalizeHomeworkCycle(r.days);
  renderHomeworkCycle();
  renderToday();
  renderDashboard();
}
async function saveHomeworkCycle(){
  if(!isAdminView()) return;
  const input = document.getElementById('homework-cycle-days');
  const days = Number(input.value.trim());
  if(!Number.isInteger(days) || days < 1 || days > 30){ toast('作业周期必须为 1～30 天的整数'); return; }
  const r = await Api.saveHomeworkCycle(days);
  if(!r.ok){ toast(r.msg || '保存失败'); return; }
  homeworkCycleDays = r.days;
  renderHomeworkCycle();
  renderToday();
  renderDashboard();
  toast('作业周期已设为 ' + days + ' 天');
}

/* ================= 科目重命名 ================= */
let renaming = null;  // {gid: 学生代表id, subject: 科目路径}
function startRenameSubject(gid, subject, ev){
  if(ev) ev.stopPropagation();  // 避免触发 Tab 的快速录入
  renaming = {gid:gid, subject:subject};
  renderStats();
  const inp = document.getElementById('ren-input');
  if(inp){ inp.focus(); inp.select(); }
}
function cancelRename(){
  renaming = null;
  renderStats();
}
function resolveStudentGroup(studentId){
  const student = pool.students.find(s=>s.id===studentId);
  if(!student) return null;
  const normalizedName = student.name.trim().toLowerCase();
  const ids = pool.students.filter(s=>(s.ownerId||'')===(student.ownerId||'') && !!s.archived===!!student.archived
    && s.name.trim().toLowerCase()===normalizedName).map(s=>s.id);
  return {student:student, ids:ids};
}
/* 同组待审批计划申请：科目操作按科目匹配，归档按整组匹配 */
function pendingPlanInGroup(ids, subject){
  return (pool.planRequests || []).find(r=>r.status==='pending' && ids.includes(r.studentId)
    && (subject === undefined || r.subject === subject)) || null;
}
async function apiSubjectOperation(operation, repStu, ids, oldName, newName){
  try{
    const body = {operation:operation, studentId:repStu.id, studentIds:ids, oldSubject:oldName};
    if(operation === 'rename') body.newSubject = newName;
    const res = await HttpApi._req('POST', '/api/students/subject-operation', body);
    if(!res.ok) toast(res.msg || '保存失败，请检查网络后重试');
    else {
      if(operation === 'rename'){
        if(quickEntry && quickEntry.gid===repStu.id && quickEntry.subject===oldName) quickEntry.subject = newName;
        if(slotEdit && slotEdit.gid===repStu.id && slotEdit.subject===oldName) slotEdit.subject = newName;
      } else {
        if(quickEntry && ids.includes(quickEntry.gid) && quickEntry.subject===oldName) quickEntry = null;
        if(slotEdit && ids.includes(slotEdit.gid) && slotEdit.subject===oldName) slotEdit = null;
        if(mockEdit && ids.includes(mockEdit.gid) && mockEdit.subject===oldName) mockEdit = null;
      }
      renaming = null;
    }
    await resyncState();
    renderAll();
  }catch(e){
    toast('保存失败，请检查网络后重试');
    await resyncState();
    renderAll();
  }
}
async function saveRenameSubject(){
  if(!renaming) return;
  const oldName = renaming.subject;
  const newName = document.getElementById('ren-input').value.trim();
  if(!newName){ toast('科目名不能为空'); return; }
  if(newName === oldName){ renaming = null; renderStats(); return; }
  const group = resolveStudentGroup(renaming.gid);
  if(!group){ renaming = null; renderStats(); return; }
  const repStu = group.student, ids = group.ids;
  if(pendingPlanInGroup(ids, oldName)){ toast('该科目有待审批的计划修改申请，请先撤回后再改名。'); return; }
  // 重名检查：该学生已有其他科目叫新名字
  const dup = state.records.some(r=>ids.includes(r.studentId) && r.subject===newName) ||
    state.missed.some(m=>ids.includes(m.studentId) && m.subject===newName) ||
    ids.some(id=>{ const st = state.students.find(x=>x.id===id); return !!(st && Array.isArray(st.subjects) && st.subjects.includes(newName)); });
  if(dup){ toast('该学生已有科目「' + newName + '」，不能重复命名。'); return; }
  if(USE_API){ await apiSubjectOperation('rename', repStu, ids, oldName, newName); return; }
  // 同步更新：作业记录、未交记录、手动科目列表
  state.records.forEach(r=>{ if(ids.includes(r.studentId) && r.subject===oldName) r.subject = newName; });
  state.missed.forEach(m=>{ if(ids.includes(m.studentId) && m.subject===oldName) m.subject = newName; });
  state.students.forEach(s=>{
    if(ids.includes(s.id) && Array.isArray(s.subjects)){
      const i = s.subjects.indexOf(oldName);
      if(i!==-1) s.subjects[i] = newName;
    }
  });
  // 同步老师评语的科目键名
  state.students.forEach(s=>{
    if(ids.includes(s.id) && s.subjComments && s.subjComments[oldName] !== undefined){
      s.subjComments[newName] = s.subjComments[oldName];
      delete s.subjComments[oldName];
    }
  });
  // 同步学习计划与建议的科目键名
  state.students.forEach(s=>{
    if(ids.includes(s.id) && s.subjAdvice && s.subjAdvice[oldName] !== undefined){
      s.subjAdvice[newName] = s.subjAdvice[oldName];
      delete s.subjAdvice[oldName];
    }
  });
  // 同步开课日期的科目键名
  state.students.forEach(s=>{
    if(ids.includes(s.id) && s.subjFirstClass && s.subjFirstClass[oldName] !== undefined){
      s.subjFirstClass[newName] = s.subjFirstClass[oldName];
      delete s.subjFirstClass[oldName];
    }
  });
  // 同步模考数据的科目键名
  state.students.forEach(s=>{
    if(ids.includes(s.id) && s.mock && s.mock[oldName] !== undefined){
      s.mock[newName] = s.mock[oldName];
      delete s.mock[oldName];
    }
  });
  // 同步应完成作业次数及计划设定日期的科目键名
  state.students.forEach(s=>{
    if(ids.includes(s.id) && s.subjPlans && s.subjPlans[oldName] !== undefined){
      s.subjPlans[newName] = s.subjPlans[oldName];
      delete s.subjPlans[oldName];
    }
    if(ids.includes(s.id) && s.subjPlanSetAt && s.subjPlanSetAt[oldName] !== undefined){
      s.subjPlanSetAt[newName] = s.subjPlanSetAt[oldName];
      delete s.subjPlanSetAt[oldName];
    }
  });
  // 预警处理状态按 studentId|科目 引用：科目改名时同步迁移，避免 done/snooze 丢失
  (pool.alertActions || []).forEach(a=>{
    if((a.kind==='lowAcc' || a.kind==='planStall') && ids.includes(String(a.refKey).split('|')[0])
      && String(a.refKey).split('|').slice(1).join('|')===oldName){
      a.refKey = String(a.refKey).split('|')[0] + '|' + newName;
    }
  });
  // 若该科目的快速录入面板正打开，同步更新
  if(quickEntry && quickEntry.gid===renaming.gid && quickEntry.subject===oldName){
    quickEntry.subject = newName;
  }
  if(slotEdit && slotEdit.gid===renaming.gid && slotEdit.subject===oldName){
    slotEdit.subject = newName;
  }
  renaming = null;
  logAction('重命名科目', 'student', repStu.name, oldName + ' → ' + newName, {ownerId: repStu.ownerId});
  refreshView();  // 预警 refKey 已迁移，立即同步当前视图
  save();
  renderAll();
}
/* 删除科目：清除该科目下的全部关联数据（同名组合并处理），带确认 */
function deleteSubject(){
  if(!renaming) return;
  const oldName = renaming.subject;
  const group = resolveStudentGroup(renaming.gid);
  if(!group){ renaming = null; renderStats(); return; }
  const repStu = group.student, ids = group.ids;
  if(pendingPlanInGroup(ids, oldName)){ toast('该科目有待审批的计划修改申请，请先撤回后再删除。'); return; }
  const nRecs = state.records.filter(r=>ids.includes(r.studentId) && r.subject===oldName).length;
  const nMiss = state.missed.filter(m=>ids.includes(m.studentId) && m.subject===oldName).length;
  askConfirm('删除科目', '确定删除科目「' + oldName + '」吗？该科目下的 ' + nRecs + ' 条作业记录' +
    (nMiss? '、' + nMiss + ' 条未交记录' : '') +
    '，以及打卡计划、老师评语、模考信息将一并清除，此操作不可恢复。', async ()=>{
    if(USE_API){ await apiSubjectOperation('delete', repStu, ids, oldName); return; }
    pool.records = pool.records.filter(r=>!(ids.includes(r.studentId) && r.subject===oldName));
    pool.missed = pool.missed.filter(m=>!(ids.includes(m.studentId) && m.subject===oldName));
    const alertBefore = (pool.alertActions || []).length;
    pool.alertActions = (pool.alertActions || []).filter(a=>!(
      (a.kind==='lowAcc' || a.kind==='planStall') && ids.includes(String(a.refKey).split('|')[0])
      && String(a.refKey).split('|').slice(1).join('|')===oldName));
    const alertCleared = alertBefore - pool.alertActions.length;
    state.students.forEach(s=>{
      if(ids.includes(s.id)){
        if(Array.isArray(s.subjects)) s.subjects = s.subjects.filter(x=>x!==oldName);
        if(s.subjComments) delete s.subjComments[oldName];
        if(s.subjAdvice) delete s.subjAdvice[oldName];
        if(s.subjFirstClass) delete s.subjFirstClass[oldName];
        if(s.mock) delete s.mock[oldName];
        if(s.subjPlans) delete s.subjPlans[oldName];
        if(s.subjPlanSetAt) delete s.subjPlanSetAt[oldName];
      }
    });
    // 关闭指向该科目的各种编辑状态
    if(quickEntry && ids.includes(quickEntry.gid) && quickEntry.subject===oldName) quickEntry = null;
    if(slotEdit && ids.includes(slotEdit.gid) && slotEdit.subject===oldName) slotEdit = null;
    if(mockEdit && ids.includes(mockEdit.gid) && mockEdit.subject===oldName) mockEdit = null;
    renaming = null;
    logAction('删除科目', 'student', repStu.name, oldName + '（含 ' + nRecs + ' 条作业记录' +
      (alertCleared ? '，清除预警处理 ' + alertCleared + ' 条' : '') + '）', {ownerId: repStu.ownerId});
    refreshView();  // 已清除的预警动作立即退出当前视图
    save();
    renderAll();
  });
}

/* ================= 新增/编辑学生弹窗 & 历史学生 ================= */
let editStuIds = null;  // null=新增；数组=正在编辑的同名组学生 id
function initGradYears(){
  const sel = document.getElementById('ns-gradyear');
  const y = new Date().getFullYear();
  let html = '<option value="">选择毕业年份…</option>';
  for(let i=0;i<11;i++) html += '<option value="' + (y+i) + '">' + (y+i) + ' 年</option>';
  sel.innerHTML = html;
}
document.getElementById('btn-open-add-stu').addEventListener('click', ()=>{
  editStuIds = null;
  document.getElementById('ns-title').textContent = '新增在服务学生';
  document.getElementById('ns-desc').textContent = '录入学生的基本信息，之后即可在「现有学生」明细中为其录入作业。';
  document.getElementById('ns-name').value = '';
  document.getElementById('ns-school').value = '';
  initGradYears();
  document.getElementById('stu-modal').classList.add('show');
  const nsName = document.getElementById('ns-name');  // 初始焦点落姓名输入框（v1.8.4 UI-06）
  if(nsName && nsName.focus) nsName.focus();
});
// 点击明细卡姓名 → 编辑该同名组学生的信息
function openEditStudent(ids){
  const group = state.students.filter(s=>ids.includes(s.id));
  if(!group.length) return;
  editStuIds = ids;
  const rep = group.find(s=>s.school || s.gradYear) || group[0];
  document.getElementById('ns-title').textContent = '修改学生信息';
  document.getElementById('ns-desc').textContent = '修改会应用到「' + rep.name + '」的全部档案，作业记录自动跟随。';
  document.getElementById('ns-name').value = rep.name;
  document.getElementById('ns-school').value = rep.school || '';
  initGradYears();
  document.getElementById('ns-gradyear').value = rep.gradYear || '';
  document.getElementById('stu-modal').classList.add('show');
}
document.getElementById('ns-cancel').addEventListener('click', ()=>document.getElementById('stu-modal').classList.remove('show'));
document.getElementById('ns-ok').addEventListener('click', ()=>{
  const name = document.getElementById('ns-name').value.trim();
  const school = document.getElementById('ns-school').value.trim();
  const gradYear = document.getElementById('ns-gradyear').value;
  if(!name){ toast('请输入学生姓名'); return; }
  if(!gradYear){ toast('请选择毕业年份'); return; }
  if(editStuIds){
    // 越权防护：只能编辑可见范围内的学生
    const denied = editStuIds.some(id=>{ const s = pool.students.find(x=>x.id===id); return !s || !canWriteOwner(s.ownerId); });
    if(denied){ toast('没有权限操作该数据'); return; }
    // 编辑模式：同名冲突检查（排除本组）；拉丁字母不区分大小写，中文简繁视为不同姓名
    const clash = activeStudents().some(s=>!editStuIds.includes(s.id) && s.name.trim().toLowerCase()===name.toLowerCase());
    if(clash){ toast('已有另一位同名学生「' + name + '」，不能改成相同姓名。'); return; }
    pool.students.forEach(s=>{ if(editStuIds.includes(s.id)){ s.name = name; s.school = school; s.gradYear = gradYear; } });
    const firstStu = pool.students.find(x=>editStuIds.includes(x.id));
    logAction('修改学生信息', 'student', name, (school || '无学校') + (gradYear ? ' · ' + gradYear + ' 届' : ''), {ownerId: firstStu ? firstStu.ownerId : undefined});
    apiPersist(HttpApi.updateStudent(editStuIds[0], {name: name, school: school, gradYear: gradYear}));  // 后端会同步同名组
  } else {
    if(!canWriteOwner(writeOwnerId())){ toast('没有权限操作该数据'); return; }  // 销售等只读角色不可新增
    if(activeStudents().some(s=>s.name.trim().toLowerCase()===name.toLowerCase())){ toast('「' + name + '」已在现有学生中，同名不能重复录入。'); return; }
    const newStu = {id:uid(), name, school, gradYear, ownerId:writeOwnerId()};
    pool.students.push(newStu);
    logAction('新增学生', 'student', name, (school || '无学校') + (gradYear ? ' · ' + gradYear + ' 届' : ''));
    // id 由客户端生成并贯穿（后端采用同一 id，引用从此恒定）；仅回填 createdAt 供排序
    apiPersist(HttpApi.addStudent({id: newStu.id, name: name, school: school, gradYear: gradYear}),
      r=>{ if(r.student && r.student.createdAt) newStu.createdAt = r.student.createdAt; });
  }
  save();
  document.getElementById('stu-modal').classList.remove('show');
  renderAll();
});

/* 归档 / 恢复学生（按同名组操作，作业记录保留；归档时间 + 必填原因） */
function archiveGroup(ids){
  const denied = ids.some(id=>{ const s = pool.students.find(x=>x.id===id); return !s || !canWriteOwner(s.ownerId); });
  if(denied){ toast('没有权限操作该数据'); return; }
  if(pendingPlanInGroup(ids)){ toast('该学生有待审批的计划修改申请，请先撤回后再归档。'); return; }
  askConfirm('转为历史学生', '该学生将从「现有学生」移到「历史学生」，录入下拉中不再出现；科目、作业记录、打卡、评语、模考等数据完整保留，可在历史板块查看（恢复为现有学生后可继续编辑）。确定吗？', async (reason)=>{
    const rs = (reason || '').trim();
    if(!rs){ toast('请填写归档原因'); return; }
    if(USE_API){
      const res = await HttpApi.setStudentArchived(ids[0], true, rs);  // 服务端确认成功后再改本地，避免被拦截却已归档
      if(!res.ok){ toast(res.msg || '归档失败，请先处理待审批申请'); await resyncState(); return; }
    }
    const nowIso = new Date().toISOString();
    pool.students.forEach(s=>{ if(ids.includes(s.id)){ s.archived = true; s.archivedAt = nowIso; s.archivedReason = rs; } });
    const st0 = pool.students.find(x=>x.id===ids[0]);
    logAction('归档学生', 'student', st0 ? st0.name : '', '转为历史学生' + (rs ? '，原因：' + rs : ''), {ownerId: st0 ? st0.ownerId : undefined});
    save(); renderAll();
  }, { input: '归档原因（必填，如：已结课 / 已毕业）' });
}
function restoreGroup(ids){
  const denied = ids.some(id=>{ const s = pool.students.find(x=>x.id===id); return !s || !canWriteOwner(s.ownerId); });
  if(denied){ toast('没有权限操作该数据'); return; }
  pool.students.forEach(s=>{ if(ids.includes(s.id)){ s.archived = false; s.archivedAt = null; s.archivedReason = ''; } });  // 恢复清空归档信息
  const st0 = pool.students.find(x=>x.id===ids[0]);
  logAction('恢复学生', 'student', st0 ? st0.name : '', '恢复为现有学生', {ownerId: st0 ? st0.ownerId : undefined});
  apiPersist(HttpApi.setStudentArchived(ids[0], false));
  save(); renderAll();
}

/* 历史学生列表（完整明细同步：科目正确率、评语、模考、打卡计划、未交记录；只读查看） */
let alumniQuery = '';
let alumniRange = 'all';
let alumniTaFilter = 'all';
let alumniSelectedId = null;
function selectAlumniWorkspace(id){
  alumniSelectedId = id;
  if(quickEntry && quickEntry.gid!==id){ quickEntry = null; slotEdit = null; }
  renderAlumni();
  revealStudentWorkspace('alumni');
}
function setAlumniRange(v){ alumniRange = v; renderAlumni(); }
function setAlumniTaFilter(v){ alumniTaFilter = v; renderAlumni(); }
function alumniFilterMetaHtml(count){
  const taFiltered = isAdminView() && alumniTaFilter !== 'all';
  if(!alumniQuery && !alumniLetters.length && !taFiltered && alumniRange==='all') return '';
  const parts = [];
  if(alumniQuery) parts.push('搜索「' + esc(alumniQuery) + '」');
  if(alumniLetters.length) parts.push('首字母 ' + alumniLetters.join('/'));
  if(taFiltered) parts.push('助教 ' + esc(ownerName(alumniTaFilter)));
  if(alumniRange==='30d') parts.push('近 30 天归档');
  return '<span class="student-filter-summary">命中 <b>' + count + '</b> 个历史学生 · 筛选中：' + parts.join(' + ') + '</span>' +
    ' <button type="button" class="btn ghost sm" onclick="clearAlumniFilters()">清除条件</button>';
}
function clearAlumniFilters(){
  alumniQuery = ''; alumniLetters = []; alumniRange = 'all'; alumniTaFilter = 'all';
  const inp = document.getElementById('alumni-search'); if(inp) inp.value = '';
  renderAlumni();
  inp?.focus({preventScroll:true});
}
document.getElementById('alumni-search').addEventListener('input', function(){
  alumniQuery = this.value.trim();
  renderAlumni();
});
function renderAlumni(){
  const list = document.getElementById('alumni-list');
  const groupsByKey = new Map();
  archivedStudents().forEach(s=>{
    const key = studentGroupKey(s);
    let g = groupsByKey.get(key);
    if(!g){
      g = {name:s.name.trim(), ownerId:s.ownerId||'', ids:[], school:'', gradYear:'', sample:false, archivedAt:null, archivedReason:''};
      groupsByKey.set(key, g);
    }
    g.ids.push(s.id);
    if(s.sample) g.sample = true;
    if(s.school) g.school = s.school;
    if(s.gradYear) g.gradYear = s.gradYear;
    // 归档信息（v1.7.1）：组内取最新归档时间；原因取有值者
    if(s.archivedAt && (!g.archivedAt || s.archivedAt > g.archivedAt)) g.archivedAt = s.archivedAt;
    if(s.archivedReason) g.archivedReason = s.archivedReason;
  });
  const groups = Array.from(groupsByKey.values());
  // 首字母筛选条（所有角色可见；与姓名/学校搜索叠加取交集）
  const alLb = document.getElementById('alumni-letter-bar');
  renderStudentFilter(alLb, letterBarHtml(alumniLetters, 'alumni'));
  // 归档时间范围筛选 chip 选中态同步
  ['30d','all'].forEach(range=>{
    const button = document.getElementById('alumni-range-' + range);
    button.classList.toggle('active', alumniRange===range);
    button.setAttribute?.('aria-pressed', String(alumniRange===range));
  });
  const alumniTaBox = document.getElementById('alumni-ta-filter');
  if(alumniTaBox){
    if(!isAdminView()){
      alumniTaBox.innerHTML = '';
    } else {
      const tas = getUsersCache().filter(u=>u.role==='ta');
      renderStudentFilter(alumniTaBox, '<label class="stu-ta-select-label">负责助教 <select id="alumni-ta-select" data-filter-focus="owner" onchange="setAlumniTaFilter(this.value)">' +
        '<option value="all">全部助教</option>' + tas.map(u=>'<option value="' + esc(u.id) + '"' + (alumniTaFilter===u.id?' selected':'') + '>' +
          esc(u.name) + (u.disabled?'（已停用）':'') + '</option>').join('') + '</select></label>');
    }
  }
  // 姓名/学校搜索 + 首字母 + 助教 + 归档时间范围叠加过滤
  const rangeStart = alumniRange==='30d' ? offsetDay(-29) : null;
  const filtered = groups.filter(g=>(!alumniQuery || g.name.indexOf(alumniQuery)!==-1 || (g.school||'').indexOf(alumniQuery)!==-1)
    && matchLetters(g.name, alumniLetters)
    && (!isAdminView() || alumniTaFilter==='all' || g.ownerId===alumniTaFilter)
    && (!rangeStart || (g.archivedAt && g.archivedAt.slice(0,10) >= rangeStart)));
  const alumniMeta = document.getElementById('alumni-filter-meta');
  if(alumniMeta) alumniMeta.innerHTML = alumniFilterMetaHtml(filtered.length);
  // 销售视角：无关键字只展示示例历史学生（演示用），真实学生仍需搜索
  if(isSalesView()){
    if(USE_API){ renderSalesApiList(list, true); return; }  // API 模式：搜索走服务端
    if(!alumniQuery){
      const demo = groups.filter(g=>g.sample && matchLetters(g.name, alumniLetters));
      list.innerHTML = demo.length
        ? '<p class="hint" style="margin-bottom:10px">以下为示例历史学生（演示用）；查询真实学生请输入姓名或学校：</p>' + demo.map(g=>salesStuCard(g, true)).join('')
        : '<p class="hint">' + (alumniLetters.length ? '没有匹配该首字母的示例历史学生。' : '输入学生姓名或学校进行查询') + '</p>';
      return;
    }
    list.innerHTML = filtered.length
      ? filtered.map(g=>salesStuCard(g, true)).join('')
      : '<p class="hint">没有匹配「' + esc(alumniQuery) + '」的历史学生。</p>';
    return;
  }
  if(!filtered.length){
    const emptyText = !groups.length ? '暂无历史学生。'
      : alumniQuery ? '没有匹配「' + esc(alumniQuery) + '」的历史学生。'
      : '当前筛选条件下没有历史学生。';
    renderStudentWorkspace(list, 'alumni', '<p class="student-empty">' + emptyText + '</p>', 0, '');
    return;
  }
  filtered.sort((a,b)=>(b.archivedAt || '').localeCompare(a.archivedAt || ''));
  const retained = filtered.find(g=>g.ids.includes(quickEntry?.gid)) || filtered.find(g=>g.ids.includes(alumniSelectedId));
  const selected = retained || filtered[0];
  if(!retained) document.getElementById('pane-alumni').classList.remove('student-detail-open');
  const rows = filtered.map(g=>{
    const active = g===selected;
    const archiveMeta = [g.archivedAt?.slice(0,10), g.archivedReason].filter(Boolean).map(esc).join(' · ');
    return '<button type="button" class="stu-row' + (active?' active':'') + '" aria-pressed="' + active +
      '" data-workspace-focus="student:' + esc(g.ids[0]) + '" onclick="selectAlumniWorkspace(\'' + esc(jsStr(g.ids[0])) + '\')">' +
      '<span class="stu-row-main"><span class="stu-row-title"><b>' + esc(g.name) + '</b></span>' +
      '<span class="stu-row-meta archive-row-meta" title="' + archiveMeta + '">' + (archiveMeta || '归档日期未记录') + '</span></span>' +
      '<span class="stu-row-go" aria-hidden="true">›</span></button>';
  }).join('');
  const profileHtml = renderAlumniProfile(selected);
  renderStudentWorkspace(list, 'alumni', rows, filtered.length, profileHtml);
}
function renderAlumniProfile(g){
  const recs = state.records.filter(r=>g.ids.includes(r.studentId)).sort((a,b)=>a.date<b.date?-1:1);
  const misses = state.missed.filter(m=>g.ids.includes(m.studentId));
  const openMiss = misses.filter(m=>!m.resolved);
  const s = {id:g.ids[0], name:g.name, sample:g.sample};

  const gradedHistory = gradedRecs(recs);
  const lastGraded = lastGradedRec(recs);
  const trend = studentTrendHtml(gradedHistory, recs.length ? '暂无评分记录' : '暂无记录');

  // 分科目统计（含手动添加的学习科目），点击徽章可查看打卡情况（只读）
  const subMap = {};
  recs.forEach(r=>{ const k = r.subject || '未指定'; (subMap[k]=subMap[k]||[]).push(r); });
  const orderedSubjects = [];
  const _seen = new Set();
  recs.forEach(r=>{ const k = r.subject || '未指定'; if(!_seen.has(k)){ _seen.add(k); orderedSubjects.push(k); } });
  g.ids.forEach(id=>{
    const stu = state.students.find(x=>x.id===id);
    if(stu && stu.subjects) stu.subjects.forEach(sub=>{ if(!_seen.has(sub)){ _seen.add(sub); orderedSubjects.push(sub); } });
  });
  let subHtml = '';
  if(orderedSubjects.length){
    subHtml = '<div class="sub-acc">' + orderedSubjects.map(k=>{
      const arr = subMap[k] || [];
      const arrG = gradedRecs(arr);  // 徽章正确率排除无作业（次数含无作业——计入已完成）
      const sa = arrG.length ? Math.round(arrG.reduce((x,r)=>x+acc(r),0)/arrG.length) : null;
      const isActive = quickEntry && g.ids.includes(quickEntry.gid) && quickEntry.subject===k;
      const repStuCmt = state.students.find(x=>x.id===s.id);
      const hasCmt = !!(repStuCmt && repStuCmt.subjComments && repStuCmt.subjComments[k]);
      const planCnt = (repStuCmt && repStuCmt.subjPlans && repStuCmt.subjPlans[k]) || null;
      const mockSt = (repStuCmt && repStuCmt.mock && repStuCmt.mock[k]) || {};
      const mockDate = mockSt.date || '';
      const mockScore = (mockSt.score!==undefined && mockSt.score!==null && mockSt.score!=='') ? mockSt.score : null;
      const omc = unresolvedMissCount(g.ids, k);  // v1.9.0：角标 = 未交未处理次数（不再叫逾期）
      return '<button type="button" class="sub-chip' + (isActive?' active':'') +
        '" aria-expanded="' + !!isActive + '" data-workspace-focus="subject:' + esc(k) +
        '" onclick="toggleQuickEntry(\'' + esc(jsStr(s.id)) + '\',\'' + esc(jsStr(k)) + '\')" title="点击查看该科目打卡情况、评语与模考">' +
        '<span class="sub-name">' + esc(shortSubject(k)) + '</span>' +
        (omc>=2 ? '<span class="sub-alert" title="该科目有 ' + omc + ' 次未交作业未处理">!</span>' : '') +
        (hasCmt ? '<span class="sub-cmt-dot" title="已有老师评语"></span>' : '') +
        (mockDate ? (isMockExpired(mockDate)
          ? '<span class="mock-tag expired" title="预约日期已过（' + esc(mockDate) + '），可修改日期或取消预约">已过期·' + esc(mockDate.slice(5)) + '</span>'
          : '<span class="mock-tag booked" title="已预约 ' + esc(mockDate) + ' 模考">约</span>') : '') +
        (mockScore!==null ? '<span class="mock-tag score" title="结课模考分数">模考 ' + esc(mockScore) + '</span>' : '') +
        (sa !== null ? '<span class="acc-badge ' + accClass(sa) + '">' + sa + '%</span>' : '<span class="acc-badge" style="background:var(--cream2);color:var(--ink2)">' + (arr.length ? '—' : '未录入') + '</span>') +
        '<span class="sub-cnt" title="' + (planCnt!==null ? '已完成 ' + arr.length + ' 次，应完成 ' + planCnt + ' 次' : '已录入 ' + arr.length + ' 次') + '">' + (planCnt!==null ? arr.length + '/' + planCnt : arr.length) + ' 次</span></button>';
    }).join('') + '</div>';
  }

  const groupIds = '[\'' + g.ids.map(id=>esc(jsStr(id))).join('\',\'') + '\']';
  const tags = (g.ids.length>1 ? '<span class="tag sample">同名合并 ×' + g.ids.length + '</span>' : '') +
    (g.sample ? '<span class="tag sample">示例</span>' : '');
  const missText = openMiss.length
    ? '未处理 ' + openMiss.length + ' 次 · ' + openMiss.map(m=>m.date + (m.subject ? '（' + esc(shortSubject(m.subject)) + '）' : '')).join('、')
    : (misses.length ? '均已处理' : '暂无历史未交作业');
  return '<article class="stu-card student-profile">' +
    '<div class="student-profile-head"><div class="student-identity">' +
    '<div class="student-name-line"><h2>' + esc(g.name) + '</h2><span class="student-profile-meta">' +
    [g.school, g.gradYear ? g.gradYear + ' 届' : ''].filter(Boolean).map(esc).join(' · ') + '</span></div>' +
    '<div class="student-identity-tags"><span class="tag student-readonly">档案只读</span>' + tags +
    (isAdminView() ? '<span class="tag owner-tag student-owner" tabindex="0" onclick="openTransfer(' + groupIds +
      ')" title="归属助教，点击可转移归属">归属：' + esc(ownerName(g.ownerId)) + '<span class="tag-go">›</span></span>' : '') + '</div></div>' +
    '<div class="student-profile-actions"><button type="button" class="btn ghost sm" onclick="restoreGroup(' + groupIds + ')">恢复为现有学生</button></div></div>' +
    '<dl class="archive-info"><div><dt>归档日期</dt><dd>' + esc(g.archivedAt?.slice(0,10) || '未记录') + '</dd></div>' +
    '<div><dt>归档原因</dt><dd>' + esc(g.archivedReason || '未记录') + '</dd></div></dl>' +
    '<div class="stu-nums"><span>历史作业 <b>' + recs.length + '</b> 次</span><span>未交次数 <b' +
    (misses.length ? ' class="student-attention"' : '') + '>' + misses.length + '</b></span>' +
    (recs.length ? '<span>最近正确率 <b>' + (lastGraded ? acc(lastGraded) + '%' : '—') + '</b></span>' : '') +
    '<span class="student-trend-wrap">' + trend + '</span></div>' +
    subHtml +
    (quickEntry && g.ids.includes(quickEntry.gid) && quickEntry.subject ? qePanelHtml() : '') +
    '<details class="qe-fold student-misses"><summary>历史未交 <span>' + misses.length + ' 次</span></summary><p>' + missText + '</p></details>' +
    '</article>';
}
/* 导出内容 = 当前视图数据（助教只导出自己名下；教务全量）+ 当前可见的操作记录 */
function buildExport(){
  const out = JSON.parse(JSON.stringify(state));
  out.auditLogs = JSON.parse(JSON.stringify(visibleAuditLogs()));
  return out;
}
document.getElementById('btn-export').addEventListener('click', ()=>{
  const blob = new Blob([JSON.stringify(buildExport(), null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '作业正确率备份-' + todayStr().replace(/-/g,'') + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
});
document.getElementById('btn-import').addEventListener('click', ()=>document.getElementById('f-import').click());
document.getElementById('f-import').addEventListener('change', function(e){
  const f = e.target.files[0];
  if(!f) return;
  const reader = new FileReader();
  reader.onload = ()=>{
    try{
      const data = JSON.parse(reader.result);
      if(!data || !Array.isArray(data.students) || !Array.isArray(data.records) || !Array.isArray(data.missed)){
        throw new Error('bad');
      }
      askConfirm('导入恢复', '将用备份文件替换当前数据范围的数据（共 ' + data.records.length + ' 条作业记录；助教导入时数据归属强制记为本人），确定继续吗？', ()=>{
        // 先移除当前范围内的数据，再写入导入数据
        pool.students = pool.students.filter(s=>!ownerInView(s.ownerId));
        pool.records = pool.records.filter(r=>!ownerInView(r.ownerId));
        pool.missed = pool.missed.filter(m=>!ownerInView(m.ownerId));
        // 助教导入：ownerId 强制覆盖为本人；教务导入：保留文件内 ownerId（无归属的记到教务名下）
        const targetOwner = currentUser.role==='ta' ? writeOwnerId() : null;
        ['students','records','missed'].forEach(k=>{
          data[k].forEach(it=>{ it.ownerId = targetOwner || it.ownerId || currentUser.id; pool[k].push(it); });
        });
        logAction('导入恢复', 'data', '', '导入 ' + data.students.length + ' 名学生、' + data.records.length + ' 条作业记录');
        save(); renderAll();
        toast('导入完成！');
      });
    }catch(err){ toast('文件格式不正确，请选择本工作台导出的 JSON 备份文件。'); }
  };
  reader.readAsText(f);
  e.target.value = '';
});
/* 清空当前数据范围内的示例数据（按 ownerId 分别生效） */
function clearSamplesOfView(){
  const sampleStuIds = state.students.filter(s=>s.sample).map(s=>s.id);
  pool.records = pool.records.filter(r=>!(ownerInView(r.ownerId) && (r.sample || sampleStuIds.includes(r.studentId))));
  pool.missed = pool.missed.filter(m=>!(ownerInView(m.ownerId) && (m.sample || sampleStuIds.includes(m.studentId))));
  pool.planRequests = (pool.planRequests || []).filter(r=>!(ownerInView(r.ownerId) && (r.sample || sampleStuIds.includes(r.studentId))));
  pool.auditLogs = (pool.auditLogs || []).filter(l=>!(l.sample && ownerInView(l.ownerId || l.userId)));
  pool.students = pool.students.filter(s=>!(ownerInView(s.ownerId) && s.sample));
}
function clearSamples(){
  if(USE_API){ toast('示例数据功能仅在演示环境（无后端）可用'); return; }
  if(!isAdminView()){ toast('仅教务可清理数据'); return; }
  askConfirm('清空示例数据', '将删除当前数据范围内所有标记为「示例」的学生、作业记录和未交记录，你自己录入的数据不受影响。确定吗？', ()=>{
    clearSamplesOfView();
    logAction('清空示例数据', 'data', '', '');
    save(); renderAll();
  });
}
document.getElementById('btn-clear-sample').addEventListener('click', clearSamples);
/* 教务在「全部数据」视角重载示例：按助教分发（每位助教一套）；指定助教/助教视角则只载入当前范围 */
function doLoadSampleData(){
  // 备份当前数据，防止误覆盖
  try{ localStorage.setItem('wb_ha_v2_backup', JSON.stringify(pool)); }catch(e){}
  clearSamplesOfView();
  let owners;
  if(isAdminView()){
    owners = getUsersCache().filter(u=>u.role==='ta' && !u.disabled).map(u=>u.id);
    if(!owners.length) owners = [writeOwnerId()];
  } else {
    owners = [writeOwnerId()];
  }
  owners.forEach(oid=>{ seedSamplesFor(oid); seedPlanRequestSamples(oid); seedAlumniSamples(oid); });
  if(isAdminView()){ seedAuditSamples(); } else { seedAuditSamples(writeOwnerId()); }
  logAction('重载示例数据', 'data', '', '为 ' + owners.length + ' 个账号生成示例数据');
  save(); renderAll();
}
function loadSampleData(){
  if(USE_API){ toast('示例数据功能仅在演示环境（无后端）可用'); return; }
  if(!isAdminView()){ toast('仅教务可清理数据'); return; }
  const adminAll = isAdminView();  // 教务恒为全部数据视角
  askConfirm('重新载入示例数据',
    adminAll
      ? '将为每位助教各生成一套示例数据（含作业记录、审批申请、历史学生），你自己录入的数据不受影响。确定继续吗？'
      : '将在当前数据范围重新生成示例数据（该范围原有示例数据会先清除），你自己录入的数据不受影响。确定继续吗？',
    ()=>{
      doLoadSampleData();
      toast('已载入最新示例数据（含同名合并演示）！旧数据已自动备份到本机浏览器。');
    });
}
document.getElementById('btn-load-sample').addEventListener('click', loadSampleData);
document.getElementById('btn-clear-all').addEventListener('click', ()=>{
  if(USE_API){ toast('清空功能仅在演示环境（无后端）可用'); return; }
  if(!isAdminView()){ toast('仅教务可清理数据'); return; }
  askConfirm('清空全部数据', '将删除当前数据范围内的所有学生、作业记录和未交记录（含你自己录入的数据），此操作不可恢复！建议先导出备份。确定继续吗？', ()=>{
    pool.students = pool.students.filter(s=>!ownerInView(s.ownerId));
    pool.records = pool.records.filter(r=>!ownerInView(r.ownerId));
    pool.missed = pool.missed.filter(m=>!ownerInView(m.ownerId));
    logAction('清空全部数据', 'data', '', '');
    save(); renderAll();
  });
});

/* ================= 登录与会话 ================= */
function showLogin(){
  stateSyncedAt = null;
  if(typeof invalidateSalesRequests==='function') invalidateSalesRequests();
  if(typeof invalidateAuditRequests==='function') invalidateAuditRequests();
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}
function enterApp(){
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  document.getElementById('user-name').textContent = currentUser.name;
  const rb = document.getElementById('user-role');
  rb.textContent = currentUser.role==='admin' ? '教务' : (currentUser.role==='sales' ? '销售' : '助教');
  rb.classList.toggle('admin', currentUser.role==='admin');
  // 页签显隐：教务=全部（底部 Tab 用看板替换低频的「数据管理」与「账号」，腾位给「记录」）；助教=今日/现有/历史/数据/记录；销售=仅现有/历史
  const role = currentUser.role;
  const navVis = role==='admin' ? ['today','dashboard','stats','alumni','accounts','data','audit']
    : role==='sales' ? ['stats','alumni']
    : ['today','stats','alumni','data','audit'];
  const tabVis = role==='admin' ? ['today','dashboard','stats','alumni','audit']
    : role==='sales' ? ['stats','alumni']
    : ['today','stats','alumni','data','audit'];
  ['today','dashboard','stats','alumni','accounts','data','audit'].forEach(t=>{
    document.getElementById('nav-' + t).style.display = navVis.indexOf(t)>=0 ? '' : 'none';
    document.getElementById('tab-' + t).style.display = tabVis.indexOf(t)>=0 ? '' : 'none';
  });
  // 「数据管理」页的清理数据区块仅教务可见（助教只保留导出/导入；销售无此页签）
  document.getElementById('data-clean-zone').style.display = role==='admin' ? '' : 'none';
  // 导入恢复仅 mock 演示模式可用；API（生产）模式下隐藏并给提示（数据在服务器，防误以为可本地恢复）
  const importBtn = document.getElementById('btn-import');
  if(importBtn) importBtn.style.display = USE_API ? 'none' : '';
  const apiTip = document.getElementById('import-api-tip');
  if(apiTip) apiTip.style.display = USE_API ? '' : 'none';
  // 示例数据操作仅 mock 演示模式可用（生产无示例数据概念；与导入隐藏同口径）
  const csBtn = document.getElementById('btn-clear-sample');
  if(csBtn) csBtn.style.display = USE_API ? 'none' : '';
  const lsBtn = document.getElementById('btn-load-sample');
  if(lsBtn) lsBtn.style.display = USE_API ? 'none' : '';
  // 销售端搜索框提示语 + 隐藏图表卡与新增学生入口（只读查询）
  document.getElementById('stats-chart-card').style.display = role==='sales' ? 'none' : '';
  document.getElementById('btn-open-add-stu').style.display = role==='sales' ? 'none' : '';
  // 图表口径按角色（v1.8.4 UI-04）：助教「我名下」，教务「全体学生」
  const chartScope = document.getElementById('chart-scope');
  if(chartScope) chartScope.textContent = role==='ta' ? '（我名下）' : '（全体学生）';
  // 导出文案按角色与模式区分（v1.8.4 UI-05）：助教「数据导出」（名下数据）；教务 API「业务数据导出」（不含附件与配置）
  const bct = document.getElementById('backup-card-title');
  const bch = document.getElementById('backup-hint');
  if(bct) bct.textContent = role==='ta' ? '数据导出' : (USE_API ? '业务数据导出' : '备份与恢复');
  if(bch) bch.textContent = role==='ta'
    ? '导出你名下学生的作业与未交数据（JSON 文件）。'
    : (USE_API
      ? '包含学生/作业/未交等核心业务数据，不等同整站恢复包（不含附件文件与系统配置）。'
      : '导入会替换当前全部数据（支持上千条记录），导入前会先让你确认。');
  if(role==='sales'){
    document.getElementById('stu-search').placeholder = '输入学生姓名或学校进行查询';
  } else {
    document.getElementById('stu-search').placeholder = '按学生姓名搜索，支持部分匹配，如：林';
  }
  stuQuery = ''; alumniQuery = ''; alumniSelectedId = null;
  todayExpandKey = null;
  todayCategoryChosen = false;
  refreshView();
  renderAll();
  switchTab(role==='sales' ? 'stats' : 'today');
  renderMotto();
}

/* ================= 顶部温暖短句（每 10 次页面刷新换一句，给员工一点情绪价值） ================= */
const MOTTO_LIST = [
  '慢慢来，一切都来得及。',
  '今天也辛苦了，记得照顾好自己。',
  '别急，事情总会一件一件做完的。',
  '你已经做得很好了。',
  '累了就歇一会儿，喝口热茶。',
  '不必事事完美，尽力就好。',
  '照顾好学生之前，先照顾好自己。',
  '日子缓缓，自有答案。',
  '每一步都算数，哪怕走得慢一点。',
  '窗外的天气不错，记得抬头看看。',
  '放轻松，你比自己想象的更可靠。',
  '忙里偷闲不是偷懒，是充电。',
  '今天解决不了的事，明天再看也许就有办法了。',
  '被学生需要，本身就是一件温暖的事。',
  '下班后的时间，也属于你自己。',
  '不慌不忙，把每一件小事做好。'
];
/* 计数存 localStorage：每次进入主界面 count+1，每满 10 次换下一句 */
function renderMotto(){
  const el = document.getElementById('motto');
  if(!el) return;
  let st = {count: 0};
  try{ st = JSON.parse(localStorage.getItem('wb_ha_v2_motto')) || st; }catch(e){}
  st.count = (st.count || 0) + 1;
  const idx = Math.floor((st.count - 1) / 10) % MOTTO_LIST.length;
  try{ localStorage.setItem('wb_ha_v2_motto', JSON.stringify(st)); }catch(e){}
  el.textContent = MOTTO_LIST[idx];
}
/* 登录界面角色选择：助教 / 教务（默认助教） */
let loginRole = 'ta';
document.querySelectorAll('#login-role-seg .role-opt').forEach(b=>b.addEventListener('click', ()=>{
  loginRole = b.dataset.role;
  document.querySelectorAll('#login-role-seg .role-opt').forEach(x=>x.classList.toggle('active', x===b));
}));
async function doLogin(u, p, role){
  u = u!==undefined ? u : document.getElementById('login-user').value.trim();
  p = p!==undefined ? p : document.getElementById('login-pass').value;
  role = role!==undefined ? role : loginRole;
  const err = document.getElementById('login-err');
  if(!u || !p){ err.textContent = '请输入账号和密码'; return; }
  const res = await Api.login(u, p, role);
  if(!res.ok){ err.textContent = res.msg; return; }
  currentUser = res.user;
  document.getElementById('login-pass').value = '';
  err.textContent = '';
  if(USE_API && currentUser.role !== 'sales'){
    const s = await HttpApi.getState();  // 登录成功拉取服务端数据填充 pool（销售无 state 权限，M5.4 走搜索接口）
    if(s.ok) applyApiState(s.state);
  }
  if(USE_API) await refreshUsersCache();
  if(USE_API) await refreshSubjectTree();  // 科目树缓存（录入/统计用）
  if(currentUser.mustChangePwd){ openPwdModal(true); return; }  // 首登/重置后强制改密
  enterApp();
}
/* 401 时强制回登录页（不走 logout 接口，避免递归） */
function forceLogout(){
  sessionStorage.removeItem(SS_SESSION);
  currentUser = null;
  document.getElementById('pwd-modal').classList.remove('show');
  showLogin();
}
function doLogout(){
  const r = Api.logout();
  if(r && typeof r.then === 'function') r.catch(()=>{});  // HttpApi 登出为异步，失败不阻塞本地退出
  currentUser = null;
  draftClearAll();  // 未保存草稿随会话清理（v1.8.0 BUG-01，防串号）
  subjTreeDraft = null;  // 科目管理草稿随会话清空（下次登录从当前树重新初始化）
  unbindReqCache = [];   // 解绑申请缓存随会话清空
  pushConfigCache = Object.assign({}, PUSH_CFG_DEFAULT);  // 推送开关缓存复位
  pushDeliveryReqSeq++;  // 登出后忽略未完成的投递查询响应，防止旧用户数据串入新会话
  pushDeliveryStatus = 'all'; pushDeliveryPage = 1; pushDeliveryPageSize = 20;
  pushDeliveryReturnContext = null;
  ['push-return-stats','push-return-alumni'].forEach(id=>{
    const btn = document.getElementById(id); if(btn) btn.style.display = 'none';
  });
  if(USE_API){  // API 模式登出清空服务端快照，避免下个登录用户看到残留数据
    pool = { students: [], records: [], missed: [], planRequests: [], auditLogs: [], alertActions: [] };
    refreshView();
  }
  document.getElementById('pwd-modal').classList.remove('show');
  document.getElementById('transfer-modal').classList.remove('show');
  showLogin();
}
document.getElementById('btn-login').addEventListener('click', ()=>doLogin());
document.getElementById('login-pass').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
/* 登录密码明文/密文切换（默认密文；图标与提示跟随状态） */
document.getElementById('login-pass-eye').addEventListener('click', ()=>{
  const inp = document.getElementById('login-pass');
  const eye = document.getElementById('login-pass-eye');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  eye.classList.toggle('on', show);
  eye.title = show ? '隐藏密码' : '显示密码';
});
document.getElementById('login-user').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
document.getElementById('btn-logout').addEventListener('click', doLogout);

/* ================= 修改密码（验旧密；mustChangePwd 时强制，不可取消） ================= */
let pwdForced = false;
function openPwdModal(forced){
  pwdForced = !!forced;
  document.getElementById('pwd-title').textContent = forced ? '首次登录请修改密码' : '修改密码';
  document.getElementById('pwd-desc').textContent = forced ? '为保障账号安全，请设置新密码后继续使用。' : '修改登录密码，下次登录生效。';
  document.getElementById('pwd-old').value = '';
  document.getElementById('pwd-new').value = '';
  document.getElementById('pwd-new2').value = '';
  document.getElementById('pwd-err').textContent = '';
  document.getElementById('pwd-cancel').style.display = forced ? 'none' : '';
  document.getElementById('pwd-modal').classList.add('show');
}
async function doChangePwd(oldP, newP, newP2){
  oldP = oldP!==undefined ? oldP : document.getElementById('pwd-old').value;
  newP = newP!==undefined ? newP : document.getElementById('pwd-new').value;
  newP2 = newP2!==undefined ? newP2 : document.getElementById('pwd-new2').value;
  const err = document.getElementById('pwd-err');
  if(newP !== newP2){ err.textContent = '两次输入的新密码不一致'; return; }
  const res = await Api.changePassword(oldP, newP);
  if(!res.ok){ err.textContent = res.msg; return; }
  if(currentUser) currentUser.mustChangePwd = false;  // 成功后本地同步，防同会话残留状态
  document.getElementById('pwd-modal').classList.remove('show');
  if(pwdForced){
    pwdForced = false;
    // 强制改密硬限制（v1.7.0）：改密前拉 state 会被后端 403——改密成功后补拉一次再进主界面
    if(USE_API && currentUser && currentUser.role !== 'sales'){
      const s = await HttpApi.getState();
      if(s.ok) applyApiState(s.state);
      await refreshUsersCache();
      await refreshSubjectTree();
    }
    enterApp();
  }
  else toast('密码已修改，下次登录请使用新密码。');
}
document.getElementById('btn-chpwd').addEventListener('click', ()=>openPwdModal(false));
document.getElementById('pwd-cancel').addEventListener('click', ()=>document.getElementById('pwd-modal').classList.remove('show'));
document.getElementById('pwd-ok').addEventListener('click', ()=>doChangePwd());

/* ================= 教务：账号管理 ================= */
function renderAccounts(){
  const el = document.getElementById('accounts-list');
  if(!el) return;
  const users = getUsersCache();
  // 按角色分组：教务管理员 → 助教 → 销售（组头带数量；行内容与操作按钮不变）
  const GROUPS = [ {role:'admin', label:'教务管理员'}, {role:'ta', label:'助教'}, {role:'sales', label:'销售'} ];
  const rowHtml = u=>{
    const stuCnt = pool.students.filter(s=>s.ownerId===u.id).length;  // 总数口径不变
    const archCnt = pool.students.filter(s=>s.ownerId===u.id && s.archived).length;
    const isSelf = currentUser && u.id===currentUser.id;
    return '<div class="acct-row">' +
      '<div class="grow"><b>' + esc(u.name) + '</b> ' +
      '<span class="tag ' + (u.role==='admin'?'amber':'mint') + '">' + (u.role==='admin'?'教务':(u.role==='sales'?'销售':'助教')) + '</span>' +
      (u.disabled ? ' <span class="tag red">已停用</span>' : '') +
      (u.mustChangePwd ? ' <span class="tag sample">待改密</span>' : '') +
      (isSelf ? ' <span class="tag sample">当前登录</span>' : '') +
      // 学生数口径（v1.7.1）：在服务数 + 有归档时补「含归档 M」
      '<div class="hint" style="margin-top:2px">账号 ' + esc(u.username) + ' · 学生 ' + stuCnt + ' 人' +
      (archCnt > 0 ? '（含归档 ' + archCnt + '）' : '') + ' · 创建于 ' + esc((u.createdAt||'-').slice(0,10)) + '</div>' +
      '</div>' +
      (u.role==='ta' || u.role==='sales'
        ? '<button class="btn ghost sm" onclick="resetUserPwd(\'' + esc(jsStr(u.id)) + '\')">重置密码</button>' +
          '<button class="btn ' + (u.disabled?'mint':'danger') + ' sm" onclick="toggleUser(\'' + esc(jsStr(u.id)) + '\')">' + (u.disabled?'启用':'停用') + '</button>' +
          // 删除入口（v1.8.1 NEW-01）：仅已停用账号；红字 ghost 与「启用」mint 实色明确区分，防误点
          (u.disabled ? '<button class="btn ghost sm" style="color:var(--red)" onclick="deleteUserAccount(\'' + esc(jsStr(u.id)) + '\')" title="永久删除该账号（用户名不可再注册，业务数据保留）">删除</button>' : '')
        : '') +
      '</div>';
  };
  let html = '';
  GROUPS.forEach(g=>{
    const us = users.filter(u=>u.role===g.role);
    if(!us.length) return;
    html += '<div class="ta-group-head">' + g.label + '<span class="cnt">' + us.length + ' 个账号</span></div>' +
      us.map(rowHtml).join('');
  });
  el.innerHTML = html || '<p class="hint">暂无账号</p>';
}
/* 教务「计划修改审批」区块：待审批列表（已处理记录并入「已处理事项」统一回溯区） */
function renderPlanRequests(){
  const zone = document.getElementById('planreq-zone');
  const cb = document.getElementById('planreq-badge-card');
  if(!isAdminView()){
    zone.style.display = cb.style.display = 'none';
    return;
  }
  const pendEl = document.getElementById('planreq-pending');
  const reqs = Array.isArray(pool.planRequests) ? pool.planRequests : null;
  const pending = reqs ? reqs.filter(r=>r.status==='pending') : null;
  zone.style.display = pending && !pending.length ? 'none' : '';
  cb.style.display = pending ? '' : 'none';
  cb.textContent = pending ? '计划审批 ' + pending.length : '';
  cb.classList.toggle('has-pending', !!pending?.length);
  const users = getUsersCache();
  const stuNameOf = sid => { const s = pool.students.find(x=>x.id===sid); return s ? s.name : '（已删除学生）'; };
  const reqUserOf = uid2 => { const u = users.find(x=>x.id===uid2); return u ? u.name : (getDeletedUsersCache().some(x=>x.id===uid2) ? '已删除账号' : '未知'); };
  pendEl.innerHTML = !reqs ? '<p class="hint">审批数据尚未加载，请稍后重试。</p>' : pending.length ? pending.map(r=>
    '<div class="acct-row">' +
    '<div class="grow"><b>' + esc(stuNameOf(r.studentId)) + '</b> <span class="tag mint">' + esc(shortSubject(r.subject)) + '</span>' +
    ' <b>' + r.oldPlan + ' → ' + r.newPlan + '</b> 次' +
    '<div class="hint" style="margin-top:2px">申请助教：' + esc(reqUserOf(r.requestedBy)) + ' · ' + esc(r.requestedAt) + ' · 理由：' + (r.reason ? esc(r.reason) : '—') + '</div></div>' +
    '<button class="btn mint sm" onclick="reviewPlanRequest(\'' + esc(jsStr(r.id)) + '\',true)">通过</button>' +
    '<button class="btn danger sm" onclick="reviewPlanRequest(\'' + esc(jsStr(r.id)) + '\',false)">驳回</button>' +
    '</div>').join('') : '';
}
/* ================= 解绑审批（仅教务；助教解绑家长需教务审批） =================
   数据在服务端（mock 不支持绑定，恒为空）；refreshUnbindRequests 异步自取数自渲染 */
let unbindReqCache = [];
async function refreshUnbindRequests(){
  if(!USE_API || !isAdminView()){ unbindReqCache = []; renderUnbindRequests(); renderPendingBadges(); return; }
  const r = await HttpApi._req('GET', '/api/unbind-requests?status=pending');
  unbindReqCache = (r && r.ok && Array.isArray(r.requests)) ? r.requests : [];
  renderUnbindRequests();
  renderPendingBadges();
}
function renderUnbindRequests(){
  const zone = document.getElementById('unbindreq-zone');
  if(!zone) return;
  const pend = isAdminView() ? unbindReqCache.filter(r=>r.status==='pending') : [];
  zone.style.display = pend.length ? '' : 'none';
  // 每条：解绑学生 + 归属助教 + 家长 openid 脱敏 + 申请时间 + 通过/驳回
  document.getElementById('unbindreq-pending').innerHTML = pend.map(r=>
    '<div class="acct-row">' +
    '<div class="grow"><b>' + esc(r.studentName || '（已删除学生）') + '</b> <span class="tag amber">解绑申请</span>' +
    '<div class="hint" style="margin-top:2px">归属助教：' + esc(r.ownerName || '未知') + ' · 家长 ' + esc(maskOpenid(r.openid || '')) + ' · ' + esc(String(r.requestedAt || '').slice(0, 10)) + '</div></div>' +
    '<button class="btn mint sm" onclick="reviewUnbindReq(\'' + esc(jsStr(r.id)) + '\',true)">通过</button>' +
    '<button class="btn danger sm" onclick="reviewUnbindReq(\'' + esc(jsStr(r.id)) + '\',false)">驳回</button>' +
    '</div>').join('');
  const cb = document.getElementById('unbindreq-badge-card');
  cb.style.display = pend.length ? '' : 'none';
  cb.textContent = pend.length + ' 条待审批';
}
/* 教务审批解绑：通过直接生效（绑定标失效 + bindCnt 同步）；驳回需确认 */
function reviewUnbindReq(id, approve){
  if(approve){
    (async ()=>{
      const res = await HttpApi._req('POST', '/api/unbind-requests/' + id + '/review', { approve: true });
      if(!res.ok){ toast(res.msg); return; }
      toast('已通过，该家长已解绑');
      await refreshUnbindRequests();
      resyncState();  // 学生卡 bindCnt 同步
    })();
  } else {
    askConfirm('驳回解绑申请', '确定驳回这条解绑申请吗？该家长的绑定保持不变。', async ()=>{
      const res = await HttpApi._req('POST', '/api/unbind-requests/' + id + '/review', { approve: false });
      if(!res.ok){ toast(res.msg); return; }
      toast('已驳回，绑定保持不变');
      await refreshUnbindRequests();
    });
  }
}
/* ================= 已处理事项统一回溯区（今天要处理卡片底部，近 30 天） =================
   助教：自己名下的已处理未交 + 自己提交的申请结果；教务：全部（未交条目附归属助教名）。
   30 天窗口按 resolvedAt / reviewedAt 过滤；无数据时不渲染。 */
let doneType = 'all', doneQuery = '', donePage = 1, donePageSize = 20;
function doneTypeSet(value){ doneType = value; donePage = 1; renderDoneZone(); }
function doneSearchSet(value){ doneQuery = value; donePage = 1; renderDoneZone(); restoreInputFocus('done-search'); }
function donePageGo(delta){ donePage += delta; renderDoneZone(); }
function donePageSizeSet(value){ donePageSize = parseInt(value,10)===50 ? 50 : 20; donePage = 1; renderDoneZone(); }
function doneClearFilters(){ doneType = 'all'; doneQuery = ''; donePage = 1; renderDoneZone(); }
function renderDoneZone(){
  const zone = document.getElementById('done-zone');
  if(!zone) return;
  if(!currentUser || isSalesView()){ zone.style.display = 'none'; return; }
  const winStart = offsetDay(-29);
  const items = [];
  state.missed.filter(m=>m.resolved && m.resolvedAt && m.resolvedAt >= winStart).forEach(m=>{
    const st = pool.students.find(x=>x.id===m.studentId);
    items.push({ kind:'miss', at:m.resolvedAt, resolution:m.resolution || 'made-up',
      name: st ? st.name : '（已删除学生）', subject: m.subject || '', date: m.date, ownerId: m.ownerId });
  });
  (pool.planRequests || []).filter(r=>(r.status==='approved' || r.status==='rejected' || r.status==='cancelled') && r.reviewedAt && r.reviewedAt >= winStart)
    .forEach(r=>{
      if(!isAdminView() && r.requestedBy !== currentUser.id) return;
      const st = pool.students.find(x=>x.id===r.studentId);
      const reqUser = getUsersCache().find(u=>u.id===r.requestedBy);
      items.push({ kind:'req', at:r.reviewedAt, status:r.status,
        name: st ? st.name : '（已删除学生）', subject: r.subject, oldPlan: r.oldPlan, newPlan: r.newPlan,
        reqBy: reqUser ? reqUser.name : '未知' });
    });
  (state.alertActions || []).filter(a=>a.createdAt && a.createdAt.slice(0,10) >= winStart).forEach(a=>{
    if(!isAdminView() && a.actorId !== currentUser.id) return;
    let name = '', subject = '', reason = '';
    if(a.kind==='miss'){
      const m = pool.missed.find(x=>x.id===a.refKey);
      const st = m ? pool.students.find(x=>x.id===m.studentId) : null;
      name = st ? st.name : '（已删除学生）'; subject = m ? (m.subject || '') : '';
      reason = '未交日期 ' + (m ? m.date : a.refKey);
    } else {
      const parts = String(a.refKey).split('|');
      const st = pool.students.find(x=>x.id===parts[0]);
      name = st ? st.name : '（已删除学生）'; subject = parts.slice(1).join('|');
      reason = a.kind==='lowAcc' ? '正确率偏低预警' : '逾期预警';
    }
    items.push({ kind:'alert', at:a.createdAt.slice(0,10), action:a.action,
      name:name, subject:subject, reason:reason, actor:a.actorName || '未知', note: a.note || '' });
  });
  items.forEach((it,i)=>{ it.seq = i; });
  items.sort((a,b)=>a.at===b.at ? a.seq-b.seq : (a.at<b.at?1:-1));
  if(!items.length){ zone.style.display = 'none'; return; }
  zone.style.display = '';
  document.getElementById('done-zone-title').textContent = '已处理事项（近 30 天）· ' + items.length + ' 条';

  const query = doneQuery.trim().toLowerCase();
  let filteredItems = items.filter(it=>doneType==='all' || it.kind===doneType);
  if(query) filteredItems = filteredItems.filter(it=>Object.values(it).join(' ').toLowerCase().indexOf(query)!==-1);
  const filtered = pagedRows(filteredItems,donePage,donePageSize);
  donePage = filtered.page; donePageSize = filtered.pageSize;
  const filterHtml = '<div class="today-filter done-filter"><select id="done-type" aria-label="已处理类型" onchange="doneTypeSet(this.value)">' +
    '<option value="all"' + (doneType==='all'?' selected':'') + '>全部类型</option>' +
    '<option value="miss"' + (doneType==='miss'?' selected':'') + '>补交/删除未交</option>' +
    '<option value="req"' + (doneType==='req'?' selected':'') + '>计划审批</option>' +
    '<option value="alert"' + (doneType==='alert'?' selected':'') + '>预警处理</option></select>' +
    '<input id="done-search" class="today-search" value="' + esc(doneQuery) + '" placeholder="搜索学生、科目或处理内容" aria-label="搜索已处理事项" oninput="doneSearchSet(this.value)">' +
    ((doneType!=='all' || query) ? '<button type="button" class="btn ghost sm" onclick="doneClearFilters()">清除条件</button>' : '') + '</div>';
  const rowsHtml = filtered.rows.map(it=>{
    if(it.kind==='alert'){
      const tagCls = it.action==='done' ? 'mint' : (it.action==='shelve' ? '' : 'amber');
      const tagTxt = it.action==='done' ? '预警完成' : (it.action==='shelve' ? '已搁置' : '稍后处理');
      const tagStyle = it.action==='shelve' ? ' style="background:#EFE7D2;color:#8A7B52"' : '';
      return '<div class="todo-item">' +
        '<div class="grow"><span class="tag ' + tagCls + '"' + tagStyle + '>' + tagTxt + '</span>' +
        '<span class="who">' + esc(it.name) + '</span>' +
        (it.subject ? '<span class="tag mint">' + esc(shortSubject(it.subject)) + '</span>' : '') +
        '<div style="font-size:13px;color:var(--ink2)">' + esc(it.reason) +
        (it.note ? ' · 原因：' + esc(it.note) : '') +
        ' · 操作人 ' + esc(it.actor) + ' · 处理于 ' + it.at + '</div></div></div>';
    }
    if(it.kind==='miss'){
      const del = it.resolution==='deleted';
      return '<div class="todo-item">' +
        '<div class="grow"><span class="tag ' + (del ? '' : 'mint') + '"' + (del ? ' style="background:#EFE7D2;color:#8A7B52"' : '') + '>' + (del ? '已删除' : '已补交') + '</span>' +
        '<span class="who">' + esc(it.name) + '</span>' +
        (it.subject ? '<span class="tag mint">' + esc(shortSubject(it.subject)) + '</span>' : '') +
        (isAdminView() ? '<span class="tag sample">归属 ' + esc(ownerName(it.ownerId)) + '</span>' : '') +
        '<div style="font-size:13px;color:var(--ink2)">未交日期 ' + it.date + ' · 处理于 ' + it.at + '</div></div></div>';
    }
    const ap = it.status==='approved';
    const cancelled = it.status==='cancelled';
    return '<div class="todo-item">' +
      '<div class="grow"><span class="tag ' + (ap ? 'mint' : (cancelled ? 'amber' : 'red')) + '">' + (ap ? '已通过' : (cancelled ? '已失效' : '已驳回')) + '</span>' +
      '<span class="who">' + esc(it.name) + '</span>' +
      '<span class="tag mint">' + esc(shortSubject(it.subject)) + '</span>' +
      '<span style="font-size:13px"> ' + it.oldPlan + ' → ' + it.newPlan + ' 次</span>' +
      '<div style="font-size:13px;color:var(--ink2)">申请助教 ' + esc(it.reqBy) + ' · 处理于 ' + it.at + '</div></div></div>';
  }).join('');
  const pagerHtml = '<div class="today-pager done-pager"><span class="pager-meta" id="done-page-meta">第 ' + filtered.start + '–' + filtered.end + ' 条 / 共 ' + filtered.total + ' 条</span>' +
    '<label>每页 <select id="done-size" onchange="donePageSizeSet(this.value)"><option value="20"' + (filtered.pageSize===20?' selected':'') + '>20</option>' +
    '<option value="50"' + (filtered.pageSize===50?' selected':'') + '>50</option></select> 条</label>' +
    '<button type="button" class="btn ghost sm" id="done-prev" onclick="donePageGo(-1)"' + (filtered.page<=1?' disabled':'') + '>上一页</button>' +
    '<span class="pager-page">第 ' + filtered.page + ' / ' + filtered.pages + ' 页</span>' +
    '<button type="button" class="btn ghost sm" id="done-next" onclick="donePageGo(1)"' + (filtered.page>=filtered.pages?' disabled':'') + '>下一页</button></div>';
  document.getElementById('done-list').innerHTML = filterHtml +
    (filtered.rows.length ? rowsHtml : '<div class="today-empty">没有符合当前筛选条件的已处理事项。</div>') + pagerHtml;
}
function doneZoneToggle(){
  const zone = document.getElementById('done-zone');
  const details = zone && zone.querySelector ? zone.querySelector('details') : null;
  if(details) details.open = !details.open;
}

/* ================= 操作记录（审计回溯页签，助教/教务可见） =================
   角色口径（前端过滤，后端阶段服务端强制）：助教 = 自己的操作 + 涉及自己名下学生的日志；教务 = 全部；销售 = 无入口 */
let auditQuery = '', auditType = '', auditRange = 30, auditShown = 50;
document.getElementById('audit-search').addEventListener('input', function(){ auditQuery = this.value.trim(); auditShown = 50; renderAudit(); });
document.getElementById('audit-type').addEventListener('change', function(){ auditType = this.value; auditShown = 50; renderAudit(); });
document.getElementById('audit-range').addEventListener('change', function(){ auditRange = parseInt(this.value,10); auditShown = 50; renderAudit(); });
function visibleAuditLogs(){
  const logs = pool.auditLogs || [];
  if(!currentUser || currentUser.role==='sales') return [];
  if(currentUser.role==='admin') return logs;
  return logs.filter(l=>l.userId===currentUser.id || (l.ownerId && l.ownerId===currentUser.id));  // 助教
}
const AUDIT_TYPE_BADGE = {record:'mint', missed:'red', plan:'amber', student:'sample', account:'sample', auth:'sample', data:'sample'};
function auditRowHtml(l){
  // userName/role 为 null 的多为系统动作（微信回调等，如「家长绑定被拒」），显示系统徽章，不再出现 null
  const whoHtml = l.userName
    ? esc(l.userName) + '<span class="role-badge' + (l.role==='admin'?' admin':'') + '">' +
      ({admin:'教务', ta:'助教', sales:'销售'}[l.role] || l.role) + '</span>'
    : '<span class="role-badge admin">系统 · 微信回调</span>';
  return '<div class="audit-row">' +
    '<span class="audit-ts">' + esc(l.ts.slice(5,16)) + '</span>' +
    '<span class="audit-user">' + whoHtml + '</span>' +
    '<span class="tag ' + (AUDIT_TYPE_BADGE[l.targetType] || 'sample') + '">' + esc(l.action) + '</span>' +
    '<span class="audit-target">' + esc(l.targetDesc) + '</span>' +
    (l.detail ? '<div class="audit-detail">' + esc(l.detail) + '</div>' : '') +
    '</div>';
}
function renderAudit(){
  const list = document.getElementById('audit-list');
  if(!list) return;
  if(USE_API){ renderAuditApi(false); return; }  // API 模式：搜索/筛选/分页全部由服务端完成
  const cntEl = document.getElementById('audit-count');
  const moreEl = document.getElementById('audit-more');
  if(!currentUser || currentUser.role==='sales'){ list.innerHTML = ''; cntEl.textContent = ''; moreEl.innerHTML = ''; return; }
  const start = auditRange ? offsetDay(-(auditRange-1)) : null;  // 1=今天
  let logs = visibleAuditLogs().slice().reverse();  // 时间倒序
  if(start) logs = logs.filter(l=>l.ts.slice(0,10) >= start);
  if(auditType) logs = logs.filter(l=>l.targetType===auditType);
  if(auditQuery){
    const q = auditQuery;
    logs = logs.filter(l=>(l.targetDesc + ' ' + l.detail + ' ' + l.userName + ' ' + l.action).indexOf(q) !== -1);
  }
  cntEl.textContent = '共 ' + logs.length + ' 条匹配';
  const shown = logs.slice(0, auditShown);
  list.innerHTML = shown.length ? shown.map(auditRowHtml).join('') : '<p class="hint">暂无匹配的操作记录。</p>';
  moreEl.innerHTML = logs.length > auditShown
    ? '<button class="btn ghost sm" style="width:100%" onclick="auditLoadMore()">加载更多（已显示 ' + shown.length + '/' + logs.length + ' 条）</button>'
    : '';
}
/* API 模式：审计查询走服务端（GET /api/audit-logs），搜索/筛选/分页服务端完成；「加载更多」按页累加 */
let auditApiPage = 1, auditApiReqSeq = 0, auditApiLoading = false;
const auditApiItems = [];
function auditRoleKey(){ return currentUser ? currentUser.id + ':' + currentUser.role : 'anonymous'; }
function auditQueryContext(){ return { q:auditQuery, type:auditType, range:auditRange, roleKey:auditRoleKey() }; }
function sameAuditQueryContext(a, b){ return a.q===b.q && a.type===b.type && a.range===b.range && a.roleKey===b.roleKey; }
function invalidateAuditRequests(){
  auditApiReqSeq++; auditApiLoading = false; auditApiPage = 1; auditApiItems.length = 0;
}
async function renderAuditApi(append){
  const list = document.getElementById('audit-list');
  const cntEl = document.getElementById('audit-count');
  const moreEl = document.getElementById('audit-more');
  if(!currentUser || currentUser.role==='sales'){ list.innerHTML = ''; cntEl.textContent = ''; moreEl.innerHTML = ''; return; }
  if(append && auditApiLoading) return;  // 连续点击只允许一个下一页请求
  const seq = append ? auditApiReqSeq : ++auditApiReqSeq;
  const ctx = auditQueryContext();
  if(!append){ auditApiPage = 1; auditApiItems.length = 0; }
  const page = append ? auditApiPage + 1 : 1;
  auditApiLoading = true;
  try{
    const r = await HttpApi._req('GET', '/api/audit-logs?q=' + encodeURIComponent(ctx.q) +
      '&type=' + encodeURIComponent(ctx.type) + '&range=' + ctx.range + '&page=' + page + '&pageSize=50');
    if(seq !== auditApiReqSeq || !sameAuditQueryContext(ctx, auditQueryContext())) return;
    if(!r.ok){ cntEl.textContent = r.msg || '加载失败'; return; }
    if(append){
      const seen = new Set(auditApiItems.map(x=>x.id));
      auditApiItems.push.apply(auditApiItems, r.items.filter(x=>!seen.has(x.id)));
    }else auditApiItems.push.apply(auditApiItems, r.items);
    auditApiPage = page;  // 仅当前请求成功后推进页码
    cntEl.textContent = '共 ' + r.total + ' 条匹配';
    list.innerHTML = auditApiItems.length ? auditApiItems.map(auditRowHtml).join('') : '<p class="hint">暂无匹配的操作记录。</p>';
    moreEl.innerHTML = auditApiItems.length < r.total
      ? '<button class="btn ghost sm" style="width:100%" onclick="auditLoadMore()">加载更多（已显示 ' + auditApiItems.length + '/' + r.total + ' 条）</button>'
      : '';
  }finally{
    if(seq === auditApiReqSeq) auditApiLoading = false;  // 旧请求不得结束新请求的 loading
  }
}
function auditLoadMore(){
  if(USE_API){ renderAuditApi(true); return; }
  auditShown += 50; renderAudit();
}
/* 教务审批：通过直接生效；驳回需确认 */
function reviewPlanRequest(id, approve){
  if(approve){
    (async ()=>{
      const res = await Api.reviewPlanRequest(id, true);  // mock 同步、API 异步，await 兼容
      if(!res.ok){ toast(res.msg); return; }
      renderAll();
    })();
  } else {
    askConfirm('驳回申请', '确定驳回这条计划修改申请吗？学生的应完成次数将保持不变。', async ()=>{
      const res = await Api.reviewPlanRequest(id, false);
      if(!res.ok){ toast(res.msg); return; }
      renderAll();
    });
  }
}
/* 侧栏/底部 Tab「今日概览」待审批红点徽章（仅教务可见，0 不显示；计划申请 + 解绑申请合计） */
function renderPendingBadges(){
  const planN = (isAdminView() && pool.planRequests) ? pool.planRequests.filter(r=>r.status==='pending').length : 0;
  const unbindN = isAdminView() ? unbindReqCache.filter(r=>r.status==='pending').length : 0;
  const n = planN + unbindN;
  ['badge-today','badge-today-tab'].forEach(id=>{
    const el = document.getElementById(id);
    el.style.display = n > 0 ? '' : 'none';
    el.textContent = String(n);
  });
}
function resetUserPwd(id){
  const u = getUsersCache().find(x=>x.id===id);
  if(!u) return;
  askConfirm('重置密码', '将重置「' + u.name + '」的登录密码，其下次登录需使用新密码并被要求修改。确定吗？', async ()=>{
    const np = 'ta' + Math.random().toString(36).slice(2,8);
    const res = await Api.resetPassword(id, np);
    if(res.ok) toast('密码已重置为：' + np + '\n初始密码只显示这一次，请立即转告；其首次登录需修改密码。');
    else toast(res.msg || '重置失败');
    await refreshUsersCache();
    renderAll();
  });
}
/* ---- 删除账号（v1.8.1 NEW-01）：仅已停用助教/销售；预览 → 有阻断给「去交接」/ 无阻断输完整账号确认 ---- */
let userDelSubmitting = false;  // 防重复提交
function deleteImpactText(u, im){
  return '姓名：' + u.name + '\n账号：' + u.username + '\n角色：' + (u.role==='sales' ? '销售' : '助教') +
    '\n\n业务关联检查：' +
    '\n· 在服务学生 ' + im.activeStu + ' 人' +
    '\n· 已归档学生 ' + im.archivedStu + ' 人' +
    '\n· 作业记录 ' + im.recCnt + ' 条' +
    '\n· 未交记录 ' + im.missCnt + ' 条' +
    (im.fileCnt ? '\n· 附件 ' + im.fileCnt + ' 个' : '') +
    '\n· 待审批计划申请 ' + im.pendingPlanReq + ' 条' +
    (im.pendingUnbindReq ? '\n· 待审批解绑申请 ' + im.pendingUnbindReq + ' 条' : '');
}
async function deleteUserAccount(id){
  const u = getUsersCache().find(x=>x.id===id);
  if(!u) return;
  const r = await Api.getUserDeleteImpact(id);
  if(!r.ok){ toast(r.msg || '查询删除影响失败'); return; }
  if(!r.canDelete){
    // 有阻断（或硬规则不满足）：不可提交；提供「去交接」（跳学生页按该助教筛选）
    askConfirm('暂不能删除账号', deleteImpactText(r.target, r.impact) +
      '\n\n' + (r.reason || '存在业务关联') + '。删除为阻断式：需先将其名下学生与待审批事项交接清零；业务数据和历史操作记录始终保留。',
      ()=>{ setStuTaFilter(id); switchTab('stats'); });
    return;
  }
  askConfirm('删除账号', deleteImpactText(r.target, r.impact) +
    '\n\n将永久删除该账号：删除后无法再登录，用户名「' + r.target.username + '」永久不可再注册；业务数据和历史操作记录保留。' +
    '\n请输入完整登录账号「' + r.target.username + '」确认：',
    async (v)=>{
      if(userDelSubmitting) return;
      userDelSubmitting = true;
      try{
        const res = await Api.deleteUser(id, v);
        if(!res.ok){
          toast(res.msg || '删除失败');
          deleteUserAccount(id);  // 失败保留弹窗：重取影响并重新展示原因
          return;
        }
        toast('已删除账号「' + r.target.name + '（' + r.target.username + '）」，用户名永久锁定');
        await refreshUsersCache();
        renderAll();
      }finally{ userDelSubmitting = false; }
    }, {input: '输入完整登录账号确认', expectedInput: r.target.username});
}
function toggleUser(id){
  const u = getUsersCache().find(x=>x.id===id);
  if(!u) return;
  askConfirm(u.disabled ? '启用账号' : '停用账号',
    u.disabled ? '确定重新启用「' + u.name + '」吗？' : '停用后「' + u.name + '」将无法登录，其名下学生与作业数据完整保留。确定吗？',
    async ()=>{
      const res = await Api.toggleUser(id);  // mock 同步返回、API 异步返回，await 兼容两者
      if(!res.ok){ toast(res.msg); return; }
      // 操作反馈闭环：明确告知停用/启用结果（停用数据完整保留）
      const nowDisabled = res.user ? res.user.disabled : !u.disabled;
      toast(nowDisabled ? '已停用「' + u.name + '」，其名下数据完整保留' : '已启用「' + u.name + '」');
      await refreshUsersCache();
      renderAll();
    });
}
document.getElementById('btn-create-ta').addEventListener('click', async ()=>{
  const name = document.getElementById('ac-name').value.trim();
  const username = document.getElementById('ac-username').value.trim();
  const pwd = document.getElementById('ac-password').value;
  const role = document.getElementById('ac-role').value;
  const res = await Api.createUser(name, username, pwd, role);
  if(!res.ok){ toast(res.msg); return; }
  document.getElementById('ac-name').value = '';
  document.getElementById('ac-username').value = '';
  document.getElementById('ac-password').value = '';
  await refreshUsersCache();
  renderAll();
  toast('已创建' + (role==='sales' ? '销售' : '助教') + '账号「' + name + '」，初始密码：' + pwd + '。\n初始密码只显示这一次，请立即转告；首次登录需修改。');
});

/* ================= 教务：转移学生归属 ================= */
let transferIds = null, transferReturnFocus = null;
function closeTransfer(){
  document.getElementById('transfer-modal').classList.remove('show');
  if(transferReturnFocus && transferReturnFocus.focus) transferReturnFocus.focus();
  transferReturnFocus = null;
}
function openTransfer(ids){
  if(!isAdminView()) return;
  transferIds = ids;
  transferReturnFocus = document.activeElement || null;
  const sel = document.getElementById('tf-target');
  const cur = stuOwnerId(ids[0]);
  const opts = getUsersCache().filter(u=>u.role==='ta' && !u.disabled && u.id!==cur);
  if(!opts.length){ toast('暂无可转移的目标助教'); return; }
  sel.innerHTML = opts.map(u=>'<option value="' + esc(u.id) + '">' + esc(u.name) + '（' + esc(u.username) + '）</option>').join('');
  document.getElementById('transfer-modal').classList.add('show');
  const tfSel = document.getElementById('tf-target');  // 初始焦点落下拉框（v1.8.4 UI-06）
  if(tfSel && tfSel.focus) tfSel.focus();
}
document.getElementById('tf-cancel').addEventListener('click', closeTransfer);
document.getElementById('tf-ok').addEventListener('click', ()=>{
  const target = document.getElementById('tf-target').value;
  closeTransfer();
  askConfirm('确认转移归属', '该学生的全部作业记录、未交记录将一并转移给「' + ownerName(target) + '」，确定吗？', async ()=>{
    const res = await Api.transferStudent(transferIds, target);  // mock 同步、API 异步（本地乐观+逐个调用后端），await 兼容
    if(!res.ok){ toast(res.msg); return; }
    renderAll();
  });
});

