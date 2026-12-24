import React from 'react';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { useTranslation } from '#i18n';
import { InfoRow } from '#components/atoms/InfoRow';
import { listSettingsStyles as styles } from './styles';

interface TemplateSectionProps {
  basedOnTemplate: { id: string; name: string } | null;
  creating: boolean;
  handleCreateFromTemplate: () => void;
  handleSaveAsTemplate: () => void;
  /** The API lets the viewer edit the list. */
  canEdit: boolean;
  isTemplate: boolean;
  listId: string | undefined;
  marking: boolean;
  name: string;
  templateName: string | null;
}

/** save as, or create from, a saved template. Owner-only, and only for a list that already exists. */
export const TemplateSection: React.FC<TemplateSectionProps> = ({
  basedOnTemplate,
  creating,
  handleCreateFromTemplate,
  handleSaveAsTemplate,
  canEdit,
  isTemplate,
  listId,
  marking,
  name,
  templateName,
}) => {
  const { t } = useTranslation('shoppingList');
  if (!listId || !canEdit) return null;

  return (
    <SettingsSection title={t('shoppingListScreens.templateSection')}>
      {!!basedOnTemplate && (
        <InfoRow
          label={t('shoppingListScreens.basedOnTemplate')}
          value={basedOnTemplate.name}
          containerStyle={styles.infoRow}
        />
      )}

      {isTemplate ? (
        <>
          <InfoRow
            label={t('labels.templateName')}
            value={templateName ?? name}
            containerStyle={styles.infoRow}
          />
          <SettingPressRow
            icon="duplicate-outline"
            title={t('shoppingListScreens.createFromTemplate')}
            onPress={handleCreateFromTemplate}
            disabled={creating}
          />
        </>
      ) : (
        <SettingPressRow
          icon="bookmark-outline"
          title={t('labels.saveAsTemplate')}
          onPress={handleSaveAsTemplate}
          disabled={marking}
        />
      )}
    </SettingsSection>
  );
};
