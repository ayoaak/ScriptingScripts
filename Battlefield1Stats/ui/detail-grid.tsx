import * as S from "scripting";
import { LazyVGrid, Text, VStack } from "scripting";
import { Metric } from "../core/presentation";
import { Context } from "./components";

/** Figma sheet tiles: value first, label below, no independent secondary section. */
export function DetailGrid({ values, context, compact = false, full = false }: { values: Metric[]; context: Context; compact?: boolean; full?: boolean }) {
  const columns = context.large || context.width < 280 ? 1 : 2;
  const horizontal = full ? 16 : context.width * 50 / 342, vertical = compact ? 10 : 14;
  return <LazyVGrid columns={Array.from({ length: columns }, () => ({ size: { type: "flexible" as const, min: 0, max: "infinity" as const }, spacing: horizontal }))} spacing={vertical}>
    {values.map(value => <VStack key={value.label} alignment="leading" spacing={5} padding={{ horizontal: 13, vertical: compact ? 8 : 12 }} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: context.theme.surfaceSecondary, shape: { type: "rect", cornerRadius: 16 } }}>
      <Text styledText={{ font: context.large ? "title" : 21, fontWeight: "bold", monospacedDigit: true, content: value.value }} />
      <Text font={context.large ? "footnote" : 11} foregroundStyle={context.theme.textSecondary}>{value.label}</Text>
    </VStack>)}
  </LazyVGrid>;
}
