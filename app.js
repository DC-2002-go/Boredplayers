try {
  require('@tencent-ai/workbuddy-analytics').init({ applicationId: '__WORKBUDDY_APPLICATION_ID__' });
} catch (_) {}

const { cloud } = require('./utils/cloud');
const store = require('./utils/store');

App({
  globalData: { appName: '铁O传奇' },
  store,
  onLaunch() {
    this.bootPromise = store.init();
  },
  ensureSession() {
    if (!this.sessionPromise) this.sessionPromise = cloud.auth.getSession();
    return this.sessionPromise;
  },
  resetSession() { this.sessionPromise = null; }
});
