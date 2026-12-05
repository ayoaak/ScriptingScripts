import { Bundle, combine, Game, Issue, normalizeQuery, number, Online, parseOnline, parseSnapshot, Query, QueryError, record, Source } from "./domain";
export interface ResponseLike { ok: boolean; status: number; headers: { get(name: string): string | null }; json(): Promise<unknown> }
export type Fetcher = (url: string, options: { method: string; timeout: number; headers: Record<string, string> }) => Promise<ResponseLike>;
export const SOURCES: readonly Source[] = ["gametools", "2788"];
export interface PlayerRequest { sources?: readonly Source[] }
export interface Client { player(query: Query, request?: PlayerRequest): Promise<Bundle>; online(game: Game): Promise<Online> }
export interface CooldownStore { get(): unknown; set(value: Partial<Record<Source, number>>): unknown }
export function retryAt(value: string | null, now: number) {
  const seconds = value && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  const date = value ? Date.parse(value) : NaN;
  return Number.isFinite(seconds) && seconds >= 0 && Number.isFinite(now + seconds * 1000) ? now + seconds * 1000 : Number.isFinite(date) && date > now ? date : now + 60_000;
}
export function createClient(fetcher: Fetcher, now = Date.now, store?: CooldownStore): Client {
  const cooldown: Partial<Record<Source, number>> = {};
  try { const saved = store?.get(); if (record(saved)) for (const source of SOURCES) { const until = number(saved[source]); if (until !== undefined && until > now()) cooldown[source] = until; } } catch { /* In-memory rate limits still apply when storage is unavailable. */ }
  const saveCooldown = () => { try { store?.set({ ...cooldown }); } catch { /* Do not hide successful data because cooldown persistence failed. */ } };
  const json = async (url: string, source: Source): Promise<unknown> => {
    if ((cooldown[source] ?? 0) > now()) throw new QueryError("rateLimit", "查询过于频繁，正在等待冷却", cooldown[source]);
    try {
      const response = await fetcher(url, { method: "GET", timeout: 20, headers: { Accept: "application/json" } });
      if (response.status === 429) { const until = retryAt(response.headers.get("Retry-After"), now()); cooldown[source] = until; saveCooldown(); throw new QueryError("rateLimit", "查询过于频繁，请稍后重试", until); }
      if (response.status === 404) throw new QueryError("notFound", "当前数据源未找到该玩家");
      if (response.status === 400 || response.status === 422) throw new QueryError("input", "请检查玩家 ID 与游戏");
      if (!response.ok) throw new QueryError("server", `服务暂不可用（${response.status}）`);
      try { return await response.json(); } catch { throw new QueryError("invalid", "返回内容无法解析"); }
    } catch (error) { if (error instanceof QueryError) throw error; throw new QueryError("network", "暂时无法连接或请求超时"); }
  };
  return {
    async player(input, request) {
      const query = normalizeQuery(input), name = encodeURIComponent(query.name), game = query.game;
      const sources = [...new Set(request?.sources ?? SOURCES)];
      if (!sources.length || sources.some(s => !SOURCES.includes(s))) throw new QueryError("input", "无效的数据来源");
      const results = await Promise.allSettled(sources.map(source => {
        const url = source === "gametools" ? `https://api.gametools.network/${game}/all/?name=${name}&platform=pc` : `https://stats.2788.pro/api/${game}/full?name=${name}`;
        return json(url, source).then(raw => parseSnapshot(raw, source, game, now()));
      }));
      const issues: Issue[] = [];
      for (let i = 0; i < results.length; i++) { const r = results[i]!; if (r.status === "rejected") { const e = r.reason instanceof QueryError ? r.reason : new QueryError("network", "暂时无法连接"); issues.push({ source: sources[i]!, message: e.message, kind: e.kind, retryAt: e.retryAt }); } }
      return combine(query, results.flatMap(r => r.status === "fulfilled" ? [r.value] : []), issues, now());
    },
    async online(game) {
      if (!["bf1", "bfv"].includes(game)) throw new QueryError("input", "请检查游戏");
      return parseOnline(await json(`https://api.gametools.network/${game}/status/?platform=pc`, "gametools"), game, now());
    },
  };
}
