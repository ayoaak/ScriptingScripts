import { divide, Equipment, Progress, outcome, ratios, Report, Snapshot } from "./domain";
export type EquipmentSort = "kills" | "kpm" | "time" | "name";
export type VehicleGroup = "all" | "tank" | "plane" | "other";
export const categoryName = (name?: string) => ({ "Field kit": "精英套装", "Self-loading rifle": "半自动步枪", "Standard issue rifles": "制式步枪", "Tanker/pilot": "载具兵武器", Smg: "冲锋枪", Lmg: "轻机枪", Rifle: "步枪", Shotgun: "霰弹枪", Sidearm: "手枪", Melee: "近战武器", Gadget: "配备", Grenade: "手榴弹", "Heavy tank": "重型坦克", "Assault tank": "突击坦克", "Light tank": "轻型坦克", Fighter: "战斗机", Bomber: "轰炸机", "Attack plane": "攻击机", Horse: "骑兵", "步槍": "步枪", "衝鋒槍": "冲锋枪", "配備": "配备", "載具": "载具", "手榴彈": "手榴弹", "佩槍": "手枪", "近戰武器": "近战武器" }[name ?? ""] ?? name ?? "未分类");
export function vehicleGroup(item: Equipment): VehicleGroup {
  const type = (item.category ?? "").toLowerCase();
  if (/tank|坦克/.test(type)) return "tank";
  if (/plane|fighter|bomber|飞机|飛機|战斗机|轰炸机/.test(type)) return "plane";
  return "other";
}
const descending = (a?: number, b?: number) => a === undefined ? b === undefined ? 0 : 1 : b === undefined ? -1 : b - a;
export function equipmentList(items: Equipment[], filter: { text?: string; category?: string; vehicle?: VehicleGroup; sort?: EquipmentSort } = {}) {
  const term = filter.text?.trim().toLocaleLowerCase();
  return items.filter(item => (!term || `${item.name} ${item.category ?? ""} ${categoryName(item.category)}`.toLocaleLowerCase().includes(term)) && (!filter.category || item.category === filter.category) && (!filter.vehicle || filter.vehicle === "all" || vehicleGroup(item) === filter.vehicle)).sort((a, b) => filter.sort === "name" ? a.name.localeCompare(b.name) : filter.sort === "kpm" ? descending(ratios(a.stats).kpm, ratios(b.stats).kpm) : filter.sort === "time" ? descending(a.stats.seconds, b.stats.seconds) : descending(a.stats.kills, b.stats.kills));
}
export interface ReportFilter { text?: string; map?: string; mode?: string; result?: string; days?: number; sort?: "newest" | "oldest" | "kills" }
export function reportList(items: Report[], filter: ReportFilter = {}, now = Date.now()) {
  const term = filter.text?.trim().toLocaleLowerCase();
  return items.filter(item => (!term || `${item.map} ${item.mode} ${item.server ?? ""}`.toLocaleLowerCase().includes(term)) && (!filter.map || item.map === filter.map) && (!filter.mode || item.mode === filter.mode) && (!filter.result || outcome(item.stats) === filter.result) && (!filter.days || item.time !== undefined && item.time <= now && item.time >= now - filter.days * 86400000)).sort((a, b) => filter.sort === "kills" ? descending(a.stats.kills, b.stats.kills) : filter.sort === "oldest" ? a.time === undefined ? b.time === undefined ? 0 : 1 : b.time === undefined ? -1 : a.time - b.time : descending(a.time, b.time));
}
export function progressValue(item?: Progress) { const fraction = divide(item?.current, item?.total); return fraction === undefined ? undefined : Math.min(1, Math.max(0, fraction)); }
export function progression(snapshot: Snapshot, name: "Weapons" | "Dog tags" | "Medals") { return snapshot.progress.find(item => item.name.toLowerCase() === name.toLowerCase()); }
export function bestClass(snapshot: Snapshot) { return snapshot.bestClass ?? [...snapshot.classes].filter(c => (c.kills ?? 0) > 0).sort((a, b) => descending(a.kills, b.kills))[0]?.name; }
/** Seven local calendar days ending on the latest available report. Uncovered days stay unknown. */
export function recentDays(items: Report[]) {
  const dated = items.filter((r): r is Report & { time: number } => r.time !== undefined && Number.isFinite(new Date(r.time).getTime()));
  if (!dated.length) return [];
  const end = new Date(dated.reduce((max, r) => Math.max(max, r.time), 0)); end.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const start = new Date(end); start.setDate(start.getDate() - 6 + i); const next = new Date(start); next.setDate(next.getDate() + 1);
    const records = dated.filter(r => r.time >= start.getTime() && r.time < next.getTime());
    return { time: start.getTime(), label: "日一二三四五六"[start.getDay()]!, count: records.length, kills: records.length && records.every(r => r.stats.kills !== undefined) ? records.reduce((n, r) => n + r.stats.kills!, 0) : undefined };
  });
}
export const sumKnown = (items: Equipment[], field: "kills" | "destroyed") => items.length && items.every(x => x.stats[field] !== undefined) ? items.reduce((n, x) => n + x.stats[field]!, 0) : undefined;

export const modeName = (name: string) => ({ Conquest: "征服", "Team deathmatch": "团队死斗", Rush: "突袭", Domination: "抢攻", "Shock operations": "闪击行动", "War pigeons": "战鸽", Operations: "行动模式", Frontlines: "前线" }[name] ?? name);
