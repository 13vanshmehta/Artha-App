import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Modal } from '../common/Modal';
import { AppIcon } from '../icons/AppIcon';
import { getSurfaces } from '../../theme/surfaces';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { ConnectionStatus } from '../../api/groupsTypes';
import { Avatar } from './GroupsSharedUI';

export interface ProfileCardPopupData {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  connectionStatus: ConnectionStatus;
  requestId?: string | null;
  mutualGroupsCount?: number;
  shareUrl?: string | null;
}

interface ProfileCardPopupProps {
  visible: boolean;
  profile: ProfileCardPopupData | null;
  loading?: boolean;
  errorMsg?: string | null;
  busy?: boolean;
  onClose: () => void;
  onRetry?: () => void;
  onAction: (
    action: 'connect' | 'cancel' | 'accept' | 'decline' | 'block' | 'unblock' | 'view_profile',
  ) => void;
}

const getHighResAvatar = (url: string | null | undefined): string | null => {
  if (!url) return null;
  return url.includes('googleusercontent.com')
    ? url.replace(/=s\d+(-c)?\b/, '=s800-c')
    : url;
};

export const ProfileCardPopup: React.FC<ProfileCardPopupProps> = ({
  visible,
  profile,
  loading = false,
  errorMsg = null,
  busy = false,
  onClose,
  onRetry,
  onAction,
}) => {
  const { isDark } = useTheme();
  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scaleAnim.setValue(0.92);
      opacityAnim.setValue(0);
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          tension: 120,
          friction: 14,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, scaleAnim, opacityAnim]);

  const highResAvatar = getHighResAvatar(profile?.avatarUrl);

  const handleShare = () => {
    if (!profile) return;
    const url =
      profile.shareUrl ||
      (profile.username ? `artha://u/${profile.username}` : `artha://u/${profile.id}`);
    Share.share({
      message: `Connect with ${profile.displayName} on Artha: ${url}`,
    }).catch(() => {});
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        {/* Tap outside to dismiss */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <Animated.View
          style={[
            styles.centerWrap,
            {
              opacity: opacityAnim,
              transform: [{ scale: scaleAnim }],
            },
          ]}
        >
          {/* Floating eyebrow pill matching reference */}
          <View
            style={[
              styles.eyebrowPill,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.14)'
                  : 'rgba(255, 255, 255, 0.92)',
                borderColor: isDark
                  ? 'rgba(255, 255, 255, 0.2)'
                  : 'rgba(15, 23, 42, 0.08)',
              },
            ]}
          >
            <Text
              style={[
                styles.eyebrowText,
                { color: getSurfaces(isDark).ink },
              ]}
            >
              PROFILE CARD
            </Text>
          </View>

          {/* Outer portrait card frame */}
          <View
            style={[
              styles.cardFrame,
              {
                borderColor: isDark
                  ? 'rgba(255, 255, 255, 0.24)'
                  : '#FFFFFF',
                backgroundColor: isDark ? '#0B0B0D' : '#1E293B',
              },
            ]}
          >
            {loading && !profile ? (
              <View style={styles.stateBox}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.stateText}>Loading profile...</Text>
              </View>
            ) : errorMsg && !profile ? (
              <View style={styles.stateBox}>
                <AppIcon name="CircleAlert" size={32} color="#FCA5A5" />
                <Text style={styles.stateText}>{errorMsg}</Text>
                {onRetry ? (
                  <TouchableOpacity
                    onPress={onRetry}
                    activeOpacity={0.85}
                    style={styles.whitePillBtn}
                    delayPressIn={0}
                  >
                    <Text style={styles.whitePillBtnText}>Retry</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : profile ? (
              <>
                {/* Full-bleed photo or crisp monogram fallback */}
                {highResAvatar ? (
                  <Image
                    source={{ uri: highResAvatar }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.avatarFallback}>
                    <Avatar
                      name={profile.displayName}
                      avatarUrl={null}
                      size={124}
                    />
                  </View>
                )}

                {/* Soft feathered bottom scrim */}
                <Svg
                  pointerEvents="none"
                  style={styles.scrim}
                  width="100%"
                  height="100%"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <Defs>
                    <LinearGradient id="popupCardScrim" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                      <Stop offset="0.35" stopColor="#000000" stopOpacity="0.18" />
                      <Stop offset="0.72" stopColor="#000000" stopOpacity="0.58" />
                      <Stop offset="1" stopColor="#000000" stopOpacity="0.86" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100" height="100" fill="url(#popupCardScrim)" />
                </Svg>

                {/* Top Floating Controls: Share & Close */}
                <View style={styles.topActions}>
                  <TouchableOpacity
                    onPress={handleShare}
                    activeOpacity={0.82}
                    accessibilityRole="button"
                    accessibilityLabel="Share profile"
                    style={styles.circleGlassBtn}
                    delayPressIn={0}
                  >
                    <AppIcon name="Share2" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onClose}
                    activeOpacity={0.82}
                    accessibilityRole="button"
                    accessibilityLabel="Close profile card"
                    style={styles.circleGlassBtn}
                    delayPressIn={0}
                  >
                    <AppIcon name="X" size={17} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                {/* Bottom Overlay Identity + Stats + Action Pill */}
                <View style={styles.bottomOverlay}>
                  <View style={styles.nameRow}>
                    <Text style={styles.displayName} numberOfLines={1}>
                      {profile.displayName}
                    </Text>
                    <View style={styles.verifiedBadge}>
                      <AppIcon name="Check" size={12} color="#0F172A" strokeWidth={3} />
                    </View>
                  </View>

                  <Text style={styles.subtitle} numberOfLines={1}>
                    {profile.username ? `@${profile.username}` : 'Artha member'}
                  </Text>

                  <View style={styles.footerRow}>
                    <View style={styles.statsRow}>
                      <View style={styles.statChip}>
                        <AppIcon name="Users" size={14} color="rgba(255,255,255,0.88)" />
                        <Text style={styles.statText}>
                          {profile.mutualGroupsCount ?? 0}
                        </Text>
                      </View>
                    </View>

                    {profile.connectionStatus === ConnectionStatus.NONE ? (
                      <TouchableOpacity
                        activeOpacity={0.86}
                        disabled={busy}
                        onPress={() => onAction('connect')}
                        style={styles.whitePillBtn}
                        delayPressIn={0}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#0F172A" />
                        ) : (
                          <>
                            <Text style={styles.whitePillBtnText}>Add Friend</Text>
                            <AppIcon name="Plus" size={14} color="#0F172A" strokeWidth={2.6} />
                          </>
                        )}
                      </TouchableOpacity>
                    ) : profile.connectionStatus === ConnectionStatus.REQUEST_SENT ? (
                      <TouchableOpacity
                        activeOpacity={0.86}
                        disabled={busy}
                        onPress={() => onAction('cancel')}
                        style={styles.frostedPillBtn}
                        delayPressIn={0}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <AppIcon name="Clock" size={13} color="#FFFFFF" />
                            <Text style={styles.frostedPillBtnText}>Requested</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    ) : profile.connectionStatus === ConnectionStatus.REQUEST_RECEIVED ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity
                          activeOpacity={0.86}
                          disabled={busy}
                          onPress={() => onAction('decline')}
                          accessibilityLabel="Decline request"
                          style={styles.circleGlassBtn}
                          delayPressIn={0}
                        >
                          <AppIcon name="X" size={15} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          activeOpacity={0.86}
                          disabled={busy}
                          onPress={() => onAction('accept')}
                          style={styles.whitePillBtn}
                          delayPressIn={0}
                        >
                          {busy ? (
                            <ActivityIndicator size="small" color="#0F172A" />
                          ) : (
                            <>
                              <Text style={styles.whitePillBtnText}>Accept</Text>
                              <AppIcon name="Check" size={14} color="#0F172A" strokeWidth={2.6} />
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    ) : profile.connectionStatus === ConnectionStatus.BLOCKED ? (
                      <TouchableOpacity
                        activeOpacity={0.86}
                        disabled={busy}
                        onPress={() => onAction('unblock')}
                        style={styles.dangerPillBtn}
                        delayPressIn={0}
                      >
                        <Text style={styles.dangerPillBtnText}>Unblock</Text>
                      </TouchableOpacity>
                    ) : profile.connectionStatus === ConnectionStatus.CONNECTED ? (
                      <View style={styles.frostedPillBtn}>
                        <AppIcon name="Check" size={13} color="#FFFFFF" strokeWidth={2.6} />
                        <Text style={styles.frostedPillBtnText}>Friends</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </>
            ) : null}
          </View>

          {/* Subtle footer action pill below card */}
          {profile && profile.connectionStatus === ConnectionStatus.CONNECTED ? (
            <TouchableOpacity
              onPress={() => onAction('view_profile')}
              disabled={busy}
              activeOpacity={0.84}
              style={styles.whitePillBtn}
              delayPressIn={0}
            >
              <Text style={styles.whitePillBtnText}>View Profile</Text>
              <AppIcon name="ArrowRight" size={14} color="#0F172A" strokeWidth={2.5} />
            </TouchableOpacity>
          ) : profile && profile.connectionStatus !== ConnectionStatus.BLOCKED ? (
            <TouchableOpacity
              onPress={() => onAction('block')}
              disabled={busy}
              activeOpacity={0.78}
              style={styles.subtleFooterAction}
              delayPressIn={0}
            >
              <AppIcon name="Ban" size={13} color="rgba(255, 255, 255, 0.72)" />
              <Text style={styles.subtleFooterText}>Block user</Text>
            </TouchableOpacity>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  centerWrap: {
    width: '100%',
    maxWidth: 344,
    alignItems: 'center',
    gap: 14,
  },
  eyebrowPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  cardFrame: {
    width: '100%',
    height: 468,
    borderRadius: 34,
    overflow: 'hidden',
    borderWidth: 2,
    position: 'relative',
    justifyContent: 'flex-end',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.38,
    shadowRadius: 30,
    elevation: 16,
  },
  avatarFallback: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 70,
    backgroundColor: '#1E293B',
  },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 240,
  },
  topActions: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleGlassBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  bottomOverlay: {
    paddingHorizontal: 22,
    paddingBottom: 22,
    gap: 5,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  displayName: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    flexShrink: 1,
  },
  verifiedBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.86)',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  whitePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  whitePillBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  frostedPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.36)',
  },
  frostedPillBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  dangerPillBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(239, 68, 68, 0.26)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.5)',
  },
  dangerPillBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FEE2E2',
  },
  stateBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
  },
  stateText: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.82)',
    textAlign: 'center',
  },
  subtleFooterAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  subtleFooterText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.72)',
  },
});
