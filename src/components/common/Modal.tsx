import React from 'react';
import { Modal as RNModal, ModalProps } from 'react-native';
import { ToastHost } from './ToastHost';
import { AlertHost } from './AlertHost';

/**
 * Drop-in replacement for React Native's Modal that keeps toasts and alerts visible.
 *
 * A native Modal is its own window (a separate UIViewController on iOS and a
 * dialog on Android), so anything drawn in the app root ends up behind it.
 * Each open Modal therefore mounts its own AlertHost and ToastHost; each renders
 * only in the most recently mounted host, which is the top-most window.
 */
export const Modal: React.FC<ModalProps> = ({ children, ...rest }) => (
  <RNModal {...rest}>
    {children}
    <AlertHost />
    <ToastHost />
  </RNModal>
);
