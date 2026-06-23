import { addIcon, Plugin } from "obsidian";
import { TaskStore } from "./data";
import { applyLanguageSetting, t } from "./i18n";
import { loadSettings, saveSettings } from "./settings";
import { TaskCalendarSettingTab } from "./settingTab";
import { PluginSettings } from "./types";
import { TaskCalendarView, VIEW_TYPE_TASK_CALENDAR } from "./view";

// Official Discord logo, scaled from a 24×24 source into Obsidian's 100×100
// addIcon viewBox. fill=currentColor lets CSS recolor it (muted vs. brand
// purple) per the surrounding state.
const DISCORD_ICON_SVG =
  '<g transform="scale(4.16667)" fill="currentColor">' +
  '<path d="M20.317 4.3698a19.7913 19.7913 0 0 0-4.8851-1.5152.0741.0741 0 0 0-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 0 0-.0785-.037 19.7363 19.7363 0 0 0-4.8852 1.515.0699.0699 0 0 0-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 0 0 .0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 0 0 .0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 0 0-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 0 1-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 0 1 .0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 0 1 .0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 0 1-.0066.1276 12.2986 12.2986 0 0 1-1.873.8914.0766.0766 0 0 0-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 0 0 .0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 0 0 .0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 0 0-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/>' +
  "</g>";

addIcon("tc-discord", DISCORD_ICON_SVG);

export default class TaskCalendarPlugin extends Plugin {
  settings!: PluginSettings;
  store!: TaskStore;

  async onload(): Promise<void> {
    this.settings = await loadSettings(this);
    // Apply the saved language override before any UI string is read.
    applyLanguageSetting(this.settings.language);
    if (
      this.settings.activeProject !== "All" &&
      !this.settings.projects.includes(this.settings.activeProject)
    ) {
      this.settings.activeProject = "All";
    }

    this.store = new TaskStore(this.app, this.settings.tasksFolder);
    this.app.workspace.onLayoutReady(() => {
      void this.store.init();
    });

    this.registerView(
      VIEW_TYPE_TASK_CALENDAR,
      (leaf) => new TaskCalendarView(leaf, this),
    );

    this.addRibbonIcon("calendar-check", t("ribbon.tooltip"), () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open-task-calendar",
      name: t("command.openView"),
      callback: () => {
        void this.activateView();
      },
    });

    this.addSettingTab(new TaskCalendarSettingTab(this.app, this));

    // Apply color CSS variables once at load so modals / new views inherit them
    // even before the first render.
    this.applyColorVars();
  }

  onunload(): void {
    this.store?.destroy();
    this.clearColorVars();
  }

  async persist(): Promise<void> {
    await saveSettings(this);
  }

  // Push priority + overdue colors as CSS custom properties on document.body
  // so both the kanban view and any popup Modals pick them up.
  applyColorVars(): void {
    const c = this.settings.colors;
    const b = document.body;
    b.style.setProperty("--tc-prio-high", c.high);
    b.style.setProperty("--tc-prio-normal", c.normal);
    b.style.setProperty("--tc-prio-low", c.low);
    b.style.setProperty("--tc-overdue", c.overdue);
    b.style.setProperty("--tc-overdue-bg", hexAlpha(c.overdue, 0.1));
    b.style.setProperty("--tc-overdue-border", hexAlpha(c.overdue, 0.55));
  }

  private clearColorVars(): void {
    const b = document.body;
    for (const k of [
      "--tc-prio-high",
      "--tc-prio-normal",
      "--tc-prio-low",
      "--tc-overdue",
      "--tc-overdue-bg",
      "--tc-overdue-border",
    ]) {
      b.style.removeProperty(k);
    }
  }

  refreshViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(
      VIEW_TYPE_TASK_CALENDAR,
    )) {
      const v = leaf.view;
      if (v instanceof TaskCalendarView) v.refresh();
    }
  }

  async activateView(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_TASK_CALENDAR)[0];
    if (existing) {
      workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE_TASK_CALENDAR, active: true });
    workspace.revealLeaf(leaf);
  }
}

function hexAlpha(hex: string, alpha: number): string {
  const m3 = hex.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  const m6 = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  let r = 0,
    g = 0,
    b = 0;
  if (m6) {
    r = parseInt(m6[1], 16);
    g = parseInt(m6[2], 16);
    b = parseInt(m6[3], 16);
  } else if (m3) {
    r = parseInt(m3[1] + m3[1], 16);
    g = parseInt(m3[2] + m3[2], 16);
    b = parseInt(m3[3] + m3[3], 16);
  } else return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
