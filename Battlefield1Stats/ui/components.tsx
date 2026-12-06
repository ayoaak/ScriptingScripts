import * as S from "scripting";
import { Button, EnvironmentValuesReader, GeometryReader, HStack, Image, LazyVGrid, ScrollView, Spacer, Text, VStack, useEffect, useState } from "scripting";
import { Metric } from "../core/presentation";
import { increasedContrast, layout, palette, radius, spacing } from "./theme";
export const colors = (increased = false) => ({ ...palette, ...(increased ? increasedContrast : {}) });
export type Theme = ReturnType<typeof colors>;
export interface Context { theme: Theme; width: number; large: boolean }
type PageMetrics = { width: number; height: number; top: number; bottom: number; textSize: string; contrast: boolean };
function MeasurePage({ value, update }: { value: PageMetrics; update: (value: PageMetrics) => void }) {
  useEffect(() => update(value), [value.width, value.height, value.top, value.bottom, value.textSize, value.contrast]);
  return <Spacer frame={{ width: 0, height: 0 }} />;
}
export function usePageMetrics() {
  const [metrics, setMetrics] = useState<PageMetrics>(() => ({ width: typeof Device !== "undefined" && Device.screen.width > 0 ? Device.screen.width : 390, height: typeof Device !== "undefined" && Device.screen.height > 0 ? Device.screen.height : 844, top: 0, bottom: 0, textSize: "large", contrast: false }));
  const update = (value: PageMetrics) => setMetrics(previous => previous.width === value.width && previous.height === value.height && previous.top === value.top && previous.bottom === value.bottom && previous.textSize === value.textSize && previous.contrast === value.contrast ? previous : value);
  const observer = <GeometryReader allowsHitTesting={false}>{geometry => <EnvironmentValuesReader keys={["colorSchemeContrast", "dynamicTypeSize"]}>{env => <MeasurePage update={update} value={{
    width: Number.isFinite(geometry.size?.width) && geometry.size.width > 0 ? geometry.size.width : metrics.width,
    height: Number.isFinite(geometry.size?.height) && geometry.size.height > 0 ? geometry.size.height : metrics.height,
    top: Number.isFinite(geometry.safeAreaInsets?.top) ? geometry.safeAreaInsets.top : metrics.top,
    bottom: Number.isFinite(geometry.safeAreaInsets?.bottom) ? geometry.safeAreaInsets.bottom : metrics.bottom,
    textSize: typeof env.dynamicTypeSize === "string" ? env.dynamicTypeSize : metrics.textSize,
    contrast: env.colorSchemeContrast === "increased",
  }} />}</EnvironmentValuesReader>}</GeometryReader>;
  return { metrics, observer };
}
export function Page({ title, render, header, surface = false, destination, reference = false }: { reference?: boolean; surface?: boolean; title: string; render: (context: Context) => any; header?: (context: Context) => any; destination?: any }) {
  const { metrics, observer } = usePageMetrics();
  const pad = reference ? 24 : metrics.width < layout.narrowWidth ? spacing.narrowPage : metrics.width >= layout.regularWidth ? spacing.regularPage : spacing.page;
  const context = { theme: colors(metrics.contrast), width: Math.max(1, Math.min(metrics.width, layout.columnMaximum) - pad * 2), large: metrics.textSize.startsWith("accessibility") || metrics.textSize === "xxxLarge" };
  const background = surface ? context.theme.surface : context.theme.background;
  const body = <ScrollView frame={{ maxWidth: "infinity", maxHeight: "infinity" }} navigationTitle={title} navigationBarTitleDisplayMode="inline" navigationBarVisibility={reference || header ? "hidden" : "automatic"} navigationDestination={destination} background={background} foregroundStyle={context.theme.textPrimary} overlay={header ? undefined : observer}>
    <VStack key={`bf-page-content:${title}`} alignment="leading" spacing={reference ? 20 : spacing.section} frame={{ maxWidth: layout.columnMaximum }} padding={{ horizontal: pad, top: header ? 16 : reference ? Math.max(0, 48 - metrics.top) : 16, bottom: 20 }}>{render(context)}</VStack>
  </ScrollView>;
  return header ? <VStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }} background={background} presentationBackground={background} foregroundStyle={context.theme.textPrimary} navigationBarVisibility="hidden" overlay={observer}><VStack frame={{ maxWidth: layout.columnMaximum }} padding={{ horizontal: pad }}>{header(context)}</VStack>{body}</VStack> : body;
}
export interface DetailControls { onClose: () => void; onBack?: () => void }
export function DetailHeader({ title, controls, context }: { title: string; controls: DetailControls; context: Context }) {
  return <HStack spacing={8} frame={{ minHeight: 44, maxWidth: "infinity" }}>
    {controls.onBack && <Button action={controls.onBack} buttonStyle="plain" accessibilityLabel="返回上一项" frame={{ width: 44, minHeight: 44 }}><Image systemName="chevron.left" font={18} foregroundStyle={context.theme.accent} /></Button>}
    <Text font="headline">{title}</Text><Spacer />
    <Button action={controls.onClose} buttonStyle="plain" accessibilityLabel="关闭详情" frame={{ width: 44, minHeight: 44 }}><Image systemName="xmark" font={18} foregroundStyle={context.theme.textSecondary} /></Button>
  </HStack>;
}
export function Card({ theme, children, inset = false }: { theme: Theme; children: any; inset?: boolean }) {
  return <VStack alignment="leading" spacing={spacing.grid} padding={spacing.card} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: inset ? theme.surfaceSecondary : theme.surface, shape: { type: "rect", cornerRadius: inset ? radius.inset : radius.card } }}>{children}</VStack>;
}
export function Caption({ theme, children }: { theme: Theme; children: string }) { return <Text font="footnote" foregroundStyle={theme.textSecondary}>{children}</Text>; }
export function Heading({ title, action, theme }: { title: string; action?: () => void; theme: Theme }) {
  return <HStack spacing={12}><Text font="title3" fontWeight="semibold">{title}</Text><Spacer />{action && <Button title="查看全部" action={action} buttonStyle="plain" foregroundStyle={theme.accent} frame={{ minWidth: 64, minHeight: 44 }} />}</HStack>;
}
export function MetricGrid({ values, context, inset = false }: { values: Metric[]; context: Context; inset?: boolean }) {
  const columns = context.large || context.width < layout.minimumMetricColumn * 2 + spacing.grid ? 1 : 2;
  return <LazyVGrid columns={Array.from({ length: columns }, () => ({ size: { type: "flexible" as const, min: 0, max: "infinity" as const }, spacing: spacing.grid }))} spacing={spacing.grid}>
    {values.map(value => <VStack key={value.label} alignment="leading" spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={spacing.card} background={{ style: inset ? context.theme.surfaceSecondary : context.theme.surface, shape: { type: "rect", cornerRadius: radius.metric } }}>
      <Caption theme={context.theme}>{value.label}</Caption><Text styledText={{ font: "title", fontWeight: "bold", monospacedDigit: true, content: value.value }} />
    </VStack>)}
  </LazyVGrid>;
}
export function Row({ title, subtitle, theme, symbol = "chevron.right" }: { title: string; subtitle?: string; theme: Theme; symbol?: string }) {
  return <HStack spacing={12} frame={{ minHeight: 44, maxWidth: "infinity", alignment: "leading" }}>
    <VStack alignment="leading" spacing={4}><Text font="headline">{title}</Text>{!!subtitle && <Caption theme={theme}>{subtitle}</Caption>}</VStack><Spacer /><Image systemName={symbol} foregroundStyle={theme.textSecondary} />
  </HStack>;
}
export function Notice({ title, detail, theme, action, error = false }: { title: string; detail?: string; theme: Theme; action?: () => void; error?: boolean }) {
  return <VStack alignment="leading" spacing={8} padding={16} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: error ? theme.errorSurface : theme.warningSurface, shape: { type: "rect", cornerRadius: 16 } }}>
    <Text font="headline" foregroundStyle={error ? theme.error : theme.warning}>{title}</Text>{!!detail && <Text font="subheadline" foregroundStyle={error ? theme.error : theme.warning}>{detail}</Text>}{action && <Button title="重试" action={action} buttonStyle="bordered" frame={{ minHeight: 44 }} />}
  </VStack>;
}
export function Empty({ title, detail, theme }: { title: string; detail?: string; theme: Theme }) { return <Card theme={theme}><Image systemName="tray" foregroundStyle={theme.textSecondary} /><Text font="headline">{title}</Text>{!!detail && <Caption theme={theme}>{detail}</Caption>}</Card>; }

/** Figma 3:25: 18pt inset, 24pt corners and a one-point outline. */
export function ReferenceCard({ theme, children }: { theme: Theme; children: any }) {
  return <VStack spacing={0} padding={1} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: theme.border, shape: { type: "rect", cornerRadius: 24 } }}><VStack alignment="leading" spacing={10} padding={18} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: theme.surface, shape: { type: "rect", cornerRadius: 23 } }}>{children}</VStack></VStack>;
}
export function OverviewTile({ label, value, footnote, context }: { label: string; value: string; footnote: string; context: Context }) {
  return <VStack spacing={0} padding={1} frame={{ maxWidth: "infinity" }} background={{ style: context.theme.border, shape: { type: "rect", cornerRadius: 18 } }}><VStack alignment="leading" spacing={6} padding={15} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: context.theme.surface, shape: { type: "rect", cornerRadius: 17 } }}><Text font={context.large ? "footnote" : 11} foregroundStyle={context.theme.textSecondary}>{label}</Text><Text styledText={{ font: context.large ? "title" : 28, fontWeight: "bold", monospacedDigit: true, content: value }} /><Text font={context.large ? "footnote" : 10} fontWeight="semibold" foregroundStyle={context.theme.accent}>{footnote}</Text></VStack></VStack>;
}

/** Page headings and overview grid follow the existing Figma screens. */
export function ReferenceHeader({ title, subtitle, context, actions }: { title: string; subtitle: string; context: Context; actions?: any }) {
  const dismiss = S.Navigation.useDismiss();
  return <VStack alignment="leading" spacing={10}>
    <HStack frame={{ maxWidth: "infinity", height: 22 }}><Button action={dismiss} buttonStyle="plain" accessibilityLabel="返回" frame={{ width: 44, height: 44, alignment: "leading" }}><Image systemName="chevron.left" font={18} foregroundStyle={context.theme.accent} /></Button><Spacer />{actions}</HStack>
    <Text font={context.large ? "largeTitle" : 30} fontWeight="bold">{title}</Text>
    <Text font={context.large ? "footnote" : 12} foregroundStyle={context.theme.textSecondary}>{subtitle}</Text>
  </VStack>;
}
export function ReferenceHeading({ title, action, context, trailing }: { title: string; action?: () => void; context: Context; trailing?: any }) {
  return <HStack spacing={8}><Text font={context.large ? "title3" : 19} fontWeight="bold">{title}</Text><Spacer />{trailing ?? (action && <Button title="查看全部" action={action} buttonStyle="plain" font={12} foregroundStyle={context.theme.accent} />)}</HStack>;
}
export function ReferenceGrid({ values, context, footnote = "累计", footnotes = {} }: { values: Metric[]; context: Context; footnote?: string; footnotes?: Record<string, string> }) {
  const columns = context.large || context.width < 300 ? 1 : 2;
  return <LazyVGrid columns={Array.from({ length: columns }, () => ({ size: { type: "flexible" as const, min: 0, max: "infinity" as const }, spacing: 34 }))} spacing={20}>
    {values.map(item => <OverviewTile key={item.label} label={item.label} value={item.value} footnote={footnotes[item.label] ?? footnote} context={context} />)}
  </LazyVGrid>;
}
export function Pill({ title, selected, context, action }: { title: string; selected: boolean; context: Context; action: () => void }) {
  return <Button action={action} buttonStyle="plain" accessibilityLabel={title} accessibilityValue={selected ? "已选择" : "未选择"}><Text font={context.large ? "footnote" : 12} fontWeight="semibold" padding={{ horizontal: 15, vertical: 9 }} foregroundStyle={selected ? context.theme.onAccent : context.theme.textSecondary} background={{ style: selected ? context.theme.accentFill : context.theme.surface, shape: { type: "rect", cornerRadius: 16 } }}>{title}</Text></Button>;
}
export function ResponsiveRow({ context, children, spacing = 8 }: { context: Context; children: any; spacing?: number }) {
  return context.large || context.width < 300 ? <VStack alignment="leading" spacing={spacing} frame={{ maxWidth: "infinity", alignment: "leading" }}>{children}</VStack> : <HStack spacing={spacing}>{children}</HStack>;
}
