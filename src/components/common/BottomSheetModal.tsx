import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  DimensionValue,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Modal } from './Modal';
import { useTheme } from '../../context/ThemeContext';

interface BottomSheetModalProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Default '88%'. Use '82%' or '90%' for taller/shorter sheets. */
  maxHeight?: DimensionValue;
  /** Optional fixed height (e.g. '80%') for FlatList-heavy sheets. */
  height?: DimensionValue;
  /** Wrap sheet in KeyboardAvoidingView (default true). */
  avoidKeyboard?: boolean;
  /** Optional custom backdrop color (default '#000000'). */
  backdropColor?: string;
  /** Optional peak backdrop opacity (default 0.55). */
  backdropMaxOpacity?: number;
  /** Allow backdrop tap, swipe-down, and back button to dismiss (default true). */
  dismissible?: boolean;
  /**
   * Content fills the sheet edge to edge: the grab handle floats over it and
   * there is no bottom padding, so a full-bleed background (like chat) shows
   * no strip at the top or bottom.
   */
  flush?: boolean;
}

const DISMISS_DRAG_THRESHOLD = 95;

function computeSmoothDragTranslation(dy: number): number {
  if (dy < 0) {
    return -Math.min(Math.pow(Math.abs(dy), 0.7) * 2.0, 32);
  }
  if (dy <= DISMISS_DRAG_THRESHOLD) {
    return dy * 0.85;
  }
  const heldPart = DISMISS_DRAG_THRESHOLD * 0.85;
  return heldPart + (dy - DISMISS_DRAG_THRESHOLD) * 1.02;
}

/**
 * Shared bottom-to-top sheet container matching AccountPageSheetModal's
 * spring entrance, backdrop fade, and swipe-down-to-dismiss gesture.
 */
export const BottomSheetModal: React.FC<BottomSheetModalProps> = ({
  visible,
  onClose,
  children,
  maxHeight = '88%',
  height,
  avoidKeyboard = true,
  backdropColor = '#000000',
  backdropMaxOpacity = 0.55,
  dismissible = true,
  flush = false,
}) => {
  const { colors: c, isDark } = useTheme();
  const { height: screenHeight } = useWindowDimensions();
  const isJest = typeof jest !== 'undefined';

  const [internalVisible, setInternalVisible] = useState(isJest ? visible : false);
  const openProgress = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(new Animated.Value(screenHeight)).current;

  const dismissWithSpring = useCallback(
    (velocityY = 1.2) => {
      if (isJest) {
        setInternalVisible(false);
        onClose();
        return;
      }
      Animated.parallel([
        Animated.timing(openProgress, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(sheetTranslateY, {
          toValue: screenHeight,
          velocity: Math.max(velocityY * 480, 520),
          damping: 26,
          stiffness: 230,
          mass: 0.85,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setInternalVisible(false);
          onClose();
        }
      });
    },
    [isJest, onClose, openProgress, screenHeight, sheetTranslateY],
  );

  const snapBackWithSpring = useCallback(() => {
    Animated.parallel([
      Animated.spring(openProgress, {
        toValue: 1,
        damping: 18,
        stiffness: 240,
        mass: 0.75,
        useNativeDriver: true,
      }),
      Animated.spring(sheetTranslateY, {
        toValue: 0,
        damping: 15,
        stiffness: 265,
        mass: 0.72,
        useNativeDriver: true,
      }),
    ]).start();
  }, [openProgress, sheetTranslateY]);

  const handleDragMove = useCallback(
    (dy: number) => {
      const translated = computeSmoothDragTranslation(dy);
      sheetTranslateY.setValue(translated);
      if (dy > 0) {
        const nextBackdrop = Math.max(0.1, 1 - translated / (screenHeight * 0.55));
        openProgress.setValue(nextBackdrop);
      } else {
        openProgress.setValue(1);
      }
    },
    [openProgress, screenHeight, sheetTranslateY],
  );

  const handleDragEnd = useCallback(
    (dy: number, vy: number) => {
      const shouldDismiss = dy > DISMISS_DRAG_THRESHOLD || (dy > 36 && vy > 0.65);
      if (shouldDismiss) {
        dismissWithSpring(vy);
      } else {
        snapBackWithSpring();
      }
    },
    [dismissWithSpring, snapBackWithSpring],
  );

  const grabberPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderMove: (_, gestureState) => {
          handleDragMove(gestureState.dy);
        },
        onPanResponderRelease: (_, gestureState) => {
          handleDragEnd(gestureState.dy, gestureState.vy);
        },
        onPanResponderTerminate: () => {
          snapBackWithSpring();
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [handleDragEnd, handleDragMove, snapBackWithSpring],
  );

  const isClosingRef = useRef(false);

  useEffect(() => {
    if (isJest) {
      setInternalVisible(visible);
      openProgress.setValue(visible ? 1 : 0);
      sheetTranslateY.setValue(visible ? 0 : screenHeight);
      return;
    }

    if (visible) {
      isClosingRef.current = false;
      setInternalVisible(true);
      openProgress.setValue(0);
      sheetTranslateY.setValue(screenHeight);
      const raf = requestAnimationFrame(() => {
        openProgress.stopAnimation();
        sheetTranslateY.stopAnimation();
        Animated.parallel([
          Animated.timing(openProgress, {
            toValue: 1,
            duration: 160,
            useNativeDriver: true,
          }),
          Animated.spring(sheetTranslateY, {
            toValue: 0,
            damping: 24,
            stiffness: 300,
            mass: 0.68,
            useNativeDriver: true,
          }),
        ]).start();
      });
      return () => cancelAnimationFrame(raf);
    } else if (internalVisible && !isClosingRef.current) {
      isClosingRef.current = true;
      Animated.parallel([
        Animated.timing(openProgress, {
          toValue: 0,
          duration: 165,
          useNativeDriver: true,
        }),
        Animated.timing(sheetTranslateY, {
          toValue: screenHeight,
          duration: 185,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        isClosingRef.current = false;
        if (finished) {
          setInternalVisible(false);
        }
      });
    }
  }, [visible, internalVisible, isJest, openProgress, screenHeight, sheetTranslateY]);

  const backdropOpacity = openProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, backdropMaxOpacity],
  });

  const backdropLayer = (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: backdropColor, opacity: backdropOpacity },
      ]}
    />
  );

  const body = (
    <View style={styles.overlay}>
      <Pressable
        style={styles.backdrop}
        onPress={dismissible ? () => dismissWithSpring(1.2) : undefined}
      />
      <Animated.View
        style={[
          styles.sheetContainer,
          {
            backgroundColor: isDark ? c.midnight : c.surface,
            borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : c.border,
            maxHeight,
            ...(height !== undefined ? { height } : null),
            ...(flush ? { paddingBottom: 0 } : null),
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        {flush ? null : dismissible ? (
          <View {...grabberPanResponder.panHandlers} style={styles.grabberHitArea}>
            <View
              style={[
                styles.handleBar,
                { backgroundColor: isDark ? '#3F3F46' : '#CBD5E1' },
              ]}
            />
          </View>
        ) : (
          <View style={{ height: 14 }} />
        )}
        {children}
        {flush && dismissible ? (
          <View {...grabberPanResponder.panHandlers} style={[styles.grabberHitArea, styles.grabberFloating]}>
            <View
              style={[
                styles.handleBar,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(3,29,68,0.18)' },
              ]}
            />
          </View>
        ) : null}
      </Animated.View>
    </View>
  );

  // Never mount modal children, effects, or ToastHost while fully closed.
  // Keeps mounted during the exit spring animation (`internalVisible === true`).
  if (!visible && !internalVisible) {
    return null;
  }

  return (
    <Modal
      visible={internalVisible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={dismissible ? () => dismissWithSpring(1.2) : () => {}}
    >
      <View style={styles.flexOne}>
        {backdropLayer}
        {avoidKeyboard ? (
          <KeyboardAvoidingView behavior="padding" style={styles.flexOne}>
            {body}
          </KeyboardAvoidingView>
        ) : (
          body
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  sheetContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    paddingBottom: Platform.OS === 'ios' ? 16 : 8,
  },
  grabberHitArea: {
    paddingTop: 10,
    paddingBottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabberFloating: {
    position: 'absolute',
    top: 0,
    left: 96,
    right: 96,
    zIndex: 10,
  },
  handleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
});
