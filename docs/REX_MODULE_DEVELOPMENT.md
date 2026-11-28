# Rex 模块制作必要技术文档

整理日期：2026-11-28（Asia/Shanghai）  
适用对象：为 Rex 媒体应用编写列表、搜索、详情、播放资源、音乐、听书、字幕或弹幕模块的开发者。

## 1. 调研范围与使用方法

本次从用户提供的 [RexWidgets 公开频道](https://t.me/RexWidgets) 开始检索。公开搜索可识别频道名为「Rex - 模块首页CH」，用途为收集 Rex 脚本、首页和图标。但频道网页未能直接读取，浏览器访问也被安全策略阻止，因此**本文不声称读完频道历史帖，也未下载、审计频道附件**。

技术部分以 [Rex 官方模块文档](https://modules.rexnow.app/guide/)及 [rex-widget-libs 开发工具库](https://github.com/baranwang/rex-widget-libs)的一手资料为依据。源码类型、README 与官方运行规则交叉核对；本文没有把频道搜索摘要当成 API 规范。

建议先读第 2—7 节，运行第 8 节示例，再根据需求选择音乐、资源、字幕、弹幕等扩展。文中的「建议」是工程实践，并非 Rex 强制规则。

## 2. 先明确交付物

| 要做的东西 | 需要实现的核心 | 本文覆盖情况 |
| --- | --- | --- |
| 影视片单或搜索模块 | 元数据、列表入口、搜索、媒体条目 | 完整入门 |
| 自有媒体目录 | 上述内容加详情、分集、播放地址 | 完整入门 |
| 播放资源模块 | 固定资源入口与线路数组 | 接口速查 |
| 音乐或听书模块 | 内容类型、专辑/歌曲/章节、稳定标识 | 接口速查 |
| 字幕或歌词模块 | 独立字幕入口、字幕/歌词地址 | 接口速查 |
| 弹幕模块 | 搜索作品、分集、评论三个阶段 | 接口速查 |
| 首页布局、HTML 卡片、图标包 | 各自的模板或打包协议 | 未核实完整协议，不据此生成包 |

Rex 模块最终是独立 JavaScript 脚本。TypeScript、npm 和 Rslib 属于开发工具链，App 运行的是构建后的 JavaScript。模块通过全局元数据及可调用函数提供数据，由 Rex 负责页面展示。[官方规范](https://modules.rexnow.app/guide/)

不要仅凭文件名或扩展名推断首页包结构；本次资料不足以定义 `.rex` 首页包的完整 schema。先明确要做的是数据模块还是首页模板。

## 3. 必要技术与工具

### 3.1 必须掌握

- JavaScript：对象、数组、字符串、异步函数、Promise、异常处理。
- HTTP 与 JSON：查询参数、请求头、请求体、分页、状态码及字段映射。
- 数据建模：稳定 ID、列表与详情的关系、剧集或曲目的顺序。
- Rex 协议：`WidgetMetadata`、入口函数、条目结构及 `Widget` 宿主 API。

按需学习：TypeScript 类型、Cheerio 选择器、TMDB 数据结构、字幕或歌词格式、弹幕格式。一个仅返回片单的模块不必同时实现播放和弹幕。

### 3.2 推荐开发路线

直接用单个 `.js` 文件可以入门；长期维护建议使用社区工具库的脚手架：

```bash
npm create rex-widget@latest
cd your-project-name
npm install
npm run dev
# 发布构建
npm run build
```

脚手架支持 JavaScript / TypeScript，生成 `src/`、构建配置和 `dist/`。具体 Node 版本、依赖版本以当前生成项目的配置为准；不要把构建工具中的 Node 目标误认为 App 具有 Node API。[脚手架说明](https://github.com/baranwang/rex-widget-libs/blob/main/packages/create-rex-widget/README.md)

| 工具 | 用途 |
| --- | --- |
| `@rexnow/libs` | 环境类型、媒体类型和本地 Widget 模拟器 |
| `@rexnow/rslib-plugin` | 元数据解析、类型生成、清理导出、开发文件服务、可选加密 |
| Rex 官方模块测试页 | 运行入口、查看返回值、预览、诊断与网络日志 |
| Rex App | 验证真实播放、原生页面、缓存和设备差异 |

TypeScript 环境类型引用：

```ts
/// <reference types="@rexnow/libs/env" />
```

构建配置优先沿用脚手架模板。其配置包含 `target: 'web'`、打包依赖和 Rex 插件；仅把源码输出成普通 ESM 并不等于可被 Rex 执行。[配置模板](https://github.com/baranwang/rex-widget-libs/blob/main/packages/create-rex-widget/template-ts/rslib.config.ts)、[构建插件说明](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md)

## 4. 元数据、入口与版本

### 4.1 三种 type 不要混淆

| 层级 | 字段 | 含义与示例 |
| --- | --- | --- |
| 整个模块 | `WidgetMetadata.contentType` | `video`、`music`、`audiobook`、`shortDrama` |
| 一个功能入口 | `modules[].type` | `video`、`person`、`stream`、`subtitle`、`danmu` |
| 一条返回数据 | 条目的 `type` / `mediaType` | 如 `type: 'url'` + `mediaType: 'album'` |

音乐专辑列表的入口仍可以是 `type: 'video'`，整个模块的 `contentType` 才是 `music`。[元数据类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)、[媒体条目类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts)

### 4.2 必须正确填写的元数据

| 字段 | 制作要求 |
| --- | --- |
| `id` | 稳定、唯一的字符串，建议反向域名；发布后保持不变 |
| `title` | 模块显示名称 |
| `version` | 模块自身版本，每次发布修改时递增 |
| `requiredVersion` | 所需的最低脚本引擎版本，不是 App 的营销版本号 |
| `modules` | 功能入口数组 |
| `search` | 可选，单独声明搜索入口 |
| `globalParams` | 可选，所有入口使用的配置项 |
| `iconurl` | 可选图标地址，另有 `iconUrl` / `iconURL` 别名 |
| `detailCacheDuration` | 可选，详情缓存秒数，默认 60 |
| `continuousPlay` | 可选，默认连播偏好，默认 `false` |

库的类型定义把部分字段标成可选，并不表示宿主允许发布时省略；`version` 和 `requiredVersion` 应按宿主规则填写。历史字段 `icon`、`requiresWebView`、`sectionMode` 已被忽略，不应作为新功能依赖。[元数据类型与注释](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

### 4.3 功能入口

一个普通入口通常包含：

```js
{
  id: "catalog",
  title: "目录",
  type: "video",
  functionName: "loadCatalog",
  cacheDuration: 300,
  params: [{ name: "page", title: "页码", type: "page" }]
}
```

`functionName` 必须对应脚本中可调用的函数。建议为入口显式提供稳定 `id`。入口缓存单位为秒，默认 86400；实时资源地址不宜照搬长缓存。[入口类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

### 4.4 版本选型

| 功能 | 本次资料标记的引擎门槛 |
| --- | --- |
| 工具库注释中的已发布基线 | `0.0.6` |
| 音乐、听书及内容类型能力 | `0.0.7` |
| 自定义按钮、条目菜单 | `0.0.9` |

按模块核心功能需要选择最低版本；App 实际支持情况需要真机确认。只把新按钮当成可选增强时，最低版本可以继续对应原有核心功能。[版本注释](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

## 5. 参数协议

参数定义的基本字段为 `name`、`title`、`type`。`value`、枚举项及占位项的 `value` 使用字符串；数值处理时显式转换。`startPage` 是数值型页码配置。

| 参数类型 | 使用场景 |
| --- | --- |
| `input` | 地址、关键词、用户输入 |
| `enumeration` | 分类、排序等单选项 |
| `constant` | 固定字符串 |
| `page` / `offset` | 页码 / 偏移分页 |
| `count` | 数量 |
| `language` / `timezone` | 语言 / 时区 |
| `folder` | 文件夹 |
| `userId` / `configId` | 用户 / 配置标识 |

```js
{
  name: "sort", title: "排序", type: "enumeration",
  enumOptions: [
    { title: "最新", value: "latest" },
    { title: "评分", value: "rating" }
  ]
}
```

条件显示使用 `belongTo: { paramName: 'sort', value: ['latest'] }`，也可配置条件数组。动态枚举的 `dynamicOptions` 包含 `functionName` 及可选 `dependsOn`；函数返回 `{ title, value }[]`。客户端支持程度仍需验收。[参数类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)、[类型生成说明](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md)

建议：页码转换后校验是否为正整数；首屏、第二页和末页分别测试。不要用随机 ID 或当前时间生成同一媒体的身份。

## 6. 列表、详情与搜索的数据模型

### 6.1 返回结构

列表和搜索通常返回媒体数组；详情函数返回单个媒体对象或数组。自有媒体建议采用以下结构：

```js
{
  id: "catalog:film-001",
  type: "url",
  mediaType: "movie",
  title: "示例电影",
  link: "catalog:film-001",
  posterPath: "https://example.com/poster.jpg",
  description: "简介"
}
```

`id` 表达稳定身份，`link` 用于再次定位详情；建议不把会过期的播放签名放进这两个字段。`videoUrl` 才是视频或音频的播放地址。上述域名是占位示例，不能直接作为可用资源。[媒体类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts)

| 数据 | 字段 |
| --- | --- |
| 身份和跳转 | `id`、`type`、`mediaType`、`link` |
| 展示 | `title`、`subtitle`、`description`、`rating`、`releaseDate` |
| 图片 | `posterPath`、`backdropPath`、`backdropPaths`、`coverUrl`、`detailPoster` |
| 分类与人物 | `genreItems`、`peoples` |
| 播放 | `videoUrl`、`duration`、`playerType`、`customHeaders` |
| 剧集 | `episodeItems`、`season`、`episode` |
| 音乐 | `tracks`、`childItems`、`relatedItems`、`albumMotionArtwork` |
| 外挂字幕 | `externalSubtitles` |

`subtitle` 是卡片副标题。`duration` 单位为秒、类型为数字；`episode` 为整数；`rating` 可为数字或数字字符串。`customHeaders` 是字符串字典。[媒体字段定义](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts)

### 6.2 TMDB 与自有详情

TMDB 条目使用 `type: 'tmdb'`，入门时使用数字 TMDB ID，并明确 `mediaType: 'movie'` 或 `'tv'`。自有条目使用稳定的 `link`，实现固定名称的 `loadDetail(link)`。详情函数只接收一个字符串；找不到结果时返回 `[]` 或抛出明确错误。[详情函数类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts)、[官方调用规则](https://modules.rexnow.app/guide/)

### 6.3 搜索

在元数据顶层声明 `search`，对应函数读取 `params.keyword` 并返回条目数组。脚手架插件会为搜索函数生成包含 `keyword: string` 的参数类型。[搜索配置与生成示例](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md)

## 7. 运行时 API：写代码前必须知道

Rex 脚本环境不提供浏览器 DOM、`fetch`、Node `require` 或文件系统；使用宿主 `Widget` API。跨调用数据应通过存储保存，不能假定前一次运行的全局变量仍然存在。[官方运行规则](https://modules.rexnow.app/guide/)

### 7.1 HTTP 与 TMDB

```js
// HTTP 返回包装对象
const r = await Widget.http.get("https://example.com/api/items", {
  params: { page: 1 },
  headers: { Accept: "application/json" }
});
const data = r.data;
const statusCode = r.statusCode;

// request 的请求体字段为 data，不能写 body
const posted = await Widget.http.request({
  url: "https://example.com/api/search",
  method: "POST",
  data: { keyword: "示例" },
  timeout: 8
});

// TMDB 直接返回响应体，不再读取 .data
const body = await Widget.tmdb.get("movie/popular", {
  params: { page: 1, language: "zh-CN" }
});
const movies = body.results;
```

`Widget.http` 非 2xx 响应会抛异常。只有 `request` 接口支持 `timeout` 与 `decodable` 控制；超时单位为秒，支持范围 3—40。快捷 `get` / `post` 的配置不会保留这两个选项。长整型 JSON ID 可能被解析为字符串，不要一律强制转数值。[HTTP 实现及选项定义](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/widget-adaptor.ts)

不要把适配器内部使用的 Node API 当成模块 API；适配器是在本地测试环境中模拟宿主。TMDB 本地测试需要通过 `TMDB_API_KEY` 配置密钥；不要将测试密钥提交到源码或写进发布脚本。[本地测试说明](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/README.md)

### 7.2 HTML、存储与多语言

```js
const $ = Widget.html.load("<h1>标题</h1>");
const title = $("h1").text();

Widget.storage.set("settings", { sort: "latest" });
const settings = Widget.storage.get("settings");
Widget.storage.remove("settings");

Widget.sharedCache.set("com.example.catalog", "lookup", { id: "001" });
const lookup = Widget.sharedCache.get("com.example.catalog", "lookup");
```

HTML、存储、共享缓存和 `Widget.i18n` 均为同步接口。元数据中的 `i18n` 按语言组织原文到译文的字典。稳定标识、函数名和参数值不应随展示语言变化。[适配器实现](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/widget-adaptor.ts)、[环境类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

建议：缓存对象携带自己的 `expiresAt`；先判断有效期再复用。需要鉴权的模块，明确配置与存储路径，日志只记录排错所需信息。

## 8. 可复制的最小模块：目录、搜索、详情、分页

下面示例为本文原创的离线数据模块，不请求外部接口，不包含播放地址。它用于验证 Rex 数据协议；播放功能需要接入真实且可用的资源。

```js
var WidgetMetadata = {
  id: "com.example.rex.catalog-demo",
  title: "Rex 目录入门",
  version: "1.0.0",
  requiredVersion: "0.0.6",
  description: "本地示例：列表、分页、搜索、详情",
  author: "Example",
  modules: [{
    id: "catalog",
    title: "示例目录",
    functionName: "loadCatalog",
    cacheDuration: 300,
    params: [{ name: "page", title: "页码", type: "page" }]
  }],
  search: {
    id: "search",
    title: "搜索目录",
    functionName: "searchCatalog",
    params: [{ name: "page", title: "页码", type: "page" }]
  }
};

function catalogData() {
  return [
    { id: "film-001", title: "山间来信", description: "演示电影条目 A" },
    { id: "film-002", title: "海边来信", description: "演示电影条目 B" },
    { id: "film-003", title: "城市夜行", description: "演示电影条目 C" }
  ];
}

function toCatalogItem(row) {
  var link = "rex-demo:" + row.id;
  return {
    id: link,
    type: "url",
    mediaType: "movie",
    title: row.title,
    description: row.description,
    link: link
  };
}

function paginate(rows, params) {
  var page = Number(params && params.page || "1");
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("页码必须为正整数");
  }
  var size = 2;
  var start = (page - 1) * size;
  return rows.slice(start, start + size).map(toCatalogItem);
}

function loadCatalog(params) {
  return paginate(catalogData(), params);
}

function searchCatalog(params) {
  var keyword = String(params && params.keyword || "").trim().toLowerCase();
  if (!keyword) return [];
  var rows = catalogData().filter(function (row) {
    return row.title.toLowerCase().indexOf(keyword) !== -1;
  });
  return paginate(rows, params);
}

function loadDetail(link) {
  if (typeof link !== "string" || link.indexOf("rex-demo:") !== 0) {
    throw new Error("无法识别的详情标识");
  }
  var id = link.slice("rex-demo:".length);
  var row = catalogData().find(function (item) { return item.id === id; });
  if (!row) return [];
  return toCatalogItem(row);
}
```

预期：第 1 页 2 项、第 2 页 1 项、第 3 页空数组；搜索「来信」返回 2 项；点击条目后详情 ID 与列表一致。该示例尚需在你的 Rex 客户端导入验收，本文的本地校验不代表已完成 App 实测。

## 9. 按需求添加的扩展

### 9.1 音乐和听书

设置 `contentType: 'music'` 或 `'audiobook'`，依赖这些功能时最低引擎版本为 `0.0.7`。

| 数据模型 | 应实现的结构 |
| --- | --- |
| 专辑 | `mediaType: 'album'`，详情用 `tracks` 返回曲目 |
| 单曲 | `mediaType: 'song'`，提供 `videoUrl` 或稳定 `link` |
| 歌单 | `mediaType: 'playlist'`，详情返回 `tracks` |
| 多专辑集合 | `mediaType: 'albumList'`，详情返回 `childItems` |
| 歌手 | `type: 'person'`，提供稳定 ID、标题、头像等 |
| 流派或电台 | `mediaType: 'genre'` / `'radio'`，按查询上下文返回分区数据 |

`tracks` 的数组顺序表示播放顺序。旧结构可用 `episodeItems`；不要升级时随意更换既有曲目 ID。`peoples` 的歌手 ID 应与歌手目录中的身份一致。`albumMotionArtwork` 可提供动态封面视频地址，但设备消费方式需要单独验收。[音乐字段与上下文类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts)

高级音乐浏览需实现官方约定的 `musicGenres`、`musicArtists`、`musicRadios` 入口，并处理 `genreId`、`peopleId`、`radioId`、`section`。详细路由以[官方音乐模块章节](https://modules.rexnow.app/guide/)为准。听书的章节字段和专用展示应再对照目标客户端验证，不据此虚构额外类型。

### 9.2 播放资源

入口绑定使用以下三个字段：

```js
{
  id: "loadResource", title: "播放资源",
  type: "stream", functionName: "loadResource"
}
```

函数返回线路数组，其单项结构：

```js
{
  name: "默认线路",
  url: "https://example.com/video.m3u8",
  description: "1080P",
  customHeaders: { Referer: "https://example.com/" },
  playerType: "system"
}
```

`name`、`url` 必填；`playerType` 可选 `system` 或 `app`。建议在播放前解析短时有效地址，按实际需要设置缓存，并验证请求头是否对真实播放生效。[线路类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/stream.ts)、[官方资源调用规则](https://modules.rexnow.app/guide/)

### 9.3 字幕和歌词

独立入口使用 `id: 'loadSubtitle'`、`type: 'subtitle'`、`functionName: 'loadSubtitle'`。音乐歌词复用这个接口，可返回 LRC、TTML、SRT、VTT 或纯文本歌词地址。[字幕入口类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)、[字幕与歌词类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/subtitle.ts)

| 场景 | 返回字段 |
| --- | --- |
| 独立字幕或歌词 | `{ url, title, lang, customHeaders }` |
| 媒体或线路附带的字幕轨道 | `externalSubtitles: [{ url, title, language, isDefault, customHeaders }]` |

两种语言字段分别为 `lang` 和 `language`，不要混用。字幕压缩包解压后的选择回调另有 `resolveSubtitleArchive` 类型；需要此功能时阅读源码并在客户端验证，不属于最小模块必备项。[字幕类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/subtitle.ts)

### 9.4 弹幕

入口类型均为 `danmu`，用固定入口 ID 组织三阶段流程：

| 入口 ID | 返回结构 |
| --- | --- |
| `searchDanmu` | `{ animes: [{ animeId, animeTitle }] }` |
| `getDetail` | `[{ episodeId, episodeTitle, episodeNumber }]` |
| `getComments` | `{ comments: [{ p: '1.0,1,16777215', m: '示例弹幕' }] }` |

分集的 `episodeId` 传入评论阶段作为 `commentId`，必须稳定。`p` 编码时间、模式、颜色。库另定义了 `danmuku` 元组及分段加载类型；入门先实现三阶段基本结构。[弹幕类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/danmu.ts)、[入口 ID 类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

### 9.5 自定义按钮与条目菜单

入口的 `editActions` 配置编辑页操作，媒体条目的 `actions` 配置菜单。每项包含稳定的 `id`、`title`、`functionName`。回调可返回 `{ message, refresh }`；条目回调包含 `actionId` 与字符串形式的 `itemId`。此能力标记为引擎 `0.0.9+`。[操作与回调类型](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts)

## 10. 测试与发布检查表

### 10.1 本地与在线测试

本地可以在测试进程中将 `WidgetAdaptor` 注入为 `Widget`，测试数据映射和异常处理。它是模拟器，最终行为还要在 App 验证。[模拟器说明](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/README.md)

在 [Rex 官方模块测试页](https://modules.rexnow.app/)运行入口，查看预览、诊断、原始返回值及请求日志。在线测试页代理不能覆盖 App 全部行为，尤其是内网、Cookie、真实播放和原生音乐页面。[官方测试说明](https://modules.rexnow.app/guide/)

- [ ] 元数据可解析；所有函数能按名称调用。
- [ ] 页码与枚举值按字符串处理；首页和末页符合预期。
- [ ] 搜索空词、无结果、中文及特殊字符均已处理。
- [ ] 列表与详情 ID 一致；未知详情能清楚报错或返回空数组。
- [ ] 网络故障与认证失败不会伪装成成功的空目录。
- [ ] 媒体字段类型正确，海报和详情能正常打开。
- [ ] 使用播放功能时，线路、请求头、字幕、切集或曲序在 App 正常。
- [ ] 使用音乐分区时，逐个验证分区与独立翻页。
- [ ] 缓存不会使签名地址长期失效；升级保留既有稳定 ID。
- [ ] 在目标设备与最低支持引擎上完成验证。

### 10.2 发布

1. 构建后检查产物中的元数据和入口仍可访问，没有残留的模块导入、导出或 Node 依赖。
2. 保留未加密源码、依赖锁文件和版本记录。
3. 需要加密时，插件可配置 `encrypt: true`；它会把构建文件发送至 Rex 加密服务并生成 `REXENC` 产物。watch 模式不加密；超出 2 MiB 或已经加密的文件会被拒绝。
4. 加密会覆盖构建产物，勿仅保存密文；避免同时公开未加密 source map。
5. 发布前递增模块版本，保留稳定下载地址，并重新导入最终交付文件验收。

加密服务调用及限制来自[构建插件文档](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md)。本文仅整理流程，没有上传或加密任何源码。

## 11. 排错速查

| 症状 | 优先排查 |
| --- | --- |
| 模块无法识别 | `WidgetMetadata` 是否能在脚本全局读取，构建是否引入包装或导出 |
| 找不到入口 | `functionName` 是否与产物函数一致 |
| 列表整批异常 | ID、字段类型、数组结构是否通过诊断 |
| TMDB 数据为 undefined | 直接读取返回体 `.results`，HTTP 才使用 `.data` |
| HTTP 状态判断无效 | 字段为 `statusCode`，非 2xx 通过异常处理 |
| POST 收到空请求体 | `request` 使用 `data`，不是 `body` |
| 翻页重复或页码拼接 | 字符串参数显式转数值，确认源 API 的 page/offset 规则 |
| 详情配置丢失 | `loadDetail` 只接收 link，跨调用数据使用存储 |
| 资源入口未触发 | 对照固定的资源入口 ID、类型及函数名 |
| 字幕不出现 | `externalSubtitles` 与卡片 `subtitle` 是否混淆，语言字段是否正确 |
| 本地测试成功、App 失败 | 排查 Node 依赖、未打包依赖及真实设备限制 |

依据：[官方运行与调用规则](https://modules.rexnow.app/guide/)、[HTTP 实现](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/widget-adaptor.ts)、[构建插件](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md)。

## 12. 来源与仍需补全的内容

### 一手技术来源

| 来源 | 用途 | 本次读取版本标识（文件 blob SHA） |
| --- | --- | --- |
| [官方模块文档](https://modules.rexnow.app/guide/) | 宿主运行、入口调用、在线测试规则 | 2026-11-28 读取，页面无固定提交号 |
| [metadata.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/metadata.ts) | 元数据、参数、版本、入口类型 | `b377e479f5652d6a1c9f87faea8d8010e8f85bfc` |
| [video.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/video.ts) | 影视、音乐、详情、查询上下文 | `ff69c48fe97e51b2f65da092f1a50de817b5becf` |
| [widget-adaptor.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/widget-adaptor.ts) | HTTP、TMDB、HTML、存储与多语言 | `496161394efcfb5af7d51028af56a4e85c3e36cb` |
| [stream.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/stream.ts) | 播放线路 | `8c5a9f4c24aedf5ac8b710f0a5f9b6d2d0e2957e` |
| [subtitle.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/subtitle.ts) | 字幕、歌词与压缩包回调 | `be0d80d6744833724e133768d6406b9144768964` |
| [danmu.ts](https://github.com/baranwang/rex-widget-libs/blob/main/packages/libs/src/env/danmu.ts) | 弹幕数据 | `805d01919e9f319215c93deb8f09772d4fdeddf1` |
| [构建插件 README](https://github.com/baranwang/rex-widget-libs/blob/main/packages/rslib-plugin/README.md) | 构建、测试服务、类型生成、加密 | `ffa3d7e67a472a064471085f34e7a96b925c24c2` |
| [脚手架 README](https://github.com/baranwang/rex-widget-libs/blob/main/packages/create-rex-widget/README.md) | 初始化与开发流程 | `21eada6cfbb9af76a26ab7c3b196b6fe91845de9` |

以上 SHA 是单个文件内容的 Git blob 标识，不是整个仓库的 commit。`main` 链接会变化，后续开发应重新核对。

### 尚未核实

- 频道全部历史帖、附件源码、作者逐帖说明及失效链接。
- `.rex` 首页包、HTML 卡片模板、图标包的完整制作与导入协议。
- 各平台、App 发行版与引擎版本的完整对应矩阵。
- 任意具体数据源的 API、登录方式、可用播放线路与长期稳定性。

这些内容没有被当成已知协议写入示例。若后续提供频道导出的公开帖子或具体模块源码，可继续补充频道案例索引与针对该模块的实现说明。
