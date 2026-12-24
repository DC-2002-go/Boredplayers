const store = require('../../utils/store');
const app = getApp();

Page({
  data: {
    user: { nick: '微信用户', av: '微', sub: '点击进行微信一键登录', roleText: '未登录', isAdmin: '', avatar: '' },
    isLoggedIn: false,
    loginShow: false, loginTitle: '微信一键登录', nickInput: '', avatarTmp: '', loginMsg: '',
    sfx: true, bgmOn: true, vibrate: true, shareShow: false
  },
  async onLoad() {
    this.unsub = store.subscribe(() => this.refresh());
    const sfx = wx.getStorageSync('sfx'), bgmOn = wx.getStorageSync('bgmOn'), vibrate = wx.getStorageSync('vibrate');
    this.setData({ sfx: sfx !== false, bgmOn: bgmOn !== false, vibrate: vibrate !== false });
    await (app.bootPromise || store.init());
    this.refresh();
    this.maybePromptProfile();
  },
  onUnload() { if (this.unsub) this.unsub(); },
  onShow() { if (store.S.ready) { this.refresh(); this.maybePromptProfile(); } },
  refresh() {
    const S = store.S;
    let u;
    if (S.mode === 'cloud') {
      const nick = (S.profile && S.profile.nickname) || (S.user && S.user.name) || '微信用户';
      u = {
        nick, av: nick.charAt(0), avatar: (S.profile && S.profile.avatar_url) || (S.user && S.user.avatarUrl) || '',
        sub: '已登录 · 进度云端保存', roleText: S.profile && S.profile.is_admin ? '管理员' : '普通用户',
        isAdmin: S.profile && S.profile.is_admin ? 'admin' : ''
      };
    } else {
      u = { nick: '微信用户', av: '微', avatar: '', sub: '未登录 · 点击登录并云端保存进度', roleText: '未登录', isAdmin: '' };
    }
    this.setData({ user: u, isLoggedIn: S.mode === 'cloud' });
  },
  // 已登录但资料不完整时，首次进入自动引导补全微信头像与昵称（可跳过，仅提示一次）
  maybePromptProfile() {
    const S = store.S;
    if (S.mode !== 'cloud' || !store.needsProfileHint()) return;
    const key = 'profileHintDone_' + S.user.id;
    if (wx.getStorageSync(key)) return;
    this.setData({ loginShow: true, loginTitle: '完善微信头像与昵称', nickInput: '', avatarTmp: '', loginMsg: '' });
  },
  tapUser() {
    if (store.S.mode === 'cloud') {
      this.setData({ loginShow: true, loginTitle: '微信头像与昵称', nickInput: '', avatarTmp: '', loginMsg: '' });
    } else {
      this.setData({ loginShow: true, loginTitle: '微信一键登录', nickInput: '', avatarTmp: '', loginMsg: '' });
    }
  },
  closeLogin() {
    const S = store.S;
    if (S.mode === 'cloud') wx.setStorageSync('profileHintDone_' + S.user.id, true);
    this.setData({ loginShow: false, loginMsg: '' });
  },
  onChooseAvatar(e) {
    const url = e.detail && e.detail.avatarUrl;
    if (url) this.setData({ avatarTmp: url, loginMsg: '' });
  },
  onNickInput(e) { this.setData({ nickInput: e.detail.value }); },
  async doLogin() {
    const S = store.S;
    const wasLoggedIn = S.mode === 'cloud';
    this.setData({ loginMsg: '正在保存…' });
    if (!wasLoggedIn) {
      const r = await store.login();
      if (!r.ok) { this.setData({ loginMsg: r.msg + '（H5 预览无法获取真实微信登录 code，请在微信内体验版使用）' }); return; }
    }
    // 保存用户主动授权的头像与昵称到 profiles（头像转 base64 持久化，避免临时路径失效）
    const r = await store.saveProfile({
      nickname: this.data.nickInput,
      avatarFilePath: this.data.avatarTmp
    });
    if (!r.ok) { this.setData({ loginMsg: r.msg }); return; }
    wx.setStorageSync('profileHintDone_' + store.S.user.id, true);
    this.setData({ loginShow: false, loginMsg: '', nickInput: '', avatarTmp: '' });
    this.refresh();
    wx.showToast({ title: wasLoggedIn ? '资料已保存' : '登录成功', icon: 'success' });
  },
  async logoutNow() {
    await store.logout();
    this.setData({ loginShow: false, nickInput: '', avatarTmp: '', loginMsg: '' });
    this.refresh();
    wx.showToast({ title: '已退出登录', icon: 'none' });
  },
  onSfx(e) { this.setData({ sfx: e.detail.value }); wx.setStorageSync('sfx', e.detail.value); },
  onBgm(e) { this.setData({ bgmOn: e.detail.value }); wx.setStorageSync('bgmOn', e.detail.value); },
  onVibrate(e) { this.setData({ vibrate: e.detail.value }); wx.setStorageSync('vibrate', e.detail.value); },
  openShare() { this.setData({ shareShow: true }); },
  closeShare() { this.setData({ shareShow: false }); },
  openAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }); },
  tapAbout() { wx.showToast({ title: '铁O传奇 v1.0 · 原型演示', icon: 'none' }); },
  onShareAppMessage() { return { title: '铁O传奇 · DANK1NG 主播卡牌收藏', path: '/pages/draw/draw' }; },
  onShareTimeline() { return { title: '铁O传奇 · DANK1NG 主播卡牌收藏' }; }
});
