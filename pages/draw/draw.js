const store = require('../../utils/store');
const D = require('../../utils/data');
const app = getApp();

Page({
  data: {
    coins: 600, fragments: 24, ownCount: 0, totalCards: 0, badgeCount: 0,
    feature: {}, rates: [],
    result: { show: false, list: [], isTen: false, title: '' },
    sheet: { show: false, type: '', title: '', icon: '' },
    cal: [], badges: [], checkedToday: false,
    coinTasks: [], chests: [], totalDraws: 0, chestPct: 0, nextChestRemain: 10, fanLevel: 10, fanImg: '', fanReward: 100
  },

  async onLoad() {
    if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] });
    this.unsub = store.subscribe(() => this.refresh());
    await (app.bootPromise || store.init());
    this.refresh();
  },
  onUnload() { if (this.unsub) this.unsub(); },
  onShow() { if (store.S.ready) this.refresh(); },
  onPullDownRefresh() { store.init().then(() => { this.refresh(); wx.stopPullDownRefresh(); }); },

  refresh() {
    const S = store.S;
    const a = store.anchorById('danking');
    const fc = a ? store.cardOf(a, 2020) : {};
    const rates = D.GRADES.map(g => ({ g, p: D.RATE[g], w: Math.max(3, D.RATE[g]) }));
    this.setData({
      coins: S.coins, fragments: S.fragments, ownCount: store.ownCount(), totalCards: store.totalCards(),
      badgeCount: this.badgeUnlocked(), rates, chests: store.chestInfo(), totalDraws: S.totalDraws,
      chestPct: Math.min(100, (S.totalDraws % 50) / 50 * 100),
      nextChestRemain: (store.chestInfo().find(c => c.canClaim) ? 0 : Math.min.apply(null, store.chestInfo().filter(c => c.remain > 0).map(c => c.remain).concat([50]))),
      feature: { image: fc.image && /^(https?:\/\/|data:)/i.test(fc.image) ? fc.image : ('/' + (fc.image || 'assets/cards/danking_2020.jpg')), grade: fc.grade, title: fc.title, year: 2020, realId: a ? a.real_id : 'DANK1NG', desc: fc.descr }
    });
    this.buildCal(); this.buildBadges(); this.buildCoinTasks();
  },
  badgeUnlocked() {
    let n = 0;
    store.S.anchors.forEach(a => {
      if (a.status !== 1) return;
      const tot = (a.years || []).length;
      const got = (a.years || []).filter(y => store.S.owned.has(a.id + '_' + y)).length;
      if (tot > 0 && got === tot) n++;
    });
    return n;
  },
  buildCal() {
    const days = [];
    for (let i = 1; i <= 14; i++) {
      days.push({ d: i, done: i <= store.S.checkinDays.length, today: i === store.S.checkinDays.length + 1 });
    }
    this.setData({ cal: days, checkedToday: store.checkedToday() });
  },
  buildBadges() {
    const list = store.S.anchors.filter(a => a.status === 1).map(a => {
      const tot = (a.years || []).length;
      const got = (a.years || []).filter(y => store.S.owned.has(a.id + '_' + y)).length;
      return { id: a.id, realId: a.real_id, got, total: tot, pct: tot ? Math.round(got / tot * 100) : 0, unlocked: tot > 0 && got === tot };
    });
    this.setData({ badges: list, badgeCount: list.filter(x => x.unlocked).length });
  },
  buildCoinTasks() {
    this.setData({ coinTasks: [
      { k: 'share', icon: 'share', title: '每日活跃奖励 · +50 💎', desc: '每日一次，与分享行为解绑的活跃奖励', btn: '领取', done: store.taskDone('share') },
      { k: 'fanbadge', icon: 'medal', title: '上传粉丝灯牌截图 · 等级×10 💎', desc: '选择灯牌等级并上传截图，审核后发放', btn: '上传', done: store.taskDone('fanbadge') },
      { k: 'checkin', icon: 'gift', title: '每日签到 · +200 💎', desc: '14 日签到日历，连续签到额外奖励', btn: '去签到', done: store.checkedToday() }
    ] });
  },

  async openChest(e) {
    const k = e.currentTarget.dataset.k;
    const r = await store.claimChest(k);
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    let msg = '+' + r.info.coins + ' 钻石';
    if (r.info.fragments) msg += ' +' + r.info.fragments + ' 碎片';
    if (r.card) msg += ' · ' + r.card.card.grade + ' ' + r.card.card.title;
    wx.showModal({ title: '宝箱开启', content: msg, showCancel: false });
    this.refresh();
  },

  // 抽卡
  async drawOne() { this.doDraw(1); },
  async drawTen() { this.doDraw(10); },
  async doDraw(n) {
    const r = await store.doDraw(n);
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    const list = r.res.map(x => ({
      cid: x.card.card_id, grade: x.card.grade,
      img: x.card.image && /^(https?:\/\/|data:)/i.test(x.card.image) ? x.card.image : ('/' + (x.card.image || 'assets/icons/badgecard.png')),
      name: x.y === D.BADGE_KEY ? x.a.badge : (x.a.real_id + ' · ' + x.y), title: x.card.title, isNew: x.isNew
    }));
    const maxG = r.res.reduce((m, x) => D.GRADES.indexOf(x.card.grade) < D.GRADES.indexOf(m) ? x.card.grade : m, 'N');
    const rare = maxG === 'UR' || maxG === 'SP' || maxG === 'SSR';
    const titles = { UR: 'UR · 传说降临', SP: 'SP · 至臻时刻', SSR: 'SSR · 高光降临', SR: 'SR · 召唤完成' };
    this.setData({
      result: { show: true, list, isTen: n === 10, maxG, rare, title: rare ? titles[maxG] : '召唤完成' }
    });
  },
  closeResult() { this.setData({ 'result.show': false }); },
  tapResult(e) { this.setData({ 'result.show': false }); wx.navigateTo({ url: '/pages/detail/detail?cid=' + e.currentTarget.dataset.cid }); },
  tapFeature() { wx.navigateTo({ url: '/pages/detail/detail?cid=danking_2020' }); },

  // 弹层
  openCoins() { this.buildCoinTasks(); this.setData({ sheet: { show: true, type: 'coins', title: '获取钻石', icon: 'diamond' } }); },
  openCheckin() { this.buildCal(); this.setData({ sheet: { show: true, type: 'checkin', title: '每日签到', icon: 'gift' } }); },
  openBadge() { this.buildBadges(); this.setData({ sheet: { show: true, type: 'badge', title: '徽章墙', icon: 'medal' } }); },
  closeSheet() { this.setData({ 'sheet.show': false }); },
  async doCheckin() {
    const r = await store.checkin();
    wx.showToast({ title: r.ok ? '签到成功 +200 💎' : r.msg, icon: 'none' });
    if (r.ok) { this.buildCal(); this.buildCoinTasks(); }
  },
  async doTask(e) {
    const k = e.currentTarget.dataset.k;
    if (k === 'checkin') { this.closeSheet(); this.openCheckin(); return; }
    if (k === 'fanbadge') { this.setData({ sheet: { show: true, type: 'fanbadge', title: '上传粉丝灯牌', icon: 'medal' } }); return; }
    if (k === 'share') {
      const r = await store.claimTask('share', 50);
      wx.showToast({ title: r.ok ? '每日活跃 +50 💎' : r.msg, icon: 'none' });
      this.buildCoinTasks();
    }
  },
  onFanLevel(e) {
    let v = parseInt(e.detail.value, 10); if (!Number.isFinite(v)) v = 0; v = Math.max(0, Math.min(20, v));
    this.setData({ fanLevel: v, fanReward: v * 10 });
  },
  chooseFanImg() {
    wx.chooseMedia({ count: 1, mediaType: ['image'], success: (res) => { this.setData({ fanImg: '已选择截图' }); }, fail: () => {} });
  },
  async submitFan() {
    if (!this.data.fanImg) { wx.showToast({ title: '请先选择灯牌截图', icon: 'none' }); return; }
    const r = await store.claimTask('fanbadge', this.data.fanReward || 0);
    wx.showToast({ title: r.ok ? '已提交审核' : r.msg, icon: 'none' });
    if (r.ok) { this.closeSheet(); }
  },

  // 分享给好友 / 朋友圈（纯内容分享，无诱导奖励）
  onShareAppMessage() {
    const r = this.data.result;
    if (r.show && r.rare) return { title: '我在铁O传奇抽到了 ' + r.maxG + ' 稀有卡！', path: '/pages/draw/draw' };
    return { title: '铁O传奇 · DANK1NG 主播卡牌收藏', path: '/pages/draw/draw' };
  },
  onShareTimeline() { return { title: '铁O传奇 · DANK1NG 主播卡牌收藏' }; }
});
