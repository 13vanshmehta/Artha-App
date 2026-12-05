import React from 'react';
import { Modal as RNModal, ModalProps } from 'react-native';
import { ToastHost } from './ToastHost';

/**
 * Drop-in replacement for React Native's Modal that keeps toasts visible.
 *
 * A native Modal is its own window (a dialog on Android), so anything drawn in
 * the app root, including the global ToastHost, ends up behind it. Each open
 * Modal therefore mounts its own ToastHost; ToastHost renders only in the most
 * recently mounted host, which is the top-most window.
 */
export const Modal: React.FC<ModalProps> = ({ children, ...rest }) => (
  <RNModal {...rest}>
    {children}
    <ToastHost />
  </RNModal>
);
