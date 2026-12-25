// 统一状态与业务层：云端数据 + 微信登录 + 未登录演示态
// 已登录：所有用户数据读写云端（RLS 按 owner_id 隔离）；公开表（anchors/cards 等）所有人可读。
// 未登录：本地演示态，可完整体验抽卡/浏览；登录/留言/点赞/上榜等涉及云端写入时引导登录。
const { cloud } = require('./cloud');
const D = require('./data');

const S = {
  ready: false,
  session: null,          // 云端会话
  user: null,             // session.user
  mode: 'guest',          // 'cloud' | 'guest'
  anchors: [],            // 主播池（云端或种子）
  cards: {},              // card_id -> card
  badgeGrowth: {},        // card_id -> { peak_commenters, grade }
  owned: new Set(),       // 已收录 card_id 集合
  coins: D.INIT_COINS,
  fragments: 24,
  totalDraws: 0,          // 累计抽卡次数（宝箱里程碑）
  chestsClaimed: {},      // {small:0,mid:0,big:0} 已领取次数
  checkinDays: [],        // 已签到日期
  tasks: {},              // day -> { share, fanbadge, level }
  comments: {},           // card_id -> 评论数组（含云端与本地）
  likes: new Set(),       // 已点赞 comment_id
  profile: null,          // profiles 行
  userMap: {},            // owner_id -> { nickname, avatar_url }（评论/排行榜展示真实资料）
  nickMap: {},            // owner_id -> nickname（兼容）
  admins: [],             // 管理端用户列表（云端 profiles）
  listeners: []
};

function emit() { S.listeners.forEach(fn => { try { fn(); } catch (e) {} }); }
function subscribe(fn) { S.listeners.push(fn); return () => { S.listeners = S.listeners.filter(x => x !== fn); }; }
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

// ---------- 卡面派生 ----------
function anchorById(id) { return S.anchors.find(a => a.id === id); }
function badgeGrade(n) { let g = 'N'; for (const t of D.BADGE_TIERS) if (n >= t.min) g = t.grade; return g; }
function badgeTier(n) { for (const t of D.BADGE_TIERS) if (n >= t.min && n < t.max) return t; return D.BADGE_TIERS[D.BADGE_TIERS.length - 1]; }
function badgeNext(n) { for (const t of D.BADGE_TIERS) if (t.min > n) return t; return null; }
function badgeCommenterCount(aid) {
  const g = S.badgeGrowth[aid + '_' + D.BADGE_KEY];
  return g ? g.peak_commenters : 0;
}
function badgeCardOf(a) {
  if (!a || !a.badge) return null;
  const n = badgeCommenterCount(a.id), g = badgeGrade(n), t = badgeTier(n), nx = badgeNext(n);
  return {
    card_id: a.id + '_' + D.BADGE_KEY, anchor_id: a.id, year: D.BADGE_KEY, grade: g, is_badge: true,
    title: a.badge + ' · 粉丝徽章卡', keywords: ['粉丝徽章', a.badge, '共创成长', '动态评级'],
    image: 'assets/icons/badgecard.png', bgm: 'none',
    descr: '「' + a.badge + '」是 ' + a.real_id + ' 的主播粉丝徽章。该卡由主播池「主播徽章」字段自动派生，初始 N；随不重复评论人数成长依次进阶 N→R→SR→SSR→UR，并实时进入对应等级的抽卡池。当前生效共创人数 ' + n + ' 人。',
    reason: '粉丝共创成长卡：按去重评论人数 ' + n + ' 人落入 ' + t.label + ' 区间 → 评级 ' + g + '。人数按用户去重（重复评论只计一次），取历史峰值不降；' + (nx ? ('再 ' + (nx.min - n) + ' 人升级为 ' + nx.grade) : '已达最高等级 UR') + '。'
  };
}
function cardOf(a, y) {
  const key = a.id + '_' + y;
  if (y === D.BADGE_KEY) { const b = badgeCardOf(a); if (b) return b; }
  if (S.cards[key]) {
    const c = Object.assign({ card_id: key, anchor_id: a.id, year: String(y) }, S.cards[key]);
    c.keywords = Array.isArray(c.keywords) ? c.keywords : (typeof c.keywords === 'string' ? c.keywords.split(/[,，]/).map(s => s.trim()).filter(Boolean) : []);
    return c;
  }
  // 默认确定性卡
  const pool = ['SSR', 'SR', 'R', 'N'];
  const g = pool[(a.id.length * 7 + Number(y || 0) * 13 + key.length * 3) % pool.length];
  const imgs = ['assets/cards/tyloo_team.jpg', 'assets/cards/champion_confetti.jpg', 'assets/cards/apex_allstar.jpg', 'assets/cards/champion_2020.jpg'];
  return {
    card_id: key, anchor_id: a.id, year: String(y), grade: g, is_badge: false,
    title: a.real_id + ' · ' + y + ' 年', keywords: [a.real_id, String(y), '待补充事件'],
    image: imgs[(a.id.length + Number(y || 0)) % imgs.length], bgm: 'none',
    descr: y + ' 年，' + a.real_id + (a.alias ? '（' + a.alias + '）' : '') + '活跃于' + (a.platform || '直播平台') + '的直播与联动内容。' + (a.story ? a.story + '。' : '') + '该年份卡牌收录于主播年份卡池，用于集齐全部年份解锁专属徽章。',
    reason: '依据该年份的赛事参与、联动频次与社区话题度综合评定为 ' + g + '，可由管理员在「数据维护 → 卡牌数据」中校准。'
  };
}
function allCards() {
  const r = [];
  S.anchors.filter(a => a.status === 1).forEach(a => {
    (a.years || []).forEach(y => r.push({ a, y, card: cardOf(a, y) }));
    if (a.badge) { const c = cardOf(a, D.BADGE_KEY); if (c) r.push({ a, y: D.BADGE_KEY, card: c }); }
  });
  return r;
}
function totalCards() { return allCards().length; }
function ownCount() { return S.owned.size; }
function cardById(id) { const x = allCards().find(c => c.card.card_id === id); return x ? x.card : null; }

// ---------- 初始化：公开表 + 会话 ----------
async function init() {
  try {
    const { data: session } = await cloud.auth.getSession();
    S.session = session || null;
    S.user = session ? session.user : null;
    S.mode = session ? 'cloud' : 'guest';
  } catch (e) { S.mode = 'guest'; }
  await loadPublic();
  if (S.mode === 'cloud') { await loadPrivate(); }
  else { seedLocal(); }
  S.ready = true;
  emit();
  return S.mode;
}

async function loadPublic() {
  try {
    const [an, ca, bg, cm, lk, uc, pf] = await Promise.all([
      cloud.database.from('anchors').select('*').eq('status', 1),
      cloud.database.from('cards').select('*'),
      cloud.database.from('badge_growth').select('*'),
      cloud.database.from('card_comments').select('*').eq('status', 1).order('created_at', { ascending: true }),
      cloud.database.from('comment_likes').select('*'),
      cloud.database.from('user_cards').select('*'),
      S.mode === 'cloud' ? cloud.database.from('profiles').select('owner_id,nickname,avatar_url') : Promise.resolve({ data: [] })
    ]);
    if (an && an.data && an.data.length) {
      S.anchors = an.data.map(a => Object.assign({}, a, {
        years: typeof a.years === 'string' ? JSON.parse(a.years) : (a.years || [])
      }));
    }
    if (ca && ca.data) { S.cards = {}; ca.data.forEach(c => { S.cards[c.card_id] = c; }); }
    if (bg && bg.data) { S.badgeGrowth = {}; bg.data.forEach(g => { S.badgeGrowth[g.card_id] = g; }); }
    if (cm && cm.data) { S.comments = {}; cm.data.forEach(c => { (S.comments[c.card_id] = S.comments[c.card_id] || []).push(c); }); }
    if (lk && lk.data) { S.likes = new Set(lk.data.map(x => String(x.comment_id))); S.allLikes = lk.data; }
    if (uc && uc.data) S.allUserCards = uc.data;   // 排行榜数据
    S.userMap = {}; S.nickMap = {};
    if (pf && pf.data) pf.data.forEach(p => {
      S.userMap[p.owner_id] = { nickname: p.nickname, avatar_url: p.avatar_url };
      S.nickMap[p.owner_id] = p.nickname;
    });
    S._cloudPublic = true;
  } catch (e) {
    // 云端不可用时回退到种子数据（演示）
  }
  if (!S.anchors.length) S.anchors = D.ANCHORS.map(a => Object.assign({}, a));
  if (!Object.keys(S.cards).length) S.cards = JSON.parse(JSON.stringify(D.CARDS));
}

function seedLocal() {
  // 未登录态：不注入任何虚拟用户 / 虚拟评论 / 虚拟收录 / 虚拟徽章峰值，
  // 仅重置与登录用户绑定的本地状态，保证展示的都是真实数据。
  S.owned = new Set();
  S.likes = new Set();
  S.profile = null;
  S.tasks = {};
  S.checkinDays = [];
  S.coins = D.INIT_COINS;
  S.fragments = 0;
  S.allUserCards = S.allUserCards || [];
}

async function loadPrivate() {
  try {
    const uid = S.user.id;
    const [p, uc, ct] = await Promise.all([
      cloud.database.from('profiles').select('*').eq('owner_id', uid).maybeSingle(),
      cloud.database.from('user_cards').select('*').eq('owner_id', uid),
      cloud.database.from('coin_tasks').select('*').eq('owner_id', uid)
    ]);
    if (p && p.data) S.profile = p.data;
    else {
      // 仅首次登录初始化资料；重复登录走上面的 p.data 分支，不会重新注册或重置钻石/管理员权限。
      // 并发首次登录时 profiles_owner_uniq 唯一约束会阻止重复插入，失败后回读已有资料。
      const ins = await cloud.database.from('profiles').insert({
        nickname: S.user.name || '微信用户', avatar_url: S.user.avatarUrl || null,
        coins: D.INIT_COINS, fragments: 0, is_admin: false, role: 'user'
      }).select();
      if (ins && ins.data && ins.data[0]) S.profile = ins.data[0];
      else {
        const again = await cloud.database.from('profiles').select('*').eq('owner_id', uid).maybeSingle();
        S.profile = (again && again.data) || { coins: D.INIT_COINS, fragments: 0, is_admin: false, role: 'user' };
      }
    }
    S.coins = S.profile.coins != null ? S.profile.coins : D.INIT_COINS;
    S.fragments = S.profile.fragments != null ? S.profile.fragments : 0;
    S.owned = new Set((uc && uc.data ? uc.data : []).map(x => x.card_id));
    S.tasks = {};
    (ct && ct.data ? ct.data : []).forEach(t => {
      S.tasks[t.day] = S.tasks[t.day] || {};
      S.tasks[t.day][t.task_id] = true;
    });
    // 点赞态：仅本人
    S.likes = new Set((S.allLikes || []).filter(x => x.owner_id === uid).map(x => String(x.comment_id)));
  } catch (e) { /* 保持演示态数据 */ }
}

// ---------- 微信登录 ----------
async function login() {
  return new Promise((resolve) => {
    wx.login({
      async success({ code }) {
        try {
          const appid = wx.getAccountInfoSync().miniProgram.appId;
          const { data: session, error } = await cloud.auth.signInWithWechat(code, appid);
          if (error) { resolve({ ok: false, msg: error.message }); return; }
          S.session = session; S.user = session.user; S.mode = 'cloud';
          await loadPrivate();
          emit();
          resolve({ ok: true });
        } catch (e) { resolve({ ok: false, msg: '微信登录失败，请重试' }); }
      },
      fail(err) { resolve({ ok: false, msg: err.errMsg || 'wx.login 失败' }); }
    });
  });
}
async function logout() {
  try { await cloud.auth.signOut(); } catch (e) {}
  S.session = null; S.user = null; S.mode = 'guest';
  seedLocal(); emit();
}
function needLogin() { return S.mode !== 'cloud'; }

// 微信规范：wx.login 只返回 openid，不返回昵称头像（getUserProfile 已回收）。
// 头像昵称必须由用户主动点击 <button open-type="chooseAvatar"> 与 <input type="nickname"> 授权填写。
function needsProfileHint() {
  if (S.mode !== 'cloud' || !S.profile) return false;
  const nick = (S.profile.nickname || '').trim();
  return !nick || nick === '微信用户' || nick === '体验玩家' || !S.profile.avatar_url;
}
function readImageAsDataUrl(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath, encoding: 'base64',
      success: r => {
        const b64 = r.data || '';
        let mime = 'image/jpeg';
        if (/^iVBOR/.test(b64)) mime = 'image/png';
        else if (/^UklGR/.test(b64)) mime = 'image/webp';
        resolve('data:' + mime + ';base64,' + b64);
      },
      fail: err => reject(err)
    });
  });
}
// 保存微信头像与昵称：chooseAvatar 返回临时文件路径，必须转 base64 持久化，否则重启后头像失效。
// 同时同步历史留言与收录的 owner_name，保证昵称全站一致。
async function saveProfile(patch) {
  if (S.mode !== 'cloud' || !S.user) return { ok: false, msg: '请先登录后再保存资料' };
  const upd = {};
  if (patch.nickname && String(patch.nickname).trim()) upd.nickname = String(patch.nickname).trim();
  if (patch.avatarFilePath) {
    try { upd.avatar_url = await readImageAsDataUrl(patch.avatarFilePath); }
    catch (e) { return { ok: false, msg: '头像读取失败，请重新选择' }; }
  }
  if (!Object.keys(upd).length) return { ok: true, nickname: S.profile && S.profile.nickname };
  const { error } = await cloud.database.from('profiles').update(upd).eq('owner_id', S.user.id);
  if (error) return { ok: false, msg: error.message || '保存失败' };
  S.profile = Object.assign({}, S.profile, upd);
  const uid = S.user.id;
  S.userMap[uid] = Object.assign({}, S.userMap[uid] || {}, {
    nickname: S.profile.nickname, avatar_url: S.profile.avatar_url
  });
  S.nickMap[uid] = S.profile.nickname;
  // 同步历史昵称快照（忽略失败，不影响主流程）
  if (upd.nickname) {
    try {
      await cloud.database.from('card_comments').update({ owner_name: upd.nickname }).eq('owner_id', uid);
      await cloud.database.from('user_cards').update({ owner_name: upd.nickname }).eq('owner_id', uid);
      Object.keys(S.comments).forEach(k => S.comments[k].forEach(c => {
        if (c.owner_id === uid) c.owner_name = upd.nickname;
      }));
      (S.allUserCards || []).forEach(c => { if (c.owner_id === uid) c.owner_name = upd.nickname; });
    } catch (e) {}
  }
  emit();
  return { ok: true, nickname: S.profile.nickname, avatarUrl: S.profile.avatar_url };
}

// ---------- 抽卡 ----------
function pickGrade() {
  const r = Math.random() * 100; let acc = 0;
  for (const g of D.GRADES) { acc += D.RATE[g]; if (r < acc) return g; }
  return 'N';
}
async function doDraw(n) {
  const cost = n === 10 ? D.COST_TEN : D.COST_ONE;
  if (S.coins < cost) return { ok: false, msg: '钻石不足' };
  S.coins -= cost;
  const pool = allCards();
  const res = [];
  for (let i = 0; i < n; i++) {
    const g = pickGrade();
    let bucket = pool.filter(x => x.card.grade === g);
    if (!bucket.length) bucket = pool.filter(x => x.card.grade === 'N');
    if (!bucket.length) break;
    const pick = bucket[Math.floor(Math.random() * bucket.length)];
    const isNew = !S.owned.has(pick.card.card_id);
    if (isNew) {
      S.owned.add(pick.card.card_id);
      if (S.mode === 'cloud') {
        cloud.database.from('user_cards').insert({
          card_id: pick.card.card_id, anchor_id: pick.a.id, year: String(pick.y), grade: pick.card.grade,
          owner_name: myNick()
        }).then(() => {});
      }
    } else {
      S.fragments += D.DECOMPOSE[pick.card.grade] || 1;
    }
    res.push({ a: pick.a, y: pick.y, card: pick.card, isNew });
  }
  S.totalDraws += n; saveChestState();
  await saveWallet();
  emit();
  return { ok: true, res, cost };
}

// ---------- 累计抽卡宝箱 ----------
// 里程碑：10抽小宝箱+200钻；30抽中宝箱+500钻+20碎片；50抽大宝箱必得SR+卡+1000钻，之后每50抽循环大宝箱
const CHESTS = [
  { k: 'small', need: 10, coins: 200, fragments: 0, label: '10抽宝箱' },
  { k: 'mid', need: 30, coins: 500, fragments: 20, label: '30抽宝箱' },
  { k: 'big', need: 50, coins: 1000, fragments: 0, label: '50抽宝箱', srCard: true }
];
function loadChestState() {
  try {
    const v = wx.getStorageSync('chestState');
    if (v) { S.totalDraws = v.totalDraws || 0; S.chestsClaimed = v.chestsClaimed || {}; }
  } catch (e) {}
}
function saveChestState() {
  try { wx.setStorageSync('chestState', { totalDraws: S.totalDraws, chestsClaimed: S.chestsClaimed }); } catch (e) {}
}
function chestInfo() {
  return CHESTS.map(c => {
    const claimed = S.chestsClaimed[c.k] || 0;
    const earned = c.k === 'big' ? Math.floor(S.totalDraws / 50) : (S.totalDraws >= c.need ? 1 : 0);
    return Object.assign({}, c, { claimed, canClaim: earned > claimed,
      remain: c.k === 'big' ? (50 - (S.totalDraws % 50)) % 50 : Math.max(0, c.need - S.totalDraws) });
  });
}
async function claimChest(k) {
  const info = chestInfo().find(c => c.k === k);
  if (!info) return { ok: false, msg: '宝箱不存在' };
  if (!info.canClaim) return { ok: false, msg: info.remain > 0 ? ('再抽 ' + info.remain + ' 次开启') : '已领取' };
  S.chestsClaimed[k] = (S.chestsClaimed[k] || 0) + 1;
  S.coins += info.coins; S.fragments += info.fragments;
  let card = null;
  if (info.srCard) {
    const pool = allCards().filter(x => ['SR', 'SSR', 'SP', 'UR'].includes(x.card.grade));
    if (pool.length) {
      const pick = pool[Math.floor(Math.random() * pool.length)];
      card = pick;
      if (!S.owned.has(pick.card.card_id)) {
        S.owned.add(pick.card.card_id);
        if (S.mode === 'cloud') {
          cloud.database.from('user_cards').insert({
            card_id: pick.card.card_id, anchor_id: pick.a.id, year: String(pick.y), grade: pick.card.grade, owner_name: myNick()
          }).then(() => {});
        }
      } else { S.fragments += D.DECOMPOSE[pick.card.grade] || 5; }
    }
  }
  saveChestState();
  await saveWallet();
  emit();
  return { ok: true, info, card };
}
loadChestState();

async function saveWallet() {
  if (S.mode !== 'cloud') return;
  try {
    await cloud.database.from('profiles').update({ coins: S.coins, fragments: S.fragments }).eq('owner_id', S.user.id);
  } catch (e) {}
}

// ---------- 留言 / 点赞 ----------
function commentsOf(cardId) {
  return (S.comments[cardId] || []).slice().sort((a, b) => (b.like_count || 0) - (a.like_count || 0));
}
function likeText(n) { return n > 99 ? '99+' : String(n || 0); }
function myNick() {
  const n = (S.profile && S.profile.nickname) || (S.user && S.user.name);
  return n && String(n).trim() ? String(n) : '微信用户';
}
async function postComment(cardId, content) {
  if (needLogin()) return { ok: false, msg: '请先登录后再留言' };
  if (!S.owned.has(cardId)) return { ok: false, msg: '需先解锁该卡牌才能留言' };
  const { data, error } = await cloud.database.from('card_comments').insert({
    card_id: cardId, content, owner_name: myNick(), like_count: 0, status: 1
  }).select();
  if (error) return { ok: false, msg: error.message };
  const row = data && data[0];
  if (row) (S.comments[cardId] = S.comments[cardId] || []).push(row);
  // 徽章卡：重算不重复评论人数（峰值不降）
  await recalcBadge(cardId);
  emit();
  return { ok: true };
}
async function recalcBadge(cardId) {
  if (!cardId.endsWith('_' + D.BADGE_KEY)) return;
  try {
    const { data } = await cloud.database.from('card_comments').select('owner_id').eq('card_id', cardId).eq('status', 1);
    const distinct = new Set((data || []).map(x => x.owner_id)).size;
    const cur = S.badgeGrowth[cardId] || { card_id: cardId, peak_commenters: 0 };
    const peak = Math.max(cur.peak_commenters || 0, distinct);
    const grade = badgeGrade(peak);
    await cloud.database.from('badge_growth').upsert({ card_id: cardId, peak_commenters: peak, grade, updated_at: new Date().toISOString() });
    S.badgeGrowth[cardId] = { card_id: cardId, peak_commenters: peak, grade };
  } catch (e) {}
}
async function toggleLike(commentId) {
  if (needLogin()) return { ok: false, msg: '请先登录后再点赞' };
  const key = String(commentId);
  const arr = findComment(commentId);
  if (!arr) return { ok: false, msg: '评论不存在' };
  // 自己也可以给自己的评论点赞；是否允许取决于是否已点赞（幂等），与评论作者无关。
  // 以云端 comment_likes 记录为准判定，避免多端 S.likes 缓存不一致导致重复插入触发唯一约束。
  const uid = S.user.id;
  const existed = await cloud.database.from('comment_likes')
    .select('id').eq('comment_id', commentId).eq('owner_id', uid).maybeSingle();
  const already = !!(existed && existed.data);
  if (already) {
    // 取消点赞
    await cloud.database.from('comment_likes').delete().eq('comment_id', commentId).eq('owner_id', uid);
    S.likes.delete(key);
    const next = Math.max(0, (arr.row.like_count || 0) - 1);
    await cloud.database.from('card_comments').update({ like_count: next }).eq('id', commentId);
    arr.row.like_count = next;
  } else {
    // 点赞（含给自己点赞）
    const ins = await cloud.database.from('comment_likes').insert({ comment_id: commentId }).select();
    if (ins && ins.error) return { ok: false, msg: ins.error.message || '点赞失败' };
    S.likes.add(key);
    const next = (arr.row.like_count || 0) + 1;
    await cloud.database.from('card_comments').update({ like_count: next }).eq('id', commentId);
    arr.row.like_count = next;
  }
  emit();
  return { ok: true };
}
function findComment(id) {
  for (const k in S.comments) {
    const idx = S.comments[k].findIndex(c => String(c.id) === String(id));
    if (idx >= 0) return { row: S.comments[k][idx], key: k, idx };
  }
  return null;
}

// ---------- 签到 / 钻石任务 ----------
function checkedToday() { return (S.tasks[today()] && S.tasks[today()].checkin) || S.checkinDays.indexOf(today()) >= 0; }
async function checkin() {
  const t = today();
  if (checkedToday()) return { ok: false, msg: '今日已签到' };
  S.coins += 200;
  S.checkinDays.push(t);
  S.tasks[t] = S.tasks[t] || {}; S.tasks[t].checkin = true;
  if (S.mode === 'cloud') {
    await cloud.database.from('coin_tasks').insert({ task_id: 'checkin', day: t, reward: 200 });
  }
  await saveWallet();
  emit();
  return { ok: true, reward: 200 };
}
async function claimTask(taskId, reward) {
  const t = today();
  S.tasks[t] = S.tasks[t] || {};
  if (S.tasks[t][taskId]) return { ok: false, msg: '今日已完成' };
  S.tasks[t][taskId] = true;
  S.coins += reward;
  if (S.mode === 'cloud') await cloud.database.from('coin_tasks').insert({ task_id: taskId, day: t, reward });
  await saveWallet();
  emit();
  return { ok: true, reward };
}
function taskDone(taskId) { return !!(S.tasks[today()] && S.tasks[today()][taskId]); }

// ---------- 排行榜 ----------
function boards() {
  const r = [{ id: 'total', name: '收集总榜' }];
  S.anchors.filter(a => a.status === 1 && a.has_board).forEach(a => r.push({ id: a.id, name: a.real_id + ' 榜' }));
  return r;
}
function boardData(boardId) {
  const rows = S.allUserCards || [];
  const map = {};
  rows.forEach(x => {
    if (boardId !== 'total' && x.anchor_id !== boardId) return;
    map[x.owner_id] = map[x.owner_id] || { owner_id: x.owner_id, owner_name: x.owner_name || (S.nickMap && S.nickMap[x.owner_id]) || '微信用户', avatar: (S.userMap[x.owner_id] && S.userMap[x.owner_id].avatar_url) || '', v: 0, cards: new Set() };
    if (!map[x.owner_id].cards.has(x.card_id)) { map[x.owner_id].cards.add(x.card_id); map[x.owner_id].v++; }
  });
  // 合并"我"
  const meId = S.mode === 'cloud' ? S.user.id : 'me';
  let myV = 0;
  S.owned.forEach(id => { const c = cardById(id); if (c && (boardId === 'total' || c.anchor_id === boardId)) myV++; });
  if (!map[meId]) map[meId] = { owner_id: meId, owner_name: S.profile && S.profile.nickname ? S.profile.nickname : '我', v: 0 };
  map[meId].v = Math.max(map[meId].v, myV);
  map[meId].owner_name = S.profile && S.profile.nickname ? S.profile.nickname : '我';
  map[meId].avatar = (S.profile && S.profile.avatar_url) || '';
  // 排行榜只展示真实登录用户，不注入虚拟玩家
  return Object.values(map).map(x => ({ id: x.owner_id, nick: x.owner_name, avatar: x.avatar || '', v: x.v, isMe: x.owner_id === meId }))
    .sort((a, b) => b.v - a.v).slice(0, 10);
}
function myRank(boardId) {
  const list = boardData(boardId);
  const i = list.findIndex(x => x.isMe);
  return i >= 0 ? { rank: i + 1, v: list[i].v } : { rank: '-', v: 0 };
}

// ---------- 管理端维护 ----------
function isAdmin() { return !!(S.profile && S.profile.is_admin); }
async function adminSaveAnchor(anchor) {
  const row = {
    id: anchor.id, real_id: anchor.real_id, alias: anchor.alias || '', real_name: anchor.real_name || '',
    badge: anchor.badge || '', years: JSON.stringify(anchor.years || []), platform: anchor.platform || '虎牙',
    huya_id: anchor.huya_id || '待补充', douyin_id: anchor.douyin_id || '待补充', bili_id: anchor.bili_id || '待补充',
    has_board: !!anchor.has_board, status: anchor.status == null ? 1 : anchor.status, story: anchor.story || '',
    remark: anchor.remark || '', badge_verified: anchor.badge_verified || '管理员维护'
  };
  if (S.mode === 'cloud') {
    const { error } = await cloud.database.from('anchors').upsert(row);
    if (error) return { ok: false, msg: error.message };
  }
  const i = S.anchors.findIndex(a => a.id === anchor.id);
  const local = Object.assign({}, row, { years: anchor.years || [] });
  if (i >= 0) S.anchors[i] = local; else S.anchors.push(local);
  if (anchor.badge && !S.badgeGrowth[anchor.id + '_badge']) S.badgeGrowth[anchor.id + '_badge'] = { card_id: anchor.id + '_badge', peak_commenters: 0, grade: 'N' };
  emit();
  return { ok: true };
}
async function adminDeleteAnchor(id) {
  if (S.mode === 'cloud') await cloud.database.from('anchors').update({ status: 0 }).eq('id', id);
  S.anchors = S.anchors.filter(a => a.id !== id);
  emit(); return { ok: true };
}
async function adminSaveCard(cardId, patch) {
  if (S.mode === 'cloud') {
    const exists = S.cards[cardId] && S.cards[cardId].card_id;
    const row = Object.assign({ card_id: cardId, anchor_id: cardId.split('_')[0], year: cardId.split('_')[1] }, patch);
    const { error } = await cloud.database.from('cards').upsert(row);
    if (error) return { ok: false, msg: error.message };
  }
  S.cards[cardId] = Object.assign({}, S.cards[cardId] || {}, patch);
  emit(); return { ok: true };
}
// 读取云端全部用户（profiles 表，已开放 authenticated 只读），用于管理端「用户与权限」
async function adminListUsers() {
  if (S.mode !== 'cloud') {
    return (S.admins || []).slice();
  }
  try {
    const { data } = await cloud.database.from('profiles').select('*').order('created_at', { ascending: false });
    const list = (data || []).map(p => ({
      id: p.owner_id,
      nick: p.nickname || '微信用户',
      wechatId: p.owner_id,
      isAdmin: !!p.is_admin,
      role: p.role || 'user',
      avatar: p.avatar_url || '',
      coins: p.coins
    }));
    S.admins = list;
    emit();
    return list;
  } catch (e) { return (S.admins || []).slice(); }
}
// 按 owner_id 设置/取消管理员。生产应改为服务端白名单；原型阶段直接写 profiles（已开放 RLS 写）。
async function adminSetAdminById(ownerId, val) {
  if (S.mode !== 'cloud') return { ok: false, msg: '请先登录后再设置权限' };
  const { error } = await cloud.database.from('profiles').update({ is_admin: !!val, role: val ? 'admin' : 'user' }).eq('owner_id', ownerId);
  if (error) return { ok: false, msg: error.message };
  await adminListUsers();
  return { ok: true };
}
async function adminSetAdmin(nickname, val) {
  const hit = (S.admins || []).find(u => u.nick === nickname);
  return hit ? adminSetAdminById(hit.id, val) : { ok: false, msg: '未找到该用户' };
}

// 卡面图上传：管理员选择本地图片 → 压缩 → 读取为 base64 data URL。
// 采用 data URL 而非云存储签名 URL：签名 URL 会过期（~1h），data URL 永久有效、全站可见、无需额外权限。
// 图片已在 chooseMedia 阶段用 sizeType:['compressed'] 压缩；满足原型阶段卡面图体积要求。
async function uploadCardImage(filePath, ext) {
  if (S.mode !== 'cloud' || !S.user) return { ok: false, msg: '请先登录后再上传图片' };
  try {
    const mime = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
    const b64 = await new Promise((resolve, reject) => {
      wx.getFileSystemManager().readFile({
        filePath, encoding: 'base64', success: r => resolve(r.data), fail: err => reject(err)
      });
    });
    if (!b64) return { ok: false, msg: '图片读取失败' };
    return { ok: true, url: 'data:' + mime + ';base64,' + b64 };
  } catch (e) { return { ok: false, msg: '上传失败：' + (e.errMsg || e.message || '未知错误') }; }
}

module.exports = {
  S, subscribe, emit, init, login, logout, needLogin, myNick, needsProfileHint, saveProfile,
  anchorById, badgeGrade, badgeTier, badgeNext, badgeCommenterCount, cardOf, allCards, totalCards, ownCount, cardById,
  doDraw, commentsOf, likeText, postComment, toggleLike, checkedToday, checkin, claimTask, taskDone,
  boards, boardData, myRank, isAdmin, adminSaveAnchor, adminDeleteAnchor, adminSaveCard,
  chestInfo, claimChest, adminListUsers, adminSetAdminById, adminSetAdmin, uploadCardImage, today
};
