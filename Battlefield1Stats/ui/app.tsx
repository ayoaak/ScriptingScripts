import * as S from "scripting";
import { Button, Navigation, NavigationStack, HStack, Image, Spacer, Tab, TabView, Text, TextField, useEffect, useObservable, useState, VStack } from "scripting";
import { dateTime, decimal, Game, gameName, integer, profile, Query, ratios } from "../core/domain";
import { Session } from "../core/session";
import { Caption, Card, Empty, Heading, MetricGrid, Notice, Page, Row, OverviewTile, ReferenceCard, ReferenceGrid, ReferenceHeader } from "./components";
import { PlayerPage } from "./details";
import { useSession } from "./hooks";

export function HomePage({ session }: { session: Session }) {
  useSession(session);
  const [game, setGame] = useState<Game>("bf1"), [name, setName] = useState("");
  const [destination, setDestination] = useState<Query | null>(null), [inputError, setInputError] = useState<string | undefined>();
  const online = session.online(game), dismiss = Navigation.useDismiss();
  useEffect(() => { void session.refreshOnline(game); }, [game]);
  const open = (query: Query) => { if (!query.name.trim()) { setInputError("请输入玩家 ID"); return; } setInputError(undefined); setDestination(query); };
  const last = session.db.last ? session.db.players[session.db.last] : undefined;
  const recent = session.db.recent.map(key => session.db.players[key]!).filter(player => player && player.query.game === game).slice(0, 3);
  const cached = last ? session.db.caches[last.key] : undefined;
  const stats = cached ? profile(cached).stats : undefined;
  const [history, setHistory] = useState(false), [overview, setOverview] = useState(false);
  return <Page title="Battlefield Intel" reference destination={{ isPresented: destination !== null || history || overview, onChanged: (show: boolean) => { if (!show) { setDestination(null); setHistory(false); setOverview(false); } }, content: destination ? <PlayerPage session={session} query={destination} /> : overview ? <OnlinePage session={session} game={game} /> : history ? <MinePage session={session} /> : <Text children="" /> }} render={context => <S.Group>
    <VStack alignment="leading" spacing={10}>
      <Button action={dismiss} buttonStyle="plain" accessibilityLabel="关闭脚本"><Text font={18} foregroundStyle={context.theme.accent}>◉</Text></Button>
      <Text font={context.large ? "largeTitle" : 30} fontWeight="bold">Battlefield Intel</Text>
      <Caption theme={context.theme}>Source: GameTools</Caption>
    </VStack>
    <HStack spacing={14}>
      {(["bf1", "bfv"] as Game[]).map(value => <Button key={value} action={() => setGame(value)} buttonStyle="plain" accessibilityLabel={gameName(value)}><Text font={12} fontWeight="semibold" padding={{ horizontal: 15, vertical: 9 }} foregroundStyle={game === value ? context.theme.onAccent : context.theme.textSecondary} background={{ style: game === value ? context.theme.accentFill : context.theme.surface, shape: { type: "rect", cornerRadius: 16 } }}>{value === "bf1" ? "战地 1" : "战地 V"}</Text></Button>)}
    </HStack>
    <HStack spacing={12} padding={{ horizontal: 18, vertical: 6 }} frame={{ maxWidth: "infinity", minHeight: 32 }} background={{ style: context.theme.surface, shape: { type: "rect", cornerRadius: 22 } }}>
      <Image systemName="magnifyingglass" font={16} foregroundStyle={context.theme.accent} />
      <TextField title="搜索玩家 ID 或 EA ID" prompt="搜索玩家 ID 或 EA ID" value={name} onChanged={setName} textInputAutocapitalization="never" autocorrectionDisabled onSubmit={() => open({ name, game, platform: "pc" })} font={14} />
    </HStack>
    {!!inputError && <Text foregroundStyle={context.theme.error}>{inputError}</Text>}
    {last && last.query.game === game && <Button action={() => open(last.query)} buttonStyle="plain"><ReferenceCard theme={context.theme}>
      <Text font={11} fontWeight="bold" foregroundStyle={context.theme.accent}>{game === "bf1" ? "BATTLEFIELD 1" : "BATTLEFIELD V"}</Text>
      <Text font={22} fontWeight="bold">{last.name}</Text>
      <Caption theme={context.theme}>{`RANK ${integer(last.rank)}`}</Caption>
      <HStack><Text font={15} fontWeight="bold">{`${integer(stats?.kills)}  击杀`}</Text><Spacer /><Text font={15} fontWeight="bold" foregroundStyle={context.theme.accent}>{`${decimal(ratios(stats ?? {}).kd)}  K/D`}</Text></HStack>
    </ReferenceCard></Button>}
    <HStack><Text font={19} fontWeight="bold">战场速览</Text><Spacer /><Button title="查看全部" action={() => setOverview(true)} buttonStyle="plain" font={12} foregroundStyle={context.theme.accent} accessibilityLabel="查看全部战场速览" /></HStack>
    <VStack spacing={0}><S.Group>{context.large ? <VStack spacing={12}>
      <OverviewTile label="在线玩家" value={integer(online.data?.soldiers)} footnote="PC · 当前在线" context={context} />
      <OverviewTile label="服务器" value={integer(online.data?.servers)} footnote="PC · GameTools" context={context} />
    </VStack> : <HStack spacing={34}>
      <OverviewTile label="在线玩家" value={integer(online.data?.soldiers)} footnote="↗  PC · 当前在线" context={context} />
      <OverviewTile label="服务器" value={integer(online.data?.servers)} footnote="PC · GameTools" context={context} />
    </HStack>}</S.Group></VStack>
    {!!online.error && <Notice title="在线数据暂不可用" detail={online.error} theme={context.theme} action={() => { void session.refreshOnline(game, true); }} />}
    <HStack><Text font={19} fontWeight="bold">最近查询</Text><Spacer /><Button title="查看全部" action={() => setHistory(true)} buttonStyle="plain" font={12} foregroundStyle={context.theme.accent} /></HStack>
    {!recent.length && <Empty title="还没有查询记录" theme={context.theme} />}
    {recent.slice(0, 1).map(player => <Button key={player.key} action={() => open(player.query)} buttonStyle="plain"><ReferenceCard theme={context.theme}>
      <Text font={17} fontWeight="bold">{player.name}</Text>
      <Text font={12} foregroundStyle={context.theme.textSecondary}>{`${player.query.game.toUpperCase()}  ·  PC  ·  最近查看`}</Text>
      <Text font={12} fontWeight="bold" foregroundStyle={context.theme.accent}>查看玩家档案  ↗</Text>
    </ReferenceCard></Button>)}
    {!!session.storageError && <Notice title={session.storageError} theme={context.theme} action={() => session.retrySave()} />}
  </S.Group>} />;
}

export function MinePage({ session }: { session: Session }) {
  useSession(session);
  const [destination, setDestination] = useState<Query | null>(null);
  return <Page title="我的" destination={{ isPresented: destination !== null, onChanged: (show: boolean) => { if (!show) setDestination(null); }, content: destination ? <PlayerPage session={session} query={destination} /> : <Text children="" /> }} render={context => <S.Group>
    <VStack alignment="leading" spacing={12}><Heading title="收藏玩家" theme={context.theme} />
      {!session.db.favorites.length && <Empty title="还没有收藏的玩家" detail="查询玩家后可加入收藏" theme={context.theme} />}
      {session.db.favorites.map(key => { const player = session.db.players[key]!; return <Card key={key} theme={context.theme}><Button action={() => setDestination(player.query)} buttonStyle="plain"><Row title={player.name} subtitle={`${gameName(player.query.game)} · PC`} theme={context.theme} /></Button><Button title="取消收藏" action={() => { session.favorite(key); }} buttonStyle="borderless" frame={{ minHeight: 44 }} /></Card>; })}
    </VStack>
    <VStack alignment="leading" spacing={12}><Heading title="查询历史" theme={context.theme} />
      {!session.db.recent.length && <Empty title="暂无查询历史" theme={context.theme} />}
      {session.db.recent.map(key => { const player = session.db.players[key]!; return <Card key={key} theme={context.theme}><Button action={() => setDestination(player.query)} buttonStyle="plain"><Row title={player.name} subtitle={`${gameName(player.query.game)} · PC`} theme={context.theme} /></Button><Button title="移除历史" action={() => session.removeRecent(key)} buttonStyle="borderless" frame={{ minHeight: 44 }} /></Card>; })}
    </VStack>
    {!!session.storageError && <Notice title={session.storageError} theme={context.theme} action={() => session.retrySave()} />}
  </S.Group>} />;
}
export function OnlinePage({ session, game }: { session: Session; game: Game }) {
  useSession(session);
  const data = session.online(game);
  return <Page title="战场速览" reference render={context => <S.Group><ReferenceHeader title="战场速览" subtitle={`${game.toUpperCase()} · PC · GameTools`} context={context} /><ReferenceGrid context={context} values={[{ label: "在线玩家", value: integer(data.data?.soldiers) }, { label: "服务器", value: integer(data.data?.servers) }]} footnote="当前在线" />{data.data && <Caption theme={context.theme}>{`获取于 ${dateTime(data.data.fetchedAt)}`}</Caption>}{!!data.error && <Notice title="在线数据暂不可用" detail={data.error} theme={context.theme} />}<Button title="刷新" action={() => { void session.refreshOnline(game, true); }} disabled={data.loading} frame={{ minHeight: 44 }} /></S.Group>} />;
}
export function App({ session }: { session: Session }) {
  const selection = useObservable<string>("home");
  return <TabView selection={selection}>
    <Tab title="首页" systemImage="house.fill" value="home"><NavigationStack><HomePage session={session} /></NavigationStack></Tab>
    <Tab title="我的" systemImage="person.crop.circle" value="mine"><NavigationStack><MinePage session={session} /></NavigationStack></Tab>
  </TabView>;
}
