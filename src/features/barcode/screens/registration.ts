import React from 'react';
import { createNativeStackScreen } from '@react-navigation/native-stack';
import { ScanReviewScreen } from './ScanReviewScreen';
import { SearchResultsScreen } from './SearchResultsScreen';

// Lazy-loaded to defer vision-camera's JS until the scanner is actually opened.
const BarcodeScannerScreen = React.lazy(() =>
  import('./BarcodeScannerScreen').then(m => ({
    default: m.BarcodeScannerScreen,
  })),
);

/**
 * The barcode feature's screens, spread into `BarcodeStack`. Must stay a
 * literal: react-navigation infers per-screen param types only from one.
 */
export const barcodeScreens = {
  BarcodeScanner: createNativeStackScreen({
    screen: BarcodeScannerScreen,
    linking: 'scan',
  }),
  ScanReview: createNativeStackScreen({
    screen: ScanReviewScreen,
    linking: null,
  }),
  SearchResults: createNativeStackScreen({
    screen: SearchResultsScreen,
    linking: 'scan/result',
    // Up over the camera, which its close leaves too; from a scan list it is a
    // step, gone back from.
    options: ({ route }) => ({
      animation: route.params.isListed ? 'default' : 'slide_from_bottom',
    }),
  }),
};
