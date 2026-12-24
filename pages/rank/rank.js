const store = require('../../utils/store');
const app = getApp();

function av(nick) { return nick ? String(nick).charAt(0) : '?'; }

Page({
  data: { boards: [], curBoard: 'total', top3: [], rest: [], myRank: {}, myNick: '我' },
  async onLoad() {
    this.unsub = store.subscribe(() => this.refresh());
    await (app.bootPromise || store.init());
    this.refresh();
  },
  onUnload() { if (this.unsub) this.unsub(); },
  onShow() { if (store.S.ready) this.refresh(); },
  refresh() {
    const boards = store.boards();
    const list = store.boardData(this.data.curBoard).map((x, i) => Object.assign({}, x, { av: av(x.nick), avatar: x.avatar || '' }));
    const top3 = list.slice(0, 3);
    const rest = list.slice(3).map((x, i) => Object.assign({}, x, { rank: i + 4 }));
    this.setData({
      boards, top3, rest,
      myRank: store.myRank(this.data.curBoard),
      myNick: (store.S.profile && store.S.profile.nickname) ? store.S.profile.nickname : '我'
    });
  },
  switchBoard(e) { this.setData({ curBoard: e.currentTarget.dataset.id }, () => this.refresh()); }
});
