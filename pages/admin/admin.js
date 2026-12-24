const store = require('../../utils/store');
const D = require('../../utils/data');
const app = getApp();

Page({
  data: {
    tab: 'anchors', tabs: [
      { k: 'anchors', label: '主播池' }, { k: 'cards', label: '卡牌数据' },
      { k: 'users', label: '用户与权限' }, { k: 'help', label: '说明' }
    ],
    anchors: [], users: [],
    anchorNames: [], cardAidx: 0, cardAnchorLabel: '', editCardsList: [], grades: D.GRADES,
    bgmNames: D.BGMS.map(b => b.name), imageNames: ['（保持当前卡面图）'].concat(D.IMAGES.map(p => p.split('/').pop())),
    edit: { show: false, isNew: false, id: '' }, f: {}
  },
  // 编辑草稿与绑定数据分离：refresh() 重建 editCardsList 时不会覆盖用户正在输入的内容
  cardDrafts: {},
  async onLoad() {
    this.unsub = store.subscribe(() => this.refresh());
    await (app.bootPromise || store.init());
    this.refresh();
  },
  onUnload() { if (this.unsub) this.unsub(); },
  refresh() {
    const S = store.S;
    this.setData({
      anchors: S.anchors.map(a => ({ id: a.id, real_id: a.real_id, alias: a.alias, years: a.years || [], platform: a.platform, huya_id: a.huya_id, has_board: a.has_board, badge: a.badge || '' })),
      anchorNames: S.anchors.map((a, i) => ({ label: a.real_id, id: a.id, i })),
      cardAnchorLabel: (S.anchors[this.data.cardAidx] || S.anchors[0] || { real_id: '' }).real_id,
      users: (S.admins || []).map(u => Object.assign({ av: (u.nick || '微').charAt(0) }, u))
    });
    this.buildEditCards();
  },
  // 切到用户管理时主动拉取云端真实用户
  async loadUsers() {
    wx.showLoading({ title: '加载用户', mask: true });
    await store.adminListUsers();
    wx.hideLoading();
  },
  switchTab(e) {
    const k = e.currentTarget.dataset.k;
    this.setData({ tab: k });
    if (k === 'users') this.loadUsers();
  },
  // 主播编辑
  addAnchor() { this.setData({ edit: { show: true, isNew: true, id: '' }, f: { real_id: '', badge: '', alias: '', real_name: '', yearsStr: '2020,2021', platform: '虎牙', huya_id: '待补充', douyin_id: '待补充', bili_id: '待补充', story: '', remark: '', badge_verified: '管理员维护' } }); },
  editAnchor(e) {
    const a = store.anchorById(e.currentTarget.dataset.id); if (!a) return;
    this.setData({ edit: { show: true, isNew: false, id: a.id }, f: {
      real_id: a.real_id, badge: a.badge || '', alias: a.alias || '', real_name: a.real_name || '',
      yearsStr: (a.years || []).join(','), platform: a.platform || '虎牙', huya_id: a.huya_id || '待补充',
      douyin_id: a.douyin_id || '待补充', bili_id: a.bili_id || '待补充', story: a.story || '',
      remark: a.remark || '', badge_verified: a.badge_verified || '管理员维护'
    } });
  },
  closeEdit() { this.setData({ 'edit.show': false }); },
  onField(e) { this.setData({ ['f.' + e.currentTarget.dataset.k]: e.detail.value }); },
  async saveAnchor() {
    const f = this.data.f;
    if (!f.real_id) { wx.showToast({ title: '请填真实 ID', icon: 'none' }); return; }
    const years = (f.yearsStr || '').split(/[,，]/).map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n) && n > 2000 && n < 2100);
    const id = this.data.edit.isNew ? ('a_' + Date.now().toString(36)) : this.data.edit.id;
    const a = store.anchorById(id) || {};
    const r = await store.adminSaveAnchor({
      id, real_id: f.real_id, badge: f.badge, alias: f.alias, real_name: f.real_name,
      years, platform: f.platform, huya_id: f.huya_id, douyin_id: f.douyin_id, bili_id: f.bili_id,
      has_board: a.has_board !== false, status: 1, story: f.story, remark: f.remark,
      badge_verified: f.badge_verified || '管理员维护'
    });
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    this.setData({ 'edit.show': false });
    wx.showToast({ title: '已保存，全站已同步', icon: 'success' });
  },
  async delAnchor() {
    await store.adminDeleteAnchor(this.data.edit.id);
    this.setData({ 'edit.show': false });
    wx.showToast({ title: '已删除', icon: 'none' });
  },
  // 卡牌数据
  editCards(e) {
    const idx = Math.max(0, this.data.anchorNames.findIndex(x => x.id === e.currentTarget.dataset.id));
    const an = this.data.anchorNames[idx];
    this.setData({ tab: 'cards', cardAidx: idx, cardAnchorLabel: an ? an.label : '' }, () => this.buildEditCards());
  },
  onCardAnchor(e) {
    const idx = Number(e.detail.value);
    const an = this.data.anchorNames[idx];
    this.setData({ cardAidx: idx, cardAnchorLabel: an ? an.label : '' }, () => this.buildEditCards());
  },
  buildEditCards() {
    const an = this.data.anchorNames[this.data.cardAidx]; if (!an) { this.setData({ editCardsList: [] }); return; }
    const a = store.anchorById(an.id); if (!a) return;
    const keys = (a.years || []).map(y => an.id + '_' + y);
    if (a.badge) keys.push(an.id + '_badge');
    const list = keys.map(cid => {
      const c = store.cardById(cid) || {};
      const d = this.cardDrafts[cid] || {};
      const isBadge = cid.endsWith('_badge');
      const gi = d.gi != null ? d.gi : Math.max(0, D.GRADES.indexOf(c.grade || 'N'));
      const bi = d.bi != null ? d.bi : Math.max(0, D.BGMS.findIndex(b => b.id === (c.bgm || 'none')));
      const customImage = d.imageUrl || (c.image && /^(https?:\/\/|data:)/i.test(c.image) ? c.image : '');
      const ii = d.ii != null ? d.ii : 0;
      const fallback = c.image && /^assets\//.test(c.image) ? '/' + c.image : '/' + (D.IMAGES[0] || 'assets/icons/badgecard.png');
      return { cid, name: isBadge ? (a.badge + ' · 徽章卡') : (a.real_id + ' · ' + cid.split('_')[1]),
        grade: D.GRADES[gi], gi, gradeText: D.GRADES[gi], bi, bgmText: D.BGMS[bi].name,
        ii, imageText: customImage ? '已上传自定义图片' : (ii > 0 ? ((D.IMAGES[ii - 1] || '').split('/').pop()) : (c.image ? '当前事件配图（保持）' : '未设置')),
        previewSrc: fallback,
        image: c.image || '',
        hasCustom: !!customImage, imageUrl: customImage,
        title: d.title != null ? d.title : (c.title || ''),
        keywords: d.keywords != null ? d.keywords : (Array.isArray(c.keywords) ? c.keywords.join(',') : (c.keywords || '')),
        descr: d.descr != null ? d.descr : (c.descr || ''),
        reason: d.reason != null ? d.reason : (c.reason || ''), isBadge };
    });
    this.setData({ editCardsList: list });
  },
  // 草稿写入：只改 cardDrafts + 当前列表项，不触发 store emit，避免 refresh 覆盖正在输入的内容
  draft(i, key, val) {
    const c = this.data.editCardsList[i]; if (!c) return;
    this.cardDrafts[c.cid] = this.cardDrafts[c.cid] || {};
    this.cardDrafts[c.cid][key] = val;
    this.setData({ ['editCardsList[' + i + '].' + key]: val });
  },
  onGrade(e) { const i = Number(e.currentTarget.dataset.i), gi = Number(e.detail.value); this.draft(i, 'gi', gi); this.draft(i, 'gradeText', D.GRADES[gi]); },
  onBgm(e) { const i = Number(e.currentTarget.dataset.i), bi = Number(e.detail.value); this.draft(i, 'bi', bi); this.draft(i, 'bgmText', D.BGMS[bi].name); },
  onImage(e) {
    const i = Number(e.currentTarget.dataset.i), ii = Number(e.detail.value);
    const c = this.data.editCardsList[i];
    this.draft(i, 'ii', ii);
    this.draft(i, 'imageText', ii > 0 ? ((D.IMAGES[ii - 1] || '').split('/').pop()) : '当前事件配图（保持）');
    this.draft(i, 'imageUrl', '');
    this.draft(i, 'hasCustom', false);
    this.draft(i, 'previewSrc', ii > 0 ? ('/' + (D.IMAGES[ii - 1] || 'assets/icons/badgecard.png')) : (c && c.image ? '/' + c.image : '/' + (D.IMAGES[0] || 'assets/icons/badgecard.png')));
  },
  onTitle(e) { this.draft(Number(e.currentTarget.dataset.i), 'title', e.detail.value); },
  onKeywords(e) { this.draft(Number(e.currentTarget.dataset.i), 'keywords', e.detail.value); },
  onDescr(e) { this.draft(Number(e.currentTarget.dataset.i), 'descr', e.detail.value); },
  onReason(e) { this.draft(Number(e.currentTarget.dataset.i), 'reason', e.detail.value); },
  // 管理员上传自定义卡面图，替换原图
  chooseCardImage(e) {
    const i = Number(e.currentTarget.dataset.i);
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sizeType: ['compressed'],
      success: async (res) => {
        const f = res.tempFiles[0];
        const ext = (f.tempFilePath.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
        wx.showLoading({ title: '上传中', mask: true });
        const r = await store.uploadCardImage(f.tempFilePath, ext);
        wx.hideLoading();
        if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
        this.draft(i, 'imageUrl', r.url);
        this.draft(i, 'imageText', '已上传自定义图片');
        wx.showToast({ title: '已上传，记得保存', icon: 'none' });
      },
      fail: () => {}
    });
  },
  async saveCards() {
    wx.showLoading({ title: '保存中', mask: true });
    for (const c of this.data.editCardsList) {
      const d = this.cardDrafts[c.cid] || {};
      const image = d.imageUrl || (d.ii > 0 ? D.IMAGES[d.ii - 1] : (c.image || ''));
      const patch = {
        title: d.title != null ? d.title : c.title,
        keywords: (d.keywords != null ? d.keywords : (Array.isArray(c.keywords) ? c.keywords.join(',') : (c.keywords || ''))).split(/[,，]/).map(s => s.trim()).filter(Boolean),
        descr: d.descr != null ? d.descr : c.descr,
        reason: d.reason != null ? d.reason : c.reason,
        image: image,
        bgm: D.BGMS[d.bi != null ? d.bi : c.bi] ? D.BGMS[d.bi != null ? d.bi : c.bi].id : 'none'
      };
      if (!c.isBadge) patch.grade = D.GRADES[d.gi != null ? d.gi : c.gi];
      await store.adminSaveCard(c.cid, patch);
    }
    this.cardDrafts = {};
    wx.hideLoading();
    wx.showToast({ title: '卡牌数据已保存', icon: 'success' });
  },
  // 切换管理员权限
  async toggleAdmin(e) {
    const id = e.currentTarget.dataset.id;
    const u = (this.data.users || []).find(x => x.id === id);
    if (!u) return;
    const to = !u.isAdmin;
    const r = await store.adminSetAdminById(id, to);
    if (!r.ok) { wx.showToast({ title: r.msg, icon: 'none' }); return; }
    wx.showToast({ title: to ? '已设为管理员' : '已取消管理员', icon: 'none' });
    this.loadUsers();
  }
});
