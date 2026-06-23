import { App, Menu, Modal, Notice, Setting, setIcon } from "obsidian";
import { CalendarView, fmtYMD } from "./calendar";
import { priorityLabel, statusLabel, t, tf } from "./i18n";
import { PRIORITY_ORDER, Priority, STATUS_ORDER, TaskStatus } from "./types";

interface NewTaskValue {
  title: string;
  status: TaskStatus;
  priority: Priority;
  project: string;
  scheduled: string | null;
  time: string | null;
  duration: number | null;
  endDate: string | null;
  endTime: string | null;
  discord: string | null;
  body: string;
}

interface NewTaskModalOpts {
  heading?: string;
  submitText?: string;
  initial?: Partial<NewTaskValue>;
}

function timeToMinutes(t: string | null): number | null {
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}
function minutesToTime(min: number): string {
  const wrapped = ((min % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

function ymdToday(): string {
  return dateToYmd(new Date());
}

function ymdToDate(s: string): Date | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function dateToYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Convert (YYYY-MM-DD, HH:MM) to absolute minutes since the epoch start-of-day.
// Returns null when either input is missing/invalid.
function dtToMinutes(date: string | null, time: string | null): number | null {
  if (!date || !time) return null;
  const d = ymdToDate(date);
  const t = timeToMinutes(time);
  if (!d || t == null) return null;
  // Use UTC math on the local date to avoid DST edge cases for date arithmetic.
  return (
    Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 60000) + t
  );
}

// Inverse of dtToMinutes — split absolute minutes back into a {date, time} pair.
function minutesToDT(mins: number): { date: string; time: string } {
  const dayMin = 24 * 60;
  const dayIdx = Math.floor(mins / dayMin);
  const tod = ((mins % dayMin) + dayMin) % dayMin;
  const base = new Date(Date.UTC(1970, 0, 1));
  base.setUTCDate(base.getUTCDate() + dayIdx);
  const date = `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}-${String(base.getUTCDate()).padStart(2, "0")}`;
  return { date, time: minutesToTime(tod) };
}

// Loose URL validation — accepts http(s) and discord:// schemes only.
function isValidUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return (
      u.protocol === "http:" ||
      u.protocol === "https:" ||
      u.protocol === "discord:"
    );
  } catch {
    return false;
  }
}

// Prefer the Discord desktop app: rewrite https://discord.com/... links as
// discord:// deep links so the OS's protocol handler opens the installed app.
// Non-Discord URLs and already-deep-linked URLs pass through unchanged. If the
// desktop app isn't installed the OS falls back to its default handler.
export function toDiscordDeepLink(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === "discord:") return url;
    const host = u.hostname.toLowerCase();
    const discordHosts = new Set([
      "discord.com",
      "www.discord.com",
      "discordapp.com",
      "www.discordapp.com",
      "canary.discord.com",
      "ptb.discord.com",
    ]);
    if (!discordHosts.has(host)) return url;
    return `discord://${u.host}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}

// Format a duration in minutes as a friendly string: "45m", "1h30m", "2d 3h".
function formatDuration(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const days = Math.floor(mins / (24 * 60));
  const rem = mins - days * 24 * 60;
  const h = Math.floor(rem / 60);
  const m = rem % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  return parts.join(days ? " " : "");
}

export class NewTaskModal extends Modal {
  private title = "";
  private status: TaskStatus = "open";
  private priority: Priority = "none";
  private project: string;
  private scheduled: string = ymdToday();
  private time: string | null = null;
  private duration: number | null = null;
  private endDate: string | null = null;
  private endTime: string | null = null;
  private discord: string | null = null;
  private body = "";

  private projectLabel!: HTMLElement;
  private dateLabel!: HTMLElement;
  private statusLabel!: HTMLElement;
  private prioLabel!: HTMLElement;
  private prioBtn!: HTMLElement;
  private discordBtn!: HTMLElement;

  constructor(
    app: App,
    private projectOptions: { value: string; label: string }[],
    defaultProject: string,
    private onSubmit: (v: NewTaskValue) => void,
    private opts: NewTaskModalOpts = {},
  ) {
    super(app);
    this.project = defaultProject;
    const init = opts.initial;
    if (init) {
      if (typeof init.title === "string") this.title = init.title;
      if (init.status) this.status = init.status;
      if (init.priority) this.priority = init.priority;
      if (typeof init.project === "string") this.project = init.project;
      if (init.scheduled !== undefined) this.scheduled = init.scheduled ?? "";
      if (init.time !== undefined) this.time = init.time;
      if (init.duration !== undefined) this.duration = init.duration;
      if (init.endDate !== undefined) this.endDate = init.endDate;
      if (init.endTime !== undefined) this.endTime = init.endTime;
      if (init.discord !== undefined) this.discord = init.discord;
      if (typeof init.body === "string") this.body = init.body;
    }
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("tc-newtask-modal");

    contentEl.createEl("h3", {
      cls: "tc-newtask-heading",
      text: this.opts.heading ?? t("modal.newTask.heading"),
    });

    const titleInput = contentEl.createEl("input", { cls: "tc-newtask-title" });
    titleInput.type = "text";
    titleInput.placeholder = t("modal.newTask.titlePlaceholder");
    titleInput.value = this.title;
    titleInput.addEventListener("input", () => {
      this.title = titleInput.value;
    });
    titleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.submit();
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const first = this.contentEl.querySelector<HTMLElement>(".tc-icon-btn");
        first?.focus();
      }
    });
    window.setTimeout(() => {
      titleInput.focus();
      titleInput.select();
    }, 0);

    const iconRow = contentEl.createDiv({ cls: "tc-newtask-icons" });

    const projectBtn = iconRow.createDiv({ cls: "tc-icon-btn" });
    projectBtn.tabIndex = 0;
    setIcon(projectBtn.createSpan({ cls: "tc-icon" }), "folder");
    this.projectLabel = projectBtn.createSpan({
      cls: "tc-icon-label",
      text: this.projectDisplay(),
    });
    projectBtn.onclick = (e) => this.openProjectMenu(e);

    const dateBtn = iconRow.createDiv({ cls: "tc-icon-btn" });
    dateBtn.tabIndex = 0;
    setIcon(dateBtn.createSpan({ cls: "tc-icon" }), "calendar");
    this.dateLabel = dateBtn.createSpan({
      cls: "tc-icon-label",
      text: this.dateDisplay(),
    });
    dateBtn.onclick = (e) => this.openDatePopover(e);

    const statusBtn = iconRow.createDiv({ cls: "tc-icon-btn" });
    statusBtn.tabIndex = 0;
    setIcon(statusBtn.createSpan({ cls: "tc-icon" }), "circle-dot");
    this.statusLabel = statusBtn.createSpan({
      cls: "tc-icon-label",
      text: statusLabel(this.status),
    });
    statusBtn.onclick = (e) => this.openStatusMenu(e);

    this.prioBtn = iconRow.createDiv({
      cls: `tc-icon-btn tc-prio-${this.priority}`,
    });
    this.prioBtn.tabIndex = 0;
    setIcon(this.prioBtn.createSpan({ cls: "tc-icon" }), "flag");
    this.prioLabel = this.prioBtn.createSpan({
      cls: "tc-icon-label",
      text: priorityLabel(this.priority),
    });
    this.prioBtn.onclick = (e) => this.openPriorityMenu(e);

    this.discordBtn = iconRow.createDiv({ cls: this.discordBtnClass() });
    this.discordBtn.tabIndex = 0;
    setIcon(this.discordBtn.createSpan({ cls: "tc-icon" }), "tc-discord");
    this.discordBtn.createSpan({
      cls: "tc-icon-label",
      text: t("modal.newTask.discord.label"),
    });
    this.discordBtn.onclick = (e) => this.openDiscordPopover(e);

    // ── Keyboard: Up/Down between rows, Left/Right within properties, Shift cycles ──
    const propButtons = [
      projectBtn,
      dateBtn,
      statusBtn,
      this.prioBtn,
      this.discordBtn,
    ];

    const getRow = (el: HTMLElement): number => {
      if (el === titleInput) return 0;
      if (propButtons.includes(el)) return 1;
      return 2; // cancel / create
    };

    const getPropIdx = (el: HTMLElement): number => propButtons.indexOf(el);

    const onElementKey = (el: HTMLElement, e: KeyboardEvent) => {
      const row = getRow(el);
      const shift = e.shiftKey;

      const isInput = el.tagName === "INPUT" || el.tagName === "TEXTAREA";

      switch (e.key) {
        case "ArrowUp": {
          if (isInput) return;
          e.preventDefault();
          if (shift && row === 1) {
            const pi = getPropIdx(el);
            if (pi >= 0) this.cycleValue(pi, 1);
          } else if (row === 1) {
            titleInput.focus();
          } else if (row === 2) {
            propButtons[0]?.focus();
          }
          break;
        }
        case "k":
        case "K": {
          if (isInput) return;
          e.preventDefault();
          if (shift && row === 1) {
            const pi = getPropIdx(el);
            if (pi >= 0) this.cycleValue(pi, 1);
          } else if (row === 1) {
            titleInput.focus();
          } else if (row === 2) {
            propButtons[0]?.focus();
          }
          break;
        }
        case "ArrowDown": {
          e.preventDefault();
          if (shift && row === 1) {
            const pi = getPropIdx(el);
            if (pi >= 0) this.cycleValue(pi, -1);
          } else if (row === 0) {
            propButtons[0]?.focus();
          } else if (row === 1) {
            const cancelBtn = contentEl.querySelector<HTMLElement>("button");
            cancelBtn?.focus();
          }
          break;
        }
        case "j":
        case "J": {
          if (isInput) return;
          e.preventDefault();
          if (shift && row === 1) {
            const pi = getPropIdx(el);
            if (pi >= 0) this.cycleValue(pi, -1);
          } else if (row === 0) {
            propButtons[0]?.focus();
          } else if (row === 1) {
            const cancelBtn = contentEl.querySelector<HTMLElement>("button");
            cancelBtn?.focus();
          }
          break;
        }
        case "ArrowLeft": {
          if (isInput) return;
          e.preventDefault();
          if (row === 1) {
            const pi = getPropIdx(el);
            if (pi > 0) propButtons[pi - 1]?.focus();
          } else if (row === 2) {
            const prev = el.previousElementSibling as HTMLElement | null;
            if (prev?.tagName === "BUTTON") prev.focus();
          }
          break;
        }
        case "h": {
          if (isInput) return;
          e.preventDefault();
          if (row === 1) {
            const pi = getPropIdx(el);
            if (pi > 0) propButtons[pi - 1]?.focus();
          } else if (row === 2) {
            const prev = el.previousElementSibling as HTMLElement | null;
            if (prev?.tagName === "BUTTON") prev.focus();
          }
          break;
        }
        case "ArrowRight": {
          if (isInput) return;
          e.preventDefault();
          if (row === 1) {
            const pi = getPropIdx(el);
            if (pi < propButtons.length - 1) propButtons[pi + 1]?.focus();
          } else if (row === 2) {
            const next = el.nextElementSibling as HTMLElement | null;
            if (next?.tagName === "BUTTON") next.focus();
          }
          break;
        }
        case "l": {
          if (isInput) return;
          e.preventDefault();
          if (row === 1) {
            const pi = getPropIdx(el);
            if (pi < propButtons.length - 1) propButtons[pi + 1]?.focus();
          } else if (row === 2) {
            const next = el.nextElementSibling as HTMLElement | null;
            if (next?.tagName === "BUTTON") next.focus();
          }
          break;
        }
        case "Tab": {
          if (row === 0) {
            e.preventDefault();
            propButtons[0]?.focus();
          } else if (row === 1) {
            const pi = getPropIdx(el);
            if (pi >= 0 && pi < propButtons.length - 1) {
              e.preventDefault();
              propButtons[pi + 1]?.focus();
            } else {
              e.preventDefault();
              const cancelBtn = contentEl.querySelector<HTMLElement>("button");
              cancelBtn?.focus();
            }
          }
          break;
        }
        case "Backspace": {
          if (row === 1) {
            e.preventDefault();
            const pi = getPropIdx(el);
            switch (pi) {
              case 0:
                this.project = "";
                this.projectLabel.setText(this.projectDisplay());
                break;
              case 1:
                this.scheduled = "";
                this.time = null;
                this.duration = null;
                this.endDate = null;
                this.endTime = null;
                this.dateLabel.setText(this.dateDisplay());
                break;
              case 2:
                this.status = "none";
                this.statusLabel.setText(statusLabel(this.status));
                break;
              case 3:
                this.priority = "none";
                this.prioLabel.setText(priorityLabel(this.priority));
                for (const x of PRIORITY_ORDER)
                  this.prioBtn.removeClass(`tc-prio-${x}`);
                this.prioBtn.addClass("tc-prio-none");
                break;
              case 4:
                this.discord = null;
                this.discordBtn.className = this.discordBtnClass();
                break;
            }
          }
          break;
        }
        case "Enter": {
          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
          e.preventDefault();
          this.submit();
          break;
        }
        case "Escape": {
          this.close();
          break;
        }
      }
    };

    [titleInput, ...propButtons].forEach((el) => {
      el.addEventListener("keydown", (e) => onElementKey(el, e));
    });

    // Body textarea + live checkbox list
    const bodyWrapper = contentEl.createDiv({ cls: "tc-newtask-body-wrapper" });

    const bodyLabel = bodyWrapper.createSpan({
      cls: "tc-body-label",
      text: "Notes (markdown)",
    });

    const bodyArea = bodyWrapper.createEl("textarea", {
      cls: "tc-newtask-body",
    });
    bodyArea.placeholder = "Notes (markdown)";
    bodyArea.value = this.body;
    bodyArea.rows = 4;

    // ── Checklist below textarea ──
    const checklistSection = bodyWrapper.createDiv({
      cls: "tc-checklist-section",
    });
    const checklistHeader = checklistSection.createDiv({
      cls: "tc-checklist-header",
    });
    checklistHeader.createSpan({
      cls: "tc-checklist-title",
      text: "Checklist",
    });

    const checklistItems = checklistSection.createDiv({
      cls: "tc-checklist-items",
    });

    const addRow = checklistSection.createDiv({ cls: "tc-checklist-add-row" });
    const addInput = addRow.createEl("input", {
      cls: "tc-checklist-add-input",
    });
    addInput.placeholder = "Add item...";

    function parseItems(
      body: string,
    ): { text: string; checked: boolean; lineIdx: number }[] {
      const items: { text: string; checked: boolean; lineIdx: number }[] = [];
      const lines = body.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\s*[-*]\s+\[([ x])\]\s*(.*)$/);
        if (m) items.push({ text: m[2], checked: m[1] === "x", lineIdx: i });
      }
      return items;
    }

    function rebuild() {
      checklistItems.empty();
      const items = parseItems(this.body);
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const row = checklistItems.createDiv({ cls: "tc-checklist-row" });
        const cb = row.createEl("input", { type: "checkbox" });
        cb.checked = item.checked;
        cb.addEventListener("change", () => {
          const lines = this.body.split("\n");
          const line = lines[item.lineIdx];
          lines[item.lineIdx] = item.checked
            ? line.replace(/\[x\]/, "[ ]")
            : line.replace(/\[ \]/, "[x]");
          this.body = lines.join("\n");
          bodyArea.value = this.body;
          rebuild.call(this);
        });

        // Clickable text — click to edit
        const label = row.createSpan({ cls: "tc-checklist-text" });
        if (item.checked) label.addClass("tc-checklist-done");
        label.setText(item.text);
        label.addEventListener("click", () => {
          const input = row.createEl("input", {
            cls: "tc-checklist-edit-input",
          });
          input.value = item.text;
          label.replaceWith(input);
          input.focus();
          const save = () => {
            const newText = input.value;
            const lines = this.body.split("\n");
            const line = lines[item.lineIdx];
            const m = line.match(/^(\s*[-*]\s+\[[ x]\]\s*).*$/);
            lines[item.lineIdx] = (m ? m[1] : "- [ ] ") + newText;
            this.body = lines.join("\n");
            bodyArea.value = this.body;
            rebuild.call(this);
          };
          input.addEventListener("blur", save);
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          });
        });
      }
    }

    addInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (!addInput.value.trim()) return;
        const suffix =
          this.body.length > 0 && !this.body.endsWith("\n") ? "\n" : "";
        this.body = `${this.body}${suffix}- [ ] ${addInput.value.trim()}`;
        bodyArea.value = this.body;
        addInput.value = "";
        rebuild.call(this);
      }
    });

    bodyArea.addEventListener("input", () => {
      this.body = bodyArea.value;
      rebuild.call(this);
    });

    rebuild.call(this);

    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(t("btn.cancel")).onClick(() => this.close()),
      )
      .addButton((b) =>
        b
          .setButtonText(this.opts.submitText ?? t("btn.create"))
          .setCta()
          .onClick(() => this.submit()),
      );

    // Attach keyboard to cancel/create buttons
    const allBtns = contentEl.querySelectorAll<HTMLElement>("button");
    allBtns.forEach((btn) => {
      btn.tabIndex = 0;
      btn.addEventListener("keydown", (e) => onElementKey(btn, e));
    });
  }

  /** Cycle a property value via keyboard (dir: 1 = next, -1 = previous). */
  private cycleValue(idx: number, dir: number): void {
    // 0 = project, 1 = date, 2 = status, 3 = priority, 4 = discord
    switch (idx) {
      case 0: {
        // project
        const curIdx = this.projectOptions.findIndex(
          (o) => o.value === this.project,
        );
        const n = this.projectOptions.length;
        const next = this.projectOptions[(curIdx + dir + n) % n];
        this.project = next.value;
        this.projectLabel.setText(this.projectDisplay());
        break;
      }
      case 1: {
        // date — shift by ±1 day
        const d = ymdToDate(this.scheduled || ymdToday());
        if (d) {
          d.setDate(d.getDate() + dir);
          this.scheduled = dateToYmd(d);
          if (this.time) {
            if (this.duration != null) this.recomputeEndFromDuration();
            else if (this.endTime) this.recomputeDurationFromEnd();
          }
          this.dateLabel.setText(this.dateDisplay());
        }
        break;
      }
      case 2: {
        // status — cycle STATUS_ORDER
        const si = STATUS_ORDER.indexOf(this.status);
        this.status =
          STATUS_ORDER[(si + dir + STATUS_ORDER.length) % STATUS_ORDER.length];
        this.statusLabel.setText(statusLabel(this.status));
        break;
      }
      case 3: {
        // priority — cycle PRIORITY_ORDER
        const pi = PRIORITY_ORDER.indexOf(this.priority);
        this.priority =
          PRIORITY_ORDER[
            (pi + dir + PRIORITY_ORDER.length) % PRIORITY_ORDER.length
          ];
        this.prioLabel.setText(priorityLabel(this.priority));
        for (const x of PRIORITY_ORDER)
          this.prioBtn.removeClass(`tc-prio-${x}`);
        this.prioBtn.addClass(`tc-prio-${this.priority}`);
        break;
      }
      case 4: // discord — Enter opens popover, skip cycling
        this.openDiscordPopover(new MouseEvent("click"));
        break;
    }
  }

  private projectDisplay(): string {
    const opt = this.projectOptions.find((o) => o.value === this.project);
    return opt?.label ?? (this.project || t("modal.newTask.noProject"));
  }
  private dateDisplay(): string {
    if (!this.scheduled) return t("modal.newTask.noDate");
    // Week-of display
    if (this.endDate && this.endDate !== this.scheduled && !this.time) {
      return `Week of ${this.scheduled}`;
    }
    let s = this.scheduled;
    if (!this.time) return s;
    s += ` ${this.time}`;
    if (this.endTime) {
      const ed =
        this.endDate && this.endDate !== this.scheduled ? this.endDate : null;
      s += ed ? ` → ${ed} ${this.endTime}` : `-${this.endTime}`;
    } else if (this.duration) {
      s += ` (${formatDuration(this.duration)})`;
    }
    return s;
  }

  private openProjectMenu(e: MouseEvent): void {
    const m = new Menu();
    for (const p of this.projectOptions) {
      m.addItem((it) =>
        it
          .setTitle(p.label)
          .setChecked(this.project === p.value)
          .onClick(() => {
            this.project = p.value;
            this.projectLabel.setText(this.projectDisplay());
          }),
      );
    }
    m.showAtMouseEvent(e);
  }

  private openStatusMenu(e: MouseEvent): void {
    const m = new Menu();
    for (const s of STATUS_ORDER) {
      m.addItem((it) =>
        it
          .setTitle(statusLabel(s))
          .setChecked(this.status === s)
          .onClick(() => {
            this.status = s;
            this.statusLabel.setText(statusLabel(s));
          }),
      );
    }
    m.showAtMouseEvent(e);
  }

  private openPriorityMenu(e: MouseEvent): void {
    const m = new Menu();
    for (const p of PRIORITY_ORDER) {
      m.addItem((it) =>
        it
          .setTitle(priorityLabel(p))
          .setChecked(this.priority === p)
          .onClick(() => {
            this.priority = p;
            this.prioLabel.setText(priorityLabel(p));
            for (const x of PRIORITY_ORDER)
              this.prioBtn.removeClass(`tc-prio-${x}`);
            this.prioBtn.addClass(`tc-prio-${p}`);
          }),
      );
    }
    m.showAtMouseEvent(e);
  }

  private discordBtnClass(): string {
    return `tc-icon-btn tc-discord-btn${this.discord ? " tc-discord-set" : ""}`;
  }

  private openDiscordPopover(e: MouseEvent): void {
    const pop = this.modalEl.createDiv({
      cls: "tc-popover tc-discord-popover",
    });
    pop.style.left = `${e.clientX}px`;
    pop.style.top = `${e.clientY}px`;

    const input = pop.createEl("input", { cls: "tc-discord-input" });
    input.type = "url";
    input.placeholder = t("modal.newTask.discord.placeholder");
    input.value = this.discord ?? "";

    const btnsRow = pop.createDiv({ cls: "tc-discord-btns" });
    const openBtn = btnsRow.createEl("button", {
      cls: "tc-btn",
      text: t("modal.newTask.discord.open"),
    });
    const clearBtn = btnsRow.createEl("button", {
      cls: "tc-btn",
      text: t("modal.newTask.discord.clear"),
    });
    const doneBtn = btnsRow.createEl("button", {
      cls: "tc-btn tc-btn-cta",
      text: t("btn.done"),
    });

    const updateOpenState = () => {
      const v = input.value.trim();
      openBtn.disabled = !v || !isValidUrl(v);
    };
    updateOpenState();

    input.addEventListener("input", updateOpenState);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        commit();
        pop.remove();
        cleanup();
      }
    });

    openBtn.onclick = () => {
      const v = input.value.trim();
      if (v && isValidUrl(v)) window.open(toDiscordDeepLink(v), "_blank");
    };
    clearBtn.onclick = () => {
      input.value = "";
      updateOpenState();
      input.focus();
    };
    doneBtn.onclick = () => {
      commit();
      pop.remove();
      cleanup();
    };

    const commit = () => {
      const v = input.value.trim();
      if (v && !isValidUrl(v)) {
        new Notice(t("modal.newTask.discord.invalidUrl"));
        return;
      }
      this.discord = v || null;
      this.discordBtn.className = this.discordBtnClass();
    };

    requestAnimationFrame(() => {
      const r = pop.getBoundingClientRect();
      const vw = window.innerWidth,
        vh = window.innerHeight;
      if (r.right > vw - 8)
        pop.style.left = `${Math.max(8, vw - r.width - 8)}px`;
      if (r.bottom > vh - 8)
        pop.style.top = `${Math.max(8, vh - r.height - 8)}px`;
      input.focus();
      input.select();
    });

    const close = (ev: MouseEvent) => {
      if (!pop.contains(ev.target as Node)) {
        commit();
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

  private openDatePopover(e: MouseEvent): void {
    // Append to modalEl (not document.body) so the inputs sit inside Obsidian's
    // focus-trap boundary; otherwise the modal steals focus back on click.
    const pop = this.modalEl.createDiv({ cls: "tc-popover tc-date-popover" });
    pop.style.left = `${e.clientX}px`;
    pop.style.top = `${e.clientY}px`;

    // ---- Section: start ----
    const startSection = pop.createDiv({ cls: "tc-date-section" });
    startSection.createDiv({
      cls: "tc-date-section-title",
      text: t("modal.newTask.section.start"),
    });

    const startGrid = startSection.createDiv({ cls: "tc-date-grid" });
    startGrid.createSpan({
      cls: "tc-date-grid-label",
      text: t("modal.newTask.label.date"),
    });
    const dateInput = startGrid.createEl("input");
    dateInput.type = "date";
    dateInput.value = this.scheduled || "";

    startGrid.createSpan({
      cls: "tc-date-grid-label",
      text: t("modal.newTask.label.time"),
    });
    const startTimeWrap = startGrid.createDiv({ cls: "tc-date-grid-input" });
    const startInput = startTimeWrap.createEl("input");
    startInput.type = "time";
    startInput.value = this.time ?? "";
    const startClear = startTimeWrap.createEl("button", {
      cls: "tc-btn tc-btn-ghost tc-btn-icon",
    });
    setIcon(startClear, "x");
    startClear.title = t("modal.newTask.clearStartTime");

    // Mini month calendar — visual picker for start date.
    const calHost = startSection.createDiv({ cls: "tc-date-popover-cal" });
    const cal = new CalendarView(calHost);

    // Week span checkbox
    const weekRow = startSection.createDiv({ cls: "tc-date-week-row" });
    const weekCb = weekRow.createEl("input", { type: "checkbox" });
    weekCb.id = "tc-week-cb";
    weekCb.checked = !!this.endDate && this.endDate !== this.scheduled;
    const weekLabel = weekRow.createEl("label", {
      attr: { for: "tc-week-cb" },
      cls: "tc-date-week-label",
      text: "All week (Mon–Fri)",
    });

    const applyWeek = () => {
      if (weekCb.checked && this.scheduled) {
        const d = new Date(this.scheduled + "T00:00:00");
        const day = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
        const mon = new Date(d);
        mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
        const fri = new Date(mon);
        fri.setDate(mon.getDate() + 4);
        this.endDate = fmtYMD(fri);
        if (fmtYMD(mon) !== this.scheduled) {
          this.scheduled = fmtYMD(mon);
          month = mon.toISOString().slice(0, 7);
        }
      } else {
        this.endDate = null;
      }
      refreshAll();
    };
    weekCb.addEventListener("change", applyWeek);

    // ---- Section actions ----
    const btnsRow = pop.createDiv({ cls: "tc-date-popover-btns" });
    const todayBtn = btnsRow.createEl("button", {
      text: t("btn.today"),
      cls: "tc-btn",
    });
    const clearBtn = btnsRow.createEl("button", {
      text: t("btn.clearAll"),
      cls: "tc-btn",
    });
    const doneBtn = btnsRow.createEl("button", {
      text: t("btn.done"),
      cls: "tc-btn tc-btn-cta",
    });

    // ---- State sync helpers ----
    let month = (this.scheduled || ymdToday()).slice(0, 7);

    const renderCal = () => {
      cal.render({
        month,
        selectedDate: this.scheduled || null,
        tasksByDate: new Map(),
        onMonthChange: (m) => {
          month = m;
          renderCal();
        },
        onDateClick: (d) => {
          setStartDate(d);
        },
      });
    };

    const refreshAll = () => {
      dateInput.value = this.scheduled || "";
      startInput.value = this.time ?? "";
      this.dateLabel.setText(this.dateDisplay());
      renderCal();
    };

    const setStartDate = (d: string) => {
      this.scheduled = d;
      if (d) month = d.slice(0, 7);
      refreshAll();
    };

    // ---- Wire inputs ----
    dateInput.addEventListener("input", () => setStartDate(dateInput.value));

    startInput.addEventListener("input", () => {
      this.time = startInput.value || null;
      refreshAll();
    });
    startClear.onclick = () => {
      this.time = null;
      refreshAll();
    };

    todayBtn.onclick = () => {
      setStartDate(ymdToday());
    };
    clearBtn.onclick = () => {
      this.scheduled = "";
      this.time = null;
      this.endDate = null;
      this.endTime = null;
      this.duration = null;
      refreshAll();
    };
    doneBtn.onclick = () => {
      pop.remove();
      cleanup();
    };

    refreshAll();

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

  // ---- Date/time auto-link helpers ----
  // duration is the source of truth; setting it slides endDate+endTime forward.
  private recomputeEndFromDuration(): void {
    if (!this.scheduled || !this.time || this.duration == null) {
      if (this.duration == null) {
        /* leave endDate/endTime as user-set */
      }
      return;
    }
    const startMin = dtToMinutes(this.scheduled, this.time);
    if (startMin == null) return;
    const { date, time } = minutesToDT(startMin + this.duration);
    this.endDate = date === this.scheduled ? null : date;
    this.endTime = time;
  }

  // Inverse: when endDate or endTime changes, derive duration.
  private recomputeDurationFromEnd(): void {
    if (!this.scheduled || !this.time || !this.endTime) {
      this.duration = null;
      return;
    }
    const ed = this.endDate || this.scheduled;
    const startMin = dtToMinutes(this.scheduled, this.time);
    const endMin = dtToMinutes(ed, this.endTime);
    if (startMin == null || endMin == null) {
      this.duration = null;
      return;
    }
    const d = endMin - startMin;
    this.duration = d > 0 ? d : null;
  }

  // Start date/time changed: prefer to keep duration locked (slide end).
  // Fall back to recomputing duration if only end is set.
  private recomputeFromStart(): void {
    if (this.duration != null) this.recomputeEndFromDuration();
    else if (this.endTime) this.recomputeDurationFromEnd();
  }

  private submit(): void {
    const title = this.title.trim();
    if (!title) {
      new Notice(t("modal.newTask.titleRequired"));
      return;
    }
    const hasDate = !!this.scheduled;
    const hasTime = hasDate && !!this.time;
    this.onSubmit({
      title,
      status: this.status,
      priority: this.priority,
      project: this.project,
      scheduled: this.scheduled || null,
      time: hasTime ? this.time : null,
      duration: hasTime ? this.duration : null,
      endDate:
        this.endDate && this.endDate !== this.scheduled ? this.endDate : null,
      endTime: hasTime ? this.endTime : null,
      discord: this.discord,
      body: this.body,
    });
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class NewProjectModal extends Modal {
  private name = "";
  private emoji = "📋";

  constructor(
    app: App,
    private existing: string[],
    private onSubmit: (name: string, emoji: string) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: t("modal.newProject.heading") });

    // Emoji picker
    const emojiRow = contentEl.createDiv({ cls: "tc-project-emoji-row" });
    const emojiInput = emojiRow.createEl("input", {
      cls: "tc-project-emoji-input",
    });
    emojiInput.type = "text";
    emojiInput.value = this.emoji;
    emojiInput.addEventListener("input", () => {
      this.emoji = emojiInput.value.trim() || "📋";
      updateGrid();
    });
    emojiRow.createSpan({
      cls: "tc-project-emoji-hint",
      text: "Icon for this project",
    });

    // Clickable emoji grid — organized by topic
    const SUGGESTED_EMOJIS = [
      "📋",
      "📌",
      "📝",
      "📅",
      "✅",
      "⏳",
      "🚀",
      "🎯",
      "⭐",
      "🔥",
      "💡",
      "🔔",
      "🏷️",
      "📎",
      "🗂️",
      "📊",
      "💻",
      "🖥️",
      "⌨️",
      "🔧",
      "🐛",
      "🧪",
      "📦",
      "🔄",
      "📚",
      "🎓",
      "🧠",
      "✏️",
      "📐",
      "🔬",
      "📖",
      "🏫",
      "💰",
      "💳",
      "📈",
      "🏦",
      "💼",
      "📑",
      "🧾",
      "💵",
      "🏠",
      "🛒",
      "🍽️",
      "🧹",
      "🛏️",
      "🧺",
      "🔑",
      "🪴",
      "🎨",
      "🎵",
      "🎬",
      "📷",
      "🎮",
      "✈️",
      "🏃",
      "🧘",
      "❤️",
      "🤝",
      "📞",
      "✉️",
      "🗓️",
      "🔗",
      "🌍",
      "🛡️",
    ];
    const gridEl = contentEl.createDiv({ cls: "tc-emoji-grid" });
    const updateGrid = () => {
      gridEl.empty();
      for (const e of SUGGESTED_EMOJIS) {
        const btn = gridEl.createSpan({ cls: "tc-emoji-option", text: e });
        if (e === this.emoji) btn.addClass("tc-emoji-selected");
        btn.addEventListener("click", () => {
          this.emoji = e;
          emojiInput.value = e;
          updateGrid();
        });
      }
    };
    updateGrid();

    const input = contentEl.createEl("input", { cls: "tc-fill-input" });
    input.type = "text";
    input.placeholder = t("modal.newProject.placeholder");
    input.addEventListener("input", () => {
      this.name = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.submit();
      }
    });
    window.setTimeout(() => input.focus(), 0);
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(t("btn.cancel")).onClick(() => this.close()),
      )
      .addButton((b) =>
        b
          .setButtonText(t("btn.create"))
          .setCta()
          .onClick(() => this.submit()),
      );
  }

  private submit(): void {
    const n = this.name.trim();
    if (!n) {
      new Notice(t("modal.newProject.nameRequired"));
      return;
    }
    if (n === "All") {
      new Notice(t("modal.newProject.allReserved"));
      return;
    }
    if (this.existing.includes(n)) {
      new Notice(t("modal.newProject.exists"));
      return;
    }
    this.onSubmit(n, this.emoji);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class RenameProjectModal extends Modal {
  private name: string;
  private emoji: string;

  constructor(
    app: App,
    private oldName: string,
    private existing: string[],
    private currentEmoji: string,
    private onSubmit: (newName: string, emoji: string) => void,
  ) {
    super(app);
    this.name = oldName;
    this.emoji = currentEmoji;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: t("modal.renameProject.heading") });

    // Emoji picker (same as new project)
    const emojiRow = contentEl.createDiv({ cls: "tc-project-emoji-row" });
    const emojiInput = emojiRow.createEl("input", {
      cls: "tc-project-emoji-input",
    });
    emojiInput.type = "text";
    emojiInput.value = this.emoji;
    emojiInput.addEventListener("input", () => {
      this.emoji = emojiInput.value.trim() || "📋";
      updateGrid();
    });
    emojiRow.createSpan({ cls: "tc-project-emoji-hint", text: "Icon" });

    const SUGGESTED_EMOJIS = [
      "📋",
      "📌",
      "📝",
      "📅",
      "✅",
      "⏳",
      "🚀",
      "🎯",
      "⭐",
      "🔥",
      "💡",
      "🔔",
      "🏷️",
      "📎",
      "🗂️",
      "📊",
      "💻",
      "🖥️",
      "⌨️",
      "🔧",
      "🐛",
      "🧪",
      "📦",
      "🔄",
      "📚",
      "🎓",
      "🧠",
      "✏️",
      "📐",
      "🔬",
      "📖",
      "🏫",
      "💰",
      "💳",
      "📈",
      "🏦",
      "💼",
      "📑",
      "🧾",
      "💵",
      "🏠",
      "🛒",
      "🍽️",
      "🧹",
      "🛏️",
      "🧺",
      "🔑",
      "🪴",
      "🎨",
      "🎵",
      "🎬",
      "📷",
      "🎮",
      "✈️",
      "🏃",
      "🧘",
      "❤️",
      "🤝",
      "📞",
      "✉️",
      "🗓️",
      "🔗",
      "🌍",
      "🛡️",
    ];
    const gridEl = contentEl.createDiv({ cls: "tc-emoji-grid" });
    const updateGrid = () => {
      gridEl.empty();
      for (const e of SUGGESTED_EMOJIS) {
        const btn = gridEl.createSpan({ cls: "tc-emoji-option", text: e });
        if (e === this.emoji) btn.addClass("tc-emoji-selected");
        btn.addEventListener("click", () => {
          this.emoji = e;
          emojiInput.value = e;
          updateGrid();
        });
      }
    };
    updateGrid();

    const input = contentEl.createEl("input", { cls: "tc-fill-input" });
    input.type = "text";
    input.value = this.name;
    input.addEventListener("input", () => {
      this.name = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.submit();
      }
    });
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(t("btn.cancel")).onClick(() => this.close()),
      )
      .addButton((b) =>
        b
          .setButtonText(t("btn.save"))
          .setCta()
          .onClick(() => this.submit()),
      );
  }

  private submit(): void {
    const n = this.name.trim();
    // Allow saving when only the emoji changed
    if (!n) {
      new Notice(t("modal.newProject.nameRequired"));
      return;
    }
    if (n !== this.oldName) {
      if (n === "All") {
        new Notice(t("modal.newProject.allReserved"));
        return;
      }
      if (this.existing.includes(n)) {
        new Notice(t("modal.newProject.exists"));
        return;
      }
    }
    this.onSubmit(n, this.emoji);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class DeletedProjectsModal extends Modal {
  constructor(
    app: App,
    private list: () => string[],
    private onRestore: (name: string) => Promise<void>,
    private onPurge: (name: string) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.render();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("tc-trash-modal");
    contentEl.createEl("h3", { text: t("modal.trash.heading") });

    const items = this.list();
    if (items.length === 0) {
      contentEl.createDiv({
        cls: "tc-trash-empty",
        text: t("modal.trash.empty"),
      });
      new Setting(contentEl).addButton((b) =>
        b.setButtonText(t("btn.close")).onClick(() => this.close()),
      );
      return;
    }

    const listEl = contentEl.createDiv({ cls: "tc-trash-list" });
    for (const name of items) {
      const row = listEl.createDiv({ cls: "tc-trash-row" });
      row.createSpan({ cls: "tc-trash-name", text: name });

      const restoreBtn = row.createEl("button", {
        cls: "tc-btn tc-btn-icon tc-btn-ghost",
      });
      setIcon(restoreBtn, "rotate-ccw");
      restoreBtn.title = t("modal.trash.restoreTooltip");
      restoreBtn.onclick = () => {
        new ConfirmModal(
          this.app,
          t("modal.trash.confirm.restore.title"),
          tf("modal.trash.confirm.restore.body", { name }),
          async () => {
            await this.onRestore(name);
            this.render();
          },
        ).open();
      };

      const purgeBtn = row.createEl("button", {
        cls: "tc-btn tc-btn-icon tc-btn-ghost tc-btn-danger",
      });
      setIcon(purgeBtn, "trash-2");
      purgeBtn.title = t("modal.trash.purgeTooltip");
      purgeBtn.onclick = () => {
        new ConfirmModal(
          this.app,
          t("modal.trash.confirm.purge.title"),
          tf("modal.trash.confirm.purge.body", { name }),
          async () => {
            await this.onPurge(name);
            this.render();
          },
        ).open();
      };
    }

    new Setting(contentEl).addButton((b) =>
      b.setButtonText(t("btn.close")).onClick(() => this.close()),
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class ConfirmModal extends Modal {
  constructor(
    app: App,
    private titleText: string,
    private message: string,
    private onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.titleText });
    contentEl.createEl("p", { text: this.message });
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(t("btn.cancel")).onClick(() => this.close()),
      )
      .addButton((b) =>
        b
          .setButtonText(t("btn.confirm"))
          .setWarning()
          .onClick(() => {
            this.onConfirm();
            this.close();
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
