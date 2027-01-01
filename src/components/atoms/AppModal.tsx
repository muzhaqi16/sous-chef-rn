import React from 'react';
import { Modal, type ModalProps } from 'react-native';

const ANY_WAY_UP: ModalProps['supportedOrientations'] = [
  'portrait',
  'portrait-upside-down',
  'landscape',
];

/**
 * React Native's `Modal`, kept the way the phone is held: on an iPhone its
 * default is upright only, which turns a sideways app upright as it opens.
 */
export const AppModal: React.FC<ModalProps> = props => (
  <Modal supportedOrientations={ANY_WAY_UP} {...props} />
);
