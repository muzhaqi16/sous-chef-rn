import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { MutedActivityIndicator } from '#components/atoms/themedComponents';

interface ConversionPreviewProps {
  previewText: string | null;
  loading: boolean;
}

export const ConversionPreview: React.FC<ConversionPreviewProps> = ({
  previewText,
  loading,
}) => {
  if (!previewText && !loading) return null;

  return (
    <View style={styles.container}>
      {loading ? (
        <MutedActivityIndicator size="small" />
      ) : (
        <Text role="caption" tone="secondary" style={styles.text}>
          {previewText}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 20,
  },
  text: {
    fontStyle: 'italic',
  },
});
