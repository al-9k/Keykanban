export type TaskStatus = "none" | "open" | "in-progress" | "done";

export type Priority = "none" | "low" | "normal" | "high";

export interface Task {
  path: string;
  basename: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  project: string;
  scheduled: string | null; // "YYYY-MM-DD" — start date
  time: string | null; // "HH:MM" — planned start time-of-day
  duration: number | null; // minutes — planned total duration (may exceed 24h for multi-day)
  endDate: string | null; // "YYYY-MM-DD" — end date; null means same day as scheduled
  endTime: string | null; // "HH:MM" — planned end time-of-day on endDate
  created: string;
  completed: string | null;
  // Manual ordering key. Lower = earlier in the column. null means "unranked"
  // and falls to the bottom in manual sort, after any explicitly-ordered tasks.
  order: number | null;
  // Optional Discord jump URL (e.g. https://discord.com/channels/.../...).
  discord: string | null;
  body: string;
}

export interface SortState {
  by: "manual" | "created" | "scheduled" | "title" | "priority";
  dir: "asc" | "desc";
}

export interface FilterState {
  statuses: TaskStatus[];
  priorities: Priority[];
  hasDate: "with" | "without" | null;
  selectedDate: string | null;
  search: string;
  projects: string[];
}

export interface CalendarSettings {
  showLunar: boolean; // 显示农历
  showSolarHolidays: boolean; // 显示阳历节日（元旦/国庆/...）
  showLunarHolidays: boolean; // 显示农历节日（春节/端午/...）
  showCounts: boolean; // 当日有任务时打小圆点
  weekStart: 0 | 1; // 0=周日起始，1=周一起始
}

export interface ColorSettings {
  high: string;
  normal: string;
  low: string;
  overdue: string;
}

// "auto" follows Obsidian's interface language; explicit values override it.
export type LanguageSetting = "auto" | "en" | "zh";

export interface PluginSettings {
  projects: string[];
  deletedProjects: string[];
  projectEmojis: Record<string, string>;
  defaultProjectEmoji: string;
  noProjectEmoji: string;
  activeProject: string;
  sort: SortState;
  filter: FilterState;
  calendarMonth: string;
  tasksFolder: string;
  calendar: CalendarSettings;
  colors: ColorSettings;
  language: LanguageSetting;
}

function currentYearMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const DEFAULT_COLORS: ColorSettings = {
  high: "#e34935",
  normal: "#f5a623",
  low: "#4caf50",
  overdue: "#e34935",
};

export const DEFAULT_CALENDAR: CalendarSettings = {
  showLunar: true,
  showSolarHolidays: true,
  showLunarHolidays: true,
  showCounts: true,
  weekStart: 0,
};

export const DEFAULT_SETTINGS: PluginSettings = {
  projects: ["Default"],
  deletedProjects: [],
  projectEmojis: { Default: "📋" },
  defaultProjectEmoji: "📋",
  noProjectEmoji: "📌",
  activeProject: "All",
  sort: { by: "created", dir: "desc" },
  filter: {
    statuses: [],
    priorities: [],
    hasDate: null,
    selectedDate: null,
    search: "",
    projects: [],
  },
  calendarMonth: currentYearMonth(),
  tasksFolder: "TaskCalendar/Tasks",
  calendar: { ...DEFAULT_CALENDAR },
  colors: { ...DEFAULT_COLORS },
  language: "auto",
};

export const STATUS_ORDER: TaskStatus[] = [
  "none",
  "open",
  "in-progress",
  "done",
];

export const PRIORITY_ORDER: Priority[] = ["high", "normal", "low", "none"];

export const TASK_TAG = "taskcalendar";
