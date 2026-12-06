import * as S from "scripting";
import { Button, HStack, Picker, ProgressView, Spacer, Text, useState, VStack } from "scripting";
import { Bundle, dateTime, decimal, divide, integer, percent, profile, ratios, reports } from "../core/domain";
import { bestClass, modeName, progression, progressValue, recentDays } from "../core/browse";
import { className, sourceName } from "../core/presentation";
import { Caption, Context, Empty, Page, ReferenceCard, ReferenceGrid, ReferenceHeader, ReferenceHeading, ResponsiveRow } from "./components";
const sub = (bundle: Bundle) => `${profile(bundle).identity.name} · ${bundle.query.game.toUpperCase()} · PC`;
const shortDate = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };

export function Trend({ bundle, context }: { bundle: Bundle; context: Context }) {
  const days = recentDays(reports(bundle));
  if (!days.length) return <Empty title="暂无近期表现" detail="暂无带有时间的对局记录" theme={context.theme} />;
  const max = Math.max(1, ...days.map(d => d.kills ?? 0)), width = Math.min(28, (context.width - 38 - 6 * 12) / 7);
  return <ReferenceCard theme={context.theme}>
    <HStack><Text font={context.large ? "headline" : 15} fontWeight="bold">击杀趋势</Text><Spacer /><Text font={context.large ? "footnote" : 12} foregroundStyle={context.theme.accent}>{`${shortDate(days[0]!.time)}—${shortDate(days[6]!.time)}`}</Text></HStack>
    {context.large ? <VStack alignment="leading" spacing={8}>{days.map(d => <Text key={d.time} font="body">{`${shortDate(d.time)}：${integer(d.kills)} 击杀`}</Text>)}</VStack> : <HStack alignment="bottom" spacing={0} frame={{ maxWidth: "infinity" }}>{days.map((day, i) => <S.Group key={day.time}>
      {i > 0 && <Spacer />}<VStack spacing={5} accessibilityLabel={`${shortDate(day.time)}，${day.kills === undefined ? "无完整记录" : `${integer(day.kills)} 击杀`}`}>
        <VStack frame={{ width, height: 75, alignment: "bottom" }}><VStack frame={{ width, height: day.kills === undefined ? 0 : day.kills === 0 ? 2 : Math.max(3, day.kills / max * 75) }} background={{ style: i === 6 ? context.theme.accentFill : { light: "#BFD8FF", dark: "#334F77" }, shape: { type: "rect", cornerRadius: 7 } }} /></VStack>
        <Text font={11} foregroundStyle={context.theme.textSecondary}>{day.kills === undefined ? "—" : day.label}</Text>
      </VStack>
    </S.Group>)}</HStack>}
    <Text font={context.large ? "footnote" : 10} foregroundStyle={context.theme.textSecondary}>仅含已返回对局；— 表示无完整记录</Text>
  </ReferenceCard>;
}
function ProgressSection({ bundle, context, name, title }: { bundle: Bundle; context: Context; name: "Weapons" | "Dog tags" | "Medals"; title: string }) {
  const snapshot = bundle.sources.gametools, item = snapshot ? progression(snapshot, name) : undefined, value = progressValue(item);
  return <VStack alignment="leading" spacing={20}><ReferenceHeading title={title} context={context} /><ReferenceCard theme={context.theme}>
    <HStack><Text font="subheadline">{name === "Weapons" ? "武器汇总" : name === "Medals" ? "勋章汇总" : "狗牌汇总"}</Text><Spacer /><Text font="headline" foregroundStyle={context.theme.accent}>{`${integer(item?.current)} / ${integer(item?.total)}`}</Text></HStack>
    {value !== undefined && <ProgressView value={value} total={1} progressViewStyle="linear" tint={context.theme.accentFill} accessibilityLabel={`${title}汇总进度`} />}
    <Caption theme={context.theme}>{value === undefined ? "汇总进度暂未提供" : name === "Weapons" ? "不代表逐把解锁状态；具体任务暂未提供" : name === "Medals" ? "仅有汇总进度；具体勋章任务暂未提供" : "仅有汇总进度；具体狗牌清单暂未提供"}</Caption>
  </ReferenceCard></VStack>;
}
export function CorePage({ bundle }: { bundle: Bundle }) {
  const p = profile(bundle), s = p.stats, r = ratios(s);
  const [all, setAll] = useState(false), [mode, setMode] = useState("summary");
  const score = [{ label: "小队得分", value: s.squadScore }, { label: "奖励得分", value: s.awardScore }, { label: "额外得分", value: s.bonusScore }];
  const max = Math.max(1, ...score.map(x => x.value ?? 0));
  return <Page title="核心战绩" reference render={context => <S.Group>
    <ReferenceHeader title="核心战绩" subtitle={sub(bundle)} context={context} />
    <ReferenceCard theme={context.theme}><Caption theme={context.theme}>玩家总体表现</Caption><ResponsiveRow context={context}><VStack alignment="leading" spacing={3}><Text font={39} fontWeight="bold">{decimal(r.kd)}</Text><Caption theme={context.theme}>击杀 / 死亡比</Caption></VStack><Spacer /><VStack alignment="leading" spacing={3}><Text font={27} fontWeight="bold" foregroundStyle={context.theme.accent}>{percent(r.winRate)}</Text><Caption theme={context.theme}>胜率</Caption></VStack></ResponsiveRow><Text font={10} foregroundStyle={context.theme.textSecondary}>{`${sourceName(bundle)} · ${dateTime(p.fetchedAt)}`}</Text></ReferenceCard>
    <ReferenceHeading title="核心指标" context={context} trailing={<Button title={all ? "收起" : "全部"} action={() => setAll(!all)} buttonStyle="plain" font={12} foregroundStyle={context.theme.accent} />} />
    <ReferenceGrid context={context} footnotes={{ KPM: "击杀 / 分", SPM: "得分 / 分", 精准度: "命中率", 对局数: "局" }} values={[{ label: "总击杀", value: integer(s.kills) }, { label: "总死亡", value: integer(s.deaths) }, { label: "KPM", value: decimal(r.kpm) }, { label: "SPM", value: decimal(s.spm) }, { label: "精准度", value: percent(r.accuracy) }, { label: "对局数", value: integer(s.rounds) }, ...(all ? [{ label: "爆头数", value: integer(s.headshots) }, { label: "爆头率", value: percent(r.headshotRate) }, { label: "最高连杀", value: integer(s.streak) }, { label: "最远爆头", value: s.longestHeadshot === undefined ? "—" : `${decimal(s.longestHeadshot)} m` }, { label: "步兵 K/D", value: decimal(s.infantryKd) }, { label: "步兵 KPM", value: decimal(s.infantryKpm) }, { label: "助攻", value: integer(s.assists) }, { label: "救援", value: integer(s.revives) }, { label: "治疗", value: integer(s.heals) }, { label: "修理", value: integer(s.repairs) }] : [])]} />
    <ReferenceHeading title="战场表现" context={context} trailing={<Picker title="分类" label={<Text font={12} foregroundStyle={context.theme.accent}>分类</Text>} value={mode} onChanged={setMode} pickerStyle="menu"><Text tag="summary">综合</Text><Text tag="modes">模式</Text></Picker>} />
    <ReferenceCard theme={context.theme}>{mode === "modes" ? <S.Group>{!p.modes?.length && <Caption theme={context.theme}>模式战绩暂未提供</Caption>}{p.modes?.map(m => <VStack key={m.name} alignment="leading" spacing={4}><Text font="headline">{modeName(m.name)}</Text><Caption theme={context.theme}>{`${integer(m.wins)} 胜 · ${integer(m.losses)} 负 · ${integer(m.score)} 分`}</Caption></VStack>)}</S.Group> : <S.Group><ResponsiveRow context={context}><Text font={13} fontWeight="semibold">{`胜场 ${integer(s.wins)}`}</Text><Spacer /><Text font={13} fontWeight="semibold" foregroundStyle={context.theme.accent}>{`败场 ${integer(s.losses)}`}</Text></ResponsiveRow><Text font={13} fontWeight="semibold">{`狗牌夺取 ${integer(s.dogtags)}`}</Text><Text font={13} fontWeight="semibold">{`最佳兵种 ${bestClass(p) ? className(bestClass(p)!) : "—"}`}</Text></S.Group>}</ReferenceCard>
    <ReferenceHeading title="得分构成" context={context} />
    <ReferenceCard theme={context.theme}>{score.map(row => <VStack key={row.label} alignment="leading" spacing={7}><HStack><Text font={12} fontWeight="semibold">{row.label}</Text><Spacer /><Text font={12} foregroundStyle={context.theme.accent}>{integer(row.value)}</Text></HStack>{row.value !== undefined && <VStack frame={{ width: Math.max(0, (context.width - 38) * row.value / max), height: 8 }} background={{ style: context.theme.accentFill, shape: { type: "rect", cornerRadius: 4 } }} />}</VStack>)}</ReferenceCard>
    <ReferenceHeading title="常用兵种" context={context} />
    <ReferenceCard theme={context.theme}>{!p.classes.length && <Caption theme={context.theme}>暂无兵种记录</Caption>}{[...p.classes].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map(c => <ResponsiveRow key={c.name} context={context}><Text font="subheadline">{className(c.name)}</Text><Spacer /><Text font="subheadline">{`${integer(c.kills)} 击杀`}</Text></ResponsiveRow>)}</ReferenceCard>
    <ProgressSection bundle={bundle} context={context} name="Dog tags" title="狗牌" />
    <ProgressSection bundle={bundle} context={context} name="Weapons" title="武器解锁" />
    <ProgressSection bundle={bundle} context={context} name="Medals" title="勋章任务" />
  </S.Group>} />;
}
export function InfoPage({ bundle }: { bundle: Bundle }) {
  const p = profile(bundle), secondary = bundle.sources["2788"], names = secondary?.formerNameHistory ?? secondary?.formerNames.map(name => ({ name, time: undefined })) ?? [];
  const platoons = p.platoons?.length ? p.platoons : secondary?.platoons ?? [];
  return <Page title="玩家资料" reference render={context => <S.Group>
    <ReferenceHeader title="玩家资料" subtitle={sub(bundle)} context={context} />
    <ReferenceCard theme={context.theme}><Text font="title2" fontWeight="bold">{p.identity.name}</Text><Caption theme={context.theme}>{`Persona ID：${p.identity.personaId ?? "—"}`}</Caption><Caption theme={context.theme}>{`User ID：${p.identity.userId ?? "—"}`}</Caption>{Object.values(bundle.sources).map(s => s && <Caption key={s.source} theme={context.theme}>{`${s.source === "gametools" ? "GameTools" : "2788"} · ${dateTime(s.fetchedAt)}`}</Caption>)}</ReferenceCard>
    <ReferenceHeading title="曾用名" context={context} />
    <ReferenceCard theme={context.theme}>{!names.length && <Caption theme={context.theme}>曾用名暂未提供</Caption>}{names.map((n, i) => <VStack key={`${n.name}:${i}`} alignment="leading" spacing={4}><Text font="headline">{n.name}</Text><Caption theme={context.theme}>{dateTime(n.time)}</Caption></VStack>)}</ReferenceCard>
    <ReferenceHeading title="战队" context={context} />
    <ReferenceCard theme={context.theme}>{!platoons.length && <Caption theme={context.theme}>战队资料暂未提供</Caption>}{platoons.map((p, i) => <Text key={i} font="headline">{`${p.tag ? `[${p.tag}] ` : ""}${p.name}`}</Text>)}</ReferenceCard>
    <ReferenceHeading title="反作弊" context={context} />
    <ReferenceCard theme={context.theme}><Caption theme={context.theme}>BFEAC：状态暂未提供</Caption><Caption theme={context.theme}>BFBAN：状态暂未提供</Caption></ReferenceCard>
  </S.Group>} />;
}
