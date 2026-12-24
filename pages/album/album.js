const store = require('../../utils/store');
const D = require('../../utils/data');
const app = getApp();

Page({
  data: {
    ownCount: 0, totalCards: 0, pct: 0, fragments: 24,
    filter: 'all', filters: [], cards: []
  },
  async onLoad() {
    this.unsub = store.subscribe(() => this.refresh());
    this.setData({ filters: [{ k: 'all', label: '全部' }].concat(D.GRADES.map(g => ({ k: g, label: g }))) });
    await (app.bootPromise || store.init());
    this.refresh();
  },
  onUnload() { if (this.unsub) this.unsub(); },
  onShow() { if (store.S.ready) this.refresh(); },
  refresh() {
    const S = store.S;
    const all = store.allCards();
    const list = all.filter(x => this.data.filter === 'all' || x.card.grade === this.data.filter).map(x => {
      const locked = !S.owned.has(x.card.card_id);
      return {
        cid: x.card.card_id, grade: x.card.grade,
        image: x.card.image && /^(https?:\/\/|data:)/i.test(x.card.image) ? x.card.image : ('/' + (x.card.image || 'assets/icons/badgecard.png')),
        title: x.card.title,
        name: x.y === D.BADGE_KEY ? x.a.badge : (x.a.real_id + ' · ' + x.y),
        bgm: x.card.bgm && x.card.bgm !== 'none', locked
      };
    });
    this.setData({
      ownCount: store.ownCount(), totalCards: all.length,
      pct: all.length ? Math.round(store.ownCount() / all.length * 100) : 0,
      fragments: S.fragments, cards: list
    });
  },
  setFilter(e) { this.setData({ filter: e.currentTarget.dataset.k }, () => this.refresh()); },
  openCard(e) {
    const cid = e.currentTarget.dataset.cid;
    wx.navigateTo({ url: '/pages/detail/detail?cid=' + cid });
  },
  exchange() { wx.showToast({ title: '碎片兑换需前往对应卡牌详情', icon: 'none' }); }
});
