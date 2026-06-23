import type TaskCalendarPlugin from "./main";
import { DEFAULT_SETTINGS, PluginSettings } from "./types";

export async function loadSettings(
  plugin: TaskCalendarPlugin,
): Promise<PluginSettings> {
  const saved = (await plugin.loadData()) as Partial<PluginSettings> | null;
  const merged: PluginSettings = {
    ...DEFAULT_SETTINGS,
    ...(saved ?? {}),
    sort: { ...DEFAULT_SETTINGS.sort, ...(saved?.sort ?? {}) },
    filter: { ...DEFAULT_SETTINGS.filter, ...(saved?.filter ?? {}) },
    calendar: { ...DEFAULT_SETTINGS.calendar, ...(saved?.calendar ?? {}) },
    colors: { ...DEFAULT_SETTINGS.colors, ...(saved?.colors ?? {}) },
    projects:
      Array.isArray(saved?.projects) && saved!.projects.length > 0
        ? saved!.projects
        : DEFAULT_SETTINGS.projects,
    deletedProjects: Array.isArray(saved?.deletedProjects)
      ? saved!.deletedProjects
      : [],
    projectEmojis: {
      ...DEFAULT_SETTINGS.projectEmojis,
      ...(saved?.projectEmojis ?? {}),
    },
    defaultProjectEmoji:
      saved?.defaultProjectEmoji ?? DEFAULT_SETTINGS.defaultProjectEmoji,
    noProjectEmoji: saved?.noProjectEmoji ?? DEFAULT_SETTINGS.noProjectEmoji,
  };
  return merged;
}

export async function saveSettings(plugin: TaskCalendarPlugin): Promise<void> {
  await plugin.saveData(plugin.settings);
}
