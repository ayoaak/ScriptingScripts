var WidgetMetadata = {
  id: "com.ayoaak.rex.telegram-probe",
  title: "Telegram 播放验证",
  version: "0.1.1",
  author: "ayoaak",
  requiredVersion: "0.0.6",
  description: "第一步验证：频道新旧视频样本，非完整历史模块",
  contentType: "video",
  globalParams: [
    { name: "baseUrl", title: "验证服务地址", type: "input", description: "例如 http://电脑局域网IP:8766" },
    { name: "accessToken", title: "本机访问令牌", type: "input" }
  ],
  modules: [{ id: "samples", title: "新旧视频样本", type: "video", functionName: "loadSamples", cacheDuration: 0 }],
  detailCacheDuration: 0
};

async function loadSamples(params) {
  var base = String(params.baseUrl || "").replace(/\/+$/, "");
  var token = String(params.accessToken || "");
  if (!/^https?:\/\//.test(base) || !token) throw new Error("请配置服务地址和本机访问令牌");
  var response = await Widget.http.get(base + "/api/samples", { headers: { "X-Rex-Token": token } });
  return response.data;
}

async function loadDetail(link) {
  if (!/^https?:\/\/[^\s]+\/api\/detail\/\d+\?token=/.test(link)) throw new Error("无法识别的样本地址");
  var response = await Widget.http.get(link);
  return response.data;
}
