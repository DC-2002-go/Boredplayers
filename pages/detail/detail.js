const store = require('../../utils/store');
const D = require('../../utils/data');
const app = getApp();

Page({
  data: { c: {}, pids: [], cmts: [], input: '', playing: false, growth: { n: 0, pct: 0, tiers: [], next: '' } },
  async onLoad(q) {
    this.cid = q.cid || 'danking_2020';
    this.unsub = store.subscribe(() => this.refresh());
    await (app.bootPromise || store.init());
    this.refresh();
  },
  onUnload() {
    if (this.unsub) this.unsub();
    if (this.audio) { try { this.audio.stop(); this.audio.destroy(); } catch (e) {} this.audio = null; }
  },
  refresh() {
    const S = store.S;
    const card = store.cardById(this.cid);
    if (!card) { this.setData({ c: {} }); return; }
    const a = store.anchorById(card.anchor_id) || {};
    const isBadge = !!card.is_badge || card.year === D.BADGE_KEY;
    const owned = S.owned.has(this.cid);
    const img = card.image && /^(https?:\/\/|data:)/i.test(card.image) ? card.image : ('/' + (card.image || 'assets/icons/badgecard.png'));
    const c = {
      cid: this.cid, name: isBadge ? (a.badge || card.title) : (a.real_id + ' · ' + card.year),
      grade: card.grade, title: card.title, alias: a.alias || '', owned,
      image: img, bgm: card.bgm || 'none', bgmName: D.bgmName(card.bgm),
      descr: card.descr, reason: card.reason, isBadge,
      keywords: card.keywords || [], story: a.story || '', remark: a.remark || '',
      realId: a.real_id || '-', yearText: isBadge ? '徽章卡' : (card.year + ' 年')
    };
    const pids = [
      { k: 'platform', label: '直播平台', v: a.platform || '待补充' },
      { k: 'huya', label: '虎牙 ID', v: a.huya_id || '待补充' },
      { k: 'douyin', label: '抖音 ID', v: a.douyin_id || '待补充' },
      { k: 'bili', label: 'B站 ID', v: a.bili_id || '待补充' }
    ];
    const cmts = store.commentsOf(this.cid).map(x => {
      const info = (x.owner_id && S.userMap[x.owner_id]) || {};
      const nick = info.nickname || x.owner_name || '微信用户';
      return {
        id: x.id, nick, av: nick.charAt(0), avatar: info.avatar_url || '',
        content: x.content, likeText: store.likeText(x.like_count), liked: S.likes.has(String(x.id))
      };
    });
    this.setData({ c, pids, cmts });
    if (isBadge) this.buildGrowth(a);
  },
  buildGrowth(a) {
    const n = store.badgeCommenterCount(a.id);
    const cur = store.badgeGrade(n), nx = store.badgeNext(n);
    const tiers = D.BADGE_TIERS.map(t => ({ grade: t.grade, label: t.label, on: t.grade === cur ? 'on' : '' }));
    const pct = nx ? Math.min(100, Math.round(n / nx.min * 100)) : 100;
    const next = nx ? ('再 ' + (nx.min - n) + ' 人升级为 ' + nx.grade) : '已达最高等级 UR';
    this.setData({ growth: { n, pct, tiers, next } });
  },
  playBgm() {
    const bgm = this.data.c.bgm;
    const src = D.BGM_SRC[bgm];
    if (!src) { wx.showToast({ title: '该卡牌未配置专属 BGM', icon: 'none' }); return; }
    const on = !this.data.playing;
    if (!this.audio) {
      this.audio = wx.createInnerAudioContext();
      this.audio.src = src;
      this.audio.loop = true;
      this.audio.onError(() => {
        this.setData({ playing: false });
        wx.showToast({ title: '音频加载失败，请重试', icon: 'none' });
      });
    }
    if (on) { this.audio.play(); wx.showToast({ title: '播放 ' + this.data.c.bgmName, icon: 'none' }); }
    else { this.audio.pause(); wx.showToast({ title: '已暂停', icon: 'none' }); }
    this.setData({ playing: on });
  },
  copyPid(e) { wx.setClipboardData({ data: String(e.currentTarget.dataset.v) }); },
  onInput(e) { this.setData({ input: e.detail.value }); },
  async postCmt() {
    const t = this.data.input.trim();
    if (!t) { wx.showToast({ title: '请输入留言内容', icon: 'none' }); return; }
    const r = await store.postComment(this.cid, t);
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    this.setData({ input: '' });
    wx.showToast({ title: '留言已发布', icon: 'success' });
    this.refresh();
  },
  async tapLike(e) {
    const r = await store.toggleLike(e.currentTarget.dataset.id);
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    this.refresh();
  }
});
