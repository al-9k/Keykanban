import type { LanguageSetting, Priority, TaskStatus } from "./types";

type Lang = "en" | "zh";
type Dict = Record<string, string>;

// Detect Obsidian's UI language. Obsidian persists the chosen interface
// language (Settings → About → Language) under localStorage["language"].
// Possible values include "en", "zh" (Simplified), "zh-TW" (Traditional),
// "ja", "fr", … We treat any zh* as Chinese, everything else as English.
function detectLang(): Lang {
  try {
    const raw = (window.localStorage.getItem("language") ?? "").toLowerCase();
    if (raw.startsWith("zh")) return "zh";
  } catch {
    // localStorage may throw in odd sandboxes — fall through to English.
  }
  return "en";
}

const EN: Dict = {
  "ribbon.tooltip": "TaskCalendar",
  "command.openView": "Open TaskCalendar view",

  "btn.cancel": "Cancel",
  "btn.confirm": "Confirm",
  "btn.close": "Close",
  "btn.create": "Create",
  "btn.save": "Save",
  "btn.reset": "Reset",
  "btn.today": "Today",
  "btn.done": "Done",
  "btn.clearAll": "Clear all",

  "tabs.newProject": "+ New project",
  "tabs.trashTooltip": "Deleted projects",

  "toolbar.searchPlaceholder": "Search…",
  "toolbar.newTask": "+ New task",

  "sort.label.manual": "Manual",
  "sort.label.created": "Created",
  "sort.label.scheduled": "Date",
  "sort.label.title": "Title",
  "sort.label.priority": "Priority",
  "sort.prefix": "Sort",
  "sort.asc": "Asc",
  "sort.desc": "Desc",

  "filter.prefix": "Filter",
  "filter.title": "Filter",
  "filter.row.status": "Status",
  "filter.row.priority": "Priority",
  "filter.row.date": "Date",
  "filter.row.withDate": "With date",
  "filter.row.withoutDate": "Without date",
  "filter.clear": "Clear filter",
  "filter.has.with": "with date",
  "filter.has.without": "without date",
  "filter.bits.status": "{n} status",
  "filter.bits.priority": "{n} priority",

  "status.none": "None",
  "status.open": "Open",
  "status.in-progress": "InProgress",
  "status.done": "Done",

  "priority.none": "None",
  "priority.low": "Low",
  "priority.normal": "Normal",
  "priority.high": "High",
  "priority.aria": "Priority: {label}",

  "card.overdue": "Overdue",

  "menu.edit": "Edit…",
  "menu.openTask": "Open task",
  "menu.openSplit": "Open in new pane",
  "menu.statusPrefix": "Status: {label}",
  "menu.priorityPrefix": "Priority: {label}",
  "menu.projectPrefix": "Project: {label}",
  "menu.projectNone": "(no project)",
  "menu.clearDate": "Clear date",
  "menu.deleteTask": "Delete task",
  "menu.newTaskInColumn": "New task ({label})",
  "menu.rename": "Rename…",
  "menu.delete": "Delete",

  "modal.newTask.heading": "New task",
  "modal.newTask.titlePlaceholder": "Task title…",
  "modal.newTask.noProject": "(no project)",
  "modal.newTask.noDate": "(no date)",
  "modal.newTask.section.start": "Start",
  "modal.newTask.section.end": "End",
  "modal.newTask.label.date": "Date",
  "modal.newTask.label.time": "Time",
  "modal.newTask.label.duration": "Duration",
  "modal.newTask.duration.placeholder": "minutes",
  "modal.newTask.clearStartTime": "Clear start time",
  "modal.newTask.clearEndTime": "Clear end time",
  "modal.newTask.titleRequired": "Title is required",
  "modal.newTask.editHeading": "Edit task",
  "modal.newTask.discord.label": "Discord",
  "modal.newTask.discord.placeholder": "Discord URL (e.g. https://discord.com/channels/...)",
  "modal.newTask.discord.clear": "Clear",
  "modal.newTask.discord.open": "Open link",
  "modal.newTask.discord.invalidUrl": "Invalid URL",
  "card.discord.tooltip": "Open Discord link",

  "modal.newProject.heading": "New project",
  "modal.newProject.placeholder": "Project name…",
  "modal.newProject.nameRequired": "Name is required",
  "modal.newProject.allReserved": "'All' is a reserved name",
  "modal.newProject.exists": "A project with this name already exists",

  "modal.renameProject.heading": "Rename project",

  "modal.trash.heading": "Deleted projects",
  "modal.trash.empty": "Trash is empty.",
  "modal.trash.restoreTooltip": "Restore project",
  "modal.trash.purgeTooltip": "Delete permanently",
  "modal.trash.confirm.restore.title": "Restore project",
  "modal.trash.confirm.restore.body": "Restore '{name}'? It will reappear in the tabs row.",
  "modal.trash.confirm.purge.title": "Permanently delete project",
  "modal.trash.confirm.purge.body": "Permanently delete '{name}'? This cannot be undone. All tasks under this project will be deleted along with the project.",

  "modal.deleteProject.title": "Delete project",
  "modal.deleteProject.body": "Delete '{name}'? It will move to trash; task files are preserved and can be restored or purged from the trash.",

  "modal.deleteTask.title": "Delete task",
  "modal.deleteTask.body": "Delete '{title}'?",

  "notice.taskCreated": "Task created: {title}",

  "settings.section.general": "General",
  "settings.section.storage": "Storage",
  "settings.section.calendar": "Calendar",
  "settings.section.colors": "Colors",

  "settings.language.name": "Language",
  "settings.language.desc": "Plugin UI language. 'Auto' follows Obsidian's interface language.",
  "settings.language.auto": "Auto (follow Obsidian)",
  "settings.language.en": "English",
  "settings.language.zh": "中文 (Chinese)",

  "settings.tasksFolder.name": "Tasks folder",
  "settings.tasksFolder.desc": "Relative path the plugin reads/writes tasks. Changes trigger a re-scan.",

  "settings.weekStart.name": "Week starts on",
  "settings.weekStart.desc": "Pick the first column of the calendar.",
  "settings.weekStart.sunday": "Sunday",
  "settings.weekStart.monday": "Monday",
  "settings.lunar.name": "Show lunar date",
  "settings.lunar.desc": "Display the Chinese lunar day under each calendar cell.",
  "settings.solarHolidays.name": "Show solar holidays",
  "settings.solarHolidays.desc": "Solar-calendar holidays (New Year, Labour Day, National Day, ...).",
  "settings.lunarHolidays.name": "Show lunar holidays",
  "settings.lunarHolidays.desc": "Traditional Chinese holidays (Spring Festival, Dragon Boat, Mid-Autumn, ...).",
  "settings.counts.name": "Show task dot",
  "settings.counts.desc": "Show a small dot on calendar days that have tasks.",
  "settings.calendarReset.name": "Reset calendar to defaults",

  "settings.color.high": "High priority",
  "settings.color.normal": "Normal priority",
  "settings.color.low": "Low priority",
  "settings.color.overdue": "Overdue badge",
  "settings.colorReset.name": "Reset colors to defaults",

  "settings.author": "Developer: {author}",

  "cal.gridToggle.toMonth": "Month",
  "cal.gridToggle.toYear": "Year",
};

const ZH: Dict = {
  "ribbon.tooltip": "TaskCalendar",
  "command.openView": "打开 TaskCalendar 视图",

  "btn.cancel": "取消",
  "btn.confirm": "确认",
  "btn.close": "关闭",
  "btn.create": "创建",
  "btn.save": "保存",
  "btn.reset": "重置",
  "btn.today": "今天",
  "btn.done": "完成",
  "btn.clearAll": "清除全部",

  "tabs.newProject": "+ 新项目",
  "tabs.trashTooltip": "已删除的项目",

  "toolbar.searchPlaceholder": "搜索…",
  "toolbar.newTask": "+ 新建任务",

  "sort.label.manual": "手动",
  "sort.label.created": "创建时间",
  "sort.label.scheduled": "任务日期",
  "sort.label.title": "标题",
  "sort.label.priority": "优先级",
  "sort.prefix": "排序",
  "sort.asc": "升序",
  "sort.desc": "降序",

  "filter.prefix": "筛选",
  "filter.title": "筛选",
  "filter.row.status": "状态",
  "filter.row.priority": "优先级",
  "filter.row.date": "日期",
  "filter.row.withDate": "有日期",
  "filter.row.withoutDate": "无日期",
  "filter.clear": "清空筛选",
  "filter.has.with": "有日期",
  "filter.has.without": "无日期",
  "filter.bits.status": "{n}状态",
  "filter.bits.priority": "{n}优先级",

  "status.none": "无",
  "status.open": "未开始",
  "status.in-progress": "进行中",
  "status.done": "已完成",

  "priority.none": "无",
  "priority.low": "低",
  "priority.normal": "中",
  "priority.high": "高",
  "priority.aria": "优先级: {label}",

  "card.overdue": "逾期",

  "menu.edit": "修改…",
  "menu.openTask": "打开任务",
  "menu.openSplit": "在新窗格打开",
  "menu.statusPrefix": "状态: {label}",
  "menu.priorityPrefix": "优先级: {label}",
  "menu.projectPrefix": "项目: {label}",
  "menu.projectNone": "无项目",
  "menu.clearDate": "清除日期",
  "menu.deleteTask": "删除任务",
  "menu.newTaskInColumn": "新建任务 ({label})",
  "menu.rename": "重命名…",
  "menu.delete": "删除",

  "modal.newTask.heading": "新建任务",
  "modal.newTask.titlePlaceholder": "任务名…",
  "modal.newTask.noProject": "无项目",
  "modal.newTask.noDate": "无日期",
  "modal.newTask.section.start": "开始",
  "modal.newTask.section.end": "结束",
  "modal.newTask.label.date": "日期",
  "modal.newTask.label.time": "时间",
  "modal.newTask.label.duration": "时长",
  "modal.newTask.duration.placeholder": "分钟",
  "modal.newTask.clearStartTime": "清除开始时间",
  "modal.newTask.clearEndTime": "清除结束时间",
  "modal.newTask.titleRequired": "标题不能为空",
  "modal.newTask.editHeading": "修改任务",
  "modal.newTask.discord.label": "Discord",
  "modal.newTask.discord.placeholder": "Discord 链接（如 https://discord.com/channels/...）",
  "modal.newTask.discord.clear": "清除",
  "modal.newTask.discord.open": "打开链接",
  "modal.newTask.discord.invalidUrl": "链接无效",
  "card.discord.tooltip": "打开 Discord 链接",

  "modal.newProject.heading": "新建项目",
  "modal.newProject.placeholder": "项目名称…",
  "modal.newProject.nameRequired": "名称不能为空",
  "modal.newProject.allReserved": "'All' 是保留名称",
  "modal.newProject.exists": "已存在同名项目",

  "modal.renameProject.heading": "重命名项目",

  "modal.trash.heading": "已删除的项目",
  "modal.trash.empty": "回收站为空。",
  "modal.trash.restoreTooltip": "恢复项目",
  "modal.trash.purgeTooltip": "永久删除",
  "modal.trash.confirm.restore.title": "恢复项目",
  "modal.trash.confirm.restore.body": "恢复「{name}」？该项目将重新出现在标签栏。",
  "modal.trash.confirm.purge.title": "永久删除项目",
  "modal.trash.confirm.purge.body": "永久删除「{name}」？该项目将无法恢复，其下所有任务文件也会一并删除。",

  "modal.deleteProject.title": "删除项目",
  "modal.deleteProject.body": "删除「{name}」？项目会移入回收站，任务文件保留，可在回收站恢复或永久删除。",

  "modal.deleteTask.title": "删除任务",
  "modal.deleteTask.body": "确认删除「{title}」？",

  "notice.taskCreated": "已创建任务: {title}",

  "settings.section.general": "常规",
  "settings.section.storage": "存储",
  "settings.section.calendar": "日历",
  "settings.section.colors": "颜色",

  "settings.language.name": "语言",
  "settings.language.desc": "插件界面语言。「自动」跟随 Obsidian 的界面语言。",
  "settings.language.auto": "自动（跟随 Obsidian）",
  "settings.language.en": "English",
  "settings.language.zh": "中文",

  "settings.tasksFolder.name": "任务文件夹",
  "settings.tasksFolder.desc": "插件读写任务的相对路径。修改后会重新扫描。",

  "settings.weekStart.name": "一周起始",
  "settings.weekStart.desc": "设置日历首列从哪天开始。",
  "settings.weekStart.sunday": "周日",
  "settings.weekStart.monday": "周一",
  "settings.lunar.name": "显示农历",
  "settings.lunar.desc": "在每个日期下方显示农历日（初一/初二/...）。",
  "settings.solarHolidays.name": "显示阳历节日",
  "settings.solarHolidays.desc": "元旦、劳动节、国庆等公历节日。",
  "settings.lunarHolidays.name": "显示农历节日",
  "settings.lunarHolidays.desc": "春节、端午、中秋等传统节日。",
  "settings.counts.name": "显示任务圆点",
  "settings.counts.desc": "在有任务的日期上显示一个小圆点。",
  "settings.calendarReset.name": "恢复日历默认",

  "settings.color.high": "高优先级",
  "settings.color.normal": "中优先级",
  "settings.color.low": "低优先级",
  "settings.color.overdue": "逾期标识",
  "settings.colorReset.name": "恢复颜色默认",

  "settings.author": "开发: {author}",

  "cal.gridToggle.toMonth": "月",
  "cal.gridToggle.toYear": "年",
};

const DICTS: Record<Lang, Dict> = { en: EN, zh: ZH };

// Default to Obsidian's language at module load. The plugin overrides this
// from saved settings (`language: "auto" | "en" | "zh"`) once they're loaded.
let activeLang: Lang = detectLang();
let activeDict: Dict = DICTS[activeLang];

// Switch the active language. "auto" re-reads Obsidian's locale.
export function applyLanguageSetting(setting: LanguageSetting): void {
  activeLang = setting === "auto" ? detectLang() : setting;
  activeDict = DICTS[activeLang];
}

export function currentLang(): Lang {
  return activeLang;
}

export function t(key: string): string {
  return activeDict[key] ?? EN[key] ?? key;
}

// Substitute {placeholder} tokens in a translated string.
export function tf(key: string, params: Record<string, string | number>): string {
  let s = t(key);
  for (const [k, v] of Object.entries(params)) {
    s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

export function statusLabel(s: TaskStatus): string {
  return t(`status.${s}`);
}

export function priorityLabel(p: Priority): string {
  return t(`priority.${p}`);
}

// Localized weekdays in canonical Sunday-first order. Callers slice/rotate to
// honor the user's weekStart preference.
export function weekdayShorts(): string[] {
  if (activeLang === "zh") return ["日", "一", "二", "三", "四", "五", "六"];
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
}

// Short month label used in the year-month picker grid cells. Chinese formats
// as "5 月", English as "May".
export function monthShort(m: number): string {
  if (activeLang === "zh") return `${m} 月`;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return names[m - 1] ?? String(m);
}

// Header label of the calendar (e.g. "2026 年 5 月" / "May 2026").
export function monthHeader(year: number, month: number): string {
  if (activeLang === "zh") return `${year} 年 ${month} 月`;
  return `${monthShort(month)} ${year}`;
}
