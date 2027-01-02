import React, { useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  PanResponder,
} from 'react-native';
import Svg, {
  G,
  Circle,
  Path,
  Rect,
  Text as SvgText,
  Polygon,
} from 'react-native-svg';
import { AppIcon } from '../icons/AppIcon';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { formatPaise, toPaiseBigInt } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import {
  MoneyFlowMode,
  SmartSettleEdge,
  SmartSettleEdgeStatus,
  SmartSettleNode,
} from '../../api/smartSettleTypes';

const CANVAS_WIDTH = 340;
const CANVAS_HEIGHT = 280;
const NODE_RADIUS = 22;

const MODE_LABELS: Array<{ key: MoneyFlowMode; label: string }> = [
  { key: 'OPTIMIZED', label: 'Optimized' },
  { key: 'ORIGINAL', label: 'Original' },
  { key: 'COMPARE', label: 'Compare' },
  { key: 'MY_PAYMENTS', label: 'My Payments' },
  { key: 'MEMBER_FOCUS', label: 'Member Focus' },
  { key: 'PROGRESS', label: 'Progress' },
];

export function statusLabel(status: SmartSettleEdgeStatus): string {
  switch (status) {
    case 'PROPOSED':
      return 'Proposed';
    case 'AUTHORIZED':
      return 'Authorized';
    case 'REPORTED':
      return 'Reported';
    case 'CONFIRMED':
      return 'Confirmed';
    case 'REVERSED':
      return 'Reversed';
  }
}

interface MoneyFlowGraphProps {
  nodes: SmartSettleNode[];
  originalEdges: SmartSettleEdge[];
  optimizedEdges: SmartSettleEdge[];
  currentUserId?: string | null;
  mode: MoneyFlowMode;
  onModeChange: (mode: MoneyFlowMode) => void;
  highlightedNodeIds?: string[];
  highlightedEdgeIds?: string[];
  selectedNodeId: string | null;
  onSelectNode: (node: SmartSettleNode | null) => void;
  selectedEdgeId: string | null;
  onSelectEdge: (edge: SmartSettleEdge) => void;
}

export const MoneyFlowGraph: React.FC<MoneyFlowGraphProps> = ({
  nodes,
  originalEdges,
  optimizedEdges,
  currentUserId,
  mode,
  onModeChange,
  highlightedNodeIds,
  highlightedEdgeIds,
  selectedNodeId,
  onSelectNode,
  selectedEdgeId,
  onSelectEdge,
}) => {
  const { colors: c, isDark } = useTheme();
  const [viewType, setViewType] = useState<'GRAPH' | 'LIST'>(
    nodes.length > 10 ? 'LIST' : 'GRAPH',
  );
  const [focusMemberId, setFocusMemberId] = useState<string | null>(
    nodes[0]?.memberId ?? null,
  );
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panStart = useRef({ x: 0, y: 0 });

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gs) =>
          Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6,
        onPanResponderGrant: () => {
          panStart.current = { ...pan };
        },
        onPanResponderMove: (_, gs) => {
          setPan({
            x: Math.max(-140, Math.min(140, panStart.current.x + gs.dx)),
            y: Math.max(-120, Math.min(120, panStart.current.y + gs.dy)),
          });
        },
      }),
    [pan],
  );

  // Deterministic sorted nodes & stable circular coordinates
  const sortedNodes = useMemo(
    () => [...nodes].sort((a, b) => a.memberId.localeCompare(b.memberId)),
    [nodes],
  );

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const count = sortedNodes.length;
    if (count === 0) return map;
    const cx = CANVAS_WIDTH / 2;
    const cy = CANVAS_HEIGHT / 2;
    const rx = Math.min(125, Math.max(75, count * 18));
    const ry = Math.min(100, Math.max(65, count * 14));

    sortedNodes.forEach((node, idx) => {
      if (count === 1) {
        map.set(node.memberId, { x: cx, y: cy });
      } else {
        const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
        map.set(node.memberId, {
          x: Math.round(cx + rx * Math.cos(angle)),
          y: Math.round(cy + ry * Math.sin(angle)),
        });
      }
    });
    return map;
  }, [sortedNodes]);

  // Visible edges for current mode
  const visibleEdges = useMemo(() => {
    let base: SmartSettleEdge[] = [];
    if (mode === 'ORIGINAL') {
      base = originalEdges;
    } else if (mode === 'COMPARE') {
      base = [...originalEdges, ...optimizedEdges];
    } else if (mode === 'MY_PAYMENTS') {
      base = optimizedEdges.filter(
        (e) => e.fromUserId === currentUserId || e.toUserId === currentUserId,
      );
    } else if (mode === 'MEMBER_FOCUS') {
      const targetId = focusMemberId ?? selectedNodeId;
      base = targetId
        ? optimizedEdges.filter(
            (e) => e.fromMemberId === targetId || e.toMemberId === targetId,
          )
        : optimizedEdges;
    } else {
      // OPTIMIZED or PROGRESS
      base = optimizedEdges;
    }
    return base;
  }, [mode, originalEdges, optimizedEdges, currentUserId, focusMemberId, selectedNodeId]);

  const handleResetView = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
    onSelectNode(null);
  };

  const renderEdge = (edge: SmartSettleEdge, index: number) => {
    const from = nodePositions.get(edge.fromMemberId);
    const to = nodePositions.get(edge.toMemberId);
    if (!from || !to) return null;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    // Curve offset prevents overlapping bidirectional or parallel compare edges
    const curveSign = edge.isOptimized ? 1 : -1;
    const curveOffset = mode === 'COMPARE' ? curveSign * 26 : (index % 2 === 0 ? 14 : -14);
    const nx = -uy;
    const ny = ux;

    const startX = from.x + ux * (NODE_RADIUS + 2);
    const startY = from.y + uy * (NODE_RADIUS + 2);
    const endX = to.x - ux * (NODE_RADIUS + 7);
    const endY = to.y - uy * (NODE_RADIUS + 7);

    const midX = (startX + endX) / 2 + nx * curveOffset;
    const midY = (startY + endY) / 2 + ny * curveOffset;
    const labelX = (startX + 2 * midX + endX) / 4;
    const labelY = (startY + 2 * midY + endY) / 4;

    const isSelected = selectedEdgeId === edge.id;
    const isHighlighted =
      highlightedEdgeIds?.includes(edge.id) ||
      (selectedNodeId &&
        (edge.fromMemberId === selectedNodeId || edge.toMemberId === selectedNodeId));

    const strokeColor = isSelected
      ? c.accent
      : edge.status === 'CONFIRMED'
      ? c.positive
      : edge.status === 'REVERSED'
      ? c.negative
      : edge.isOptimized
      ? c.accent
      : c.textMuted;

    const opacity =
      mode === 'COMPARE' && !edge.isOptimized
        ? 0.45
        : highlightedEdgeIds && highlightedEdgeIds.length > 0 && !isHighlighted
        ? 0.25
        : 1;

    // Arrowhead triangle at (endX, endY)
    const tangentX = endX - midX;
    const tangentY = endY - midY;
    const tLen = Math.hypot(tangentX, tangentY) || 1;
    const tx = tangentX / tLen;
    const ty = tangentY / tLen;
    const p1x = endX + tx * 6;
    const p1y = endY + ty * 6;
    const p2x = endX - tx * 3 + -ty * 4.5;
    const p2y = endY - ty * 3 + tx * 4.5;
    const p3x = endX - tx * 3 - -ty * 4.5;
    const p3y = endY - ty * 3 - tx * 4.5;

    const sym = getCurrencySymbol(edge.currency);
    const amountText = formatPaise(edge.amountMinor, { currencySymbol: sym });

    return (
      <G key={edge.id} opacity={opacity} onPress={() => onSelectEdge(edge)}>
        <Path
          d={`M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`}
          stroke={strokeColor}
          strokeWidth={isSelected || isHighlighted ? 3 : 2}
          strokeDasharray={!edge.isOptimized ? '4,4' : undefined}
          fill="none"
        />
        <Polygon
          points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y}`}
          fill={strokeColor}
        />
        <Rect
          x={labelX - 28}
          y={labelY - 10}
          width={56}
          height={18}
          rx={6}
          fill={isDark ? c.midnightCard : c.surface}
          stroke={isSelected ? c.accent : c.border}
          strokeWidth={1}
        />
        <SvgText
          x={labelX}
          y={labelY + 3}
          fontSize={9}
          fontWeight="700"
          fill={isSelected ? c.accent : c.textPrimary}
          textAnchor="middle"
        >
          {amountText}
        </SvgText>
      </G>
    );
  };

  return (
    <View style={{ gap: 10 }}>
      {/* Mode Switcher */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
      >
        {MODE_LABELS.map((m) => {
          const active = mode === m.key;
          return (
            <TouchableOpacity
              key={m.key}
              onPress={() => onModeChange(m.key)}
              style={{
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: active
                  ? c.accent
                  : isDark
                  ? c.midnightSubtle
                  : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: active ? c.onAccent : c.textPrimary,
                }}
              >
                {m.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Member Focus Filter Chips */}
      {mode === 'MEMBER_FOCUS' && sortedNodes.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}
        >
          {sortedNodes.map((n) => {
            const active = focusMemberId === n.memberId;
            return (
              <TouchableOpacity
                key={n.memberId}
                onPress={() => setFocusMemberId(n.memberId)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: active ? c.accent : c.border,
                  backgroundColor: active
                    ? isDark
                      ? c.midnightSubtle
                      : c.bluePale
                    : 'transparent',
                }}
                delayPressIn={0}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '600',
                    color: active ? c.accent : c.textPrimary,
                  }}
                >
                  {n.displayName}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Graph / List Toggle + Zoom Controls */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(['GRAPH', 'LIST'] as const).map((vt) => (
            <TouchableOpacity
              key={vt}
              onPress={() => setViewType(vt)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
                backgroundColor:
                  viewType === vt
                    ? c.accent
                    : isDark
                    ? c.midnightSubtle
                    : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: viewType === vt ? c.onAccent : c.textPrimary,
                }}
              >
                {vt === 'GRAPH' ? 'Money Flow' : 'List View'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {viewType === 'GRAPH' ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              onPress={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
              accessibilityLabel="Zoom out"
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <AppIcon name="Minus" size={14} color={c.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setScale((s) => Math.min(1.8, Number((s + 0.15).toFixed(2))))}
              accessibilityLabel="Zoom in"
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <AppIcon name="Plus" size={14} color={c.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleResetView}
              accessibilityLabel="Reset graph view"
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
              }}
              delayPressIn={0}
            >
              <AppIcon name="RotateCcw" size={14} color={c.textPrimary} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {/* Canvas or Accessible List */}
      {viewType === 'GRAPH' ? (
        <View
          {...panResponder.panHandlers}
          style={{
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.border,
            backgroundColor: isDark ? c.midnightCard : c.surface,
            overflow: 'hidden',
            alignItems: 'center',
          }}
        >
          <Svg width="100%" height={CANVAS_HEIGHT} viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}>
            <G
              transform={`translate(${pan.x + (CANVAS_WIDTH * (1 - scale)) / 2}, ${
                pan.y + (CANVAS_HEIGHT * (1 - scale)) / 2
              }) scale(${scale})`}
            >
              {visibleEdges.map((edge, idx) => renderEdge(edge, idx))}
              {sortedNodes.map((node) => {
                const pos = nodePositions.get(node.memberId);
                if (!pos) return null;
                const isSelected = selectedNodeId === node.memberId;
                const isHighlighted = highlightedNodeIds?.includes(node.memberId);
                const netBig = toPaiseBigInt(node.netBalanceMinor);
                const ringColor = isSelected
                  ? c.accent
                  : node.isSettled
                  ? c.textMuted
                  : netBig > 0n
                  ? c.positive
                  : c.negative;
                const initials = node.displayName.slice(0, 2).toUpperCase();

                return (
                  <G
                    key={node.memberId}
                    opacity={
                      highlightedNodeIds &&
                      highlightedNodeIds.length > 0 &&
                      !isHighlighted
                        ? 0.35
                        : 1
                    }
                    onPress={() => onSelectNode(isSelected ? null : node)}
                  >
                    <Circle
                      cx={pos.x}
                      cy={pos.y}
                      r={NODE_RADIUS}
                      fill={isDark ? c.midnightSubtle : c.bluePale}
                      stroke={ringColor}
                      strokeWidth={isSelected ? 3.5 : 2.2}
                    />
                    <SvgText
                      x={pos.x}
                      y={pos.y + 4}
                      fontSize={11}
                      fontWeight="800"
                      fill={c.textPrimary}
                      textAnchor="middle"
                    >
                      {initials}
                    </SvgText>
                    <SvgText
                      x={pos.x}
                      y={pos.y + NODE_RADIUS + 12}
                      fontSize={9.5}
                      fontWeight="600"
                      fill={c.textPrimary}
                      textAnchor="middle"
                    >
                      {node.displayName.slice(0, 11)}
                    </SvgText>
                  </G>
                );
              })}
            </G>
          </Svg>
          <Text style={{ fontSize: 11, color: c.textMuted, paddingBottom: 8 }}>
            Tap a payment amount to inspect "Explain My Payment" • Drag to pan
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {visibleEdges.length === 0 ? (
            <View
              style={{
                padding: 16,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: isDark ? c.midnightCard : c.surface,
              }}
            >
              <Text style={{ fontSize: 13, color: c.textMuted, textAlign: 'center' }}>
                No transfers in this filter mode.
              </Text>
            </View>
          ) : (
            visibleEdges.map((edge) => {
              const sym = getCurrencySymbol(edge.currency);
              return (
                <TouchableOpacity
                  key={edge.id}
                  onPress={() => onSelectEdge(edge)}
                  style={{
                    padding: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: selectedEdgeId === edge.id ? c.accent : c.border,
                    backgroundColor: isDark ? c.midnightCard : c.surface,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                  delayPressIn={0}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                      {edge.fromDisplayName} → {edge.toDisplayName}
                    </Text>
                    <Text style={{ fontSize: 11, color: c.textMuted }}>
                      {edge.isOptimized ? 'Optimized' : 'Original'} • {statusLabel(edge.status)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: c.accent }}>
                      {formatPaise(edge.amountMinor, { currencySymbol: sym })}
                    </Text>
                    <Text style={{ fontSize: 11, color: c.accent }}>Explain ›</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      )}
    </View>
  );
};
