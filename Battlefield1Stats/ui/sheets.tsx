import * as S from "scripting";
import { Button, EnvironmentValuesReader, GeometryReader, HStack, Image, Spacer, Text, useState, VStack } from "scripting";
import { dateTime, integer } from "../core/domain";
import { DetailAction, DetailHistory, detailLayout, detailMetrics, detailName, detailNavigate, DetailTarget, detailTitle, equipmentContext } from "../core/detail";
import { topEquipment } from "../core/presentation";
import { colors, Context } from "./components";
import { DetailGrid } from "./detail-grid";

export function SummaryCard({ target, context, height, bottom = 22, onClose, onBack, onFull, onSelect }: {
  target: DetailTarget; context: Context; height: number; bottom?: number; onClose: () => void; onBack?: () => void; onFull: () => void; onSelect: (target: DetailTarget) => void;
}) {
  const report = target.kind === "report" ? target.report : undefined, gap = report ? 8 : 14;
  const first = report ? topEquipment(report.equipment)[0] : undefined;
  return <VStack spacing={0} padding={1} frame={{ width: context.width + 48, height }} background={{ style: context.theme.border, shape: { type: "rect", cornerRadius: 30 } }}><VStack alignment="leading" spacing={gap} padding={{ horizontal: 23, top: 19, bottom: bottom - 1 }} frame={{ width: context.width + 46, height: height - 2, alignment: "topLeading" }} foregroundStyle={context.theme.textPrimary} background={{ style: context.theme.surface, shape: { type: "rect", cornerRadius: 29 } }}>
    <VStack alignment="leading" spacing={report ? 7 : 9}>
      <HStack frame={{ maxWidth: "infinity", height: 22 }}>
        {onBack ? <Button action={onBack} buttonStyle="plain" accessibilityLabel="返回上一项" frame={{ width: 44, height: 44 }}><Image systemName="chevron.left" font={19} foregroundStyle={context.theme.accent} /></Button> : <VStack frame={{ width: 38, height: 4 }} background={{ style: context.theme.border, shape: { type: "rect", cornerRadius: 2 } }} />}
        <Spacer /><Button action={onClose} buttonStyle="plain" accessibilityLabel="关闭详情" frame={{ width: 44, height: 44 }}><Image systemName="xmark" font={19} foregroundStyle={context.theme.textSecondary} /></Button>
      </HStack>
      <Text font={11} fontWeight="semibold" foregroundStyle={context.theme.accent}>{detailTitle(target)}</Text>
      <Text font={24} fontWeight="bold" lineLimit={1} accessibilityLabel={detailName(target)}>{detailName(target)}</Text>
      <Text font={12} foregroundStyle={context.theme.textSecondary} lineLimit={1}>{target.kind === "report" ? dateTime(target.report.time) : equipmentContext(target)}</Text>
      {report && <Text font={12} foregroundStyle={context.theme.textSecondary} lineLimit={1} accessibilityLabel={report.server ?? "服务器信息暂缺"}>{report.server ?? "服务器信息暂缺"}</Text>}
    </VStack>
    <VStack frame={{ maxWidth: "infinity", height: 3 }} background={{ style: context.theme.accentFill, shape: { type: "rect", cornerRadius: 2 } }} />
    <Text font={15} fontWeight="semibold">详细数据</Text>
    <DetailGrid values={detailMetrics(target)} context={context} compact={!!report} />
    {report && <VStack alignment="leading" spacing={6}>
      <Text font={15} fontWeight="semibold">单场装备</Text>
      {first ? <Button action={() => onSelect({ kind: "equipment", item: first, game: target.game, scope: "report" })} buttonStyle="plain" accessibilityLabel={`查看本场 ${first.name} 的数据`} frame={{ minHeight: 44, maxWidth: "infinity" }}><HStack spacing={8}><VStack alignment="leading" spacing={3}><Text font={14} fontWeight="semibold" lineLimit={1}>{first.name}</Text><Text font={12} foregroundStyle={context.theme.textSecondary}>{`${integer(first.stats.kills)} 击杀 · ${report.equipment.length} 件装备`}</Text></VStack><Spacer /><Image systemName="chevron.right" font={13} foregroundStyle={context.theme.accent} /></HStack></Button> : <Text font={12} foregroundStyle={context.theme.textSecondary}>暂无单场装备记录</Text>}
    </VStack>}
    <Spacer />
    <Button title="查看完整详情" action={onFull} buttonStyle="plain" font={13} fontWeight="semibold" foregroundStyle={context.theme.accent} frame={{ minHeight: 44, maxWidth: "infinity" }} />
  </VStack></VStack>;
}

/** One native modal owns the mask, card and complete-detail navigation. */
export function DetailOverlay({ target, onClose, renderFull }: { target: DetailTarget; onClose: () => void; renderFull: (target: DetailTarget, onBack: (() => void) | undefined, onClose: () => void, onSelect: (target: DetailTarget) => void) => any }) {
  const [history, setHistory] = useState<DetailHistory>([{ target, full: false }]);
  const change = (action: DetailAction) => setHistory(value => detailNavigate(value, action));
  const current = history[history.length - 1]!;
  const select = (value: DetailTarget) => change({ type: "select", target: value });
  return <EnvironmentValuesReader keys={["colorSchemeContrast", "dynamicTypeSize"]}>{env => <GeometryReader presentationBackground="clear" ignoresSafeArea>{geometry => {
    const plan = detailLayout(geometry.size.width, geometry.size.height, env.dynamicTypeSize);
    const back = history.length > 1 ? () => change({ type: "back" }) : undefined;
    if (current.full || plan.full) return renderFull(current.target, back, onClose, select);
    const context = { theme: colors(env.colorSchemeContrast === "increased"), width: plan.width - 48, large: false };
    const dismissArea = (width: number, height: number) => <Button action={onClose} buttonStyle="plain" accessibilityLabel="关闭详情"><VStack frame={{ width, height }} background="rgba(0, 0, 0, 0.001)"><Text> </Text></VStack></Button>;
    const side = (geometry.size.width - plan.width) / 2;
    return <VStack spacing={0} frame={{ width: geometry.size.width, height: geometry.size.height }} background="rgba(20, 36, 64, 0.28)">
      {dismissArea(geometry.size.width, geometry.size.height - plan.height)}
      <HStack spacing={0}>{side > 0 && dismissArea(side, plan.height)}<SummaryCard target={current.target} context={context} height={plan.height} bottom={Math.max(22, geometry.safeAreaInsets.bottom)} onClose={onClose} onBack={back} onFull={() => change({ type: "full" })} onSelect={select} />{side > 0 && dismissArea(side, plan.height)}</HStack>
    </VStack>;
  }}</GeometryReader>}</EnvironmentValuesReader>;
}
