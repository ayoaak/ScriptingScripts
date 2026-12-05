export type Game = "bf1" | "bfv";
export type Source = "gametools" | "2788";
export interface Query { name: string; game: Game; platform: "pc" }
export interface Identity { name: string; personaId?: string; userId?: string }
export interface Stats {
  rank?: number; kills?: number; deaths?: number; seconds?: number; wins?: number; losses?: number;
  headshots?: number; shots?: number; hits?: number; assists?: number; dogtags?: number;
  heals?: number; revives?: number; repairs?: number; streak?: number; longestHeadshot?: number;
  kd?: number; kpm?: number; spm?: number; accuracy?: number; headshotRate?: number;
  winRate?: number; infantryKd?: number; infantryKpm?: number; destroyed?: number;
  rounds?: number; squadScore?: number; awardScore?: number; bonusScore?: number; avengerKills?: number; saviorKills?: number;
}
export interface Equipment { id: string; name: string; kind: "weapon" | "vehicle" | "gadget"; category?: string; stats: Stats }
export interface Report { id: string; time?: number; map: string; mode: string; server?: string; stats: Stats; equipment: Equipment[] }
export interface Progress { name: string; current?: number; total?: number }
export interface ClassStats { name: string; kills?: number; seconds?: number; score?: number }
export interface ModeStats { name: string; wins?: number; losses?: number; score?: number }
export interface Platoon { name: string; tag?: string }
export interface FormerName { name: string; time?: number }
export interface Snapshot { source: Source; fetchedAt: number; identity: Identity; stats: Stats; weapons: Equipment[]; vehicles: Equipment[]; reports: Report[]; progress: Progress[]; classes: ClassStats[]; formerNames: string[]; bestClass?: string; modes?: ModeStats[]; platoons?: Platoon[]; formerNameHistory?: FormerName[] }
export interface Issue { source: Source; message: string; kind: ErrorKind; retryAt?: number }
export interface Bundle { query: Query; profileSource: Source; sources: Partial<Record<Source, Snapshot>>; issues: Issue[]; fetchedAt: number }
export interface Online { game: Game; soldiers?: number; servers?: number; fetchedAt: number }
export type ErrorKind = "input" | "notFound" | "rateLimit" | "network" | "invalid" | "server" | "identity";
export class QueryError extends Error {
  constructor(public kind: ErrorKind, message: string, public retryAt?: number, public issues: Issue[] = []) { super(message); this.name = "QueryError"; }
}
export const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
export const text = (x: unknown) => typeof x === "string" && x.trim() ? x.trim() : undefined;
export const number = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : undefined;
const id = (x: unknown) => typeof x === "string" && /^\d+$/.test(x) ? x : number(x) !== undefined && Number.isSafeInteger(x) ? String(x) : undefined;
const list = (x: unknown): Record<string, unknown>[] => Array.isArray(x) ? x.filter(record) : [];
export const divide = (a?: number, b?: number) => a !== undefined && b !== undefined && b > 0 ? a / b : undefined;
const percentage = (x: unknown) => typeof x === "string" && /^\d+(\.\d+)?%$/.test(x) ? Number(x.slice(0, -1)) / 100 : undefined;
export const gameName = (game: Game) => game === "bf1" ? "战地 1" : "战地 V";
export const lookupKey = (q: Query) => `${q.game}:${q.platform}:name:${q.name.trim().toLowerCase()}`;
export const profile = (b: Bundle): Snapshot => b.sources[b.profileSource]!;
export const reports = (b: Bundle): Report[] => b.sources["2788"]?.reports ?? [];
export const identityKey = (q: Query, who: Identity) => `${q.game}:${q.platform}:${who.personaId ? `persona:${who.personaId}` : `name:${who.name.toLowerCase()}`}`;
export function normalizeQuery(query: Query): Query {
  if (!query || !["bf1", "bfv"].includes(query.game) || query.platform !== "pc") throw new QueryError("input", "请检查玩家 ID 与游戏");
  const name = text(query.name);
  if (!name) throw new QueryError("input", "请输入玩家 ID");
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new QueryError("input", "请检查玩家 ID");
  return { name, game: query.game, platform: "pc" };
}
export const identitiesMatch = (a: Identity, b: Identity) => !!a.personaId && a.personaId === b.personaId && (!a.userId || !b.userId || a.userId === b.userId);
function normalizeStats(raw: Record<string, unknown>, source: Source, equipment = false): Stats {
  const gt = source === "gametools";
  const names: Record<string, keyof Stats> = {
    rank: "rank", kills: "kills", deaths: "deaths", wins: "wins", [gt ? "loses" : "losses"]: "losses",
    [gt ? "headShots" : "headshots"]: "headshots", [gt ? "killAssists" : "assists"]: "assists",
    [gt ? "dogtagsTaken" : "dogtagTaken"]: "dogtags", heals: "heals", revives: "revives", repairs: "repairs",
    highestKillStreak: "streak", longestHeadShot: "longestHeadshot", destroyed: "destroyed",
    [gt ? "secondsPlayed" : "timePlayed"]: "seconds", [gt ? "shotsFired" : "shots"]: "shots", [gt ? "shotsHit" : "hits"]: "hits",
  };
  Object.assign(names, { roundsPlayed: "rounds", squadScore: "squadScore", awardScore: "awardScore", bonusScore: "bonusScore", avengerKills: "avengerKills", saviorKills: "saviorKills" });
  const stats: Stats = {};
  for (const [key, dest] of Object.entries(names)) { const value = number(raw[key]); if (value !== undefined) stats[dest] = value; }
  if (equipment) { stats.seconds = number(gt ? raw.timeEquipped ?? raw.timeIn : raw.time); stats.headshots = number(gt ? raw.headshotKills : raw.headshots); }
  if (gt) {
    stats.kd = number(raw.killDeath); stats.kpm = number(raw.killsPerMinute); stats.spm = number(raw.scorePerMinute);
    stats.infantryKd = number(raw.infantryKillDeath); stats.infantryKpm = number(raw.infantryKillsPerMinute);
    stats.accuracy = percentage(raw.accuracy ?? raw.Accuracy); stats.headshotRate = percentage(raw.headshots); stats.winRate = percentage(raw.winPercent);
  }
  return stats;
}
function equipment(raw: unknown, source: Source, forceVehicle = false): Equipment[] {
  return list(raw).flatMap((item, i) => {
    const name = text(source === "gametools" ? item.weaponName ?? item.vehicleName : item.name);
    if (!name) return [];
    const kind = forceVehicle || item.type === "VEHICLE" ? "vehicle" : item.type === "GADGET" || item.type === "Gadget" ? "gadget" : "weapon";
    return [{ id: `${source}:${kind}:${name}:${i}`, name, kind, category: text(source === "gametools" ? item.type : item.category), stats: normalizeStats(item, source, true) }];
  });
}
export function parseSnapshot(raw: unknown, source: Source, game: Game, fetchedAt: number): Snapshot {
  if (!record(raw)) throw new QueryError("invalid", "返回的数据格式异常");
  const meta = source === "gametools" ? raw : record(raw.metadata) ? raw.metadata : {};
  const name = text(source === "gametools" ? meta.userName : meta.name);
  const statRaw = source === "gametools" ? raw : raw.stats;
  if (!name || !record(statRaw)) throw new QueryError("invalid", "未返回有效的玩家资料");
  const stats = normalizeStats(statRaw, source);
  if (![stats.rank, stats.kills, stats.deaths].some(x => x !== undefined)) throw new QueryError("invalid", "未返回可用战绩");
  const identity: Identity = { name, personaId: id(source === "gametools" ? meta.id : meta.personaId), userId: id(meta.userId) };
  const allEquipment = equipment(raw.weapons, source), repeated = new Map<string, number>();
  const rounds: Report[] = source === "2788" ? list(raw.reports).map(item => {
    const time = number(item.time), map = text(item.map) ?? "未知地图", mode = text(item.mode) ?? "未知模式", server = text(item.serverName);
    const base = JSON.stringify([game, identity.personaId ?? name, time, map, mode, server]);
    const occurrence = repeated.get(base) ?? 0; repeated.set(base, occurrence + 1);
    return { id: `${base}:${occurrence}`, time, map, mode, server, stats: normalizeStats(record(item.stats) ? item.stats : {}, source), equipment: equipment(item.weapons, source) };
  }) : [];
  const platoons = [...list(raw.platoons), ...(record(raw.activePlatoon) ? [raw.activePlatoon] : [])].flatMap(p => text(p.name) ? [{ name: text(p.name)!, tag: text(p.tag) }] : []);
  return { source, fetchedAt, identity, stats, weapons: allEquipment.filter(x => x.kind !== "vehicle"), vehicles: source === "gametools" ? equipment(raw.vehicles, source, true) : allEquipment.filter(x => x.kind === "vehicle"), reports: rounds.sort((a, b) => (b.time ?? 0) - (a.time ?? 0)), progress: source === "gametools" ? list(raw.progress).flatMap(p => text(p.progressName) ? [{ name: text(p.progressName)!, current: number(p.current), total: number(p.total) }] : []) : [], classes: list(raw.classes).flatMap(c => text(c.className) ? [{ name: text(c.className)!, kills: number(c.kills), seconds: number(c.secondsPlayed), score: number(c.score) }] : []), formerNames: list(meta.formerNames).flatMap(n => text(n.name) ? [text(n.name)!] : []), bestClass: text(raw.bestClass), modes: list(raw.gamemodes).flatMap(m => text(m.gamemodeName) ? [{ name: text(m.gamemodeName)!, wins: number(m.wins), losses: number(m.losses), score: number(m.score) }] : []), platoons: platoons.filter((p, i) => platoons.findIndex(x => x.name === p.name && x.tag === p.tag) === i), formerNameHistory: list(meta.formerNames).flatMap(n => text(n.name) ? [{ name: text(n.name)!, time: number(n.time) }] : []) };
}
export function combine(query: Query, snapshots: Snapshot[], issues: Issue[], now: number): Bundle {
  const sources: Bundle["sources"] = {};
  for (const snap of snapshots) sources[snap.source] = snap;
  const gt = sources.gametools, other = sources["2788"];
  if (gt && other) {
    const matches = identitiesMatch(gt.identity, other.identity);
    if (!matches) { delete sources["2788"]; issues = [...issues, { source: "2788", kind: "identity", message: "两来源玩家身份无法核对，暂不合并对局" }]; }
  }
  if (!sources.gametools && !sources["2788"]) {
    const error = issues.find(i => i.kind === "rateLimit") ?? issues.find(i => i.kind !== "notFound") ?? issues[0];
    throw new QueryError(error?.kind ?? "network", error?.message ?? "暂时无法连接", error?.retryAt, issues);
  }
  return { query: normalizeQuery(query), profileSource: sources.gametools ? "gametools" : "2788", sources, issues, fetchedAt: Math.min(now, ...Object.values(sources).map(s => s!.fetchedAt)) };
}
/** Failed sources may retain verified old snapshots, each with its original timestamp. */
export function reconcile(query: Query, previous: Bundle | undefined, incoming: Bundle, requested: readonly Source[], now: number): Bundle {
  if (!previous || previous.query.game !== query.game || previous.query.platform !== query.platform) return incoming;
  const anchor = profile(incoming);
  if (!identitiesMatch(profile(previous).identity, anchor.identity)) return incoming;
  const snapshots = Object.values(incoming.sources).filter((s): s is Snapshot => !!s);
  for (const old of Object.values(previous.sources)) {
    if (!old || incoming.sources[old.source] || incoming.issues.some(i => i.source === old.source && i.kind === "identity")) continue;
    if (identitiesMatch(old.identity, anchor.identity)) snapshots.push(old);
  }
  const issues = [...previous.issues.filter(i => !requested.includes(i.source)), ...incoming.issues];
  return combine(query, snapshots, issues, now);
}
export function selectEquipment(bundle: Bundle, kind: "weapons" | "vehicles") {
  const snap = bundle.sources.gametools?.[kind].length ? bundle.sources.gametools : bundle.sources["2788"]?.[kind].length ? bundle.sources["2788"] : profile(bundle);
  return { source: snap.source, fetchedAt: snap.fetchedAt, items: snap[kind] };
}
export function parseOnline(raw: unknown, game: Game, fetchedAt: number): Online {
  if (!record(raw) || !record(raw.regions) && !Array.isArray(raw.regions)) throw new QueryError("invalid", "在线数据格式异常");
  const values = Array.isArray(raw.regions) ? list(raw.regions) : Object.values(raw.regions as Record<string, unknown>).filter(record);
  const all = record(raw.regions) && record(raw.regions.ALL) ? raw.regions.ALL : values.find(r => r.region === "ALL"), amounts = all && record(all.amounts) ? all.amounts : undefined;
  const sum = (key: string) => { const nums = values.filter(r => r !== all && r.region !== "ALL").map(r => record(r.amounts) ? number(r.amounts[key]) : undefined); return nums.length && nums.every(x => x !== undefined) ? nums.reduce<number>((a, b) => a + b!, 0) : undefined; };
  const result = { game, fetchedAt, soldiers: amounts ? number(amounts.soldierAmount) : sum("soldierAmount"), servers: amounts ? number(amounts.serverAmount) : sum("serverAmount") };
  if (result.soldiers === undefined && result.servers === undefined) throw new QueryError("invalid", "暂无可用在线数据");
  return result;
}
export const integer = (x?: number) => x === undefined ? "—" : Math.round(x).toLocaleString();
export const decimal = (x?: number, digits = 2) => x === undefined || !Number.isFinite(x) ? "—" : x.toFixed(digits);
export const percent = (x?: number) => x === undefined ? "—" : `${(x * 100).toFixed(2)}%`;
export const dateTime = (ms?: number) => ms === undefined || !Number.isFinite(new Date(ms).getTime()) ? "时间暂缺" : new Date(ms).toLocaleString();
export const duration = (seconds?: number) => seconds === undefined ? "—" : seconds >= 3600 ? `${Math.floor(seconds / 3600)} 小时 ${Math.floor(seconds % 3600 / 60)} 分` : `${Math.floor(seconds / 60)} 分 ${Math.floor(seconds % 60)} 秒`;
export const outcome = (s: Stats) => s.wins === 1 && s.losses === 0 ? "胜利" : s.wins === 0 && s.losses === 1 ? "失败" : "结果未知";
export function ratios(s: Stats) {
  return {
    kd: s.deaths === 0 ? undefined : s.kills !== undefined && s.deaths !== undefined ? divide(s.kills, s.deaths) : s.kd,
    kpm: s.seconds === 0 ? undefined : s.kills !== undefined && s.seconds !== undefined ? divide(s.kills, s.seconds / 60) : s.kpm,
    winRate: s.wins !== undefined && s.losses !== undefined ? divide(s.wins, s.wins + s.losses) : s.winRate,
    accuracy: s.shots === 0 ? undefined : s.hits !== undefined && s.shots !== undefined ? divide(s.hits, s.shots) : s.accuracy,
    headshotRate: s.kills === 0 ? undefined : s.headshots !== undefined && s.kills !== undefined ? divide(s.headshots, s.kills) : s.headshotRate,
  };
}
