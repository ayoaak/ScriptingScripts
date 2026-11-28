var WidgetMetadata = {
  id: "com.ayoaak.rex.telegram-probe",
  title: "LIHAI · UP 主系列",
  version: "0.2.0",
  author: "ayoaak",
  requiredVersion: "0.0.6",
  description: "完整频道索引、UP 主系列、B站头像与源频道分集封面",
  contentType: "video",
  globalParams: [
    { name: "baseUrl", title: "服务地址", type: "input", description: "例如 http://电脑局域网IP:8766" },
    { name: "accessToken", title: "本机访问令牌", type: "input" }
  ],
  modules: [
    { id: "creators", title: "UP 主系列", type: "video", functionName: "loadCreators", cacheDuration: 300,
      params: [{ name: "page", title: "页码", type: "page" }] },
    { id: "recent", title: "最近更新", type: "video", functionName: "loadRecent", cacheDuration: 60,
      params: [{ name: "page", title: "页码", type: "page" }] },
    { id: "samples", title: "新旧视频样本", type: "video", functionName: "loadSamples", cacheDuration: 0 }
  ],
  search: { id: "search", title: "搜索完整目录", functionName: "searchVideos",
    params: [{ name: "page", title: "页码", type: "page" }] },
  detailCacheDuration: 60
};

async function requestCatalog(params, path, query) {
  var base = String(params.baseUrl || "").replace(/\/+$/, "");
  var token = String(params.accessToken || "");
  if (!/^https?:\/\//.test(base) || !token) throw new Error("请配置服务地址和本机访问令牌");
  var response = await Widget.http.request({url:base+path,method:"GET",timeout:40,
    params:query || {},headers:{"X-Rex-Token":token}});
  return response.data;
}

async function loadSamples(params) { return requestCatalog(params,"/api/samples"); }
async function loadCreators(params) {
  return requestCatalog(params,"/api/creators",{page:String(params.page || 1),peopleId:params.peopleId || ""});
}
async function loadRecent(params) { return requestCatalog(params,"/api/recent",{page:String(params.page || 1)}); }
async function searchVideos(params) {
  return requestCatalog(params,"/api/search",{keyword:String(params.keyword || ""),page:String(params.page || 1)});
}

async function loadDetail(link) {
  if (!/^https?:\/\/[^\s]+\/api\/(?:detail\/\d+|creators\/[a-f0-9]+)\?token=/.test(link)) throw new Error("无法识别的目录地址");
  var response = await Widget.http.request({url:link,method:"GET",timeout:40});
  return response.data;
}
