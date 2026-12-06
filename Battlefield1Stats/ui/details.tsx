import * as S from "scripting";
import { Button, HStack, Image, Menu, Navigation, Picker, ProgressView, Spacer, Text, TextField, useEffect, useState, VStack } from "scripting";
import { Bundle, dateTime, decimal, duration, Equipment, gameName, integer, outcome, percent, profile, Query, ratios, Report, reports, selectEquipment } from "../core/domain";
import { className, equipmentSubtitle, metrics, recent, sourceName, topEquipment } from "../core/presentation";
import { bestClass, categoryName, equipmentList, EquipmentSort, reportList, ReportFilter, sumKnown, VehicleGroup } from "../core/browse";
import { CorePage, InfoPage, Trend } from "./profile-pages";
import { DetailHistory, DetailTarget, detailMetrics, equipmentContext } from "../core/detail";
import { DetailOverlay } from "./sheets";
import { DetailGrid } from "./detail-grid";
import { Session } from "../core/session";
import { Caption, Card, Context, DetailControls, DetailHeader, Empty, Heading, MetricGrid, Notice, Page, Pill, ReferenceCard, ReferenceGrid, ReferenceHeader, ReferenceHeading, ResponsiveRow, Row } from "./components";
import { useSession } from "./hooks";

export function EquipmentPage({ item, game = "bf1", scope = "lifetime", controls }: { item: Equipment; game?: Query["game"]; scope?: "lifetime" | "report"; controls: DetailControls }) {
  const target: DetailTarget = { kind: "equipment", item, game, scope };
  const title = item.kind === "vehicle" ? "载具详情" : "武器详情";
  return <Page title={title} surface header={context => <DetailHeader title={title} controls={controls} context={context} />} render={context => <S.Group>
    <Card theme={context.theme}><Text font="title2" fontWeight="bold">{item.name}</Text><Caption theme={context.theme}>{equipmentContext(target)}</Caption></Card>
    <Heading title="详细数据" theme={context.theme} />
    <DetailGrid context={context} values={detailMetrics(target, true)} full />
  </S.Group>} />;
}
export function ReportPage({ report, playerName, game, controls, onSelect }: { report: Report; playerName: string; game: Query["game"]; controls: DetailControls; onSelect?: (target: DetailTarget) => void }) {
  return <Page title="对局详情" surface header={context => <DetailHeader title="对局详情" controls={controls} context={context} />} render={context => <S.Group>
    <Card theme={context.theme}>
      <Caption theme={context.theme}>{`${playerName} · ${gameName(game)} · PC`}</Caption>
      <Text font="title2" fontWeight="bold">{`${report.mode} · ${report.map}`}</Text>
      <Caption theme={context.theme}>{dateTime(report.time)}</Caption>
      <Text font="subheadline">{report.server ?? "服务器信息暂缺"}</Text>
    </Card>
    <VStack alignment="leading" spacing={12}><Heading title="详细数据" theme={context.theme} /><DetailGrid context={context} values={detailMetrics({ kind: "report", report, playerName, game }, true)} full /></VStack>
    <VStack alignment="leading" spacing={12}><Heading title="单场装备" theme={context.theme} />
      {!report.equipment.length && <Empty title="暂无单场装备记录" theme={context.theme} />}
      {topEquipment(report.equipment).map(item => <DetailLink key={item.id} target={{ kind: "equipment", item, game, scope: "report" }} onSelect={onSelect}><Card theme={context.theme}><Row title={item.name} subtitle={equipmentSubtitle(item)} theme={context.theme} /></Card></DetailLink>)}
    </VStack>
  </S.Group>} />;
}
export function DetailLink({ target, children, onSelect }: { target: DetailTarget; children: any; onSelect?: (target: DetailTarget) => void }) {
  return <Button action={() => onSelect ? onSelect(target) : presentDetail(target)} buttonStyle="plain" accessibilityLabel={`查看${target.kind === "report" ? "对局" : target.scope === "report" ? "本场装备" : "装备"} ${target.kind === "report" ? target.report.map : target.item.name}`}>{children}</Button>;
}
// Construct a single modal only after a tap. Inactive rows must never mount
// detail navigation stacks, toolbars, effects or presentation preferences.
let detailPresented = false;
export async function presentDetail(target: DetailTarget) {
  if (detailPresented) return;
  detailPresented = true;
  try {
    await Navigation.present({ element: <PresentedDetail target={target} />, modalPresentationStyle: "overFullScreen" });
  } finally { detailPresented = false; }
}
export function PresentedDetail({ target, initialHistory }: { target: DetailTarget; initialHistory?: DetailHistory }) {
  const dismiss = Navigation.useDismiss();
  return <DetailOverlay target={target} initialHistory={initialHistory} onClose={dismiss} renderFull={(value, onBack, onClose, select) => {
      const controls = { onBack, onClose };
      return value.kind === "report" ? <ReportPage report={value.report} game={value.game} playerName={value.playerName} controls={controls} onSelect={select} /> : <EquipmentPage item={value.item} game={value.game} scope={value.scope} controls={controls} />;
  }} />;
}
export function Select({ title, value, choices, onChanged, context }: { title: string; value: string; choices: { value: string; label: string }[]; onChanged: (value: string) => void; context: Context }) {
  return <Picker title={title} label={<Text font={12} lineLimit={1} foregroundStyle={context.theme.accent}>{choices.find(c => c.value === value)?.label ?? title}</Text>} value={value} onChanged={onChanged} pickerStyle="menu" fixedSize={{ horizontal: true, vertical: false }} frame={{ minWidth: title === "排序" ? 110 : 100, minHeight: 44 }}>{choices.map(c => <Text key={c.value} tag={c.value}>{c.label}</Text>)}</Picker>;
}
export function EquipmentCard({ item, context, rank, overview = false }: { item: Equipment; context: Context; rank?: number; overview?: boolean }) {
  const r = ratios(item.stats), vehicle = item.kind === "vehicle";
  return <ReferenceCard theme={context.theme}>
    <ResponsiveRow context={context}><VStack alignment="leading" spacing={5}><Text font={context.large ? "headline" : overview ? 18 : vehicle ? 16 : 17} fontWeight="bold">{item.name}</Text>{!overview && !vehicle && <Text font={11} foregroundStyle={context.theme.textSecondary}>{categoryName(item.category)}</Text>}</VStack><Spacer />{rank !== undefined ? <Text font={12} fontWeight="semibold" padding={{ horizontal: 15, vertical: 9 }} foregroundStyle={rank === 1 ? context.theme.onAccent : context.theme.textSecondary} background={{ style: rank === 1 ? context.theme.accentFill : context.theme.surface, shape: { type: "rect", cornerRadius: 16 } }}>{`#${rank}`}</Text> : !overview && <Text font={20} foregroundStyle={context.theme.accent}>↗</Text>}</ResponsiveRow>
    {(overview || vehicle) && <Text font={context.large ? "footnote" : 12} foregroundStyle={context.theme.textSecondary}>{`${categoryName(item.category)} · ${overview ? `${integer(item.stats.kills)} 击杀` : duration(item.stats.seconds)}`}</Text>}
    {overview ? <Text font={context.large ? "footnote" : 12} fontWeight="bold" foregroundStyle={context.theme.accent}>{`KPM ${decimal(r.kpm)} · ${vehicle ? `摧毁 ${integer(item.stats.destroyed)}` : `命中率 ${percent(r.accuracy)}`}`}</Text> : <ResponsiveRow context={context} spacing={6}><Text font={context.large ? "footnote" : 13} fontWeight="semibold">{`${integer(item.stats.kills)} 击杀`}</Text><Spacer /><Text font={context.large ? "footnote" : 12} foregroundStyle={context.theme.accent}>{`${decimal(r.kpm)} KPM`}</Text>{!vehicle && <S.Group><Spacer /><Text font={context.large ? "footnote" : 11} foregroundStyle={context.theme.textSecondary}>{`${percent(r.accuracy)} 命中`}</Text></S.Group>}</ResponsiveRow>}
  </ReferenceCard>;
}
export function CollectionPage({ bundle, kind, onRetry }: { bundle: Bundle; kind: "weapons" | "vehicles" | "reports"; onRetry?: () => void }) {
  const [limit, setLimit] = useState(30), [search, setSearch] = useState(""), [category, setCategory] = useState(""), [vehicle, setVehicle] = useState<VehicleGroup>("all"), [sort, setSort] = useState<EquipmentSort>("kills"), [filter, setFilter] = useState<ReportFilter>({});
  useEffect(() => setLimit(30), [search, category, vehicle, sort, filter]);
  const all = kind === "reports" ? [] : selectEquipment(bundle, kind).items;
  const failures = bundle.issues.filter(i => kind === "reports" ? i.source === "2788" : !all.length || i.source === selectEquipment(bundle, kind).source);
  const rounds = reports(bundle), list = kind === "reports" ? reportList(rounds, { ...filter, text: search }) : equipmentList(all, { text: search, category: category || undefined, vehicle, sort });
  const title = kind === "reports" ? "对局记录" : kind === "vehicles" ? "载具统计" : "武器统计", summary = recent(bundle);
  const choices = (items: string[], first: string) => [{ value: "", label: first }, ...[...new Set(items)].map(v => ({ value: v, label: v }))];
  return <Page title={title} reference render={context => <S.Group>
    <ReferenceHeader title={title} subtitle={`${profile(bundle).identity.name} · ${bundle.query.game.toUpperCase()} · PC`} context={context} />
    {failures.length > 0 && <Notice title={kind === "reports" ? bundle.sources["2788"] ? "更新失败，正在显示缓存" : "对局记录暂不可用" : "部分数据暂不可用"} detail={failures.map(i => i.message).join("\n")} theme={context.theme} action={onRetry} />}
    {kind === "vehicles" && <ResponsiveRow context={context} spacing={8}><Pill title="全部" selected={vehicle === "all"} context={context} action={() => setVehicle("all")} /><Spacer /><Pill title="坦克" selected={vehicle === "tank"} context={context} action={() => setVehicle("tank")} /><Spacer /><Pill title="飞机" selected={vehicle === "plane"} context={context} action={() => setVehicle("plane")} /><Spacer /><Pill title="其他" selected={vehicle === "other"} context={context} action={() => setVehicle("other")} /></ResponsiveRow>}
    {kind !== "weapons" && <ReferenceCard theme={context.theme}><Caption theme={context.theme}>{kind === "reports" ? "近期对局摘要" : "载具战绩概览"}</Caption><ResponsiveRow context={context}><VStack alignment="leading" spacing={5}><Text font={28} fontWeight="bold">{kind === "reports" ? bundle.sources["2788"] ? integer(summary.count) : "—" : integer(sumKnown(all, "kills"))}</Text><Caption theme={context.theme}>{kind === "reports" ? "记录数" : "载具总击杀"}</Caption></VStack><Spacer /><VStack alignment="leading" spacing={5}><Text font={28} fontWeight="bold" foregroundStyle={context.theme.accent}>{kind === "reports" ? summary.metrics[1]!.value : integer(sumKnown(all, "destroyed"))}</Text><Caption theme={context.theme}>{kind === "reports" ? "合计 K/D" : "摧毁载具"}</Caption></VStack></ResponsiveRow>{kind === "reports" && <Caption theme={context.theme}>{bundle.sources["2788"] ? `最近 ${summary.count} 条可用记录 · 2788` : "对局记录暂未提供"}</Caption>}</ReferenceCard>}
    <TextField title={kind === "reports" ? "搜索对局" : kind === "vehicles" ? "搜索载具" : "搜索武器"} prompt={kind === "reports" ? "地图、模式或服务器" : "名称或类别"} value={search} onChanged={setSearch} textInputAutocapitalization="never" autocorrectionDisabled padding={12} background={{ style: context.theme.surface, shape: { type: "rect", cornerRadius: 22 } }} />
    <ResponsiveRow context={context} spacing={8}><Text font={19} fontWeight="bold">{kind === "reports" ? "对局列表" : kind === "vehicles" ? "常用载具" : "武器"}</Text><Spacer />
      {kind === "reports" ? <S.Group><Menu title="筛选" font={12} foregroundStyle={context.theme.accent}>
        <Select title="模式" value={filter.mode ?? ""} choices={choices(rounds.map(r => r.mode), "全部模式")} onChanged={mode => setFilter(f => ({ ...f, mode: mode || undefined }))} context={context} />
        <Select title="地图" value={filter.map ?? ""} choices={choices(rounds.map(r => r.map), "全部地图")} onChanged={map => setFilter(f => ({ ...f, map: map || undefined }))} context={context} />
        <Select title="结果" value={filter.result ?? ""} choices={choices(["胜利", "失败", "结果未知"], "全部结果")} onChanged={result => setFilter(f => ({ ...f, result: result || undefined }))} context={context} />
        <Select title="时间" value={String(filter.days ?? 0)} choices={[{ value: "0", label: "全部时间" }, { value: "7", label: "最近 7 天" }, { value: "30", label: "最近 30 天" }]} onChanged={value => setFilter(f => ({ ...f, days: Number(value) || undefined }))} context={context} />
      </Menu><Select title="排序" value={filter.sort ?? "newest"} choices={[{ value: "newest", label: "时间倒序" }, { value: "oldest", label: "时间正序" }, { value: "kills", label: "按击杀排序" }]} onChanged={value => setFilter(f => ({ ...f, sort: value as ReportFilter["sort"] }))} context={context} /></S.Group> : <S.Group>
        {kind === "weapons" && <Select title="类别" value={category} choices={[{ value: "", label: "全部类别" }, ...[...new Set(all.flatMap(x => x.category ? [x.category] : []))].map(v => ({ value: v, label: categoryName(v) }))]} onChanged={setCategory} context={context} />}
        <Select title="排序" value={sort} choices={[{ value: "kills", label: "按击杀排序" }, { value: "kpm", label: "按 KPM 排序" }, { value: "time", label: "按时长排序" }, { value: "name", label: "按名称排序" }]} onChanged={value => setSort(value as EquipmentSort)} context={context} />
      </S.Group>}
    </ResponsiveRow>
    {!list.length && !failures.length && <ReferenceCard theme={context.theme}><Text font="headline">{(kind === "reports" ? rounds.length : all.length) ? "没有符合条件的记录" : "暂无记录"}</Text><Button title="重置筛选" action={() => { setSearch(""); setCategory(""); setVehicle("all"); setSort("kills"); setFilter({}); }} buttonStyle="plain" foregroundStyle={context.theme.accent} /></ReferenceCard>}
    {list.slice(0, limit).map((item, index) => kind === "reports" ? <ReportLink key={item.id} report={item as Report} bundle={bundle} context={context} /> : <DetailLink key={item.id} target={{ kind: "equipment", item: item as Equipment, game: bundle.query.game, scope: "lifetime" }}><EquipmentCard item={item as Equipment} context={context} rank={kind === "weapons" ? index + 1 : undefined} /></DetailLink>)}
    {list.length > limit && <Button title={`显示更多（剩余 ${list.length - limit}）`} action={() => setLimit(n => n + 30)} frame={{ minHeight: 44 }} />}
  </S.Group>} />;
}
export function ReportLink({ report, bundle, context, overview = false }: { report: Report; bundle: Bundle; context: Context; overview?: boolean }) {
  return <DetailLink target={{ kind: "report", report, playerName: profile(bundle).identity.name, game: bundle.query.game }}><ReferenceCard theme={context.theme}>
    <ResponsiveRow context={context}><Text font={context.large ? "headline" : overview ? 18 : 16} fontWeight="bold">{overview ? report.map : `${report.mode} · ${report.map}`}</Text><Spacer />{!overview && <Text font={20} foregroundStyle={context.theme.accent}>↗</Text>}</ResponsiveRow>
    <Text font={context.large ? "footnote" : overview ? 12 : 11} foregroundStyle={context.theme.textSecondary}>{overview ? dateTime(report.time) : `${dateTime(report.time)} · ${outcome(report.stats)}`}</Text>
    {overview ? <Text font={context.large ? "footnote" : 12} fontWeight="bold" foregroundStyle={context.theme.accent}>{`${integer(report.stats.kills)} / ${integer(report.stats.deaths)} · KPM ${decimal(ratios(report.stats).kpm)}`}</Text> : <ResponsiveRow context={context}><Text font={12} fontWeight="semibold">{`${integer(report.stats.kills)} / ${integer(report.stats.deaths)}`}</Text><Spacer /><Text font={12} fontWeight="semibold" foregroundStyle={context.theme.accent}>{`KPM ${decimal(ratios(report.stats).kpm)}`}</Text></ResponsiveRow>}
  </ReferenceCard></DetailLink>;
}
export function PlayerPage({ session, query }: { session: Session; query: Query }) {
  useSession(session);
  useEffect(() => { void session.query(query); }, [query.name, query.game]);
  const view = session.forQuery(query), bundle = view.data;
  const [collection, setCollection] = useState<"weapons" | "vehicles" | "reports" | "core" | "info" | null>(null);
  const [equipment, setEquipment] = useState<"weapons" | "vehicles">("weapons"), [notice, setNotice] = useState<string | undefined>();
  const primary = bundle ? profile(bundle) : undefined;
  return <Page title="玩家档案" reference destination={{ isPresented: collection !== null, onChanged: (show: boolean) => { if (!show) setCollection(null); }, content: bundle && collection ? collection === "core" ? <CorePage bundle={bundle} /> : collection === "info" ? <InfoPage bundle={bundle} /> : <CollectionPage key={collection} bundle={bundle} kind={collection} onRetry={() => { void session.retryIssues(query); }} /> : <Text children="" /> }} render={context => <S.Group>
    <ReferenceHeader title="玩家档案" subtitle={`${query.game.toUpperCase()} · PC`} context={context} actions={<Menu label={<Image systemName="ellipsis" foregroundStyle={context.theme.accent} frame={{ width: 44, height: 44 }} />} accessibilityLabel="玩家操作">
      <Button title="刷新" systemImage="arrow.clockwise" action={() => { void session.query(query, true); }} disabled={view.loading} />
      {view.player && <Button title={session.db.favorites.includes(view.player.key) ? "取消收藏" : "收藏玩家"} systemImage={session.db.favorites.includes(view.player.key) ? "star.fill" : "star"} action={() => setNotice(session.favorite(view.player!.key))} />}
      <Button title="玩家资料" systemImage="person.crop.circle" action={() => setCollection("info")} disabled={!bundle} />
    </Menu>} />
    <ReferenceCard theme={context.theme}>
      <ResponsiveRow context={context}><VStack alignment="leading" spacing={6}><Text font={context.large ? "title2" : 23} fontWeight="bold">{primary?.identity.name ?? query.name}</Text><Text font={context.large ? "footnote" : 12} foregroundStyle={context.theme.textSecondary}>{`Lv.${integer(primary?.stats.rank)} · PC`}</Text></VStack><Spacer /><Text font={13} fontWeight="bold" foregroundStyle={context.theme.accent}>{query.game.toUpperCase()}</Text></ResponsiveRow>
      <Text font={13} fontWeight="bold" foregroundStyle={context.theme.accent}>{primary ? `${bestClass(primary) ? className(bestClass(primary)!) : "—"} · ${sourceName(bundle!)}` : "—"}</Text>
      <ResponsiveRow context={context}><VStack alignment="leading" spacing={4}><Text font={23} fontWeight="bold">{integer(primary?.stats.kills)}</Text><Text font={11} foregroundStyle={context.theme.textSecondary}>累计击杀</Text></VStack><Spacer /><VStack alignment="leading" spacing={4}><Text font={23} fontWeight="bold">{primary?.stats.seconds === undefined ? "—" : `${decimal(primary.stats.seconds / 3600, 1)} h`}</Text><Text font={11} foregroundStyle={context.theme.textSecondary}>游戏时长</Text></VStack></ResponsiveRow>
    </ReferenceCard>
    {view.loading && <Card theme={context.theme}><ProgressView /><Text>{bundle ? "正在更新" : "正在查询"}</Text></Card>}
    {!!view.error && <Notice title={bundle ? "更新失败，正在显示缓存" : view.error} detail={bundle ? view.error : "请检查玩家 ID、所选游戏或网络后重试"} theme={context.theme} error action={() => { void session.query(query, true); }} />}
    {!!(notice || session.storageError) && <Notice title={notice ?? session.storageError!} theme={context.theme} action={session.storageError ? () => { session.retrySave(); setNotice(session.storageError); } : undefined} />}
    {bundle && primary && <S.Group>
      {bundle.issues.length > 0 && <Notice title="部分数据暂不可用" detail={bundle.issues.map(issue => `${issue.source === "gametools" ? "GameTools" : "2788"}：${issue.message}`).join("\n")} theme={context.theme} action={() => { void session.retryIssues(query); }} />}
      <ReferenceHeading title="核心战绩" context={context} action={() => setCollection("core")} />
      <ReferenceGrid context={context} values={metrics(primary.stats).map(m => ({ ...m, label: m.label === "K/D" ? "K / D" : m.label === "KPM" ? "K / PM" : m.label }))} footnote={sourceName(bundle)} />
      <ReferenceHeading title="近期表现" context={context} action={() => setCollection("reports")} />
      <Trend bundle={bundle} context={context} />
      <ResponsiveRow context={context} spacing={10}><Pill title="武器" selected={equipment === "weapons"} context={context} action={() => setEquipment("weapons")} /><Spacer /><Pill title="载具" selected={equipment === "vehicles"} context={context} action={() => setEquipment("vehicles")} /><Spacer /><Button title="查看全部" action={() => setCollection(equipment)} buttonStyle="plain" font={12} foregroundStyle={context.theme.accent} /></ResponsiveRow>
      {!selectEquipment(bundle, equipment).items.length && <Empty title={equipment === "weapons" ? "暂无武器记录" : "暂无载具记录"} theme={context.theme} />}
      {topEquipment(selectEquipment(bundle, equipment).items).slice(0, 5).map(item => <DetailLink key={item.id} target={{ kind: "equipment", item, game: query.game, scope: "lifetime" }}><EquipmentCard item={item} context={context} overview /></DetailLink>)}
      <ReferenceHeading title="最近对局" context={context} action={() => setCollection("reports")} />
      {!reports(bundle).length && <Empty title={bundle.sources["2788"] ? "暂无对局记录" : "对局记录暂不可用"} theme={context.theme} />}
      {reports(bundle).slice(0, 5).map(report => <ReportLink key={report.id} report={report} bundle={bundle} context={context} overview />)}
    </S.Group>}
  </S.Group>} />;
}
