import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { launchCamera, launchImageLibrary, type Asset } from 'react-native-image-picker';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { Avatar } from '../groups/GroupsSharedUI';
import { useTheme } from '../../context/ThemeContext';
import { useGroupDetail } from '../../hooks/useGroupsQueries';
import { useChatEngine, useChatThread } from '../../hooks/useChat';
import { ChatItem, MAX_TEXT_LENGTH } from '../../services/chat/chatEngine';
import { fromBase64, safetyNumber, toBase64 } from '../../services/chat/chatCrypto';
import { chatApi } from '../../api/chat';

type ChatTarget = { type: 'group' | 'direct'; id: string };

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function copyText(text: string): void {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
    void navigator.clipboard.writeText(text);
    return;
  }
  try {
    // Load the native module only when the user taps Copy. This keeps Jest/web
    // startup independent of the native clipboard TurboModule registration.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const clipboard = require('@react-native-clipboard/clipboard') as { default?: { setString: (value: string) => void }; setString?: (value: string) => void };
    (clipboard.default?.setString ?? clipboard.setString)?.(text);
  } catch {
    // Clipboard access is best effort; the message remains visible.
  }
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function dayLabel(value: string): string {
  const date = new Date(value);
  const now = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.floor((start(now) - start(date)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Soft cool and warm glow behind the chat, like the reference design. */
function ChatBackdrop() {
  const { colors: c, isDark } = useTheme();
  const cool = isDark ? '#3B4A5E' : '#D9E4F4';
  const warm = isDark ? '#5A3E2B' : '#F6E3D3';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="chatGlowCool" cx="22%" cy="30%" r="65%">
            <Stop offset="0" stopColor={cool} stopOpacity={isDark ? 0.45 : 0.8} />
            <Stop offset="1" stopColor={cool} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="chatGlowWarm" cx="78%" cy="62%" r="60%">
            <Stop offset="0" stopColor={warm} stopOpacity={isDark ? 0.38 : 0.7} />
            <Stop offset="1" stopColor={warm} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={isDark ? '#0B0B0D' : c.background} />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatGlowCool)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatGlowWarm)" />
      </Svg>
    </View>
  );
}

type MenuAnchor = { top: number; right: number };

const HeaderCircleButton = React.forwardRef<View, {
  icon: 'ArrowLeft' | 'MoreVertical';
  label: string;
  onPress: () => void;
  testID?: string;
}>(({ icon, label, onPress, testID }, ref) => {
  const { isDark } = useTheme();
  return (
    <TouchableOpacity
      ref={ref as any}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      activeOpacity={0.75}
      hitSlop={6}
      style={{
        width: 42,
        height: 42,
        borderRadius: 21,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#FFFFFF',
        borderWidth: 1,
        borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#DCE3F0',
      }}
    >
      <AppIcon name={icon} size={20} color={isDark ? '#FFFFFF' : '#031D44'} strokeWidth={2.3} />
    </TouchableOpacity>
  );
});

function ChatHeader({
  title,
  subtitle,
  avatarUrl,
  muted,
  showAvatar = true,
  onBack,
  onMenu,
}: {
  title: string;
  subtitle?: string | null;
  avatarUrl?: string | null;
  muted?: boolean;
  showAvatar?: boolean;
  onBack: () => void;
  onMenu?: (anchor: MenuAnchor) => void;
}) {
  const { isDark } = useTheme();
  const menuButtonRef = useRef<View>(null);
  // Open the menu right under the three-dot button, wherever the chat sits on screen.
  const openMenu = () => {
    if (!onMenu) return;
    const fallback: MenuAnchor = { top: 72, right: 12 };
    const node = menuButtonRef.current as any;
    if (!node?.measureInWindow) return onMenu(fallback);
    let opened = false;
    const open = (anchor: MenuAnchor) => {
      if (opened) return;
      opened = true;
      onMenu(anchor);
    };
    // If measuring never answers, still open the menu near the top right.
    setTimeout(() => open(fallback), 150);
    node.measureInWindow((x: number, y: number, width: number, height: number) => {
      if (!width && !height) return open(fallback);
      const screenWidth = Dimensions.get('window').width;
      open({ top: y + height + 6, right: Math.max(8, screenWidth - (x + width)) });
    });
  };
  const identity = (
    <>
      {showAvatar ? <Avatar name={title} avatarUrl={avatarUrl ?? null} size={40} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text
            style={{ flexShrink: 1, color: isDark ? '#FFFFFF' : '#031D44', fontSize: 17, fontWeight: '800', letterSpacing: -0.3 }}
            numberOfLines={1}
          >
            {title}
          </Text>
          {muted ? <AppIcon name="BellOff" size={14} color={isDark ? 'rgba(255,255,255,0.5)' : '#94A3B8'} /> : null}
        </View>
        {subtitle ? (
          <Text style={{ color: isDark ? 'rgba(255,255,255,0.56)' : '#64748B', fontSize: 12.5, fontWeight: '500', marginTop: 1 }} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </>
  );
  return (
    <View style={{ paddingTop: 22, paddingBottom: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <HeaderCircleButton testID="chat-back" icon="ArrowLeft" label="Back" onPress={onBack} />
      {onMenu ? (
        <TouchableOpacity
          onPress={openMenu}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`${title}, chat info`}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
          {identity}
        </TouchableOpacity>
      ) : (
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>{identity}</View>
      )}
      {onMenu ? <HeaderCircleButton ref={menuButtonRef} testID="chat-menu-button" icon="MoreVertical" label="Chat options" onPress={openMenu} /> : null}
    </View>
  );
}

interface MessageRowProps {
  item: ChatItem;
  older: ChatItem | undefined;
  newer?: ChatItem | undefined;
  senderName?: string;
  showSenderName?: boolean;
  senderAvatarUrl?: string | null;
  progress?: number;
  mediaUri?: string;
  quotedText?: string;
  quotedName?: string;
  onRetry: (item: ChatItem) => void;
  onLongPress: (item: ChatItem) => void;
  onLoadMedia: (item: ChatItem) => void;
}

const MessageRow = memo(
  ({
    item,
    older,
    newer,
    senderName,
    showSenderName = true,
    senderAvatarUrl,
    progress,
    mediaUri,
    quotedText,
    quotedName,
    onRetry,
    onLongPress,
    onLoadMedia,
  }: MessageRowProps) => {
    const { colors: c, isDark } = useTheme();
    const showDate = !older || dayLabel(item.createdAt) !== dayLabel(older.createdAt);
    const sameSenderAsOlder =
      !showDate && Boolean(older) && older?.senderId === item.senderId && !older?.deleted;
    const sameSenderAsNewer =
      Boolean(newer) &&
      dayLabel(item.createdAt) === dayLabel(newer!.createdAt) &&
      newer?.senderId === item.senderId &&
      !newer?.deleted;
    const isFirstInRun = !sameSenderAsOlder;
    const isLastInRun = !sameSenderAsNewer;

    const payload = item.payload;
    const status = item.status === 'sending' ? '◷' : item.seen ? '✓✓' : item.status === 'sent' ? '✓' : '';
    const timeStr = new Date(item.createdAt).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
    });

    const bubbleBg = item.mine
      ? isDark
        ? 'rgba(245, 138, 7, 0.17)'
        : '#084887'
      : isDark
      ? '#1B1B20'
      : '#FFFFFF';
    const bubbleBorder = item.mine
      ? isDark
        ? 'rgba(245, 138, 7, 0.36)'
        : 'transparent'
      : isDark
      ? 'rgba(255, 255, 255, 0.12)'
      : 'transparent';
    const textColor = item.mine
      ? '#FFFFFF'
      : isDark
      ? '#F4F4F6'
      : '#031D44';

    const showMeta = isLastInRun || item.status === 'failed';

    // Only messages that just arrived or were just sent glide in; history stays still.
    const fresh = useRef(Date.now() - new Date(item.createdAt).getTime() < 5000).current;
    const enter = useRef(new Animated.Value(fresh ? 0 : 1)).current;
    useEffect(() => {
      if (!fresh) return;
      Animated.timing(enter, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [enter, fresh]);
    const RowView: any = fresh ? Animated.View : View;

    return (
      <View>
        {showDate ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 28, paddingTop: 16, paddingBottom: 8 }}>
            <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : '#D5DEEA' }} />
            <Text
              style={{
                color: isDark ? 'rgba(255,255,255,0.5)' : '#64748B',
                fontSize: 11,
                fontWeight: '700',
                letterSpacing: 1,
                textTransform: 'uppercase',
              }}
            >
              {dayLabel(item.createdAt)}
            </Text>
            <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : '#D5DEEA' }} />
          </View>
        ) : null}

        <RowView
          style={{
            ...(fresh
              ? {
                  opacity: enter,
                  transform: [
                    { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
                    { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
                  ],
                }
              : null),
            flexDirection: item.mine ? 'row-reverse' : 'row',
            alignItems: 'flex-start',
            paddingHorizontal: 14,
            marginTop: isFirstInRun ? 10 : 3,
            marginBottom: isLastInRun ? 2 : 0,
            gap: 8,
          }}
        >
          {/* Incoming avatar column (shown on first message of a run, blank spacer otherwise) */}
          {!item.mine ? (
            <View style={{ width: 32, paddingTop: isFirstInRun ? 2 : 0 }}>
              {isFirstInRun ? (
                <Avatar
                  name={senderName || 'Member'}
                  avatarUrl={senderAvatarUrl ?? null}
                  size={32}
                />
              ) : null}
            </View>
          ) : null}

          <View
            style={{
              flex: 1,
              alignItems: item.mine ? 'flex-end' : 'flex-start',
            }}
          >
            {showSenderName && senderName && !item.mine && isFirstInRun ? (
              <Text
                style={{
                  color: isDark ? 'rgba(255,255,255,0.72)' : '#475569',
                  fontSize: 12.5,
                  fontWeight: '700',
                  marginLeft: 4,
                  marginBottom: 4,
                }}
              >
                {senderName}
              </Text>
            ) : null}

            <TouchableOpacity
              onLongPress={() => onLongPress(item)}
              delayLongPress={420}
              activeOpacity={0.88}
              style={{
                maxWidth: '80%',
                minWidth: item.deleted || item.unreadable ? 210 : undefined,
                backgroundColor: bubbleBg,
                borderRadius: 18,
                borderTopLeftRadius: !item.mine && !isFirstInRun ? 8 : 18,
                borderBottomLeftRadius: !item.mine && !isLastInRun ? 8 : 18,
                borderTopRightRadius: item.mine && !isFirstInRun ? 8 : 18,
                borderBottomRightRadius: item.mine && !isLastInRun ? 8 : 18,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderWidth: bubbleBorder === 'transparent' ? 0 : 1,
                borderColor: bubbleBorder,
                ...(!item.mine && !isDark
                  ? { shadowColor: '#031D44', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1 }
                  : null),
              }}
            >
              {item.deleted ? (
                <Text
                  style={{
                    color: isDark ? 'rgba(255,255,255,0.48)' : c.textMuted,
                    fontSize: 15,
                    fontStyle: 'italic',
                  }}
                >
                  This message was deleted
                </Text>
              ) : item.unreadable ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AppIcon name="Lock" size={16} color={c.textMuted} />
                  <Text
                    style={{
                      color: isDark ? 'rgba(255,255,255,0.62)' : c.textSecondary,
                      fontSize: 14,
                      flexShrink: 1,
                    }}
                  >
                    Sent before you set up chat on this device.
                  </Text>
                </View>
              ) : (
                <>
                  {quotedText ? (
                    <View
                      style={{
                        borderLeftWidth: 3,
                        borderLeftColor: item.mine ? (isDark ? '#F9AB55' : 'rgba(255,255,255,0.8)') : c.accent,
                        borderRadius: 10,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        marginBottom: 8,
                        backgroundColor: item.mine
                          ? isDark
                            ? 'rgba(0,0,0,0.22)'
                            : 'rgba(255,255,255,0.14)'
                          : isDark
                          ? 'rgba(255,255,255,0.06)'
                          : '#EEF3FA',
                      }}
                    >
                      {quotedName ? (
                        <Text
                          style={{
                            color: item.mine ? (isDark ? '#F9AB55' : '#FFFFFF') : isDark ? '#F9AB55' : '#084887',
                            fontSize: 12.5,
                            fontWeight: '800',
                            marginBottom: 2,
                          }}
                          numberOfLines={1}
                        >
                          {quotedName}
                        </Text>
                      ) : null}
                      <Text
                        style={{
                          color: item.mine
                            ? 'rgba(255,255,255,0.74)'
                            : isDark
                            ? 'rgba(255,255,255,0.62)'
                            : c.textSecondary,
                          fontSize: 13,
                        }}
                        numberOfLines={2}
                      >
                        {quotedText}
                      </Text>
                    </View>
                  ) : null}
                  {payload?.t === 'text' ? (
                    <Text
                      style={{
                        color: textColor,
                        fontSize: 16,
                        lineHeight: 22,
                        letterSpacing: -0.1,
                      }}
                    >
                      {payload.body}
                    </Text>
                  ) : payload ? (
                    <MediaBubble
                      item={item}
                      progress={progress}
                      mediaUri={mediaUri}
                      onLoad={() => onLoadMedia(item)}
                    />
                  ) : null}
                </>
              )}

              {item.status === 'failed' ? (
                <TouchableOpacity
                  testID={`chat-retry-${item.clientMessageId}`}
                  onPress={() => onRetry(item)}
                >
                  <Text style={{ color: '#F87171', fontSize: 13, fontWeight: '700', marginTop: 5 }}>
                    Not sent · Tap to retry
                  </Text>
                </TouchableOpacity>
              ) : null}
            </TouchableOpacity>

            {/* Quiet timestamp & ticks tucked beneath the last bubble of a run */}
            {showMeta ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  marginTop: 4,
                  marginHorizontal: 6,
                }}
              >
                <Text
                  style={{
                    color: isDark ? 'rgba(255,255,255,0.42)' : '#64748B',
                    fontSize: 11,
                    fontWeight: '500',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {timeStr}
                </Text>
                {item.mine && status ? (
                  <Text
                    style={{
                      color: item.seen
                        ? isDark
                          ? '#F9AB55'
                          : '#084887'
                        : isDark
                        ? 'rgba(255,255,255,0.45)'
                        : '#64748B',
                      fontSize: 11.5,
                      fontWeight: '800',
                    }}
                  >
                    {status}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </RowView>
      </View>
    );
  },
);

function OlderSpinner() {
  const { colors: c } = useTheme();
  return <ActivityIndicator color={c.accent} style={{ padding: 14 }} />;
}

/** Shown at the very start of a chat. */
function ChatStartNote() {
  const { isDark } = useTheme();
  return (
            <View testID="chat-e2e-note" style={{ alignItems: 'center', paddingHorizontal: 36, paddingTop: 10, paddingBottom: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  borderRadius: 14,
                  backgroundColor: isDark ? 'rgba(249,171,85,0.08)' : '#FFF7EC',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(249,171,85,0.22)' : '#F8E2C4',
                }}
              >
                <AppIcon name="Lock" size={13} color={isDark ? '#F9AB55' : '#B45309'} />
                <Text style={{ flexShrink: 1, color: isDark ? 'rgba(255,255,255,0.7)' : '#7C5A2E', fontSize: 12.5, lineHeight: 17, textAlign: 'center' }}>
                  Messages are end-to-end encrypted. Only people in this chat can read them.
                </Text>
              </View>
            </View>
  );
}

function MediaBubble({ item, progress, mediaUri, onLoad }: { item: ChatItem; progress?: number; mediaUri?: string; onLoad: () => void }) {
  const { colors: c } = useTheme();
  const payload = item.payload;
  if (!payload || payload.t === 'text') return null;
  const size = sizeLabel(payload.size);
  if (mediaUri && Platform.OS === 'web' && payload.t === 'video') return React.createElement('video', { controls: true, src: mediaUri, style: { width: 240, maxWidth: '100%', borderRadius: 12 } });
  if (mediaUri && Platform.OS === 'web' && payload.t === 'audio') return React.createElement('audio', { controls: true, src: mediaUri });
  if (mediaUri && Platform.OS === 'web' && payload.t === 'file') return React.createElement('a', { href: mediaUri, download: payload.name ?? 'artha-file', style: { color: c.accent, fontSize: 16 } }, `Download ${payload.name ?? 'file'}`);
  if (mediaUri && payload.t === 'image') return <Image source={{ uri: mediaUri }} style={{ width: 220, height: 180, borderRadius: 12 }} resizeMode="cover" />;
  return <TouchableOpacity onPress={onLoad} activeOpacity={0.8} style={{ minWidth: 180 }}><Text style={{ color: c.textPrimary, fontSize: 16, fontWeight: '700' }}>{payload.t === 'image' ? 'Photo' : payload.t === 'video' ? 'Video' : payload.t === 'audio' ? 'Audio' : 'File'}</Text><Text style={{ color: c.textSecondary, fontSize: 14, marginTop: 4 }}>{payload.t === 'image' && payload.size > 3 * 1024 * 1024 ? `Tap to load (${size})` : size}{payload.durationMs ? ` · ${Math.round(payload.durationMs / 1000)} sec` : ''}</Text>{Platform.OS !== 'web' && (payload.t === 'video' || payload.t === 'audio' || payload.t === 'file') ? <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 7 }}>Playback in the app is coming in the next update.</Text> : null}{progress !== undefined && progress < 1 ? <View style={{ height: 6, backgroundColor: c.border, borderRadius: 3, marginTop: 9 }}><View style={{ height: 6, width: `${Math.round(progress * 100)}%`, backgroundColor: c.accent, borderRadius: 3 }} /></View> : null}</TouchableOpacity>;
}

export const ChatThread: React.FC<{ conversationId: string; onBack: () => void }> = memo(({ conversationId, onBack }) => {
  const { colors: c, isDark } = useTheme();
  const { engine, messages, hasOlder, conversation } = useChatThread(conversationId);
  const { data: group } = useGroupDetail(conversation?.groupId ?? null);
  const [composer, setComposer] = useState('');
  const [replyTo, setReplyTo] = useState<ChatItem | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [messageMenu, setMessageMenu] = useState<ChatItem | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportItem, setReportItem] = useState<ChatItem | null>(null);
  const [reportReason, setReportReason] = useState<'SPAM' | 'ABUSE' | 'FRAUD' | 'OTHER'>('SPAM');
  const [includeText, setIncludeText] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [devices, setDevices] = useState<Array<{ deviceId: string; userId: string; publicKey: string }>>([]);
  const [securityNumbers, setSecurityNumbers] = useState<string[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [readOnly, setReadOnly] = useState(Boolean(conversation?.isArchived));
  const [mediaProgress, setMediaProgress] = useState<Record<string, number>>({});
  const [mediaUris, setMediaUris] = useState<Record<string, string>>({});
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState<Record<string, boolean>>({});
  const cacheRef = useRef<Map<string, string>>(new Map());
  // Chat's own confirm and notice boxes: system Alert does nothing on web and can hide behind this Modal.
  const [confirmBox, setConfirmBox] = useState<{ title: string; message: string; label: string; run: () => void } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menuView, setMenuView] = useState<'main' | 'mute'>('main');
  const [typingUserIds, setTypingUserIds] = useState<string[]>([]);
  const lastTypingSentRef = useRef<number>(0);
  const amTypingRef = useRef<boolean>(false);

  // Instant long-poll loop for zero-lag typing indicators (WhatsApp-style).
  useEffect(() => {
    if (typeof jest !== 'undefined') return;
    let active = true;
    let since: number | undefined;
    let backoff = 1000;

    const loop = async () => {
      while (active) {
        try {
          const res = await chatApi.getTyping(conversationId, {
            since,
            waitMs: since === undefined ? 0 : 12_000,
          });
          if (!active) return;
          since = res.version;
          backoff = 1000;
          setTypingUserIds((prev) => {
            const next = res.typingUserIds ?? [];
            if (prev.length === next.length && prev.every((id, i) => id === next[i])) {
              return prev;
            }
            return next;
          });
        } catch {
          if (!active) return;
          await new Promise((r) => setTimeout(r, backoff));
          backoff = Math.min(backoff * 2, 10_000);
        }
      }
    };

    void loop();
    return () => {
      active = false;
      if (amTypingRef.current) {
        amTypingRef.current = false;
        void chatApi.sendTyping(conversationId, false).catch(() => {});
      }
    };
  }, [conversationId]);

  const stopTypingNow = useCallback(() => {
    if (!amTypingRef.current || typeof jest !== 'undefined') return;
    amTypingRef.current = false;
    lastTypingSentRef.current = 0;
    void chatApi.sendTyping(conversationId, false).catch(() => {});
  }, [conversationId]);

  const notifyTyping = useCallback(
    (text: string) => {
      if (readOnly || typeof jest !== 'undefined') return;
      if (!text.trim()) {
        stopTypingNow();
        return;
      }
      const now = Date.now();
      if (amTypingRef.current && now - lastTypingSentRef.current < 2500) return;
      amTypingRef.current = true;
      lastTypingSentRef.current = now;
      void chatApi.sendTyping(conversationId, true).catch(() => {});
    },
    [conversationId, readOnly, stopTypingNow],
  );
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor>({ top: 72, right: 12 });

  useEffect(() => setReadOnly(Boolean(conversation?.isArchived)), [conversation?.isArchived]);
  const title = conversation?.title ?? 'Chat';
  const mutedUntil = conversation?.mutedUntil ? new Date(conversation.mutedUntil) : null;
  const isMuted = Boolean(mutedUntil && mutedUntil.getTime() > Date.now());
  const subtitle = conversation?.kind === 'GROUP' ? (group?.memberCount ? `${group.memberCount} members` : 'Group chat') : null;
  const getSenderMeta = useCallback(
    (item: ChatItem) => {
      if (conversation?.kind === 'GROUP') {
        const member = group?.members.find((m) => m.userId === item.senderId);
        return { name: member?.displayName ?? 'Member', avatarUrl: member?.avatarUrl ?? null };
      }
      return { name: conversation?.title ?? 'Friend', avatarUrl: conversation?.avatarUrl ?? null };
    },
    [conversation?.kind, conversation?.title, conversation?.avatarUrl, group?.members],
  );

  const loadOlder = async () => {
    if (!engine || !hasOlder || loadingOlder) return;
    setLoadingOlder(true);
    try { await engine.loadOlder(conversationId); } finally { setLoadingOlder(false); }
  };

  const sendText = async () => {
    const text = composer.trim();
    if (!engine || !text || readOnly) return;
    setComposer('');
    setReplyTo(null);
    stopTypingNow();
    await engine.sendText(conversationId, text, replyTo?.id ?? null);
    const failed = engine.getMessages(conversationId).some((item) => item.mine && item.status === 'failed');
    if (failed && conversation?.isArchived) setReadOnly(true);
  };

  const downloadMedia = async (item: ChatItem, openViewer = true) => {
    if (!engine || !item.payload || item.payload.t === 'text' || mediaLoading[item.clientMessageId]) return;
    const cached = cacheRef.current.get(item.clientMessageId);
    if (cached) { setMediaUris((prev) => ({ ...prev, [item.clientMessageId]: cached })); if (openViewer && item.payload.t === 'image') setViewerUri(cached); return; }
    setMediaLoading((prev) => ({ ...prev, [item.clientMessageId]: true }));
    try {
      const bytes = await engine.downloadMedia(item);
      const uri = `data:${item.payload.mime};base64,${toBase64(bytes)}`;
      cacheRef.current.set(item.clientMessageId, uri);
      while (cacheRef.current.size > 30) cacheRef.current.delete(cacheRef.current.keys().next().value as string);
      setMediaUris((prev) => ({ ...prev, [item.clientMessageId]: uri }));
      if (openViewer && item.payload.t === 'image') setViewerUri(uri);
    } catch { setNotice('Could not load the attachment. Please try again.'); } finally { setMediaLoading((prev) => ({ ...prev, [item.clientMessageId]: false })); }
  };

  const pickMedia = async (source: 'gallery' | 'camera') => {
    setAttachmentOpen(false);
    const result = source === 'camera' ? await launchCamera({ mediaType: 'photo', includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.8 }) : await launchImageLibrary({ mediaType: 'mixed', selectionLimit: 1, includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.8 });
    const asset: Asset | undefined = result.assets?.[0];
    if (!asset || !engine) return;
    const kind = (asset.type ?? '').startsWith('image/') ? 'IMAGE' : (asset.type ?? '').startsWith('video/') ? 'VIDEO' : 'FILE';
    try {
      let bytes: Uint8Array;
      if (kind === 'IMAGE' && asset.base64) bytes = fromBase64(asset.base64);
      else if (asset.uri) bytes = new Uint8Array(await (await fetch(asset.uri)).arrayBuffer());
      else throw new Error('No file data');
      const limit = kind === 'IMAGE' ? MAX_IMAGE_BYTES : kind === 'VIDEO' ? MAX_VIDEO_BYTES : MAX_FILE_BYTES;
      if (bytes.length > limit) { setNotice(`${kind === 'IMAGE' ? 'Images' : kind === 'VIDEO' ? 'Videos' : 'Files'} must be ${sizeLabel(limit)} or smaller.`); return; }
      await engine.sendMedia(conversationId, { kind, bytes, mime: asset.type ?? 'application/octet-stream', name: asset.fileName, w: asset.width, h: asset.height, durationMs: asset.duration ? Math.round(asset.duration * 1000) : undefined }, (fraction) => {
        const item = engine.getMessages(conversationId).find((candidate) => candidate.status === 'sending' && candidate.kind === kind && candidate.mine);
        if (item) setMediaProgress((prev) => ({ ...prev, [item.clientMessageId]: fraction }));
      });
    } catch { setNotice('Could not send the attachment. Please try again.'); }
  };

  const openSecurity = async () => {
    if (!engine) return;
    setSecurityOpen(true);
    if (conversation?.kind !== 'DIRECT') return;
    try { const [mine, recipient] = await Promise.all([engine.myPublicKey(), engine.recipientDevices(conversationId)]); setDevices(recipient); setSecurityNumbers(recipient.map((device) => safetyNumber(mine, device.publicKey))); } catch { setDevices([]); }
  };

  const ordered = useMemo(() => [...messages].reverse(), [messages]);
  const renderMessage = ({ item, index }: { item: ChatItem; index: number }) => {
    const quoted = item.replyToId ? messages.find((candidate) => candidate.id === item.replyToId || candidate.clientMessageId === item.replyToId) : undefined;
    const senderMeta = getSenderMeta(item);
    return (
      <MessageRow
        item={item}
        older={ordered[index + 1]}
        newer={ordered[index - 1]}
        senderName={senderMeta.name}
        showSenderName={conversation?.kind === 'GROUP'}
        senderAvatarUrl={senderMeta.avatarUrl}
        progress={mediaProgress[item.clientMessageId]}
        mediaUri={mediaUris[item.clientMessageId]}
        quotedText={item.replyToId ? (quoted?.payload?.t === 'text' ? quoted.payload.body : 'Original message') : undefined}
        quotedName={item.replyToId && quoted ? (quoted.mine ? 'You' : getSenderMeta(quoted).name) : undefined}
        onRetry={(candidate) => void engine?.retry(candidate)}
        onLongPress={setMessageMenu}
        onLoadMedia={(candidate) => void downloadMedia(candidate)}
      />
    );
  };
  const autoLoadRef = useRef<(item: ChatItem) => void>(() => {});
  autoLoadRef.current = (item) => {
    if (item.payload?.t === 'image' && item.payload.size <= 3 * 1024 * 1024 && !mediaUris[item.clientMessageId]) void downloadMedia(item, false);
  };
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Array<{ item: ChatItem }> }) => {
    viewableItems.forEach(({ item }) => autoLoadRef.current(item));
  }).current;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: isDark ? '#0B0B0D' : '#F7F5FB' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ChatBackdrop />
      <ChatHeader
        title={title}
        subtitle={subtitle}
        avatarUrl={conversation?.avatarUrl ?? group?.imageUrl ?? null}
        muted={isMuted}
        onBack={onBack}
        onMenu={(anchor) => { setMenuAnchor(anchor); setMenuOpen(true); }}
      />
      <FlatList
        inverted
        data={ordered}
        keyExtractor={(item) => item.clientMessageId}
        renderItem={renderMessage}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: 40 }}
        onEndReached={loadOlder}
        onEndReachedThreshold={0.2}
        ListFooterComponent={loadingOlder ? OlderSpinner : !hasOlder ? ChatStartNote : undefined}
        contentContainerStyle={{ paddingVertical: 14 }}
      />
      {(() => {
        const firstId = typingUserIds[0];
        const member = firstId ? group?.members.find((m) => m.userId === firstId) : undefined;
        const typingName =
          conversation?.kind === 'GROUP'
            ? member?.displayName ?? 'Someone'
            : conversation?.title ?? 'Friend';
        const typingAvatar =
          conversation?.kind === 'GROUP'
            ? member?.avatarUrl ?? null
            : conversation?.avatarUrl ?? null;
        return (
          <TypingIndicator
            visible={typingUserIds.length > 0}
            name={typingName}
            avatarUrl={typingAvatar}
          />
        );
      })()}
      {replyTo ? (
        <View
          style={{
            marginHorizontal: 14,
            marginBottom: 6,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderLeftWidth: 3,
            borderLeftColor: c.accent,
            backgroundColor: isDark ? '#18181C' : '#FFFFFF',
            borderRadius: 12,
            flexDirection: 'row',
            alignItems: 'center',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : '#DCE3F0',
          }}
        >
          <Text style={{ color: c.textSecondary, fontSize: 13.5, flex: 1 }} numberOfLines={1}>
            Replying to {replyTo.payload?.t === 'text' ? replyTo.payload.body : 'Original message'}
          </Text>
          <TouchableOpacity onPress={() => setReplyTo(null)} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <AppIcon name="X" size={16} color={c.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}
      {notice ? (
        <TouchableOpacity
          testID="chat-notice"
          onPress={() => setNotice(null)}
          style={{
            marginHorizontal: 14,
            marginBottom: 8,
            padding: 12,
            borderRadius: 14,
            backgroundColor: isDark ? '#1E1416' : '#FEF2F2',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(239,68,68,0.35)' : '#FECACA',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AppIcon name="CircleAlert" size={18} color={c.negative} />
          <Text style={{ color: c.textPrimary, fontSize: 14.5, flex: 1 }}>{notice}</Text>
          <AppIcon name="X" size={16} color={c.textMuted} />
        </TouchableOpacity>
      ) : null}
      {readOnly ? (
        <View
          testID="chat-read-only"
          style={{
            marginHorizontal: 14,
            marginBottom: Platform.OS === 'ios' ? 24 : 14,
            padding: 14,
            borderRadius: 16,
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#EAE6F2',
            alignItems: 'center',
          }}
        >
          <Text style={{ color: c.textSecondary, fontSize: 15, textAlign: 'center' }}>
            You can read this chat but can't send messages.
          </Text>
        </View>
      ) : (
        <View
          style={{
            paddingHorizontal: 12,
            paddingTop: 8,
            paddingBottom: Platform.OS === 'ios' ? 22 : 12,
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 8,
          }}
        >
          {/* Floating circular attach button */}
          <TouchableOpacity
            onPress={() => setAttachmentOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Add photo or video"
            activeOpacity={0.8}
            style={{
              width: 46,
              height: 46,
              borderRadius: 23,
              backgroundColor: isDark ? '#18181C' : '#FFFFFF',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#DCE3F0',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AppIcon name="Camera" size={20} color={isDark ? 'rgba(255,255,255,0.85)' : '#031D44'} />
          </TouchableOpacity>

          {/* Floating pill message composer */}
          <View
            style={{
              flex: 1,
              borderRadius: 24,
              backgroundColor: isDark ? '#18181C' : '#FFFFFF',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#DCE3F0',
              paddingHorizontal: 16,
              paddingVertical: 4,
              maxHeight: 120,
            }}
          >
            <TextInput
              testID="chat-composer"
              value={composer}
              onChangeText={(value) => {
                const next = value.slice(0, MAX_TEXT_LENGTH);
                setComposer(next);
                notifyTyping(next);
              }}
              placeholder="Message..."
              placeholderTextColor={isDark ? 'rgba(255,255,255,0.42)' : '#94A3B8'}
              multiline
              style={{
                minHeight: 38,
                maxHeight: 105,
                color: c.textPrimary,
                fontSize: 16,
                paddingTop: 8,
                paddingBottom: 8,
              }}
            />
          </View>

          {/* Floating circular send button */}
          <View style={{ alignItems: 'center', gap: 2 }}>
            <TouchableOpacity
              testID="chat-send-button"
              disabled={!composer.trim()}
              onPress={() => void sendText()}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              activeOpacity={0.82}
              style={{
                width: 46,
                height: 46,
                borderRadius: 23,
                backgroundColor: composer.trim()
                  ? isDark
                    ? '#F58A07'
                    : '#084887'
                  : isDark
                  ? '#18181C'
                  : '#E2E8F0',
                borderWidth: composer.trim() ? 0 : 1,
                borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#CBD5E1',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AppIcon
                name="Send"
                size={18}
                color={
                  composer.trim()
                    ? isDark
                      ? '#000000'
                      : '#FFFFFF'
                    : isDark
                    ? 'rgba(255,255,255,0.4)'
                    : '#64748B'
                }
              />
            </TouchableOpacity>
            {composer.length > MAX_TEXT_LENGTH - 200 ? (
              <Text style={{ color: c.textMuted, fontSize: 10 }}>
                {MAX_TEXT_LENGTH - composer.length}
              </Text>
            ) : null}
          </View>
        </View>
      )}

      <ChatOptionsMenu
        visible={menuOpen}
        anchor={menuAnchor}
        view={menuView}
        isDirect={conversation?.kind === 'DIRECT'}
        mutedUntil={isMuted ? mutedUntil : null}
        onView={setMenuView}
        onClose={() => { setMenuOpen(false); setMenuView('main'); }}
        onMute={(until) => { setMenuOpen(false); setMenuView('main'); void engine?.mute(conversationId, until).catch(() => setNotice('Could not change notifications. Try again.')); }}
        onVerify={() => { setMenuOpen(false); setMenuView('main'); void openSecurity(); }}
        onClear={() => { setMenuOpen(false); setMenuView('main'); setConfirmBox({ title: 'Clear this chat?', message: 'Messages are removed from this device for you only. Others still see them.', label: 'Clear chat', run: () => void engine?.clearChat(conversationId) }); }}
      />
      <Modal visible={Boolean(messageMenu)} transparent animationType="fade" onRequestClose={() => setMessageMenu(null)}><Pressable onPress={() => setMessageMenu(null)} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }}><View style={{ backgroundColor: c.surface, padding: 14, borderTopLeftRadius: 22, borderTopRightRadius: 22, gap: 5 }}><MenuRow label="Reply" icon="ArrowRight" onPress={() => { if (messageMenu) setReplyTo(messageMenu); setMessageMenu(null); }} />{messageMenu?.payload?.t === 'text' ? <MenuRow label="Copy" icon="Copy" onPress={() => { copyText(messageMenu.payload?.t === 'text' ? messageMenu.payload.body : ''); setMessageMenu(null); }} /> : null}{messageMenu?.mine && !messageMenu.id.startsWith('local:') && !messageMenu.deleted ? <MenuRow label="Delete for everyone" icon="Trash2" onPress={() => { const item = messageMenu; setMessageMenu(null); setConfirmBox({ title: 'Delete this message?', message: 'Everyone in this chat will lose it.', label: 'Delete', run: () => void engine?.deleteForEveryone(item) }); }} /> : null}{messageMenu && !messageMenu.mine ? <MenuRow label="Report" icon="Flag" onPress={() => { setReportItem(messageMenu); setReportOpen(true); setMessageMenu(null); }} /> : null}{messageMenu?.status === 'failed' ? <MenuRow label="Delete" icon="Trash2" onPress={() => { if (messageMenu) engine?.discard(messageMenu); setMessageMenu(null); }} /> : null}</View></Pressable></Modal>
      <Modal visible={reportOpen} transparent animationType="slide" onRequestClose={() => setReportOpen(false)}><View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}><View style={{ backgroundColor: c.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12 }}><Text style={{ color: c.textPrimary, fontSize: 20, fontWeight: '800' }}>Report message</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(['SPAM', 'ABUSE', 'FRAUD', 'OTHER'] as const).map((reason) => <TouchableOpacity key={reason} onPress={() => setReportReason(reason)} style={{ paddingHorizontal: 14, minHeight: 42, justifyContent: 'center', borderRadius: 20, backgroundColor: reportReason === reason ? c.accent : c.backgroundSecondary }}><Text style={{ color: reportReason === reason ? (isDark ? '#000' : '#FFF') : c.textPrimary, fontWeight: '800' }}>{reason}</Text></TouchableOpacity>)}</View><TouchableOpacity onPress={() => setIncludeText((value) => !value)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}><AppIcon name={includeText ? 'CheckCircle2' : 'CircleAlert'} size={20} color={includeText ? c.accent : c.textMuted} /><Text style={{ color: c.textSecondary, fontSize: 16, flex: 1 }}>Include this message so Artha can review it</Text></TouchableOpacity><TouchableOpacity onPress={() => { if (reportItem) void engine?.report(reportItem, reportReason, includeText); setReportOpen(false); setReportItem(null); }} style={{ minHeight: 48, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: isDark ? '#000' : '#FFF', fontSize: 16, fontWeight: '800' }}>Submit report</Text></TouchableOpacity></View></View></Modal>
      <Modal visible={securityOpen} transparent animationType="slide" onRequestClose={() => setSecurityOpen(false)}><View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}><View style={{ maxHeight: '78%', backgroundColor: c.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18 }}><Text style={{ color: c.textPrimary, fontSize: 21, fontWeight: '800' }}>Verify security</Text><Text style={{ color: c.textSecondary, fontSize: 16, lineHeight: 23, marginTop: 10 }}>Compare these numbers with your friend in person. If they match, no one can read your messages.</Text>{conversation?.kind !== 'DIRECT' ? <Text style={{ color: c.textMuted, fontSize: 16, marginTop: 20 }}>Security numbers are available for direct chats.</Text> : devices.length ? devices.map((device, index) => <View key={device.deviceId} style={{ marginTop: 18, padding: 14, borderRadius: 14, backgroundColor: c.backgroundSecondary }}><Text style={{ color: c.textSecondary, fontSize: 14, fontWeight: '700' }}>Friend's device {index + 1}</Text><Text style={{ color: c.textPrimary, fontSize: 22, fontWeight: '800', letterSpacing: 1, marginTop: 8 }}>{securityNumbers[index]}</Text></View>) : <ActivityIndicator color={c.accent} style={{ marginTop: 24 }} />}<TouchableOpacity onPress={() => setSecurityOpen(false)} style={{ marginTop: 20, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.accent, fontSize: 16, fontWeight: '800' }}>Done</Text></TouchableOpacity></View></View></Modal>
      <BottomSheetModal visible={attachmentOpen} onClose={() => setAttachmentOpen(false)} maxHeight="42%"><View style={{ padding: 20, gap: 8 }}><Text style={{ color: c.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: 4 }}>Add to chat</Text><MenuRow label="Photo or video from gallery" icon="Film" onPress={() => void pickMedia('gallery')} /><MenuRow label="Camera" icon="Camera" onPress={() => void pickMedia('camera')} /></View></BottomSheetModal>
      <Modal visible={Boolean(confirmBox)} transparent animationType="fade" onRequestClose={() => setConfirmBox(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 28, backgroundColor: 'rgba(0,0,0,0.45)' }}><View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 20, gap: 10 }}><Text style={{ color: c.textPrimary, fontSize: 19, fontWeight: '800' }}>{confirmBox?.title}</Text><Text style={{ color: c.textSecondary, fontSize: 16, lineHeight: 22 }}>{confirmBox?.message}</Text><View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}><TouchableOpacity testID="chat-confirm-cancel" onPress={() => setConfirmBox(null)} style={{ minHeight: 46, paddingHorizontal: 18, justifyContent: 'center' }}><Text style={{ color: c.textPrimary, fontSize: 16, fontWeight: '700' }}>Cancel</Text></TouchableOpacity><TouchableOpacity testID="chat-confirm-ok" onPress={() => { const run = confirmBox?.run; setConfirmBox(null); run?.(); }} style={{ minHeight: 46, paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center', backgroundColor: c.negative }}><Text style={{ color: '#FFF', fontSize: 16, fontWeight: '800' }}>{confirmBox?.label}</Text></TouchableOpacity></View></View></View></Modal>
      <Modal visible={Boolean(viewerUri)} transparent animationType="fade" onRequestClose={() => setViewerUri(null)}><View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' }}><TouchableOpacity onPress={() => setViewerUri(null)} style={{ position: 'absolute', top: 35, right: 15, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}><AppIcon name="X" size={24} color="#FFF" /></TouchableOpacity>{viewerUri ? <Image source={{ uri: viewerUri }} style={{ width: '100%', height: '78%' }} resizeMode="contain" /> : null}</View></Modal>
    </KeyboardAvoidingView>
  );
});

function mutedLabel(until: Date): string {
  if (until.getFullYear() >= 2090) return 'Muted';
  const sameDay = until.toDateString() === new Date().toDateString();
  return `Muted until ${sameDay ? until.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : until.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

function DropdownRow({
  testID,
  icon,
  label,
  detail,
  onPress,
  danger,
  trailing,
}: {
  testID?: string;
  icon?: any;
  label: string;
  detail?: string;
  onPress: () => void;
  danger?: boolean;
  trailing?: 'chevron';
}) {
  const { colors: c, isDark } = useTheme();
  const tint = danger ? c.negative : isDark ? '#FFFFFF' : '#031D44';
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      style={({ pressed }) => ({
        minHeight: 52,
        paddingHorizontal: 18,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        backgroundColor: pressed ? (isDark ? 'rgba(255,255,255,0.07)' : '#F1F5F9') : 'transparent',
      })}
    >
      {icon ? <AppIcon name={icon} size={21} color={danger ? c.negative : isDark ? 'rgba(255,255,255,0.78)' : '#475569'} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: tint, fontSize: 16, fontWeight: '500' }} numberOfLines={1}>{label}</Text>
        {detail ? <Text style={{ color: c.textMuted, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>{detail}</Text> : null}
      </View>
      {trailing === 'chevron' ? <AppIcon name="ChevronRight" size={17} color={c.textMuted} /> : null}
    </Pressable>
  );
}

/** Three-dot menu: a card that drops from the button, like a phone's overflow menu. */
function ChatOptionsMenu({
  visible,
  anchor,
  view,
  isDirect,
  mutedUntil,
  onView,
  onClose,
  onMute,
  onVerify,
  onClear,
}: {
  visible: boolean;
  anchor: MenuAnchor;
  view: 'main' | 'mute';
  isDirect: boolean;
  mutedUntil: Date | null;
  onView: (view: 'main' | 'mute') => void;
  onClose: () => void;
  onMute: (until: Date | null) => void;
  onVerify: () => void;
  onClear: () => void;
}) {
  const { isDark } = useTheme();
  const divider = <View style={{ height: StyleSheet.hairlineWidth, marginVertical: 4, backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : '#E2E8F0' }} />;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable testID="chat-options-backdrop" onPress={onClose} style={{ flex: 1, backgroundColor: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(15,23,42,0.08)' }}>
        <Pressable
          testID="chat-options-menu"
          onPress={() => undefined}
          style={{
            position: 'absolute',
            top: anchor.top,
            right: anchor.right,
            width: 264,
            paddingVertical: 6,
            borderRadius: 18,
            backgroundColor: isDark ? '#1C1C21' : '#FFFFFF',
            borderWidth: isDark ? 1 : 0,
            borderColor: 'rgba(255,255,255,0.10)',
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: isDark ? 0.5 : 0.16,
            shadowRadius: 24,
            elevation: 12,
          }}
        >
          {view === 'mute' ? (
            <>
              <DropdownRow testID="chat-mute-back" icon="ChevronLeft" label="Mute notifications" onPress={() => onView('main')} />
              {divider}
              <DropdownRow testID="chat-mute-8h" label="For 8 hours" onPress={() => onMute(new Date(Date.now() + 8 * 3600000))} />
              <DropdownRow testID="chat-mute-1w" label="For 1 week" onPress={() => onMute(new Date(Date.now() + 7 * 86400000))} />
              <DropdownRow testID="chat-mute-always" label="Always" onPress={() => onMute(new Date('2099-01-01'))} />
            </>
          ) : (
            <>
              {mutedUntil ? (
                <DropdownRow testID="chat-unmute" icon="Bell" label="Unmute notifications" detail={mutedLabel(mutedUntil)} onPress={() => onMute(null)} />
              ) : (
                <DropdownRow testID="chat-option-mute" icon="BellOff" label="Mute notifications" trailing="chevron" onPress={() => onView('mute')} />
              )}
              {isDirect ? <DropdownRow testID="chat-option-verify" icon="Shield" label="Verify security" onPress={onVerify} /> : null}
              {divider}
              <DropdownRow testID="chat-option-clear" icon="Trash2" label="Clear chat" danger onPress={onClear} />
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function MenuRow({ label, icon, onPress }: { label: string; icon: any; onPress: () => void }) {
  const { colors: c } = useTheme();
  return <TouchableOpacity onPress={onPress} style={{ minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}><AppIcon name={icon} size={19} color={c.textPrimary} /><Text style={{ color: c.textPrimary, fontSize: 16, fontWeight: '600' }}>{label}</Text></TouchableOpacity>;
}

export const ChatModal: React.FC<{ visible: boolean; onClose: () => void; target?: ChatTarget | null }> = ({ visible, onClose, target }) => {
  const engine = useChatEngine();
  const { colors: c, isDark } = useTheme();
  // Context (not the hook) so this also renders where no SafeAreaProvider exists.
  const insets = useContext(SafeAreaInsetsContext);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);

  const openConversation = useCallback(() => {
    if (!target || !engine) return;
    setOpening(true);
    setOpenFailed(false);
    const open = target.type === 'group' ? engine.openGroup(target.id) : engine.openDirect(target.id);
    void open
      .then((id) => {
        setConversationId(id);
        setOpenFailed(false);
      })
      .catch(() => {
        setConversationId(null);
        setOpenFailed(true);
      })
      .finally(() => setOpening(false));
  }, [target, engine]);

  useEffect(() => {
    if (!visible) {
      setConversationId(null);
      setOpenFailed(false);
      setOpening(false);
      return;
    }
    openConversation();
  }, [visible, openConversation]);

  // Chats open only from a group or a friend; there is no chat list.
  if (!visible || !target) return null;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="92%" flush>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {conversationId ? (
          <ChatThread conversationId={conversationId} onBack={onClose} />
        ) : openFailed ? (
          <View style={{ flex: 1 }}>
            <ChatBackdrop />
            <ChatHeader title="Chat" showAvatar={false} onBack={onClose} />
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
              <AppIcon name="CircleAlert" size={32} color={c.textMuted} />
              <Text style={{ color: c.textPrimary, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>
                Could not open this chat
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 15, textAlign: 'center', lineHeight: 21 }}>
                Please check your connection and try again.
              </Text>
              <TouchableOpacity
                onPress={openConversation}
                style={{
                  marginTop: 4,
                  minHeight: 46,
                  paddingHorizontal: 22,
                  borderRadius: 14,
                  backgroundColor: c.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: isDark ? '#000000' : '#FFFFFF', fontSize: 15, fontWeight: '800' }}>
                  Try again
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <ChatBackdrop />
            <ChatHeader title="Chat" showAvatar={false} onBack={onClose} />
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={c.accent} />
            </View>
          </View>
        )}
      </View>
    </BottomSheetModal>
  );
};

/** WhatsApp-smooth typing bubble driven by a single 60fps phase clock + spring mount. */
export const TypingIndicator: React.FC<{
  visible: boolean;
  name?: string;
  avatarUrl?: string | null;
}> = memo(({ visible, name, avatarUrl }) => {
  const { isDark } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const enterAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const phase = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.spring(enterAnim, {
        toValue: 1,
        damping: 20,
        stiffness: 260,
        mass: 0.7,
        useNativeDriver: true,
      }).start();
      const loop = Animated.loop(
        Animated.timing(phase, {
          toValue: 1,
          duration: 1100,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      loop.start();
      return () => {
        loop.stop();
        phase.setValue(0);
      };
    } else {
      Animated.timing(enterAnim, {
        toValue: 0,
        duration: 150,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, enterAnim, phase]);

  if (!mounted) return null;

  const dotColor = isDark ? '#F9AB55' : '#084887';
  const dotWave = (center: number) => ({
    opacity: phase.interpolate({
      inputRange: [0, Math.max(0, center - 0.22), center, Math.min(1, center + 0.22), 1],
      outputRange: [0.32, 0.32, 1, 0.32, 0.32],
    }),
    transform: [
      {
        translateY: phase.interpolate({
          inputRange: [0, Math.max(0, center - 0.22), center, Math.min(1, center + 0.22), 1],
          outputRange: [0, 0, -4, 0, 0],
        }),
      },
      {
        scale: phase.interpolate({
          inputRange: [0, Math.max(0, center - 0.22), center, Math.min(1, center + 0.22), 1],
          outputRange: [0.86, 0.86, 1.18, 0.86, 0.86],
        }),
      },
    ],
  });

  return (
    <Animated.View
      accessibilityLabel={name ? `${name} is typing` : 'Typing'}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 5,
        gap: 8,
        opacity: enterAnim,
        transform: [
          { translateY: enterAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
          { scale: enterAnim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
        ],
      }}
    >
      {name ? <Avatar name={name} avatarUrl={avatarUrl ?? null} size={28} /> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 18,
          borderBottomLeftRadius: 6,
          backgroundColor: isDark ? '#1B1B20' : '#FFFFFF',
          borderWidth: 1,
          borderColor: isDark ? 'rgba(255,255,255,0.14)' : '#DCE3F0',
        }}
      >
        {[0.24, 0.44, 0.64].map((center, i) => (
          <Animated.View
            key={i}
            style={[
              {
                width: 7,
                height: 7,
                borderRadius: 3.5,
                backgroundColor: dotColor,
              },
              dotWave(center),
            ]}
          />
        ))}
      </View>
    </Animated.View>
  );
});

export type { ChatTarget };
