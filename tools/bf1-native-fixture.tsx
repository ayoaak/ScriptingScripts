// Synthetic, offline native verification entry. Never bundled with the app.
import * as S from "scripting";
import { Navigation, NavigationStack, Script, ScrollViewProxy, ScrollViewReader, Text, VStack, useEffect } from "scripting";
import { Bundle, Equipment, Game, QueryError, Report, Snapshot } from "../Battlefield1Stats/core/domain";
import { DetailHistory, DetailTarget } from "../Battlefield1Stats/core/detail";
import { Session } from "../Battlefield1Stats/core/session";
import { App, HomePage, MinePage, OnlinePage } from "../Battlefield1Stats/ui/app";
import { CollectionPage, PlayerPage, PresentedDetail, presentDetail } from "../Battlefield1Stats/ui/details";
import { CorePage, InfoPage } from "../Battlefield1Stats/ui/profile-pages";
const time = 1796500800000;
const weapon: Equipment = { id: "demo-weapon", name: "Demo Rifle", kind: "weapon", category: "Rifle", stats: { kills: 992, headshots: 75, hits: 4513, shots: 22610, seconds: 38160 } };
const vehicle: Equipment = { id: "demo-vehicle", name: "Demo Tank", kind: "vehicle", category: "Tank", stats: { kills: 480, destroyed: 90, seconds: 15000 } };
const roundWeapon: Equipment = { ...weapon, id: "demo-round-weapon", name: "Demo Round Rifle", stats: { kills: 7, hits: 28, shots: 80, headshots: 1, seconds: 300 } };
const report: Report = { id: "demo-report", map: "法乌克斯要塞", mode: "征服", server: "Demo Server · Long server name for wrapping verification", time, stats: { kills: 20, deaths: 9, seconds: 503, wins: 0, losses: 1, headshots: 1, hits: 30, shots: 90, assists: 0, revives: 0, dogtags: 0 }, equipment: [roundWeapon] };
export function fixture(game: Game = "bf1", empty = false): Bundle {
  const identity = { name: "DemoPlayer", personaId: "100000001", userId: "100000002" };
  const common: Omit<Snapshot, "source"> = { identity, fetchedAt: time, stats: { rank: 72, kills: 5413, deaths: 3400, seconds: 150000, wins: 120, losses: 80, rounds: 200, hits: 5000, shots: 25000, headshots: 500, assists: 40, revives: 8, heals: 90, repairs: 10, dogtags: 12, spm: 450, squadScore: 8000, awardScore: 3000, bonusScore: 2000 }, weapons: empty ? [] : Array.from({ length: 36 }, (_, i) => ({ ...weapon, id: `demo-weapon-${i}`, name: i ? `Demo Rifle ${i + 1}` : weapon.name })), vehicles: empty ? [] : [vehicle], reports: [], progress: [{ name: "Weapons", current: 12, total: 40 }, { name: "Dog tags", current: 4, total: 80 }, { name: "Medals", current: 3, total: 34 }], classes: [{ name: "Assault", kills: 2000, score: 9000, seconds: 8000 }], formerNames: ["PreviousDemo"], formerNameHistory: [{ name: "PreviousDemo", time }], platoons: [{ name: "Demo Platoon", tag: "DEMO" }], modes: [{ name: "Conquest", wins: 12, losses: 8, score: 2000 }] };
  return { query: { name: identity.name, game, platform: "pc" }, profileSource: "gametools", sources: { gametools: { ...common, source: "gametools" }, "2788": { ...common, source: "2788", reports: empty ? [] : Array.from({ length: 36 }, (_, i) => ({ ...report, id: `demo-report-${i}`, time: time - i * 86400000 })) } }, fetchedAt: time, issues: [] };
}
export const nativeCases = ["app", "home", "mine", "online", "player", "core", "info", "weapons", "vehicles", "reports", "weapon-sheet", "vehicle-sheet", "report-sheet", "weapon-full", "vehicle-full", "report-full", "round-weapon", "home-empty", "mine-empty", "player-error", "weapons-empty", "vehicles-empty", "reports-empty", "player-partial"];
function Ready({ children }: { children: any }) {
  useEffect(() => { const timer = setTimeout(() => console.log("BF_VERIFY_READY"), 800); return () => clearTimeout(timer); }, []);
  return children;
}
function SheetHost({ target, bundle }: { target: DetailTarget; bundle: Bundle }) {
  useEffect(() => { void presentDetail(target); }, []);
  return <NavigationStack><CollectionPage bundle={bundle} kind={target.kind === "report" ? "reports" : target.item.kind === "vehicle" ? "vehicles" : "weapons"} /></NavigationStack>;
}
function ScrollEnd({ proxy, title, children }: { proxy: ScrollViewProxy; title: string; children: any }) {
  useEffect(() => { const timer = setTimeout(() => proxy.scrollTo(`bf-page-content:${title}`, "bottom"), 400); return () => clearTimeout(timer); }, []);
  return children;
}
export type FixtureParameters = { page?: string; game?: Game; dark?: boolean; large?: boolean; inlineSheet?: boolean; scrollToEnd?: boolean };
export async function prepareCase(parameters: FixtureParameters) {
  const page = parameters.page ?? "app", bundle = fixture(parameters.game ?? "bf1", page.endsWith("-empty"));
  if (page === "player-partial") bundle.issues = [{ source: "2788", kind: "network", message: "验证样例：暂时无法连接" }];
  const session = new Session({ player: async () => { if (page === "player-error") throw new QueryError("network", "验证样例：连接失败"); return bundle; }, online: async game => ({ game, soldiers: 6185, servers: 172, fetchedAt: time }) }, { get: () => null, set: () => true }, () => time);
  if (!page.endsWith("-empty")) { await session.query(bundle.query); if (session.view.player) session.favorite(session.view.player.key); }
  await session.refreshOnline(bundle.query.game);
  const noop = () => {};
  let element: any;
  const kind = page.startsWith("vehicle") ? "vehicle" : page.startsWith("report") ? "report" : "weapon";
  const target: DetailTarget = kind === "report" ? { kind: "report", report, game: bundle.query.game, playerName: "DemoPlayer" } : { kind: "equipment", item: kind === "vehicle" ? vehicle : page === "round-weapon" ? roundWeapon : weapon, scope: page === "round-weapon" ? "report" : "lifetime", game: bundle.query.game };
  if (page.endsWith("-sheet")) element = parameters.inlineSheet ? <S.ZStack><NavigationStack><CollectionPage bundle={bundle} kind={kind === "report" ? "reports" : kind === "vehicle" ? "vehicles" : "weapons"} /></NavigationStack><PresentedDetail target={target} /></S.ZStack> : <SheetHost target={target} bundle={bundle} />;
  else if (page.endsWith("-full") || page === "round-weapon") {
    const previous: DetailTarget = { kind: "report", report, game: bundle.query.game, playerName: "DemoPlayer" };
    const initialHistory: DetailHistory = page === "round-weapon" ? [{ target: previous, full: false }, { target, full: false }] : [{ target, full: page.endsWith("-full") }];
    element = <PresentedDetail target={target} initialHistory={initialHistory} />;
  } else if (page === "app") element = <App session={session} />;
  else element = <NavigationStack>{page.startsWith("home") ? <HomePage session={session} /> : page.startsWith("mine") ? <MinePage session={session} /> : page === "online" ? <OnlinePage session={session} game={bundle.query.game} /> : page === "core" ? <CorePage bundle={bundle} /> : page === "info" ? <InfoPage bundle={bundle} /> : page.startsWith("weapons") || page.startsWith("vehicles") || page.startsWith("reports") ? <CollectionPage bundle={bundle} kind={page.split("-")[0] as "weapons" | "vehicles" | "reports"} onRetry={noop} /> : <PlayerPage session={session} query={bundle.query} />}</NavigationStack>;
  const titles: Record<string, string> = { home: "Battlefield Intel", mine: "我的", player: "玩家档案", core: "核心战绩", info: "玩家资料", weapons: "武器统计", vehicles: "载具统计", reports: "对局记录", "weapon-full": "武器详情", "vehicle-full": "载具详情", "report-full": "对局详情" };
  const content = element;
  if (parameters.scrollToEnd && titles[page]) element = <ScrollViewReader>{proxy => <ScrollEnd proxy={proxy} title={titles[page]!}>{content}</ScrollEnd>}</ScrollViewReader>;
  return { session, element: <VStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }} preferredColorScheme={parameters.dark ? "dark" : "light"} dynamicTypeSize={parameters.large ? "accessibility3" : "large"}><Ready>{element}</Ready></VStack> };
}
export async function main() {
  const parameters = Script.queryParameters as FixtureParameters;
  if (!parameters.page) { console.log("BF_VERIFY_IDLE"); Script.exit("BF_VERIFY_IDLE"); return; }
  const {session, element} = await prepareCase(parameters);
  try { await Navigation.present({element, modalPresentationStyle: "fullScreen"}); }
  finally { session.dispose(); Script.exit(); }
}
