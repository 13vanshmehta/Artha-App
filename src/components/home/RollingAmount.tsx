import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleProp, Text, TextStyle } from 'react-native';
import { MASKED_AMOUNT } from '../../services/balancePrivacy';
import { splitINR } from '../../utils/rupees';

interface RollingAmountProps {
  value: number;
  hidden: boolean;
  /** False shows the new number straight away. */
  animate: boolean;
  style: StyleProp<TextStyle>;
  paiseStyle: StyleProp<TextStyle>;
}

/** Counts up (or down) to the new amount instead of jumping to it. */
export const RollingAmount: React.FC<RollingAmountProps> = ({ value, hidden, animate, style, paiseStyle }) => {
  const [shown, setShown] = useState(animate ? 0 : value);
  const shownRef = useRef(shown);

  useEffect(() => {
    const from = shownRef.current;
    const finish = () => {
      shownRef.current = value;
      setShown(value);
    };
    if (!animate || hidden || from === value) {
      finish();
      return undefined;
    }
    const progress = new Animated.Value(0);
    let lastDraw = 0;
    const id = progress.addListener(({ value: p }) => {
      // Redrawing text on every frame of a 120 Hz screen costs more than it shows.
      const now = Date.now();
      if (now - lastDraw < 32) return;
      lastDraw = now;
      shownRef.current = from + (value - from) * p;
      setShown(shownRef.current);
    });
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: 650,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    run.start(({ finished }) => {
      if (finished) finish();
    });
    return () => {
      run.stop();
      progress.removeListener(id);
    };
  }, [value, hidden, animate]);

  const parts = splitINR(shown);
  const final = splitINR(value);
  return (
    <Text
      style={style}
      numberOfLines={1}
      adjustsFontSizeToFit
      accessibilityLabel={hidden ? 'Balance hidden' : `${final.sign}₹${final.whole}.${final.fraction}`}
    >
      {hidden ? `₹${MASKED_AMOUNT}` : `${parts.sign}₹${parts.whole}`}
      {hidden ? null : <Text style={paiseStyle}>.{parts.fraction}</Text>}
    </Text>
  );
};
