import { Bundle, dateTime, decimal, divide, duration, Equipment, integer, outcome, percent, profile, ratios, Report, reports, Stats } from "./domain";
import { categoryName } from "./browse";
export interface Metric { label: string; value: string }
export function metrics(stats: Stats, scope: "lifetime" | "report" | "equipment" = "lifetime", vehicle = false): Metric[] {
  const r = ratios(stats);
  if (scope === "equipment") return [{ label: "击杀", value: integer(stats.kills) }, { label: "使用时长", value: duration(stats.seconds) }, { label: "KPM", value: decimal(r.kpm) }, ...(vehicle ? [{ label: "摧毁", value: integer(stats.destroyed) }] : [{ label: "爆头数", value: integer(stats.headshots) }, { label: "命中率", value: percent(r.accuracy) }, { label: "爆头率", value: percent(r.headshotRate) }])];
  return scope === "report" ? [{ label: "本场击杀", value: integer(stats.kills) }, { label: "本场死亡", value: integer(stats.deaths) }, { label: "K/D", value: decimal(r.kd) }, { label: "KPM", value: decimal(r.kpm) }, { label: "本场时长", value: duration(stats.seconds) }, { label: "结果", value: outcome(stats) }] : [{ label: "K/D", value: decimal(r.kd) }, { label: "KPM", value: decimal(r.kpm) }, { label: "胜率", value: percent(r.winRate) }, { label: "命中率", value: percent(r.accuracy) }];
}
export function recent(bundle: Bundle) {
  const list = reports(bundle).slice(0, 20);
  const sum = (key: keyof Stats) => list.length && list.every(r => r.stats[key] !== undefined) ? list.reduce((n, r) => n + r.stats[key]!, 0) : undefined;
  const wins = list.filter(r => outcome(r.stats) === "胜利").length, losses = list.filter(r => outcome(r.stats) === "失败").length;
  return { count: list.length, range: list.length ? `${dateTime(list[list.length - 1]?.time)} — ${dateTime(list[0]?.time)}` : "暂无时间范围", metrics: [{ label: "记录数", value: integer(list.length) }, { label: "合计 K/D", value: decimal(divide(sum("kills"), sum("deaths"))) }, { label: "合计 KPM", value: decimal(divide(sum("kills"), sum("seconds") === undefined ? undefined : sum("seconds")! / 60)) }, { label: "明确赛果胜率", value: percent(divide(wins, wins + losses)) }], unknown: list.length - wins - losses };
}
export const topEquipment = (items: Equipment[]) => [...items].sort((a, b) => (b.stats.kills ?? -1) - (a.stats.kills ?? -1));
export const equipmentSubtitle = (item: Equipment) => `${item.category ? categoryName(item.category) : item.kind === "vehicle" ? "载具" : "装备"} · ${integer(item.stats.kills)} 击杀 · ${decimal(ratios(item.stats).kpm)} KPM`;
export const reportSubtitle = (r: Report) => `${integer(r.stats.kills)} / ${integer(r.stats.deaths)} · ${outcome(r.stats)}`;
export const progressName = (name: string) => ({ Weapons: "武器汇总", Vehicles: "载具汇总", Codex: "百科汇总", "Dog tags": "狗牌汇总", Medals: "勋章汇总" }[name] ?? name);
export const className = (name: string) => ({ Assault: "突击兵", Medic: "医疗兵", Support: "支援兵", Scout: "侦察兵", Recon: "侦察兵", Pilot: "飞行员", Tanker: "坦克兵", Cavalry: "骑兵" }[name] ?? name);
export const sourceName = (bundle: Bundle) => profile(bundle).source === "gametools" ? "GameTools" : "2788";
