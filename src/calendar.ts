import { monthHeader, monthShort, t, weekdayShorts } from "./i18n";
import { setIcon } from "obsidian";

function statusLabelShort(s: string): string {
  switch (s) {
    case "none":
      return "N";
    case "open":
      return "O";
    case "in-progress":
      return "IP";
    case "done":
      return "D";
    default:
      return "?";
  }
}

type CalTask = {
  title: string;
  status: string;
  project: string;
  emoji: string;
  priority: string;
  path: string;
};

function showTaskPopover(
  e: MouseEvent,
  tasks: CalTask[],
  ymd: string,
  onTaskClick?: (path: string) => void,
): void {
  const pop = document.body.createDiv({ cls: "tc-popover tc-cal-popover" });
  pop.style.left = `${e.clientX}px`;
  pop.style.top = `${e.clientY}px`;

  pop.createDiv({ cls: "tc-cal-popover-date", text: ymd });
  for (const t of tasks) {
    const row = pop.createDiv({ cls: "tc-cal-task tc-cal-popover-task" });
    if (t.status === "done") row.addClass("tc-cal-task-done");
    row.createSpan({
      cls: `tc-cal-status tc-cal-status-${t.status}`,
      text: statusLabelShort(t.status),
    });
    if (t.emoji) {
      row.createSpan({ cls: "tc-cal-emoji", text: t.emoji });
    }
    row.createSpan({ cls: "tc-cal-task-title", text: t.title });
    if (onTaskClick) {
      row.addEventListener("click", (ev) => {
        ev.stopPropagation();
        pop.remove();
        document.removeEventListener("mousedown", close, true);
        onTaskClick(t.path);
      });
    }
  }

  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect();
    const vw = window.innerWidth,
      vh = window.innerHeight;
    if (r.right > vw - 8) pop.style.left = `${Math.max(8, vw - r.width - 8)}px`;
    if (r.bottom > vh - 8)
      pop.style.top = `${Math.max(8, vh - r.height - 8)}px`;
  });

  const close = (ev: MouseEvent) => {
    if (!pop.contains(ev.target as Node)) {
      pop.remove();
      document.removeEventListener("mousedown", close, true);
    }
  };
  window.setTimeout(
    () => document.addEventListener("mousedown", close, true),
    0,
  );
}

export interface CalendarOpts {
  month: string;
  selectedDate: string | null;
  tasksByDate: Map<
    string,
    {
      title: string;
      status: string;
      project: string;
      emoji: string;
      priority: string;
      path: string;
    }[]
  >;
  weekStart?: 0 | 1;
  onMonthChange: (month: string) => void;
  onDateClick: (date: string) => void;
  onTaskDrop?: (path: string, ymd: string) => void;
  onTaskClick?: (path: string) => void;
}

export class CalendarView {
  constructor(private root: HTMLElement) {}

  render(opts: CalendarOpts): void {
    this.root.empty();
    this.root.addClass("tc-calendar");

    const header = this.root.createDiv("tc-cal-header");
    const prev = header.createEl("button", { text: "‹", cls: "tc-cal-nav" });
    const label = header.createDiv("tc-cal-month tc-cal-month-clickable");
    const next = header.createEl("button", { text: "›", cls: "tc-cal-nav" });
    const today = header.createEl("button", {
      text: t("btn.today"),
      cls: "tc-cal-today",
    });

    const [yStr, mStr] = opts.month.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    label.setText(monthHeader(year, month));
    label.onclick = (e) =>
      this.openYearMonthPicker(e, year, month, opts.onMonthChange);

    prev.onclick = () => opts.onMonthChange(shiftMonth(opts.month, -1));
    next.onclick = () => opts.onMonthChange(shiftMonth(opts.month, 1));
    today.onclick = () => {
      const d = new Date();
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      opts.onMonthChange(ym);
      opts.onDateClick(fmtYMD(d));
    };

    const weekStart = opts.weekStart ?? 0;
    // Sunday-first canonical order from i18n; rotate when weekStart=Mon.
    const sun = weekdayShorts();
    const weekdays = weekStart === 1 ? [...sun.slice(1), sun[0]] : sun;
    const grid = this.root.createDiv("tc-cal-grid");
    for (const w of weekdays)
      grid.createDiv({ cls: "tc-cal-weekday", text: w });

    const first = new Date(year, month - 1, 1);
    const start = new Date(first);
    // weekStart=1 (Mon) means the row should start on Monday; shift accordingly.
    const offset = (first.getDay() - weekStart + 7) % 7;
    start.setDate(first.getDate() - offset);
    const todayYMD = fmtYMD(new Date());

    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const ymd = fmtYMD(d);
      const cell = grid.createDiv({ cls: "tc-cal-cell" });
      if (d.getMonth() !== month - 1) cell.addClass("tc-cal-out");
      if (ymd === todayYMD) cell.addClass("tc-cal-today-cell");
      if (opts.selectedDate === ymd) cell.addClass("tc-cal-selected");

      // Day number — top-right
      const dayEl = cell.createDiv({ cls: "tc-cal-day" });
      dayEl.setText(String(d.getDate()));

      // Task items
      const tasks = opts.tasksByDate.get(ymd) ?? [];
      const taskList = cell.createDiv({ cls: "tc-cal-tasks" });
      const show = tasks.slice(0, 3);
      for (const t of show) {
        const row = taskList.createDiv({ cls: "tc-cal-task" });
        if (t.status === "done") row.addClass("tc-cal-task-done");
        // Status letter
        row.createSpan({
          cls: `tc-cal-status tc-cal-status-${t.status}`,
          text: statusLabelShort(t.status),
        });
        // Emoji
        if (t.emoji) {
          row.createSpan({ cls: "tc-cal-emoji", text: t.emoji });
        }
        // Title
        row.createSpan({ cls: "tc-cal-task-title", text: t.title });
      }
      if (tasks.length > 3) {
        const more = cell.createDiv({
          cls: "tc-cal-task-more",
          text: `+${tasks.length - 3} more`,
        });
        more.addEventListener("click", (e) => {
          e.stopPropagation();
          showTaskPopover(e as MouseEvent, tasks, ymd, opts.onTaskClick);
        });
      }

      cell.onclick = () => opts.onDateClick(ymd);

      if (opts.onTaskDrop) {
        const onDrop = opts.onTaskDrop;
        cell.addEventListener("dragover", (e) => {
          // Only react to card drags. Cards put the task path on text/plain in
          // their dragstart handler.
          if (!e.dataTransfer?.types.includes("text/plain")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          cell.addClass("tc-cal-drop-hover");
        });
        cell.addEventListener("dragleave", () =>
          cell.removeClass("tc-cal-drop-hover"),
        );
        cell.addEventListener("drop", (e) => {
          e.preventDefault();
          cell.removeClass("tc-cal-drop-hover");
          const path = e.dataTransfer?.getData("text/plain");
          if (!path) return;
          onDrop(path, ymd);
        });
      }
    }
  }

  private openYearMonthPicker(
    e: MouseEvent,
    currentYear: number,
    currentMonth: number,
    onMonthChange: (month: string) => void,
  ): void {
    e.stopPropagation();
    const pop = document.body.createDiv({ cls: "tc-popover tc-ym-popover" });
    pop.style.left = `${e.clientX}px`;
    pop.style.top = `${e.clientY}px`;

    let year = currentYear;
    let mode: "month" | "year" = "month";

    const repaint = () => {
      pop.empty();

      // Year row: prev / editable year input / next / 年视图切换
      const yearRow = pop.createDiv({ cls: "tc-ym-year-row" });
      const yPrev = yearRow.createEl("button", {
        cls: "tc-cal-nav",
        text: "‹",
      });
      const yInput = yearRow.createEl("input", { cls: "tc-ym-year-input" });
      yInput.type = "number";
      yInput.min = "1900";
      yInput.max = "2999";
      yInput.value = String(year);
      const yNext = yearRow.createEl("button", {
        cls: "tc-cal-nav",
        text: "›",
      });
      const yGridBtn = yearRow.createEl("button", {
        cls:
          "tc-cal-nav tc-ym-grid-toggle" +
          (mode === "year" ? " tc-active" : ""),
        // Button shows the mode it switches TO.
        text:
          mode === "year"
            ? t("cal.gridToggle.toMonth")
            : t("cal.gridToggle.toYear"),
      });

      yPrev.onclick = () => {
        year--;
        repaint();
      };
      yNext.onclick = () => {
        year++;
        repaint();
      };
      yInput.addEventListener("input", () => {
        const n = Number(yInput.value);
        if (Number.isFinite(n) && n >= 1900 && n <= 2999) {
          year = Math.floor(n);
          // Don't repaint while typing — would clobber the input focus.
          // Only update the active highlight on the visible grid.
          updateGridActive();
        }
      });
      yInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          repaint();
        }
      });
      yGridBtn.onclick = () => {
        mode = mode === "year" ? "month" : "year";
        repaint();
      };

      let updateGridActive = () => {};

      if (mode === "month") {
        const grid = pop.createDiv({ cls: "tc-ym-month-grid" });
        const cells: { el: HTMLElement; m: number }[] = [];
        for (let m = 1; m <= 12; m++) {
          const cell = grid.createDiv({
            cls: "tc-ym-month-cell",
            text: monthShort(m),
          });
          cell.onclick = () => {
            onMonthChange(`${year}-${String(m).padStart(2, "0")}`);
            pop.remove();
            cleanup();
          };
          cells.push({ el: cell, m });
        }
        updateGridActive = () => {
          for (const { el, m } of cells) {
            el.toggleClass(
              "tc-active",
              year === currentYear && m === currentMonth,
            );
          }
        };
      } else {
        // 12-year decade grid centered on the current year selection
        const startYear = year - (year % 12);
        const grid = pop.createDiv({ cls: "tc-ym-month-grid tc-ym-year-grid" });
        const cells: { el: HTMLElement; y: number }[] = [];
        for (let i = 0; i < 12; i++) {
          const y = startYear + i;
          const cell = grid.createDiv({
            cls: "tc-ym-month-cell",
            text: String(y),
          });
          cell.onclick = () => {
            year = y;
            mode = "month";
            repaint();
          };
          cells.push({ el: cell, y });
        }
        updateGridActive = () => {
          for (const { el, y } of cells)
            el.toggleClass("tc-active", y === year);
        };
      }
      updateGridActive();
    };

    repaint();

    requestAnimationFrame(() => {
      const r = pop.getBoundingClientRect();
      const vw = window.innerWidth,
        vh = window.innerHeight;
      if (r.right > vw - 8)
        pop.style.left = `${Math.max(8, vw - r.width - 8)}px`;
      if (r.bottom > vh - 8)
        pop.style.top = `${Math.max(8, vh - r.height - 8)}px`;
    });

    const close = (ev: MouseEvent) => {
      if (!pop.contains(ev.target as Node)) {
        pop.remove();
        cleanup();
      }
    };
    const cleanup = () =>
      document.removeEventListener("mousedown", close, true);
    window.setTimeout(
      () => document.addEventListener("mousedown", close, true),
      0,
    );
  }
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function fmtYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export { fmtYMD };

// ---------- Chinese lunar + holidays ----------
// Lunar conversion uses the platform's Intl Chinese calendar (Chromium/V8
// supports it). Day 1 of a lunar month is rendered as the month name; other
// days as the conventional "初一/十一/廿一" form.

const LUNAR_DAY_NAMES = [
  "初一",
  "初二",
  "初三",
  "初四",
  "初五",
  "初六",
  "初七",
  "初八",
  "初九",
  "初十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
  "廿一",
  "廿二",
  "廿三",
  "廿四",
  "廿五",
  "廿六",
  "廿七",
  "廿八",
  "廿九",
  "三十",
];

const LUNAR_MONTH_NAMES = [
  "正月",
  "二月",
  "三月",
  "四月",
  "五月",
  "六月",
  "七月",
  "八月",
  "九月",
  "十月",
  "冬月",
  "腊月",
];

const SOLAR_HOLIDAYS: Record<string, string> = {
  "01-01": "元旦",
  "03-08": "妇女节",
  "05-01": "劳动节",
  "06-01": "儿童节",
  "09-10": "教师节",
  "10-01": "国庆",
};

const LUNAR_HOLIDAYS: Record<string, string> = {
  "1-1": "春节",
  "1-15": "元宵",
  "5-5": "端午",
  "7-7": "七夕",
  "7-15": "中元",
  "8-15": "中秋",
  "9-9": "重阳",
  "12-8": "腊八",
};

interface LunarResult {
  lunarMonth: number;
  lunarDay: number;
  label: string;
}

function lunarOf(d: Date): LunarResult | null {
  try {
    const fmt = new Intl.DateTimeFormat("en-US-u-ca-chinese", {
      day: "numeric",
      month: "numeric",
    });
    const parts = fmt.formatToParts(d);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    // Leap months in the Intl Chinese calendar are reported as e.g. "5bis"
    const monthRaw = String(parts.find((p) => p.type === "month")?.value ?? "");
    const isLeap = /bis/i.test(monthRaw);
    const month = Number(monthRaw.replace(/bis/i, ""));
    if (!Number.isFinite(day) || !Number.isFinite(month)) return null;
    const label =
      day === 1
        ? (isLeap ? "闰" : "") + (LUNAR_MONTH_NAMES[month - 1] ?? `${month}月`)
        : (LUNAR_DAY_NAMES[day - 1] ?? String(day));
    return { lunarMonth: month, lunarDay: day, label };
  } catch {
    return null;
  }
}

function holidayOf(
  d: Date,
  lunar: LunarResult | null,
  solarOn: boolean,
  lunarOn: boolean,
): string | null {
  if (solarOn) {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const solarHit = SOLAR_HOLIDAYS[`${mm}-${dd}`];
    if (solarHit) return solarHit;
    // 清明 falls Apr 4–6 depending on year; treat 4/4–4/5 as 清明
    if (d.getMonth() === 3 && (d.getDate() === 4 || d.getDate() === 5))
      return "清明";
  }
  if (lunarOn && lunar) {
    const k = `${lunar.lunarMonth}-${lunar.lunarDay}`;
    if (LUNAR_HOLIDAYS[k]) return LUNAR_HOLIDAYS[k];
  }
  return null;
}
