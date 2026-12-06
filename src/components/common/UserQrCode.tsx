import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
  LinearGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { generateQrMatrix } from '../../utils/qrCode';

interface UserQrCodeProps {
  payload: string;
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
  artistic?: boolean;
  accentColor?: string;
  navyColor?: string;
  svgRef?: React.RefObject<any>;
}

export const UserQrCode: React.FC<UserQrCodeProps> = ({
  payload,
  displayName,
  avatarUrl,
  size = 240,
  artistic = true,
  accentColor = '#F58A07',
  navyColor = '#031D44',
  svgRef,
}) => {
  const matrix = useMemo(() => generateQrMatrix(payload), [payload]);
  const quietModules = 2;
  const totalModules = matrix.size + quietModules * 2;
  const cell = size / totalModules;
  const innerOrigin = quietModules * cell;
  const innerSize = matrix.size * cell;

  const initials = useMemo(() => {
    const parts = (displayName || 'A').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }, [displayName]);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 22,
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg ref={svgRef} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <ClipPath id="qrInnerClip">
            <Rect
              x={innerOrigin}
              y={innerOrigin}
              width={innerSize}
              height={innerSize}
              rx={10}
              ry={10}
            />
          </ClipPath>
          <LinearGradient id="arthaAvatarGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={navyColor} stopOpacity="0.92" />
            <Stop offset="100%" stopColor={accentColor} stopOpacity="0.88" />
          </LinearGradient>
        </Defs>

        {/* Crisp white quiet zone */}
        <Rect x={0} y={0} width={size} height={size} fill="#FFFFFF" />

        {/* Artistic user photo / branded portrait backdrop */}
        {artistic ? (
          <G clipPath="url(#qrInnerClip)">
            {avatarUrl ? (
              <SvgImage
                href={{ uri: avatarUrl }}
                x={innerOrigin}
                y={innerOrigin}
                width={innerSize}
                height={innerSize}
                preserveAspectRatio="xMidYMid slice"
              />
            ) : (
              <>
                <Rect
                  x={innerOrigin}
                  y={innerOrigin}
                  width={innerSize}
                  height={innerSize}
                  fill="url(#arthaAvatarGrad)"
                />
                <SvgText
                  x={size / 2}
                  y={size / 2 + innerSize * 0.14}
                  fontSize={innerSize * 0.4}
                  fontWeight="800"
                  fill="rgba(255,255,255,0.42)"
                  textAnchor="middle"
                >
                  {initials}
                </SvgText>
              </>
            )}
            {/* Subtle wash so finder & data dots maintain crisp contrast */}
            <Rect
              x={innerOrigin}
              y={innerOrigin}
              width={innerSize}
              height={innerSize}
              fill="rgba(255,255,255,0.18)"
            />
          </G>
        ) : null}

        {/* QR Modules */}
        {matrix.modules.map((row, r) =>
          row.map((isDarkMod, cIdx) => {
            const x = innerOrigin + cIdx * cell;
            const y = innerOrigin + r * cell;
            const isFixed = matrix.isFinderOrTiming[r][cIdx];

            if (isFixed) {
              // Keep finder & alignment patterns solid for fast camera lock
              return (
                <Rect
                  key={`${r}-${cIdx}`}
                  x={x}
                  y={y}
                  width={cell + 0.3}
                  height={cell + 0.3}
                  fill={isDarkMod ? '#0B0F17' : '#FFFFFF'}
                />
              );
            }

            if (artistic) {
              // Artistic dot matrix over user photo (ECC Level H keeps it scannable)
              const dotR = cell * 0.32;
              return (
                <Circle
                  key={`${r}-${cIdx}`}
                  cx={x + cell / 2}
                  cy={y + cell / 2}
                  r={dotR}
                  fill={isDarkMod ? 'rgba(11, 15, 23, 0.92)' : 'rgba(255, 255, 255, 0.78)'}
                />
              );
            }

            if (!isDarkMod) return null;
            return (
              <Rect
                key={`${r}-${cIdx}`}
                x={x + cell * 0.08}
                y={y + cell * 0.08}
                width={cell * 0.84}
                height={cell * 0.84}
                rx={cell * 0.22}
                fill="#0B0F17"
              />
            );
          }),
        )}
      </Svg>
    </View>
  );
};
