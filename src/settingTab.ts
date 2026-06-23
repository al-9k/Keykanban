import { App, PluginSettingTab, Setting } from "obsidian";
import { applyLanguageSetting, t, tf } from "./i18n";
import type TaskCalendarPlugin from "./main";
import { DEFAULT_CALENDAR, DEFAULT_COLORS, LanguageSetting } from "./types";

export class TaskCalendarSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: TaskCalendarPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("tc-settings");

    // ---- General ----
    new Setting(containerEl)
      .setName(t("settings.section.general"))
      .setHeading();
    new Setting(containerEl)
      .setName(t("settings.language.name"))
      .setDesc(t("settings.language.desc"))
      .addDropdown((dd) =>
        dd
          .addOption("auto", t("settings.language.auto"))
          .addOption("en", t("settings.language.en"))
          .addOption("zh", t("settings.language.zh"))
          .setValue(this.plugin.settings.language)
          .onChange(async (v) => {
            this.plugin.settings.language = v as LanguageSetting;
            applyLanguageSetting(this.plugin.settings.language);
            await this.persistAndRefresh();
            this.display();
          }),
      );

    // ---- Storage ----
    new Setting(containerEl)
      .setName(t("settings.section.storage"))
      .setHeading();
    new Setting(containerEl)
      .setName(t("settings.tasksFolder.name"))
      .setDesc(t("settings.tasksFolder.desc"))
      .addText((tx) =>
        tx
          .setPlaceholder("TaskCalendar/Tasks")
          .setValue(this.plugin.settings.tasksFolder)
          .onChange(async (v) => {
            const next = v.trim() || "TaskCalendar/Tasks";
            this.plugin.settings.tasksFolder = next;
            this.plugin.store.setFolder(next);
            await this.plugin.persist();
          }),
      );

    // ---- Calendar ----
    new Setting(containerEl)
      .setName(t("settings.section.calendar"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.weekStart.name"))
      .setDesc(t("settings.weekStart.desc"))
      .addDropdown((dd) =>
        dd
          .addOption("0", t("settings.weekStart.sunday"))
          .addOption("1", t("settings.weekStart.monday"))
          .setValue(String(this.plugin.settings.calendar.weekStart))
          .onChange(async (v) => {
            this.plugin.settings.calendar.weekStart = v === "1" ? 1 : 0;
            await this.persistAndRefresh();
          }),
      );

    // ---- Colors ----
    new Setting(containerEl).setName(t("settings.section.colors")).setHeading();

    this.colorRow(containerEl, t("settings.color.high"), "high");
    this.colorRow(containerEl, t("settings.color.normal"), "normal");
    this.colorRow(containerEl, t("settings.color.low"), "low");
    this.colorRow(containerEl, t("settings.color.overdue"), "overdue");

    new Setting(containerEl)
      .setName(t("settings.colorReset.name"))
      .addButton((b) =>
        b.setButtonText(t("btn.reset")).onClick(async () => {
          this.plugin.settings.colors = { ...DEFAULT_COLORS };
          await this.persistAndRefresh();
          this.display();
        }),
      );

    // ---- Footer: author + version + repo link ----
    const footer = containerEl.createDiv({ cls: "tc-settings-footer" });
    footer.createDiv({
      cls: "tc-settings-author",
      text: tf("settings.author", { author: this.plugin.manifest.author }),
    });
    const ver = footer.createDiv({ cls: "tc-settings-version-row" });
    ver.createSpan({ text: `${this.plugin.manifest.name} ` });
    ver.createSpan({
      cls: "tc-settings-version",
      text: `v${this.plugin.manifest.version}`,
    });
    const repo = footer.createDiv({ cls: "tc-settings-repo-row" });
    const link = repo.createEl("a", {
      cls: "tc-settings-repo-link",
      href: "https://github.com/AndySuen1/Obsidian-TaskCalendar",
      text: "github.com/AndySuen1/Obsidian-TaskCalendar",
    });
    link.setAttr("target", "_blank");
    link.setAttr("rel", "noopener");
  }

  // Render a row with a native color picker bound to settings.colors[key].
  private colorRow(
    container: HTMLElement,
    label: string,
    key: keyof typeof DEFAULT_COLORS,
  ): void {
    new Setting(container).setName(label).addColorPicker((cp) =>
      cp.setValue(this.plugin.settings.colors[key]).onChange(async (v) => {
        this.plugin.settings.colors[key] = v;
        await this.persistAndRefresh();
      }),
    );
  }

  private async persistAndRefresh(): Promise<void> {
    await this.plugin.persist();
    this.plugin.applyColorVars();
    this.plugin.refreshViews();
  }
}
