import { ActionIcon, Group, SegmentedControl, Text, Title, Tooltip } from '@mantine/core';
import type { Language, ThemePreference, TranslationCatalog } from '@when-should-i-travel/shared';
import { LogOut, Moon, Sun, SunMoon } from 'lucide-react';

interface HeaderBarProps {
  t: TranslationCatalog;
  language: Language;
  theme: ThemePreference;
  userEmail: string;
  onLanguageChange: (lang: Language) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onSignOut: () => void;
}

export function HeaderBar({
  t,
  language,
  theme,
  userEmail,
  onLanguageChange,
  onThemeChange,
  onSignOut,
}: HeaderBarProps) {
  const nextTheme: ThemePreference =
    theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : SunMoon;
  const themeLabel =
    theme === 'dark' ? t.themeDark : theme === 'light' ? t.themeLight : t.themeSystem;

  return (
    <Group
      justify="space-between"
      align="center"
      h="100%"
      px="md"
      wrap="nowrap"
      className="safe-top"
    >
      <Group gap="sm" wrap="nowrap">
        <img src="/icon.svg" alt="" width={34} height={34} style={{ borderRadius: 8 }} />
        <div>
          <Title order={4} lh={1.15}>
            {t.appName}
          </Title>
          <Text size="xs" c="dimmed" visibleFrom="sm">
            {t.tagline}
          </Text>
        </div>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <SegmentedControl
          size="xs"
          value={language}
          onChange={(val) => onLanguageChange(val as Language)}
          data={[
            { label: 'FI', value: 'fi' },
            { label: 'EN', value: 'en' },
          ]}
          aria-label="Language"
        />

        <Tooltip label={themeLabel}>
          <ActionIcon
            variant="subtle"
            size="lg"
            radius="md"
            onClick={() => onThemeChange(nextTheme)}
            aria-label={`Theme: ${themeLabel}`}
          >
            <ThemeIcon size={18} />
          </ActionIcon>
        </Tooltip>

        <Tooltip label={`${t.signOut} (${userEmail})`}>
          <ActionIcon
            variant="subtle"
            size="lg"
            radius="md"
            color="gray"
            onClick={onSignOut}
            aria-label={t.signOut}
          >
            <LogOut size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Group>
  );
}
