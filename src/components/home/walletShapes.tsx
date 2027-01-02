import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';

export const POCKET_HEIGHT = 216;
/** How much lower the pocket's sides are than its raised middle. */
export const POCKET_SHOULDER = 24;
/** Gap between the wallet's side and the cards. */
export const CARD_INSET = 21;
const SHADOW_ROOM = 16;
const RADIUS = 34;

/** Fixed "random" strokes, so the texture is the same on every render. */
const buildGrain = (size: number, count: number, length: number, seed: number): string => {
  let n = seed;
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  let d = '';
  for (let i = 0; i < count; i += 1) {
    const x = next() * size;
    const y = next() * size;
    const turn = next() * Math.PI * 2;
    const dx = Math.cos(turn) * length;
    const dy = Math.sin(turn) * length;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}q${(dx - dy * 0.5).toFixed(1)} ${(dy + dx * 0.5).toFixed(1)} ${dx.toFixed(
      1,
    )} ${dy.toFixed(1)}`;
  }
  return d;
};
const LEATHER_DARK = buildGrain(64, 150, 3.4, 71);
const LEATHER_LIGHT = buildGrain(64, 90, 2.6, 1213);
const CARD_LIGHT = buildGrain(48, 110, 1, 409);
const CARD_DARK = buildGrain(48, 90, 1, 7703);

/** Pocket outline: raised middle, lower sides, big round bottom. */
const pocketPath = (w: number, inset: number): string => {
  const left = inset;
  const right = w - inset;
  const top = inset;
  const side = POCKET_SHOULDER + inset;
  const bottom = POCKET_HEIGHT - inset;
  const r = RADIUS - inset * 0.8;
  const c = Math.max(10 - inset * 0.6, 3);
  const rise = 46 + inset * 0.35;
  return [
    `M${left} ${side + c}`,
    `Q${left} ${side} ${left + c} ${side}`,
    `H${rise}`,
    `C${rise + 15} ${side} ${rise + 13} ${top} ${rise + 33} ${top}`,
    `H${w - rise - 33}`,
    `C${w - rise - 13} ${top} ${w - rise - 15} ${side} ${w - rise} ${side}`,
    `H${right - c}`,
    `Q${right} ${side} ${right} ${side + c}`,
    `V${bottom - r}`,
    `Q${right} ${bottom} ${right - r} ${bottom}`,
    `H${left + r}`,
    `Q${left} ${bottom} ${left} ${bottom - r}`,
    'Z',
  ].join(' ');
};

const LeatherGrain: React.FC<{ id: string }> = ({ id }) => (
  <Pattern id={id} width="64" height="64" patternUnits="userSpaceOnUse">
    <Path d={LEATHER_DARK} stroke="#000000" strokeOpacity={0.34} strokeWidth={1.1} fill="none" strokeLinecap="round" />
    <Path d={LEATHER_LIGHT} stroke="#FFFFFF" strokeOpacity={0.09} strokeWidth={0.9} fill="none" strokeLinecap="round" />
  </Pattern>
);

/** The front of the wallet. The cards slide in behind it. */
export const WalletPocket: React.FC<{ width: number; isDark: boolean }> = React.memo(({ width, isDark }) => {
  const shape = pocketPath(width, 0);
  return (
    <Svg
      width={width}
      height={POCKET_HEIGHT + SHADOW_ROOM}
      viewBox={`0 ${-SHADOW_ROOM} ${width} ${POCKET_HEIGHT + SHADOW_ROOM}`}
      style={styles.pocket}
      pointerEvents="none"
    >
      <Defs>
        <LinearGradient id="pocketBase" x1="0" y1="0" x2="0.25" y2="1">
          <Stop offset="0" stopColor={isDark ? '#3A3B3F' : '#3D3E42'} />
          <Stop offset="0.45" stopColor={isDark ? '#2C2D30' : '#2D2E31'} />
          <Stop offset="1" stopColor={isDark ? '#1F2022' : '#1E1F21'} />
        </LinearGradient>
        <RadialGradient id="pocketSheen" cx="35%" cy="0%" r="70%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.1" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
        <LeatherGrain id="pocketGrain" />
        <ClipPath id="pocketCards">
          <Rect x={CARD_INSET} y={-SHADOW_ROOM} width={Math.max(width - CARD_INSET * 2, 1)} height={SHADOW_ROOM + 60} />
        </ClipPath>
      </Defs>
      {/* Shadow that the pocket throws on the cards behind it. */}
      <G clipPath="url(#pocketCards)">
        {[26, 18, 11, 5].map((strokeWidth) => (
          <Path
            key={strokeWidth}
            d={shape}
            fill="none"
            stroke="#000000"
            strokeOpacity={0.09}
            strokeWidth={strokeWidth}
          />
        ))}
      </G>
      <Path d={shape} fill="url(#pocketBase)" />
      <Path d={shape} fill="url(#pocketGrain)" />
      <Path d={shape} fill="url(#pocketSheen)" />
      <Path d={pocketPath(width, 0.75)} fill="none" stroke="#FFFFFF" strokeOpacity={0.11} strokeWidth={1.3} />
      <Path
        d={pocketPath(width, 8)}
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.3}
        strokeWidth={1.3}
        strokeDasharray="5 4.5"
        strokeLinecap="round"
      />
    </Svg>
  );
});

/** The back of the wallet, seen beside and behind the cards. */
export const WalletBack: React.FC<{ width: number; height: number; isDark: boolean }> = React.memo(
  ({ width, height, isDark }) => (
    <Svg width={width} height={height} pointerEvents="none">
      <Defs>
        <LeatherGrain id="backGrain" />
      </Defs>
      <Rect width={width} height={height} rx={RADIUS} fill={isDark ? '#1B1C1E' : '#17181A'} />
      <Rect width={width} height={height} rx={RADIUS} fill="url(#backGrain)" />
      <Rect
        x={0.6}
        y={0.6}
        width={Math.max(width - 1.2, 1)}
        height={height - 1.2}
        rx={RADIUS - 0.6}
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={isDark ? 0.16 : 0.08}
        strokeWidth={1.2}
      />
    </Svg>
  ),
);

/** Grainy gradient face of one account card. */
export const CardFace: React.FC<{ id: string; from: string; to: string; radius: number }> = React.memo(
  ({ id, from, to, radius }) => (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={`${id}Base`} x1="0" y1="0" x2="1" y2="0.35">
          <Stop offset="0" stopColor={from} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
        <Pattern id={`${id}Grain`} width="48" height="48" patternUnits="userSpaceOnUse">
          <Path d={CARD_LIGHT} stroke="#FFFFFF" strokeOpacity={0.17} strokeWidth={0.8} fill="none" />
          <Path d={CARD_DARK} stroke="#000000" strokeOpacity={0.1} strokeWidth={0.8} fill="none" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" rx={radius} fill={`url(#${id}Base)`} />
      <Rect width="100%" height="100%" rx={radius} fill={`url(#${id}Grain)`} />
    </Svg>
  ),
);

/** Printed pattern of a card. The same whether the wallet is hidden or shown, so it stays clear of the text. */
export const CardArt: React.FC<{ id: string; width: number; height: number; radius: number; front: boolean }> =
  React.memo(({ id, width: w, height: h, radius, front }) => (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        <ClipPath id={`${id}Clip`}>
          <Rect width={w} height={h} rx={radius} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${id}Clip)`}>
        {front ? (
          <>
            <Path d={`M${w * 0.3} 0H${w * 0.62}L${w * 0.34} ${h}H${w * 0.02}Z`} fill="#000000" fillOpacity={0.2} />
            <Path d={`M${w * 0.62} 0H${w * 0.97}L${w * 0.69} ${h}H${w * 0.34}Z`} fill="#FFFFFF" fillOpacity={0.09} />
          </>
        ) : (
          <>
            <Path
              d={`M${w * 0.2} 0Q${w * 0.42} 26 ${w * 0.5} ${h}H${w * 0.56}Q${w * 0.46} 60 ${w * 0.48} 0Z`}
              fill="#000000"
              fillOpacity={0.14}
            />
            <Path
              d={`M${w * 0.54} 0Q${w * 0.6} 40 ${w * 0.64} ${h}`}
              stroke="#FFFFFF"
              strokeOpacity={0.4}
              strokeWidth={1.6}
              fill="none"
            />
          </>
        )}
      </G>
    </Svg>
  ));

const styles = StyleSheet.create({
  pocket: { position: 'absolute', left: 0, top: -SHADOW_ROOM },
});
