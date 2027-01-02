import React, { createContext, useContext, useEffect } from 'react';
import { Animated, Easing, StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { getSurfaces } from '../../theme/surfaces';
import { queryClient } from '../../state/queryClient';

// Shared native-driver pulse value across ALL skeleton boxes so mounting a
// skeleton screen creates ONE lightweight animation instead of 35+ SVG gradients
// and 35+ parallel Animated.loops (which previously stalled the JS/UI threads).
const sharedPulse = new Animated.Value(0.42);
let pulseRefCount = 0;
let pulseAnimation: Animated.CompositeAnimation | null = null;

function isTestEnv(): boolean {
  return (
    (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
      ?.NODE_ENV === 'test'
  );
}

function retainSkeletonPulse(): () => void {
  if (isTestEnv()) return () => {};
  pulseRefCount += 1;
  if (pulseRefCount === 1) {
    sharedPulse.setValue(0.42);
    pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(sharedPulse, {
          toValue: 0.96,
          duration: 760,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(sharedPulse, {
          toValue: 0.42,
          duration: 760,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    pulseAnimation.start();
  }
  return () => {
    pulseRefCount = Math.max(0, pulseRefCount - 1);
    if (pulseRefCount === 0 && pulseAnimation) {
      pulseAnimation.stop();
      pulseAnimation = null;
    }
  };
}

/**
 * True for placeholders nobody can see (tabs not opened yet). They must not
 * pulse: a running animation redraws the whole window every frame.
 */
export const StillSkeletons = createContext(false);

interface SkeletonBoxProps {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  tone?: 'bone' | 'surface' | 'onDark';
  testID?: string;
}

export const SkeletonBox: React.FC<SkeletonBoxProps> = React.memo(({
  width = '100%',
  height,
  borderRadius = 12,
  style,
  tone = 'bone',
  testID,
}) => {
  const { isDark } = useTheme();
  const still = useContext(StillSkeletons);

  useEffect(() => (still ? undefined : retainSkeletonPulse()), [still]);

  const baseColor =
    tone === 'onDark'
      ? 'rgba(255, 255, 255, 0.16)'
      : tone === 'surface'
      ? isDark
        ? '#111114'
        : '#FFFFFF'
      : isDark
      ? '#26262B'
      : '#E4E4EA';

  return (
    <Animated.View
      testID={testID}
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: baseColor,
          opacity: isTestEnv() ? 1 : still ? 0.7 : sharedPulse,
        },
        style,
      ]}
    />
  );
});

/** Same size and shape as the real transaction bars. */
export const TrackerSkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const rows = Array.from({ length: Math.min(Math.max(count, 1), 5) }, (_, i) => i);
  return (
    <View style={{ gap: 10 }}>
      {rows.map((i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            borderRadius: 34,
            borderWidth: 1,
            borderColor: surfaces.cardBorder,
            backgroundColor: surfaces.card,
            paddingLeft: 14,
            paddingRight: 18,
            paddingVertical: 13,
          }}
        >
          <SkeletonBox width={46} height={46} borderRadius={23} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="58%" height={15} borderRadius={7} />
            <SkeletonBox width="42%" height={12} borderRadius={6} />
          </View>
          <SkeletonBox width={62} height={16} borderRadius={8} />
        </View>
      ))}
    </View>
  );
};

/** Matches ScreenHeader. */
const ScreenHeaderSkeleton: React.FC<{ buttonWidth?: number; buttonHeight?: number }> = ({
  buttonWidth = 48,
  buttonHeight = 48,
}) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50 }}>
    <View style={{ flex: 1, gap: 7 }}>
      <SkeletonBox width={104} height={12} borderRadius={6} />
      <SkeletonBox width={136} height={20} borderRadius={8} />
    </View>
    <SkeletonBox width={buttonWidth} height={buttonHeight} borderRadius={buttonHeight / 2} />
  </View>
);

export const HistorySkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <View style={styles.listInset}>
    <TrackerSkeleton count={count} />
  </View>
);

export const AccountsListSkeleton: React.FC<{ count?: number }> = ({
  count = 2,
}) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  const rows = Array.from({ length: Math.min(Math.max(count, 1), 4) }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={42} height={42} borderRadius={12} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="52%" height={14} borderRadius={7} />
            <SkeletonBox width="28%" height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={74} height={16} borderRadius={8} />
        </View>
      ))}
    </View>
  );
};

export const InsightsSkeleton: React.FC<{ period?: 'week' | 'month' | 'year' }> = ({
  period = 'month',
}) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;

  const cardBg = surfaces.card;
  const heroBg = surfaces.card;
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)';
  const cardBorder = {
    borderWidth: 1,
    borderColor: surfaces.cardBorder,
  };
  const heroBorder = {
    borderWidth: 1,
    borderColor: surfaces.cardBorder,
  };
  const boneTone = isDark ? '#26262E' : '#E2E8F0';
  const softBone = isDark ? '#1F1F25' : '#EEF2F7';

  const renderHeroSkeleton = () => (
    <View
      style={[
        styles.blockCard,
        {
          backgroundColor: heroBg,
          borderRadius: 28,
          paddingHorizontal: 19,
          paddingTop: 14,
          paddingBottom: 16,
          gap: 12,
        },
        heroBorder,
      ]}
    >
      {/* Top row: period picker title + compact range chip + < > steppers */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <SkeletonBox width={92} height={18} borderRadius={7} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <SkeletonBox width={82} height={34} borderRadius={11} />
          <SkeletonBox width={34} height={34} borderRadius={17} />
          <SkeletonBox width={34} height={34} borderRadius={17} />
        </View>
      </View>

      {/* Net spent + compare tag */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ gap: 6, flex: 1 }}>
          <SkeletonBox width={142} height={12} borderRadius={6} />
          <SkeletonBox width={162} height={34} borderRadius={9} />
        </View>
        <View style={{ alignItems: 'flex-end', gap: 5 }}>
          <SkeletonBox width={68} height={24} borderRadius={12} />
          <SkeletonBox width={80} height={11} borderRadius={5} />
        </View>
      </View>

      {/* Cumulative net line chart area + ticks + legend */}
      <View style={{ gap: 8, marginTop: 4 }}>
        <View
          style={{
            height: 108,
            justifyContent: 'space-between',
            paddingVertical: 8,
          }}
        >
          <View style={{ height: 1, backgroundColor: hairline }} />
          <View style={{ height: 1, backgroundColor: hairline }} />
          <View style={{ height: 1, backgroundColor: hairline }} />
          {/* Rising stepped bone curve placeholder */}
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 8,
              top: 12,
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: 3,
            }}
          >
            {[16, 22, 26, 30, 38, 44, 52, 68, 86, 62, 64, 68].map((h, idx) => (
              <SkeletonBox
                key={idx}
                width="7%"
                height={h}
                borderRadius={4}
                style={{ flex: 1, backgroundColor: softBone }}
              />
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <SkeletonBox width={38} height={10} borderRadius={4} />
          <SkeletonBox width={38} height={10} borderRadius={4} />
          <SkeletonBox width={42} height={10} borderRadius={4} />
          <SkeletonBox width={40} height={10} borderRadius={4} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
          <SkeletonBox width={72} height={11} borderRadius={5} />
          <SkeletonBox width={72} height={11} borderRadius={5} />
          <View style={{ flex: 1 }} />
          <SkeletonBox width={60} height={12} borderRadius={5} />
        </View>
      </View>

      {/* Purchases | Refunds split footer */}
      <View
        style={{
          flexDirection: 'row',
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: hairline,
          paddingTop: 13,
          marginTop: 2,
        }}
      >
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 8 }}>
          <SkeletonBox width={34} height={34} borderRadius={17} />
          <View style={{ gap: 5, flex: 1 }}>
            <SkeletonBox width="62%" height={11} borderRadius={5} />
            <SkeletonBox width="78%" height={16} borderRadius={6} />
          </View>
        </View>
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingLeft: 14,
            borderLeftWidth: StyleSheet.hairlineWidth,
            borderLeftColor: hairline,
          }}
        >
          <SkeletonBox width={34} height={34} borderRadius={17} />
          <View style={{ gap: 5, flex: 1 }}>
            <SkeletonBox width="56%" height={11} borderRadius={5} />
            <SkeletonBox width="72%" height={16} borderRadius={6} />
          </View>
        </View>
      </View>
    </View>
  );

  const renderAnalysisSkeleton = () => (
    <View style={{ gap: 9 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 }}>
        <SkeletonBox width={132} height={19} borderRadius={7} />
        <SkeletonBox width={28} height={28} borderRadius={14} />
      </View>
      <View
        style={{
          backgroundColor: cardBg,
          borderRadius: 23,
          paddingHorizontal: 17,
          ...cardBorder,
        }}
      >
        {[0, 1].map((i) => (
          <View
            key={i}
            style={{
              flexDirection: 'row',
              gap: 12,
              alignItems: 'flex-start',
              paddingVertical: 16,
              ...(i > 0
                ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
                : {}),
            }}
          >
            <SkeletonBox width={38} height={38} borderRadius={13} />
            <View style={{ flex: 1, gap: 7 }}>
              <SkeletonBox width={i === 0 ? '80%' : '68%'} height={15} borderRadius={6} />
              <SkeletonBox width="96%" height={12} borderRadius={5} />
              <SkeletonBox width="74%" height={12} borderRadius={5} />
              <SkeletonBox width="40%" height={12} borderRadius={5} style={{ marginTop: 2 }} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );

  const renderTrendSkeleton = () => {
    const barCount = period === 'week' ? 7 : period === 'year' ? 12 : 20;
    const barHeights = [22, 46, 30, 64, 18, 92, 38, 52, 28, 70, 40, 26];
    return (
      <View
        style={[
          styles.blockCard,
          { backgroundColor: cardBg, borderRadius: 28, padding: 19, gap: 12 },
          cardBorder,
        ]}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <SkeletonBox width={132} height={19} borderRadius={7} />
          {period === 'month' ? <SkeletonBox width={82} height={34} borderRadius={12} /> : null}
        </View>

        {/* 2-col stat strip */}
        <View style={{ flexDirection: 'row', marginVertical: 4 }}>
          <View style={{ flex: 1, gap: 5, paddingRight: 10 }}>
            <SkeletonBox width="68%" height={12} borderRadius={5} />
            <SkeletonBox width="52%" height={20} borderRadius={6} />
          </View>
          <View
            style={{
              flex: 1,
              gap: 5,
              paddingLeft: 16,
              borderLeftWidth: StyleSheet.hairlineWidth,
              borderLeftColor: hairline,
            }}
          >
            <SkeletonBox width="56%" height={12} borderRadius={5} />
            <SkeletonBox width="64%" height={20} borderRadius={6} />
          </View>
        </View>

        {period === 'month' ? (
          <View style={{ gap: 6 }}>
            {/* Weekday header row */}
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 2 }}>
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <View key={d} style={{ flex: 1, alignItems: 'center' }}>
                  <SkeletonBox width={12} height={10} borderRadius={4} />
                </View>
              ))}
            </View>
            {[0, 1, 2, 3, 4].map((r) => (
              <View key={r} style={{ flexDirection: 'row', gap: 6 }}>
                {[0, 1, 2, 3, 4, 5, 6].map((c) => (
                  <View key={c} style={{ flex: 1, aspectRatio: 1 }}>
                    <SkeletonBox
                      width="100%"
                      height={100}
                      borderRadius={10}
                      style={{ height: '100%', backgroundColor: boneTone }}
                    />
                  </View>
                ))}
              </View>
            ))}
            {/* Less ... More legend */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 }}>
              <SkeletonBox width={26} height={10} borderRadius={4} />
              {[0, 1, 2, 3, 4].map((i) => (
                <SkeletonBox key={i} width={12} height={12} borderRadius={3} />
              ))}
              <SkeletonBox width={28} height={10} borderRadius={4} />
              <View style={{ flex: 1 }} />
              <SkeletonBox width={54} height={10} borderRadius={4} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <SkeletonBox width={128} height={11} borderRadius={5} />
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 112 }}>
              {Array.from({ length: barCount }).map((_, idx) => (
                <View key={idx} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <View style={{ width: '100%', height: 96, justifyContent: 'flex-end' }}>
                    <SkeletonBox
                      width="100%"
                      height={barHeights[idx % barHeights.length]}
                      borderRadius={4}
                      style={{ backgroundColor: boneTone }}
                    />
                  </View>
                  <SkeletonBox width={12} height={8} borderRadius={3} />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Largest day link + chartctrl inspector */}
        <SkeletonBox width={196} height={12} borderRadius={5} />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: hairline,
            paddingTop: 12,
            marginTop: 2,
          }}
        >
          <SkeletonBox width={38} height={38} borderRadius={12} />
          <View style={{ flex: 1, gap: 5 }}>
            <SkeletonBox width="62%" height={14} borderRadius={5} />
            <SkeletonBox width="42%" height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={38} height={38} borderRadius={12} />
        </View>
      </View>
    );
  };

  const renderCategorySkeleton = () => (
    <View
      style={[
        styles.blockCard,
        { backgroundColor: cardBg, borderRadius: 28, padding: 19, gap: 12 },
        cardBorder,
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <SkeletonBox width={110} height={19} borderRadius={7} />
        <SkeletonBox width={122} height={32} borderRadius={12} />
      </View>
      <SkeletonBox width={164} height={12} borderRadius={5} />

      {/* Hollow Donut Ring + Top Category Spotlight */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, marginVertical: 6 }}>
        <View style={{ width: 142, height: 142, alignItems: 'center', justifyContent: 'center' }}>
          <SkeletonBox width={142} height={142} borderRadius={71} style={{ backgroundColor: boneTone }} />
          <View
            style={{
              position: 'absolute',
              width: 114,
              height: 114,
              borderRadius: 57,
              backgroundColor: cardBg,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            <SkeletonBox width={64} height={15} borderRadius={6} />
            <SkeletonBox width={50} height={10} borderRadius={4} />
          </View>
        </View>
        <View style={{ flex: 1, gap: 7 }}>
          <SkeletonBox width="60%" height={11} borderRadius={5} />
          <SkeletonBox width="66%" height={28} borderRadius={8} />
          <SkeletonBox width="82%" height={15} borderRadius={6} />
          <SkeletonBox width="52%" height={12} borderRadius={5} />
        </View>
      </View>

      {/* Hairline-divided category legend rows */}
      <View>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingVertical: 12,
              ...(i > 0
                ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
                : {}),
            }}
          >
            <SkeletonBox width={36} height={36} borderRadius={12} />
            <SkeletonBox width={i === 0 ? '42%' : '34%'} height={14} borderRadius={6} style={{ flex: 1 }} />
            <SkeletonBox width={54} height={14} borderRadius={6} />
            <SkeletonBox width={34} height={12} borderRadius={5} />
          </View>
        ))}
      </View>
    </View>
  );

  const renderAccountsSkeleton = () => (
    <View
      style={[
        styles.blockCard,
        { backgroundColor: cardBg, borderRadius: 28, padding: 19, gap: 12 },
        cardBorder,
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <SkeletonBox width={94} height={19} borderRadius={7} />
        <SkeletonBox width={74} height={13} borderRadius={5} />
      </View>
      {/* Filter chips */}
      <View style={{ flexDirection: 'row', gap: 7 }}>
        {[46, 62, 62, 68].map((w, idx) => (
          <SkeletonBox key={idx} width={w} height={32} borderRadius={16} />
        ))}
      </View>
      {/* Summary + allocation bar */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <SkeletonBox width={152} height={12} borderRadius={5} />
        <SkeletonBox width={66} height={14} borderRadius={5} />
      </View>
      <View style={{ flexDirection: 'row', gap: 3, height: 7 }}>
        <SkeletonBox width="100%" height={7} borderRadius={2} style={{ flex: 5 }} />
        <SkeletonBox width="100%" height={7} borderRadius={2} style={{ flex: 3 }} />
        <SkeletonBox width="100%" height={7} borderRadius={2} style={{ flex: 2 }} />
      </View>
      <SkeletonBox width={174} height={11} borderRadius={5} />
      {/* Account rows */}
      <View>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 11,
              paddingVertical: 12,
              ...(i > 0
                ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
                : {}),
            }}
          >
            <SkeletonBox width={36} height={36} borderRadius={12} />
            <View style={{ flex: 1, gap: 5 }}>
              <SkeletonBox width={i === 0 ? '62%' : '48%'} height={14} borderRadius={6} />
              <SkeletonBox width="40%" height={11} borderRadius={5} />
            </View>
            <SkeletonBox width={60} height={14} borderRadius={6} />
          </View>
        ))}
      </View>
    </View>
  );

  if (isWide) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 20, paddingTop: 2 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 18 }}>
          {renderHeroSkeleton()}
          {renderAnalysisSkeleton()}
          {renderTrendSkeleton()}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 18 }}>
          {renderCategorySkeleton()}
          {renderAccountsSkeleton()}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 18, paddingTop: 2 }}>
      {renderHeroSkeleton()}
      {renderAnalysisSkeleton()}
      {renderTrendSkeleton()}
      {renderCategorySkeleton()}
      {renderAccountsSkeleton()}
    </View>
  );
};

export const TrackerTabSkeleton: React.FC = () => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.page, paddingTop: 12, paddingHorizontal: 16 }}>
      <View style={{ marginBottom: 16 }}>
        <ScreenHeaderSkeleton buttonWidth={98} buttonHeight={40} />
      </View>
      <View
        style={{
          alignItems: 'center',
          borderRadius: 28,
          backgroundColor: surfaces.card,
          padding: 10,
          paddingTop: 20,
          marginBottom: 14,
        }}
      >
        <SkeletonBox width={150} height={14} borderRadius={6} />
        <SkeletonBox width={156} height={32} borderRadius={10} style={{ marginTop: 9 }} />
        <SkeletonBox width={170} height={13} borderRadius={6} style={{ marginTop: 9 }} />
        <SkeletonBox width="100%" height={66} borderRadius={20} style={{ marginTop: 18 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
        <SkeletonBox width="100%" height={50} borderRadius={25} style={{ flex: 1 }} />
        <SkeletonBox width={138} height={50} borderRadius={25} />
      </View>
      <SkeletonBox width="100%" height={54} borderRadius={27} style={{ marginBottom: 18 }} />
      <TrackerSkeleton count={4} />
    </View>
  );
};

type CachedCurrencySummary = {
  currency?: string;
  youAreOwedMinor?: string;
  youOweMinor?: string;
};

type CachedGroupsQuery = {
  groups?: unknown[];
};

type CachedPeopleQuery = {
  people?: Array<{ balancesByCurrency?: Array<{ netMinor?: string }> }>;
  totalsByCurrency?: CachedCurrencySummary[];
};

type CachedOverallQuery = {
  byCurrency?: CachedCurrencySummary[];
};

type CachedIncomingQuery = {
  incoming?: unknown[];
};

function parseMinorSafe(value?: string): bigint {
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

export interface GroupsTabSkeletonProps {
  groupCount?: number;
  peopleCount?: number;
  showInvitesBanner?: boolean;
  showSplitBar?: boolean;
  showHeroFooter?: boolean;
  showFriendsBadge?: boolean;
  embedded?: boolean;
}

const GROUP_ROW_TITLE_WIDTHS: Array<`${number}%`> = ['62%', '48%', '56%', '44%', '65%', '52%'];
const GROUP_ROW_META_WIDTHS: Array<`${number}%`> = ['42%', '36%', '46%', '34%', '40%', '38%'];

export const GroupsTabSkeleton: React.FC<GroupsTabSkeletonProps> = ({
  groupCount,
  peopleCount,
  showInvitesBanner,
  showSplitBar,
  showHeroFooter,
  showFriendsBadge,
  embedded = false,
}) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const cardBg = surfaces.card;
  const heroBg = surfaces.card;
  const pillBg = surfaces.panel;
  const cardBorder = { borderWidth: 1, borderColor: surfaces.cardBorder };
  const heroBorder = { borderWidth: 1, borderColor: surfaces.cardBorder };

  const cachedGroups = queryClient.getQueryData<CachedGroupsQuery | unknown[]>(['groups', 'active']);
  const cachedGroupsCount = Array.isArray(cachedGroups)
    ? cachedGroups.length
    : Array.isArray(cachedGroups?.groups)
    ? cachedGroups.groups.length
    : undefined;

  const cachedPeople = queryClient.getQueryData<CachedPeopleQuery>(['peopleBalances']);
  const cachedPeopleCount = Array.isArray(cachedPeople?.people)
    ? cachedPeople.people.reduce((sum, person) => {
        const nonZero = (person.balancesByCurrency ?? []).filter(
          (b) => parseMinorSafe(b.netMinor) !== 0n,
        ).length;
        return sum + nonZero;
      }, 0)
    : undefined;

  const cachedOverall = queryClient.getQueryData<CachedOverallQuery>(['overallBalances']);
  const cachedSummaries =
    cachedPeople?.totalsByCurrency && cachedPeople.totalsByCurrency.length > 0
      ? cachedPeople.totalsByCurrency
      : cachedOverall?.byCurrency ?? [];
  const hasSummaryCache = Boolean(cachedPeople || cachedOverall);
  const primarySummary =
    cachedSummaries.find((s) => s.currency === 'INR') ?? cachedSummaries[0] ?? null;

  const cachedInvites = queryClient.getQueryData<CachedIncomingQuery>(['invitations']);
  const cachedInvitesCount = Array.isArray(cachedInvites?.incoming)
    ? cachedInvites.incoming.length
    : undefined;

  const cachedRequests = queryClient.getQueryData<CachedIncomingQuery>(['connectionRequests']);
  const cachedRequestsCount = Array.isArray(cachedRequests?.incoming)
    ? cachedRequests.incoming.length
    : undefined;

  const rawGroupCount = groupCount ?? cachedGroupsCount ?? 4;
  const displayGroupCount = rawGroupCount <= 0 ? 0 : Math.min(rawGroupCount, 6);

  const rawPeopleCount = peopleCount ?? cachedPeopleCount ?? 2;
  const displayPeopleCount = Math.max(0, rawPeopleCount);
  const showPeopleSection = displayPeopleCount > 0;
  const showPeoplePager = displayPeopleCount > 1;
  const peopleDotCount = Math.min(displayPeopleCount, 6);

  const owedBig = primarySummary ? parseMinorSafe(primarySummary.youAreOwedMinor) : 0n;
  const oweBig = primarySummary ? parseMinorSafe(primarySummary.youOweMinor) : 0n;
  const primaryBothActive = owedBig > 0n && oweBig > 0n;
  const owedFlex = primaryBothActive
    ? Math.max(12, Math.min(88, Number((owedBig * 100n) / (owedBig + oweBig))))
    : 60;
  const oweFlex = 100 - owedFlex;

  const resolvedShowHeroFooter =
    showHeroFooter ?? (cachedSummaries.length > 0 ? true : hasSummaryCache ? false : true);
  const resolvedShowSplitBar =
    resolvedShowHeroFooter &&
    (showSplitBar ?? (primarySummary ? primaryBothActive : hasSummaryCache ? false : true));
  const resolvedShowInvitesBanner =
    showInvitesBanner ?? (cachedInvitesCount !== undefined ? cachedInvitesCount > 0 : false);
  const resolvedShowFriendsBadge =
    showFriendsBadge ?? (cachedRequestsCount !== undefined ? cachedRequestsCount > 0 : false);

  return (
    <View
      testID="groups-tab-skeleton"
      style={{
        flex: embedded ? undefined : 1,
        backgroundColor: embedded ? 'transparent' : surfaces.page,
        paddingTop: embedded ? 0 : 12,
        paddingBottom: embedded ? 0 : 110,
        paddingHorizontal: embedded ? 0 : 16,
        gap: 16,
      }}
    >
      {/* 1. Header + Soft Outlined New Group Pill (hidden when real header is fixed above) */}
      {!embedded ? (
        <ScreenHeaderSkeleton buttonWidth={112} buttonHeight={40} />
      ) : null}

      {/* 2. Overall Balance Hero Card */}
      <View
        style={{
          borderRadius: 28,
          paddingHorizontal: 19,
          paddingVertical: 18,
          backgroundColor: heroBg,
          gap: 12,
          ...heroBorder,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <SkeletonBox width={106} height={13} borderRadius={6} />
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: pillBg,
              borderWidth: 1,
              borderColor: surfaces.cardBorder,
            }}
          >
            <SkeletonBox width={52} height={12} borderRadius={5} />
          </View>
        </View>

        {resolvedShowHeroFooter ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: 10,
                marginTop: 2,
              }}
            >
              <SkeletonBox width={158} height={34} borderRadius={9} />
            </View>

            {resolvedShowSplitBar ? (
              <View
                testID="groups-skeleton-split-bar"
                style={{ flexDirection: 'row', gap: 3, height: 6 }}
              >
                <SkeletonBox width="100%" height={6} borderRadius={2} style={{ flex: owedFlex }} />
                <SkeletonBox width="100%" height={6} borderRadius={2} style={{ flex: oweFlex }} />
              </View>
            ) : null}

            <View
              testID="groups-skeleton-hero-footer"
              style={{ flexDirection: 'row', gap: 10 }}
            >
              <View
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  borderRadius: 20,
                  backgroundColor: pillBg,
                }}
              >
                <SkeletonBox width={34} height={34} borderRadius={17} />
                <View style={{ flex: 1, gap: 5 }}>
                  <SkeletonBox width="72%" height={10} borderRadius={5} />
                  <SkeletonBox width="66%" height={16} borderRadius={6} />
                </View>
              </View>
              <View
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  borderRadius: 20,
                  backgroundColor: pillBg,
                }}
              >
                <SkeletonBox width={34} height={34} borderRadius={17} />
                <View style={{ flex: 1, gap: 5 }}>
                  <SkeletonBox width="74%" height={10} borderRadius={5} />
                  <SkeletonBox width="62%" height={16} borderRadius={6} />
                </View>
              </View>
            </View>
          </>
        ) : (
          <View style={{ marginTop: 2, gap: 8 }}>
            <SkeletonBox width={132} height={34} borderRadius={9} />
            <SkeletonBox width="72%" height={12} borderRadius={5} />
          </View>
        )}
      </View>

      {/* 3. Actions in one line */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([34, 48, 54] as const).map((labelWidth, i) => (
          <View
            key={labelWidth}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              height: 46,
              borderRadius: 23,
              paddingHorizontal: 6,
              backgroundColor: surfaces.control,
            }}
          >
            <SkeletonBox width={34} height={34} borderRadius={17} />
            <View style={{ flex: 1, alignItems: 'center' }}>
              <SkeletonBox width={labelWidth} height={12} borderRadius={6} />
            </View>
            {i === 1 && resolvedShowFriendsBadge ? (
              <View style={{ position: 'absolute', right: 0, top: -7 }}>
                <SkeletonBox testID="groups-skeleton-friends-badge" width={21} height={21} borderRadius={11} />
              </View>
            ) : null}
          </View>
        ))}
      </View>

      {/* 4. Conditional Pending Group Invitations Banner */}
      {resolvedShowInvitesBanner ? (
        <View
          testID="groups-skeleton-invites-banner"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 13,
            borderRadius: 18,
            backgroundColor: cardBg,
            borderWidth: 1,
            borderColor: surfaces.yellow,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <SkeletonBox width={34} height={34} borderRadius={11} />
            <SkeletonBox width="62%" height={14} borderRadius={6} />
          </View>
          <SkeletonBox width={10} height={14} borderRadius={4} />
        </View>
      ) : null}

      {/* 5. Dynamic People Section (matches PeopleBalancesSection geometry) */}
      {showPeopleSection ? (
        <View testID="groups-skeleton-people" style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingHorizontal: 2,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <SkeletonBox width={68} height={19} borderRadius={7} />
              <SkeletonBox width={102} height={12} borderRadius={5} />
            </View>
            {showPeoplePager ? (
              <View
                testID="groups-skeleton-people-pager"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <SkeletonBox width={30} height={30} borderRadius={15} />
                <SkeletonBox width={32} height={12} borderRadius={5} />
                <SkeletonBox width={30} height={30} borderRadius={15} />
              </View>
            ) : null}
          </View>

          <View
            style={{
              backgroundColor: cardBg,
              borderRadius: 28,
              padding: 16,
              minHeight: 144,
              justifyContent: 'space-between',
              gap: 12,
              ...cardBorder,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <SkeletonBox width={40} height={40} borderRadius={20} />
              <View style={{ flex: 1, gap: 6 }}>
                <SkeletonBox width="52%" height={15} borderRadius={6} />
                <SkeletonBox width="66%" height={11} borderRadius={5} />
              </View>
              <View style={{ alignItems: 'flex-end', gap: 5 }}>
                <SkeletonBox width={48} height={10} borderRadius={4} />
                <SkeletonBox width={68} height={17} borderRadius={6} />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <SkeletonBox width="100%" height={40} borderRadius={14} style={{ flex: 1 }} />
              <SkeletonBox width="100%" height={40} borderRadius={14} style={{ flex: 1 }} />
            </View>
          </View>

          {showPeoplePager ? (
            <View
              testID="groups-skeleton-people-dots"
              style={{
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 6,
                marginTop: 2,
              }}
            >
              {Array.from({ length: peopleDotCount }).map((_, idx) => (
                <SkeletonBox
                  key={idx}
                  width={idx === 0 ? 18 : 6}
                  height={6}
                  borderRadius={3}
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* 6. Your Groups: one bar per group */}
      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: 4,
          }}
        >
          <SkeletonBox width={116} height={19} borderRadius={7} />
          <SkeletonBox width={56} height={12} borderRadius={6} />
        </View>

        {displayGroupCount === 0 ? (
          <View
            testID="groups-skeleton-empty-card"
            style={{
              backgroundColor: cardBg,
              borderRadius: 28,
              paddingVertical: 26,
              paddingHorizontal: 22,
              alignItems: 'center',
              gap: 10,
              ...cardBorder,
            }}
          >
            <SkeletonBox width={48} height={48} borderRadius={16} />
            <SkeletonBox width="56%" height={16} borderRadius={6} />
            <SkeletonBox width="82%" height={12} borderRadius={5} />
            <SkeletonBox width={164} height={38} borderRadius={999} style={{ marginTop: 4 }} />
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {Array.from({ length: displayGroupCount }).map((_, i) => (
              <View
                key={i}
                testID={`groups-skeleton-row-${i}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  paddingLeft: 14,
                  paddingRight: 18,
                  paddingVertical: 13,
                  borderRadius: 34,
                  backgroundColor: cardBg,
                  ...cardBorder,
                }}
              >
                <SkeletonBox width={46} height={46} borderRadius={23} />
                <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <SkeletonBox
                    width={GROUP_ROW_TITLE_WIDTHS[i % GROUP_ROW_TITLE_WIDTHS.length]}
                    height={15}
                    borderRadius={6}
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {[0, 1, 2].map((avatarIdx) => (
                      <View
                        key={avatarIdx}
                        style={{
                          marginLeft: avatarIdx === 0 ? 0 : -7,
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: cardBg,
                        }}
                      >
                        <SkeletonBox width={19} height={19} borderRadius={9.5} />
                      </View>
                    ))}
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <SkeletonBox width={52} height={10} borderRadius={4} />
                    <SkeletonBox width={60} height={15} borderRadius={5} />
                  </View>
                  <SkeletonBox width={8} height={13} borderRadius={3} />
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

export const FriendsListSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);

  return (
    <View testID="friends-list-skeleton" style={{ gap: 10 }}>
      {Array.from({ length: Math.min(Math.max(count, 1), 6) }).map((_, i) => (
        <View
          key={i}
          testID={`friends-skeleton-row-${i}`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            borderWidth: 1,
            borderRadius: 34,
            paddingLeft: 14,
            paddingRight: 18,
            paddingVertical: 13,
            backgroundColor: surfaces.card,
            borderColor: surfaces.cardBorder,
          }}
        >
          <SkeletonBox width={46} height={46} borderRadius={23} />
          <View style={{ flex: 1, gap: 7 }}>
            <SkeletonBox
              width={GROUP_ROW_TITLE_WIDTHS[i % GROUP_ROW_TITLE_WIDTHS.length]}
              height={15}
              borderRadius={6}
            />
            <SkeletonBox
              width={GROUP_ROW_META_WIDTHS[i % GROUP_ROW_META_WIDTHS.length]}
              height={11}
              borderRadius={5}
            />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <SkeletonBox width={48} height={10} borderRadius={4} />
            <SkeletonBox width={60} height={14} borderRadius={5} />
          </View>
        </View>
      ))}
    </View>
  );
};

export const FriendsScreenSkeleton: React.FC<{ friendCount?: number }> = ({ friendCount }) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);

  const cachedConnections = queryClient.getQueryData<{ items?: unknown[] }>(['connections']);
  const cachedCount = Array.isArray(cachedConnections?.items) ? cachedConnections.items.length : undefined;

  return (
    <View testID="friends-screen-skeleton" style={{ paddingHorizontal: 16, paddingTop: 4, gap: 16 }}>
      {/* Your circle */}
      <View
        style={{
          borderRadius: 28,
          padding: 18,
          gap: 14,
          borderWidth: 1,
          backgroundColor: surfaces.card,
          borderColor: surfaces.cardBorder,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ gap: 9 }}>
            <SkeletonBox width={82} height={13} borderRadius={6} />
            <SkeletonBox width={124} height={30} borderRadius={9} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {[0, 1, 2, 3].map((i) => (
              <View
                key={i}
                style={{
                  marginLeft: i === 0 ? 0 : -12,
                  borderRadius: 21,
                  borderWidth: 2,
                  borderColor: surfaces.card,
                }}
              >
                <SkeletonBox width={38} height={38} borderRadius={19} />
              </View>
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[0, 1].map((i) => (
            <View
              key={i}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: 12,
                borderRadius: 20,
                backgroundColor: surfaces.panel,
              }}
            >
              <SkeletonBox width={34} height={34} borderRadius={17} />
              <View style={{ flex: 1, gap: 5 }}>
                <SkeletonBox width="72%" height={10} borderRadius={5} />
                <SkeletonBox width="66%" height={16} borderRadius={6} />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Search, filters, heading */}
      <View style={{ gap: 12 }}>
        <SkeletonBox width="100%" height={50} borderRadius={25} />
        <View style={{ flexDirection: 'row', gap: 6, overflow: 'hidden' }}>
          {[54, 100, 92, 88].map((width) => (
            <SkeletonBox key={width} width={width} height={38} borderRadius={19} />
          ))}
        </View>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: 4,
            marginTop: 4,
          }}
        >
          <SkeletonBox width={116} height={19} borderRadius={7} />
          <SkeletonBox width={82} height={13} borderRadius={6} />
        </View>
      </View>

      <FriendsListSkeleton count={friendCount ?? cachedCount ?? 5} />
    </View>
  );
};

export const AccountTabSkeleton: React.FC<{ embedded?: boolean }> = ({
  embedded = false,
}) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const cardBg = surfaces.card;
  const cardBorder = { borderWidth: 1, borderColor: surfaces.cardBorder };

  return (
    <View
      style={{
        flex: embedded ? undefined : 1,
        backgroundColor: embedded ? 'transparent' : surfaces.page,
        paddingTop: embedded ? 4 : 12,
        paddingHorizontal: embedded ? 0 : 16,
        gap: 18,
      }}
    >
      {/* Header (hidden when real header is fixed above) */}
      {!embedded ? (
        <ScreenHeaderSkeleton buttonWidth={92} buttonHeight={40} />
      ) : null}

      {/* Owner Editorial Portrait Card Skeleton (matches exact Card 3 height: 410) */}
      <View
        style={{
          padding: 9,
          borderRadius: 34,
          backgroundColor: surfaces.card,
          ...cardBorder,
        }}
      >
        <View
          style={{
            height: 410,
            borderRadius: 26,
            backgroundColor: surfaces.panel,
            padding: 18,
            justifyContent: 'space-between',
          }}
        >
          <View style={{ alignItems: 'flex-end' }}>
            <SkeletonBox width={40} height={40} borderRadius={20} />
          </View>
          <View style={{ gap: 8 }}>
            <SkeletonBox width="56%" height={24} borderRadius={8} />
            <SkeletonBox width="36%" height={14} borderRadius={6} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
              <SkeletonBox width="48%" height={12} borderRadius={6} />
              <SkeletonBox width={74} height={32} borderRadius={16} />
            </View>
          </View>
        </View>
      </View>

      {/* Unified Settings Section Cards */}
      <View style={{ gap: 10 }}>
        <SkeletonBox width={90} height={13} borderRadius={5} />
        <View style={[styles.blockCard, { backgroundColor: cardBg, borderRadius: 24, gap: 14 }, cardBorder]}>
          {Array.from({ length: 2 }).map((__, rowIdx) => (
            <View key={rowIdx} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <SkeletonBox width={46} height={46} borderRadius={23} />
              <View style={{ flex: 1, gap: 6 }}>
                <SkeletonBox width="48%" height={13} borderRadius={6} />
                <SkeletonBox width="68%" height={11} borderRadius={5} />
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
};

export const SessionsSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { isDark } = useTheme();
  const surfaces = getSurfaces(isDark);
  const cardBg = surfaces.card;
  const cardBorder = { borderWidth: 1, borderColor: surfaces.cardBorder };
  const rows = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={38} height={38} borderRadius={19} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="52%" height={14} borderRadius={6} />
            <SkeletonBox width="68%" height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={64} height={26} borderRadius={13} />
        </View>
      ))}
    </View>
  );
};

export const CompactListSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const rows = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={{ gap: 10, paddingVertical: 6 }}>
      {rows.map((i) => (
        <View
          key={i}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}
        >
          <SkeletonBox width={32} height={32} borderRadius={16} />
          <View style={{ flex: 1, gap: 6 }}>
            <SkeletonBox width="48%" height={13} borderRadius={6} />
            <SkeletonBox width="32%" height={10} borderRadius={5} />
          </View>
          <SkeletonBox width={54} height={24} borderRadius={12} />
        </View>
      ))}
    </View>
  );
};

export const LoadMoreSkeleton: React.FC<{ count?: number }> = ({ count = 2 }) => (
  <TrackerSkeleton count={count} />
);

const styles = StyleSheet.create({
  listInset: { paddingHorizontal: 16, paddingTop: 10 },
  section: {
    gap: 10,
    paddingVertical: 6,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
  },
  txMiddle: {
    flex: 1,
    gap: 7,
  },
  blockCard: {
    borderRadius: 20,
    padding: 16,
  },
});
