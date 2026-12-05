import { decimal, divide, duration, Equipment, Game, gameName, integer, outcome, percent, ratios, Report } from "./domain";
import { categoryName } from "./browse";
import { Metric } from "./presentation";

export type DetailTarget = { kind: "equipment"; item: Equipment; game: Game; scope: "lifetime" | "report" }
  | { kind: "report"; report: Report; game: Game; playerName: string };
export interface DetailRoute { target: DetailTarget; full: boolean }
export type DetailHistory = readonly DetailRoute[];
export type DetailAction = { type: "full" } | { type: "select"; target: DetailTarget } | { type: "back" };
/** Navigation within one modal; selecting a round weapon never creates another modal. */
export function detailNavigate(history: DetailHistory, action: DetailAction): DetailHistory {
  const current = history[history.length - 1];
  if (!current) return history;
  if (action.type === "back") return history.length > 1 ? history.slice(0, -1) : history;
  if (action.type === "full") return current.full ? history : [...history, { ...current, full: true }];
  return [...history, { target: action.target, full: false }];
}
export const detailTitle = (t: DetailTarget) => t.kind === "report" ? "对局详情" : t.item.kind === "vehicle" ? "载具详情" : "武器详情";
export const detailName = (t: DetailTarget) => t.kind === "report" ? `${t.report.mode} · ${t.report.map}` : t.item.name;
export function equipmentContext(t: Extract<DetailTarget, { kind: "equipment" }>) {
  return [t.item.category ? categoryName(t.item.category) : undefined, gameName(t.game), t.scope === "report" ? "本场" : "累计"].filter(Boolean).join(" · ");
}
const compactTime = (seconds?: number) => seconds === undefined ? "—" : seconds >= 3600 ? `${decimal(seconds / 3600, 1)} h` : seconds >= 60 ? `${decimal(seconds / 60, 1)} min` : `${integer(seconds)} s`;
export function detailMetrics(t: DetailTarget, full = false): Metric[] {
  const s = t.kind === "report" ? t.report.stats : t.item.stats, r = ratios(s);
  if (t.kind === "report") return [
    { label: "本场击杀", value: integer(s.kills) }, { label: "本场死亡", value: integer(s.deaths) },
    { label: "本场 K/D", value: decimal(r.kd) }, { label: "每分钟击杀", value: decimal(r.kpm) },
    { label: "本场时长", value: full ? duration(s.seconds) : compactTime(s.seconds) }, { label: "结果", value: outcome(s) },
    ...(full ? [{ label: "爆头数", value: integer(s.headshots) }, { label: "命中率", value: percent(r.accuracy) },
      { label: "爆头率", value: percent(r.headshotRate) }, { label: "助攻", value: integer(s.assists) },
      { label: "救援", value: integer(s.revives) }, { label: "夺取狗牌", value: integer(s.dogtags) }] : []),
  ];
  const base = [{ label: t.scope === "report" ? "本场击杀" : "总击杀", value: integer(s.kills) }, { label: "每分钟击杀", value: decimal(r.kpm) }];
  if (t.item.kind === "vehicle") return [...base, { label: "载具摧毁", value: integer(s.destroyed) }, { label: "使用时长", value: full ? duration(s.seconds) : compactTime(s.seconds) }];
  return [...base, { label: "命中率", value: percent(r.accuracy) }, { label: "爆头率", value: percent(r.headshotRate) },
    { label: "命中 / 击杀", value: decimal(divide(s.hits, s.kills)) }, { label: "持有时长", value: full ? duration(s.seconds) : compactTime(s.seconds) },
    ...(full ? [{ label: "爆头数", value: integer(s.headshots) }, { label: "命中次数", value: integer(s.hits) }, { label: "射击次数", value: integer(s.shots) }] : []),
  ];
}
/** Keep the non-scrolling card only where the reference layout fits. */
export function detailLayout(width: number, height: number, dynamicType: string) {
  return { full: width < 360 || height < 800 || !["xSmall", "small", "medium", "large"].includes(dynamicType),
    width: Math.min(width, 560), height: Math.round(height * 0.66) };
}
