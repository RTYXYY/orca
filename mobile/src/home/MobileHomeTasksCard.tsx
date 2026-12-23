import { ChevronRight, ListTodo } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { TaskProviderLogo } from '../components/TaskProviderLogo'
import type { TaskProvider } from '../../../src/shared/task-providers'
import { radii, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

const TASK_PROVIDER_LABELS: Record<TaskProvider, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  linear: 'Linear',
  jira: 'Jira'
}

export function MobileHomeTasksCard(props: {
  enabled: boolean
  providers: TaskProvider[]
  onOpen: (provider?: TaskProvider) => void
}) {
  const t = useMobileTranslation()
  const palette = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  return (
    <Pressable
      disabled={!props.enabled}
      style={({ pressed }) => [
        styles.card,
        !props.enabled && styles.cardDisabled,
        pressed && styles.cardPressed
      ]}
      onPress={() => props.onOpen()}
    >
      <View style={styles.icon}>
        <ListTodo size={18} color={palette.textSecondary} />
      </View>
      <View style={styles.main}>
        <Text style={styles.title}>{t('home.tasksCard.title', 'Tasks')}</Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {props.providers.length > 0
            ? props.providers.map((provider) => TASK_PROVIDER_LABELS[provider]).join(' · ')
            : t('home.tasksCard.noSources', 'No task sources connected')}
        </Text>
      </View>
      <View style={styles.trailing}>
        <View
          style={styles.providerRow}
          accessibilityLabel={props.providers
            .map((provider) => TASK_PROVIDER_LABELS[provider])
            .join(', ')}
        >
          {props.providers.map((provider) => (
            <Pressable
              key={provider}
              accessibilityRole="button"
              accessibilityLabel={t('home.tasksCard.openProviderTasks', 'Open {{provider}} tasks', {
                provider: TASK_PROVIDER_LABELS[provider]
              })}
              hitSlop={8}
              style={({ pressed }) => [
                styles.providerButton,
                pressed && styles.providerButtonPressed
              ]}
              onPress={(event) => {
                event.stopPropagation()
                props.onOpen(provider)
              }}
            >
              <TaskProviderLogo provider={provider} size={22} color={palette.textSecondary} />
            </Pressable>
          ))}
        </View>
      </View>
      <ChevronRight size={16} color={palette.textMuted} />
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((theme) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.bgPanel,
    borderWidth: 1,
    borderColor: theme.borderSubtle,
    borderRadius: radii.card,
    minHeight: 72,
    paddingLeft: spacing.md,
    paddingRight: spacing.md,
    paddingVertical: 12
  },
  cardDisabled: { opacity: 0.45 },
  cardPressed: { backgroundColor: theme.bgRaised },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 13,
    backgroundColor: theme.bgRaised,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14
  },
  main: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, fontWeight: '600', color: theme.textPrimary },
  subtitle: { fontSize: 12, color: theme.textSecondary, marginTop: 3 },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    marginLeft: spacing.sm
  },
  providerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2
  },
  providerButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.button
  },
  providerButtonPressed: { backgroundColor: theme.bgRaised }
}))
