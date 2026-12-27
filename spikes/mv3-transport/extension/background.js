const api = globalThis.browser ?? globalThis.chrome;
api.runtime.onInstalled.addListener(() => {
  void api.tabs.create({ url: api.runtime.getURL("app.html") });
});
