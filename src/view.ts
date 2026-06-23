import {
  ItemView,
  Menu,
  Notice,
  TFile,
  WorkspaceLeaf,
  debounce,
  setIcon,
} from "obsidian";
import type TaskCalendarPlugin from "./main";
import { CalendarView, fmtYMD } from "./calendar";
import { priorityLabel, statusLabel, t as tr, tf } from "./i18n";
import {
  ConfirmModal,
  DeletedProjectsModal,
  NewProjectModal,
  NewTaskModal,
  RenameProjectModal,
  toDiscordDeepLink,
} from "./modals";
import {
  PRIORITY_ORDER,
  Priority,
  STATUS_ORDER,
  SortState,
  Task,
  TaskStatus,
} from "./types";

export const VIEW_TYPE_TASK_CALENDAR = "task-calendar-view";

const COLUMN_KEYS: Record<string, number> = { q: 0, w: 1, e: 2, r: 3 };

export class TaskCalendarView extends ItemView {
  private unsubscribe: (() => void) | null = null;
  private overdueTick: number | null = null;
  private renderQueued = false;
  private _removeDocKey: (() => void) | null = null;
  private _pendingCardFocus: string | null = null;
  private root!: HTMLElement;
  private tabsEl!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private kanbanEl!: HTMLElement;
  private calEl!: HTMLElement;
  // Stable column shells survive across renders so we never rebuild headers /
  // dropzones / context-menus for hundreds of cards. `colTasks` and `manualSort`
  // are mutated each render so the empty-area drop handler stays current.
  private kanbanShells: Map<TaskStatus, KanbanShell> | null = null;
  // Keyed-DOM cache: each task path → its card node + last-rendered snapshot.
  // The diff loop reuses, repositions, or evicts these nodes in O(n) time.
  private cardCache: Map<string, { node: HTMLElement; snap: string }> =
    new Map();

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: TaskCalendarPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_TASK_CALENDAR;
  }
  getDisplayText(): string {
    return "TaskCalendar";
  }
  getIcon(): string {
    return "calendar-check";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("tc-view");
    this.root = this.contentEl.createDiv({ cls: "tc-root" });
    this.tabsEl = this.root.createDiv({ cls: "tc-row tc-tabs" });
    this.toolbarEl = this.root.createDiv({ cls: "tc-row tc-toolbar" });
    this.kanbanEl = this.root.createDiv({ cls: "tc-row tc-kanban" });
    this.calEl = this.root.createDiv({ cls: "tc-row tc-cal-row" });
    // Reset diff caches — old DOM nodes belong to the previous contentEl.
    this.kanbanShells = null;
    this.cardCache.clear();
    // Coalesce vault-event bursts (e.g. a manual reorder writes N files in
    // sequence) into one render per animation frame.
    this.unsubscribe = this.plugin.store.subscribe(() => this.scheduleRender());
    // Re-render the kanban/calendar each minute so overdue badges appear
    // without requiring a vault event.
    this.overdueTick = window.setInterval(() => this.scheduleRender(), 60_000);
    this.render();

    // Arrow keys auto-focus first card when nothing in kanban is focused
    // Q/W/E/R focus the first card in a specific column
    // 1-9 switch project tabs
    const onDocKey = (e: KeyboardEvent) => {
      if (!this.kanbanEl || !document.body.contains(this.kanbanEl)) return;
      if (document.querySelector(".modal-container, .tc-popover")) return;
      const active = document.activeElement;
      if (active?.closest("input, textarea, [contenteditable]")) return;
      const key = e.key.toLowerCase();

      // Column keys: focus first card in the chosen column
      if (key in COLUMN_KEYS && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const colIdx = COLUMN_KEYS[key];
        const cols = this.kanbanEl.querySelectorAll<HTMLElement>(".tc-col");
        const card = cols[colIdx]?.querySelector<HTMLElement>(".tc-card");
        card?.focus();
        return;
      }

      // Project tab switching with number keys
      if (/^[1-9]$/.test(key) && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const projects = ["All", ...this.s.projects];
        const idx = parseInt(key) - 1;
        if (idx < projects.length) this.setActiveProject(projects[idx]);
        return;
      }

      // N = new task, Shift+N = new project
      if (key === "n" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.shiftKey) this.openNewProject();
        else this.openNewTask();
        return;
      }

      // Shift+Left/Right or Shift+H/L: switch project tabs
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const dir =
          e.key === "ArrowRight" || key === "l"
            ? 1
            : e.key === "ArrowLeft" || key === "h"
              ? -1
              : 0;
        if (dir !== 0) {
          e.preventDefault();
          const projects = ["All", ...this.s.projects];
          const cur = this.s.activeProject;
          let idx = projects.indexOf(cur);
          if (idx < 0) idx = 0;
          const next =
            projects[(idx + dir + projects.length) % projects.length];
          this.setActiveProject(next);
          return;
        }
      }

      // / = focus search bar
      if (key === "/" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.toolbarEl?.querySelector<HTMLInputElement>(".tc-search")?.focus();
        return;
      }

      // F = open filter / project filter
      if (key === "f" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const filterBtn =
          this.toolbarEl?.querySelector<HTMLElement>(".tc-filter-btn");
        if (filterBtn) this.openFilterMenu(new MouseEvent("click"));
        return;
      }

      // Escape = defocus card / exit search, never bubble to Obsidian
      if (key === "escape" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (active?.closest(".tc-card")) (active as HTMLElement).blur();
        else if (active?.closest(".tc-search")) (active as HTMLElement).blur();
        return;
      }

      // Arrow keys / hjkl without shift: auto-focus first card
      const isNav = e.key.startsWith("Arrow") || /^[hjkl]$/i.test(key);
      if (!isNav || e.shiftKey) return;
      if (active?.closest(".tc-card, button, select")) return;
      e.preventDefault();
      const card =
        this.kanbanEl.querySelector<HTMLElement>(
          ".tc-col:nth-child(2) .tc-card",
        ) ?? this.kanbanEl.querySelector<HTMLElement>(".tc-card");
      card?.focus();
    };
    window.addEventListener("keydown", onDocKey, true);
    this._removeDocKey = () => {
      window.removeEventListener("keydown", onDocKey, true);
    };
  }

  // Coalesce render requests to one per animation frame.
  private scheduleRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  async onClose(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.overdueTick != null) {
      window.clearInterval(this.overdueTick);
      this.overdueTick = null;
    }
    this._removeDocKey?.();
    this._removeDocKey = null;
  }

  private get s() {
    return this.plugin.settings;
  }

  private render(): void {
    if (!this.root) return;
    this.renderProjectTabs(this.tabsEl);
    this.renderToolbar(this.toolbarEl);
    this.renderBody();
    // Apply pending keyboard focus after render completes
    if (this._pendingCardFocus) {
      const title = this._pendingCardFocus;
      requestAnimationFrame(() => {
        const cards = this.kanbanEl?.querySelectorAll<HTMLElement>(".tc-card");
        if (!cards) return;
        for (let i = 0; i < cards.length; i++) {
          const c = cards[i];
          if (c.querySelector(".tc-card-title")?.textContent === title) {
            c.focus();
            this._pendingCardFocus = null; // success
            return;
          }
        }
      });
    }
  }

  // Public re-render hook for the settings tab.
  refresh(): void {
    this.render();
  }

  // Re-render only the kanban + calendar (cheap, doesn't disturb the
  // toolbar's search input — used for live search keystrokes).
  private renderBody(): void {
    this.renderKanban(this.kanbanEl);
    this.renderCalendar(this.calEl);
  }

  // ---------- rows ----------

  private renderProjectTabs(host: HTMLElement): void {
    host.empty();
    const all = ["All", ...this.s.projects];
    const allTasks = this.plugin.store.list();
    const filteredAll = this.applyFilters(allTasks);
    for (const name of all) {
      const emoji =
        name === "All"
          ? ""
          : (this.s.projectEmojis[name] ?? this.s.defaultProjectEmoji);
      const projectTasks =
        name === "All"
          ? filteredAll
          : allTasks.filter((t) => t.project === name);
      const active = projectTasks.filter(
        (t) => t.status === "open" || t.status === "in-progress",
      ).length;
      const label = emoji
        ? `${emoji} ${name} (${active})`
        : `${name} (${active})`;
      const tab = host.createDiv({
        cls: "tc-tab" + (name === this.s.activeProject ? " tc-active" : ""),
        text: label,
      });
      tab.onclick = () => this.setActiveProject(name);
      if (name !== "All" && name !== "Default") {
        tab.oncontextmenu = (e) => {
          e.preventDefault();
          this.openProjectMenu(e, name);
        };
        tab.draggable = true;
        tab.addEventListener("dragstart", (e) => {
          e.dataTransfer?.setData("application/x-tc-project", name);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
          tab.addClass("tc-tab-dragging");
        });
        tab.addEventListener("dragend", () =>
          tab.removeClass("tc-tab-dragging"),
        );
        const sideOf = (e: DragEvent): "before" | "after" => {
          const r = tab.getBoundingClientRect();
          return e.clientX > r.left + r.width / 2 ? "after" : "before";
        };
        const clearMarkers = () => {
          tab.removeClass("tc-tab-drop-before");
          tab.removeClass("tc-tab-drop-after");
        };
        tab.addEventListener("dragover", (e) => {
          if (!e.dataTransfer?.types.includes("application/x-tc-project"))
            return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const side = sideOf(e);
          clearMarkers();
          tab.addClass(
            side === "after" ? "tc-tab-drop-after" : "tc-tab-drop-before",
          );
        });
        tab.addEventListener("dragleave", clearMarkers);
        tab.addEventListener("drop", (e) => {
          e.preventDefault();
          const side = sideOf(e);
          clearMarkers();
          const src = e.dataTransfer?.getData("application/x-tc-project");
          if (!src || src === name) return;
          this.reorderProject(src, name, side === "after");
        });
      }
    }
    // Trash icon → opens the soft-deleted projects modal. Sits left of the
    // add button and pushes itself + the add button to the right edge of the
    // row via margin-left:auto.
    const trash = host.createDiv({ cls: "tc-tab tc-trash" });
    trash.title = tr("tabs.trashTooltip");
    setIcon(trash, "trash");
    trash.onclick = () => this.openTrashModal();

    const add = host.createDiv({
      cls: "tc-tab tc-add",
      text: tr("tabs.newProject"),
    });
    add.onclick = () => this.openNewProject();
  }

  private reorderProject(src: string, target: string, after: boolean): void {
    // src and target are both user projects (never "All" or "Default").
    const list = this.s.projects.slice();
    const fromIdx = list.indexOf(src);
    if (fromIdx < 0) return;
    list.splice(fromIdx, 1);
    let toIdx = list.indexOf(target);
    if (toIdx < 0) return;
    if (after) toIdx += 1;
    list.splice(toIdx, 0, src);
    this.s.projects = list;
    void this.plugin.persist();
    this.render();
  }

  private renderToolbar(host: HTMLElement): void {
    host.empty();
    const sortBtn = host.createEl("button", {
      cls: "tc-btn",
      text: this.sortLabel(),
    });
    sortBtn.onclick = (e) => this.openSortMenu(e);

    const filterBtn = host.createEl("button", {
      cls: "tc-btn",
      text: this.filterLabel(),
    });
    filterBtn.onclick = (e) => this.openFilterMenu(e);

    const search = host.createEl("input", { cls: "tc-search" });
    search.placeholder = tr("toolbar.searchPlaceholder") + "  /";
    search.value = this.s.filter.search;
    const onInput = debounce(
      (v: string) => {
        this.s.filter.search = v;
        void this.plugin.persist();
        this.renderBody();
      },
      200,
      false,
    );
    search.addEventListener("input", () => onInput(search.value));

    if (this.s.filter.selectedDate) {
      const chip = host.createDiv({
        cls: "tc-chip",
        text: `📅 ${this.s.filter.selectedDate} ✕`,
      });
      chip.onclick = () => {
        this.s.filter.selectedDate = null;
        void this.plugin.persist();
        this.render();
      };
    }

    const newBtn = host.createEl("button", {
      cls: "tc-btn tc-btn-cta",
      text: tr("toolbar.newTask"),
    });
    newBtn.onclick = () => this.openNewTask();
  }

  private renderKanban(host: HTMLElement): void {
    if (!this.kanbanShells || host.firstChild == null)
      this.buildKanbanShells(host);

    const filtered = this.applyFilters(
      this.plugin.store.byProject(this.s.activeProject),
    );
    const sorted = this.applySort(filtered);
    const groups = new Map<TaskStatus, Task[]>();
    for (const s of STATUS_ORDER) groups.set(s, []);
    for (const t of sorted) groups.get(t.status)!.push(t);

    const manualSort = this.s.sort.by === "manual";
    const seen = new Set<string>();

    for (const status of STATUS_ORDER) {
      const shell = this.kanbanShells!.get(status)!;
      const colTasks = groups.get(status)!;
      shell.countEl.setText(String(colTasks.length));
      // Refresh the shell's view of its tasks so the empty-area drop handler
      // (closure-captured below in buildKanbanShells) sees the current list.
      shell.colTasks = colTasks;
      shell.manualSort = manualSort;
      this.diffColumnCards(shell.listEl, colTasks, manualSort, status, seen);
    }

    // Evict cards whose tasks no longer appear (deleted, filtered out, or moved
    // out by project switch). The DOM nodes get detached when removed from the
    // map; insertBefore in diff already handled positioning of survivors.
    for (const [path, entry] of Array.from(this.cardCache.entries())) {
      if (!seen.has(path)) {
        entry.node.remove();
        this.cardCache.delete(path);
      }
    }
  }

  // Builds the 4 stable column shells once. Their headers, drop-on-empty
  // listeners, and context menus survive every subsequent render — only the
  // card list inside `listEl` and the count text get touched.
  private buildKanbanShells(host: HTMLElement): void {
    host.empty();
    this.cardCache.clear();
    this.kanbanShells = new Map();
    for (const status of STATUS_ORDER) {
      const col = host.createDiv({ cls: "tc-col" });
      const head = col.createDiv({ cls: "tc-col-head" });
      head.createSpan({ cls: "tc-col-name", text: statusLabel(status) });
      const countEl = head.createSpan({ cls: "tc-col-count" });
      const list = col.createDiv({ cls: "tc-col-list" });
      const shell = {
        listEl: list,
        countEl,
        colTasks: [] as Task[],
        manualSort: false,
      };

      list.addEventListener("dragover", (e) => {
        e.preventDefault();
        list.addClass("tc-drop-hover");
      });
      list.addEventListener("dragleave", () =>
        list.removeClass("tc-drop-hover"),
      );
      list.addEventListener("drop", (e) => {
        e.preventDefault();
        list.removeClass("tc-drop-hover");
        const path = e.dataTransfer?.getData("text/plain");
        if (!path) return;
        if (shell.manualSort) {
          void this.handleReorderDrop(
            path,
            status,
            shell.colTasks,
            shell.colTasks.length,
          );
        } else {
          void this.plugin.store.setStatus(path, status);
        }
      });

      col.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        this.openColumnMenu(e, status);
      });
      this.kanbanShells.set(status, shell);
    }
  }

  // Reconciles `listEl`'s children against `colTasks` in O(n):
  // - Reuses cached nodes when their snapshot matches (zero DOM work for the
  //   common "task moved within the column" case).
  // - Repositions via insertBefore, which is a no-op when the node is already
  //   at the right index.
  // - Repopulates only when the snapshot differs.
  // Cards not visited here will be evicted by the caller via the `seen` set.
  private diffColumnCards(
    listEl: HTMLElement,
    colTasks: Task[],
    manualSort: boolean,
    status: TaskStatus,
    seen: Set<string>,
  ): void {
    for (let i = 0; i < colTasks.length; i++) {
      const t = colTasks[i];
      seen.add(t.path);
      const overdue = isOverdue(t);
      const snap = snapshot(t, overdue);
      const manualCtx = manualSort ? { status, colTasks, index: i } : null;

      let entry = this.cardCache.get(t.path);
      if (!entry) {
        const node = this.createCardNode();
        this.populateCard(node, t, manualCtx);
        entry = { node, snap };
        this.cardCache.set(t.path, entry);
      } else if (entry.snap !== snap) {
        this.populateCard(entry.node, t, manualCtx);
        entry.snap = snap;
      } else {
        // Snap unchanged — skip the DOM rebuild but still refresh the live
        // manualCtx so drop-target indices reflect the current ordering.
        (entry.node as unknown as { __tc: CardState }).__tc = { t, manualCtx };
      }

      const target = listEl.children[i] ?? null;
      if (entry.node !== target) listEl.insertBefore(entry.node, target);
    }
  }

  // Creates a card node with all listeners attached once. Each listener reads
  // the current task/manualCtx from `node.__tc`, so `populateCard` can swap
  // in new state without re-binding listeners (which would either accumulate
  // or require tracking removers).
  private createCardNode(): HTMLElement {
    const card = document.createElement("div");
    card.className = "tc-card";
    card.draggable = true;

    const sideOf = (e: DragEvent): "before" | "after" => {
      const r = card.getBoundingClientRect();
      return e.clientY > r.top + r.height / 2 ? "after" : "before";
    };
    const clearMarkers = () => {
      card.removeClass("tc-card-drop-before");
      card.removeClass("tc-card-drop-after");
    };
    const stateOf = (): CardState | undefined =>
      (card as unknown as { __tc?: CardState }).__tc;

    card.addEventListener("dragstart", (e) => {
      const st = stateOf();
      if (!st) return;
      e.dataTransfer?.setData("text/plain", st.t.path);
      card.addClass("tc-dragging");
    });
    card.addEventListener("dragend", () => {
      card.removeClass("tc-dragging");
      clearMarkers();
    });
    card.addEventListener("dragover", (e) => {
      const st = stateOf();
      if (!st?.manualCtx) return;
      e.preventDefault();
      e.stopPropagation();
      const side = sideOf(e);
      clearMarkers();
      card.addClass(
        side === "after" ? "tc-card-drop-after" : "tc-card-drop-before",
      );
    });
    card.addEventListener("dragleave", clearMarkers);
    card.addEventListener("drop", (e) => {
      const st = stateOf();
      if (!st?.manualCtx) return;
      e.preventDefault();
      e.stopPropagation();
      clearMarkers();
      const path = e.dataTransfer?.getData("text/plain");
      if (!path || path === st.t.path) return;
      const targetIdx = st.manualCtx.index + (sideOf(e) === "after" ? 1 : 0);
      void this.handleReorderDrop(
        path,
        st.manualCtx.status,
        st.manualCtx.colTasks,
        targetIdx,
      );
    });
    card.addEventListener("click", (e) => {
      const st = stateOf();
      if (!st) return;
      if (e.shiftKey) {
        this.openTaskInPane(st.t);
      } else {
        this.openEditTask(st.t);
      }
    });
    card.addEventListener("contextmenu", (e) => {
      const st = stateOf();
      if (!st) return;
      e.preventDefault();
      e.stopPropagation();
      this.openCardMenu(e, st.t);
    });

    // ── Keyboard: navigate with arrows, move with Shift+arrows ──
    card.tabIndex = 0;
    card.addEventListener("keydown", (e) => {
      const st = stateOf();
      if (!st) return;

      const col = card.closest<HTMLElement>(".tc-col");
      const kanban = col?.closest<HTMLElement>(".tc-kanban");
      if (!col || !kanban) return;

      const cols = Array.from(kanban.querySelectorAll<HTMLElement>(".tc-col"));
      const colIdx = cols.indexOf(col);
      const curStatus = st.manualCtx?.status ?? st.t.status;
      const si = STATUS_ORDER.indexOf(curStatus);
      const shift = e.shiftKey;
      const key = e.key.toLowerCase();

      // Shift+Q/W/E/R: move card to specific column
      if (shift && key in COLUMN_KEYS) {
        e.preventDefault();
        const targetStatus = STATUS_ORDER[COLUMN_KEYS[key]];
        if (targetStatus !== curStatus) {
          this._pendingCardFocus = st.t.title;
          void this.plugin.store.setStatus(st.t.path, targetStatus);
        }
        return;
      }

      switch (e.key) {
        case "ArrowUp":
        case "k":
        case "K": {
          e.preventDefault();
          if (shift) {
            const prev = card.previousElementSibling;
            if (prev) {
              card.parentElement?.insertBefore(card, prev);
              card.focus();
            }
          } else {
            (card.previousElementSibling as HTMLElement | null)?.focus();
          }
          break;
        }
        case "ArrowDown":
        case "j":
        case "J": {
          e.preventDefault();
          if (shift) {
            const next = card.nextElementSibling;
            if (next) {
              card.parentElement?.insertBefore(next, card);
              card.focus();
            }
          } else {
            (card.nextElementSibling as HTMLElement | null)?.focus();
          }
          break;
        }
        case "ArrowRight":
        case "l": {
          e.preventDefault();
          if (shift) {
            // reorder handled by shift block above, arrows with shift = no-op for now
          } else {
            for (let i = colIdx + 1; i < cols.length; i++) {
              const c = cols[i].querySelector<HTMLElement>(".tc-card");
              if (c) {
                c.focus();
                break;
              }
            }
          }
          break;
        }
        case "ArrowLeft":
        case "h": {
          e.preventDefault();
          if (shift) {
            // no-op: shift movement is via Q/W/E/R
          } else {
            for (let i = colIdx - 1; i >= 0; i--) {
              const c = cols[i].querySelector<HTMLElement>(".tc-card");
              if (c) {
                c.focus();
                break;
              }
            }
          }
          break;
        }
        case "Enter": {
          e.preventDefault();
          if (shift) {
            this.openTaskInPane(st.t);
          } else {
            this.openEditTask(st.t);
          }
          break;
        }
        case "Backspace": {
          e.preventDefault();
          if (shift) {
            new ConfirmModal(
              this.app,
              "Delete task",
              `Delete "${st.t.title}"? This cannot be undone.`,
              () => void this.plugin.store.deleteTask(st.t.path),
            ).open();
          } else if (curStatus !== "done") {
            void this.plugin.store.setStatus(st.t.path, "done");
          }
          break;
        }
      }
    });

    return card;
  }

  // Re-fills an existing card node with the latest task state. Listeners stay
  // attached; only innerHTML and className get rewritten.
  private populateCard(
    card: HTMLElement,
    t: Task,
    manualCtx: { status: TaskStatus; colTasks: Task[]; index: number } | null,
  ): void {
    (card as unknown as { __tc: CardState }).__tc = { t, manualCtx };
    const overdue = isOverdue(t);
    card.className = `tc-card tc-prio-${t.priority}${overdue ? " tc-card-overdue" : ""}${t.status === "done" ? " tc-card-done" : ""}`;
    card.empty();
    card.createDiv({ cls: "tc-card-title", text: t.title });
    const meta = card.createDiv({ cls: "tc-card-meta" });
    if (overdue) {
      const badge = meta.createSpan({ cls: "tc-card-overdue-badge" });
      setIcon(
        badge.createSpan({ cls: "tc-card-overdue-icon" }),
        "alert-triangle",
      );
      badge.createSpan({ text: tr("card.overdue") });
    }
    if (t.priority !== "none") {
      const prio = meta.createSpan({
        cls: `tc-card-prio-icon tc-prio-${t.priority}`,
      });
      prio.setAttr(
        "aria-label",
        tf("priority.aria", { label: priorityLabel(t.priority) }),
      );
      setIcon(prio, "flag");
    }
    if (t.discord) {
      const discordEl = meta.createSpan({ cls: "tc-card-discord" });
      setIcon(discordEl, "tc-discord");
      discordEl.title = tr("card.discord.tooltip");
      discordEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        window.open(toDiscordDeepLink(t.discord!), "_blank");
      });
    }
    if (t.scheduled) {
      meta.createDiv({ cls: "tc-card-date", text: formatTaskDate(t) });
    }
    if (t.project) {
      const emoji =
        this.s.projectEmojis[t.project] ?? this.s.defaultProjectEmoji;
      meta.createDiv({ cls: "tc-card-proj", text: `${emoji} ${t.project}` });
    }
    // Checkbox progress on card
    {
      let cbChecked = 0,
        cbTotal = 0;
      for (const line of t.body.split("\n")) {
        const m = line.match(/^\s*[-*]\s+\[([ x])\]/);
        if (m) {
          cbTotal++;
          if (m[1] === "x") cbChecked++;
        }
      }
      if (cbTotal > 0) {
        meta.createDiv({ cls: "tc-card-cb", text: `${cbChecked}/${cbTotal}` });
      }
    }
  }

  private renderCalendar(host: HTMLElement): void {
    const cal = new CalendarView(host);
    const filtered = this.applyFiltersForCalendar(
      this.plugin.store.byProject(this.s.activeProject),
    );
    const tasksByDate = new Map<
      string,
      {
        title: string;
        status: string;
        project: string;
        emoji: string;
        priority: string;
        path: string;
      }[]
    >();
    for (const t of filtered) {
      if (!t.scheduled) continue;
      const arr = tasksByDate.get(t.scheduled) ?? [];
      const emoji = t.project
        ? (this.s.projectEmojis[t.project] ?? this.s.defaultProjectEmoji)
        : this.s.noProjectEmoji;
      const item = {
        title: t.title,
        status: t.status,
        project: t.project,
        emoji,
        priority: t.priority,
        path: t.path,
      };
      arr.push(item);
      tasksByDate.set(t.scheduled, arr);
      // Multi-day: if endDate differs, also show on days in between
      if (t.endDate && t.endDate !== t.scheduled) {
        const start = new Date(t.scheduled + "T00:00:00");
        const end = new Date(t.endDate + "T00:00:00");
        const cur = new Date(start);
        while (cur <= end) {
          const ymd = fmtYMD(cur);
          if (ymd !== t.scheduled) {
            const arr2 = tasksByDate.get(ymd) ?? [];
            arr2.push(item);
            tasksByDate.set(ymd, arr2);
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }
    // Sort each day's tasks by priority (high → normal → low → none)
    const PRIO_ORDER: Record<string, number> = {
      high: 0,
      normal: 1,
      low: 2,
      none: 3,
    };
    for (const arr of tasksByDate.values()) {
      arr.sort(
        (a, b) => (PRIO_ORDER[a.priority] ?? 3) - (PRIO_ORDER[b.priority] ?? 3),
      );
    }
    cal.render({
      month: this.s.calendarMonth,
      selectedDate: this.s.filter.selectedDate,
      tasksByDate,
      weekStart: this.s.calendar.weekStart,
      onMonthChange: (m) => {
        this.s.calendarMonth = m;
        void this.plugin.persist();
        this.render();
      },
      onDateClick: (d) => {
        this.s.filter.selectedDate =
          this.s.filter.selectedDate === d ? null : d;
        void this.plugin.persist();
        this.render();
      },
      onTaskDrop: (path, ymd) => {
        void this.plugin.store.rescheduleTo(path, ymd);
      },
      onTaskClick: (path) => {
        const t = this.plugin.store.byPath(path);
        if (t) this.openEditTask(t);
      },
    });
  }

  // ---------- filtering / sorting ----------

  private searchTerms(): string[] {
    return this.s.filter.search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  private matchesSearch(t: Task, terms: string[]): boolean {
    if (terms.length === 0) return true;
    const hay = (t.title + "\n" + t.body).toLowerCase();
    return terms.every((term) => hay.includes(term));
  }

  private applyFilters(tasks: Task[]): Task[] {
    const f = this.s.filter;
    const terms = this.searchTerms();
    return tasks.filter((t) => {
      if (f.statuses.length > 0 && !f.statuses.includes(t.status)) return false;
      if (f.priorities.length > 0 && !f.priorities.includes(t.priority))
        return false;
      if (f.hasDate === "with" && !t.scheduled) return false;
      if (f.hasDate === "without" && t.scheduled) return false;
      if (f.selectedDate && t.scheduled !== f.selectedDate) return false;
      if (f.projects.length > 0 && !f.projects.includes(t.project || ""))
        return false;
      if (!this.matchesSearch(t, terms)) return false;
      return true;
    });
  }

  private applyFiltersForCalendar(tasks: Task[]): Task[] {
    const f = this.s.filter;
    const terms = this.searchTerms();
    return tasks.filter((t) => {
      if (f.statuses.length > 0 && !f.statuses.includes(t.status)) return false;
      if (f.priorities.length > 0 && !f.priorities.includes(t.priority))
        return false;
      if (f.hasDate === "with" && !t.scheduled) return false;
      if (f.hasDate === "without" && t.scheduled) return false;
      if (f.projects.length > 0 && !f.projects.includes(t.project || ""))
        return false;
      if (!this.matchesSearch(t, terms)) return false;
      return true;
    });
  }

  private applySort(tasks: Task[]): Task[] {
    const { by, dir } = this.s.sort;
    const sign = dir === "asc" ? 1 : -1;
    if (by === "manual") {
      // Tasks without an explicit order go to the bottom (asc) / top (desc),
      // tie-broken by creation time so the order is stable.
      return tasks.slice().sort((a, b) => {
        const ao = a.order ?? Number.POSITIVE_INFINITY;
        const bo = b.order ?? Number.POSITIVE_INFINITY;
        if (ao !== bo) return sign * (ao - bo);
        return sign * a.created.localeCompare(b.created);
      });
    }
    if (by === "priority") {
      // PRIORITY_ORDER is high→none; index 0 = highest. Asc = low→high (reverse index).
      const rank = (p: Priority) => PRIORITY_ORDER.indexOf(p);
      return tasks
        .slice()
        .sort((a, b) => sign * (rank(b.priority) - rank(a.priority)));
    }
    const get = (t: Task): string => {
      if (by === "title") return t.title;
      if (by === "scheduled") return t.scheduled ?? "9999-99-99";
      return t.created;
    };
    return tasks.slice().sort((a, b) => sign * get(a).localeCompare(get(b)));
  }

  // Insert `srcPath` at `targetIdx` within `colTasks` (the column's currently
  // displayed/sorted tasks). Computes a new `order` value between neighbors;
  // if the gap is too tight, renumbers the column. Also flips status if the
  // task is being dragged from a different column.
  private async handleReorderDrop(
    srcPath: string,
    targetStatus: TaskStatus,
    colTasks: Task[],
    targetIdx: number,
  ): Promise<void> {
    // Build the post-drop column order, excluding the source if it's in this column.
    const without = colTasks.filter((t) => t.path !== srcPath);
    const insertAt = Math.max(0, Math.min(targetIdx, without.length));
    const prev = without[insertAt - 1];
    const next = without[insertAt];

    const prevOrder = prev?.order;
    const nextOrder = next?.order;
    const dir = this.s.sort.dir === "asc" ? 1 : -1;
    // In desc mode, "before" visually corresponds to a HIGHER order value.
    // The arithmetic below uses asc semantics; we just flip the +/- step.
    const step = 100 * dir;

    let newOrder: number | null = null;
    if (prev == null && next == null) newOrder = 0;
    else if (prev == null && nextOrder != null) newOrder = nextOrder - step;
    else if (next == null && prevOrder != null) newOrder = prevOrder + step;
    else if (prevOrder != null && nextOrder != null) {
      const mid = (prevOrder + nextOrder) / 2;
      // Renumber the column if the midpoint collides with a neighbor (no float
      // headroom left). Keeps order values dense and predictable.
      if (mid === prevOrder || mid === nextOrder) {
        await this.renumberColumn(without, srcPath, insertAt, targetStatus);
        return;
      }
      newOrder = mid;
    } else {
      // One neighbor is missing an order — fall back to renumbering.
      await this.renumberColumn(without, srcPath, insertAt, targetStatus);
      return;
    }

    const src =
      colTasks.find((t) => t.path === srcPath) ??
      this.plugin.store.list().find((t) => t.path === srcPath);
    if (src && src.status !== targetStatus) {
      await this.plugin.store.setStatus(srcPath, targetStatus);
    }
    if (newOrder != null) await this.plugin.store.setOrder(srcPath, newOrder);
  }

  // Reassigns dense, evenly-spaced order values for the entire column with the
  // source task spliced in at `insertAt`. Run when fractional indexing runs out
  // of precision or when neighbors lack order values.
  private async renumberColumn(
    without: Task[],
    srcPath: string,
    insertAt: number,
    targetStatus: TaskStatus,
  ): Promise<void> {
    const src =
      without.find((t) => t.path === srcPath) ??
      this.plugin.store.list().find((t) => t.path === srcPath);
    if (!src) return;
    const seq = without.slice();
    seq.splice(insertAt, 0, src);
    if (src.status !== targetStatus) {
      await this.plugin.store.setStatus(srcPath, targetStatus);
    }
    // Step of 100 leaves room for plenty of in-between insertions before we
    // need to renumber again.
    for (let i = 0; i < seq.length; i++) {
      await this.plugin.store.setOrder(seq[i].path, (i + 1) * 100);
    }
  }

  private sortLabel(): string {
    return `${tr("sort.prefix")}: ${tr(`sort.label.${this.s.sort.by}`)} ${this.s.sort.dir === "asc" ? "↑" : "↓"}`;
  }

  private filterLabel(): string {
    const f = this.s.filter;
    const bits: string[] = [];
    if (f.statuses.length)
      bits.push(tf("filter.bits.status", { n: f.statuses.length }));
    if (f.priorities.length)
      bits.push(tf("filter.bits.priority", { n: f.priorities.length }));
    if (f.hasDate === "with") bits.push(tr("filter.has.with"));
    if (f.hasDate === "without") bits.push(tr("filter.has.without"));
    return bits.length
      ? `${tr("filter.prefix")}: ${bits.join(" / ")}`
      : tr("filter.title");
  }

  // ---------- menus ----------

  private openSortMenu(e: MouseEvent): void {
    const order: SortState["by"][] = [
      "manual",
      "created",
      "scheduled",
      "title",
      "priority",
    ];

    const pop = document.body.createDiv({ cls: "tc-popover tc-sort-popover" });
    pop.style.left = `${e.clientX}px`;
    pop.style.top = `${e.clientY}px`;

    for (const by of order) {
      const row = pop.createDiv({ cls: "tc-sort-row" });
      row.createDiv({ cls: "tc-sort-label", text: tr(`sort.label.${by}`) });
      const btns = row.createDiv({ cls: "tc-sort-btns" });
      const active = (dir: SortState["dir"]) =>
        this.s.sort.by === by && this.s.sort.dir === dir ? " tc-active" : "";
      const descBtn = btns.createEl("button", {
        cls: "tc-sort-btn" + active("desc"),
        text: tr("sort.desc"),
      });
      const ascBtn = btns.createEl("button", {
        cls: "tc-sort-btn" + active("asc"),
        text: tr("sort.asc"),
      });
      descBtn.onclick = () => {
        this.applySortChoice(by, "desc");
        pop.remove();
      };
      ascBtn.onclick = () => {
        this.applySortChoice(by, "asc");
        pop.remove();
      };
    }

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
        document.removeEventListener("mousedown", close, true);
      }
    };
    window.setTimeout(
      () => document.addEventListener("mousedown", close, true),
      0,
    );
  }

  private applySortChoice(by: SortState["by"], dir: SortState["dir"]): void {
    this.s.sort.by = by;
    this.s.sort.dir = dir;
    void this.plugin.persist();
    this.render();
  }

  private openFilterMenu(e: MouseEvent): void {
    const pop = document.body.createDiv({
      cls: "tc-popover tc-filter-popover",
    });
    pop.style.left = `${e.clientX}px`;
    pop.style.top = `${e.clientY}px`;

    const repaint = () => {
      pop.empty();

      const statusRow = pop.createDiv({ cls: "tc-filter-row" });
      statusRow.createDiv({
        cls: "tc-filter-label",
        text: tr("filter.row.status"),
      });
      const statusBtns = statusRow.createDiv({ cls: "tc-filter-btns" });
      for (const s of STATUS_ORDER) {
        const active = this.s.filter.statuses.includes(s) ? " tc-active" : "";
        const btn = statusBtns.createEl("button", {
          cls: "tc-filter-btn" + active,
          text: statusLabel(s),
        });
        btn.onclick = () => {
          const set = new Set(this.s.filter.statuses);
          if (set.has(s)) set.delete(s);
          else set.add(s);
          this.s.filter.statuses = Array.from(set);
          void this.plugin.persist();
          this.render();
          repaint();
        };
      }

      const prioRow = pop.createDiv({ cls: "tc-filter-row" });
      prioRow.createDiv({
        cls: "tc-filter-label",
        text: tr("filter.row.priority"),
      });
      const prioBtns = prioRow.createDiv({ cls: "tc-filter-btns" });
      for (const p of PRIORITY_ORDER) {
        const active = this.s.filter.priorities.includes(p) ? " tc-active" : "";
        const btn = prioBtns.createEl("button", {
          cls: "tc-filter-btn" + active,
          text: priorityLabel(p),
        });
        btn.onclick = () => {
          const set = new Set(this.s.filter.priorities);
          if (set.has(p)) set.delete(p);
          else set.add(p);
          this.s.filter.priorities = Array.from(set);
          void this.plugin.persist();
          this.render();
          repaint();
        };
      }

      const dateRow = pop.createDiv({ cls: "tc-filter-row" });
      dateRow.createDiv({
        cls: "tc-filter-label",
        text: tr("filter.row.date"),
      });
      const dateBtns = dateRow.createDiv({ cls: "tc-filter-btns" });
      const withBtn = dateBtns.createEl("button", {
        cls:
          "tc-filter-btn" +
          (this.s.filter.hasDate === "with" ? " tc-active" : ""),
        text: tr("filter.row.withDate"),
      });
      withBtn.onclick = () => {
        this.s.filter.hasDate =
          this.s.filter.hasDate === "with" ? null : "with";
        void this.plugin.persist();
        this.render();
        repaint();
      };
      const withoutBtn = dateBtns.createEl("button", {
        cls:
          "tc-filter-btn" +
          (this.s.filter.hasDate === "without" ? " tc-active" : ""),
        text: tr("filter.row.withoutDate"),
      });
      withoutBtn.onclick = () => {
        this.s.filter.hasDate =
          this.s.filter.hasDate === "without" ? null : "without";
        void this.plugin.persist();
        this.render();
        repaint();
      };

      // Project filter row
      const projRow = pop.createDiv({ cls: "tc-filter-row" });
      projRow.createDiv({
        cls: "tc-filter-label",
        text: "Project",
      });
      const projBtns = projRow.createDiv({
        cls: "tc-filter-btns tc-filter-proj-btns",
      });
      const allProjects = ["", ...this.s.projects];
      for (const p of allProjects) {
        const active = this.s.filter.projects.includes(p) ? " tc-active" : "";
        const label = p || tr("menu.projectNone") || "None";
        const btn = projBtns.createEl("button", {
          cls: "tc-filter-btn" + active,
          text: label,
        });
        btn.onclick = () => {
          const arr = this.s.filter.projects;
          const idx = arr.indexOf(p);
          if (idx >= 0) arr.splice(idx, 1);
          else arr.push(p);
          void this.plugin.persist();
          this.render();
          repaint();
        };
      }

      const clearRow = pop.createDiv({
        cls: "tc-filter-row tc-filter-clear-row",
      });
      const clearBtn = clearRow.createEl("button", {
        cls: "tc-filter-clear",
        text: tr("filter.clear"),
      });
      clearBtn.onclick = () => {
        this.s.filter = {
          statuses: [],
          priorities: [],
          hasDate: null,
          selectedDate: null,
          search: "",
          projects: [],
        };
        void this.plugin.persist();
        this.render();
        pop.remove();
        cleanup();
      };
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

  private openCardMenu(e: MouseEvent, t: Task): void {
    const m = new Menu();
    m.addItem((it) =>
      it
        .setTitle(tr("menu.edit"))
        .setIcon("pencil")
        .onClick(() => this.openEditTask(t)),
    );
    m.addItem((it) =>
      it
        .setTitle(tr("menu.openTask"))
        .setIcon("file")
        .onClick(() => {
          const file = this.app.vault.getAbstractFileByPath(t.path);
          if (file instanceof TFile)
            void this.app.workspace.getLeaf(false).openFile(file);
        }),
    );
    m.addItem((it) =>
      it
        .setTitle(tr("menu.openSplit"))
        .setIcon("split-square-horizontal")
        .onClick(() => {
          const file = this.app.vault.getAbstractFileByPath(t.path);
          if (file instanceof TFile)
            void this.app.workspace.getLeaf("split").openFile(file);
        }),
    );
    m.addSeparator();
    m.addItem((it) => {
      it.setTitle(
        tf("menu.statusPrefix", { label: statusLabel(t.status) }),
      ).setIcon("circle-dot");
      const sub = (it as unknown as { setSubmenu: () => Menu }).setSubmenu();
      for (const s of STATUS_ORDER) {
        sub.addItem((sit) =>
          sit
            .setTitle(statusLabel(s))
            .setChecked(t.status === s)
            .onClick(() => {
              void this.plugin.store.setStatus(t.path, s);
            }),
        );
      }
    });
    m.addItem((it) => {
      it.setTitle(
        tf("menu.priorityPrefix", { label: priorityLabel(t.priority) }),
      ).setIcon("flag");
      const sub = (it as unknown as { setSubmenu: () => Menu }).setSubmenu();
      for (const p of PRIORITY_ORDER) {
        sub.addItem((sit) =>
          sit
            .setTitle(priorityLabel(p))
            .setChecked(t.priority === p)
            .onClick(() => {
              void this.plugin.store.setPriority(t.path, p);
            }),
        );
      }
    });
    m.addItem((it) => {
      const cur = t.project === "" ? tr("menu.projectNone") : t.project;
      it.setTitle(tf("menu.projectPrefix", { label: cur })).setIcon("folder");
      const sub = (it as unknown as { setSubmenu: () => Menu }).setSubmenu();
      for (const p of ["", ...this.s.projects]) {
        const label = p === "" ? tr("menu.projectNone") : p;
        sub.addItem((sit) =>
          sit
            .setTitle(label)
            .setChecked(t.project === p)
            .onClick(() => {
              void this.plugin.store.setProject(t.path, p);
            }),
        );
      }
    });
    m.addSeparator();
    m.addItem((it) =>
      it
        .setTitle(tr("menu.clearDate"))
        .setIcon("calendar-x")
        .onClick(() => {
          void this.plugin.store.setScheduled(t.path, null);
        }),
    );
    m.addItem((it) =>
      it
        .setTitle(tr("menu.deleteTask"))
        .setIcon("trash-2")
        .onClick(() => {
          new ConfirmModal(
            this.app,
            tr("modal.deleteTask.title"),
            tf("modal.deleteTask.body", { title: t.title }),
            () => {
              void this.plugin.store.deleteTask(t.path);
            },
          ).open();
        }),
    );
    m.showAtMouseEvent(e);
  }

  private openProjectMenu(e: MouseEvent, name: string): void {
    const m = new Menu();
    m.addItem((it) =>
      it.setTitle(tr("menu.rename")).onClick(() => {
        const others = this.s.projects.filter((p) => p !== name);
        const curEmoji =
          this.s.projectEmojis[name] ?? this.s.defaultProjectEmoji;
        new RenameProjectModal(
          this.app,
          name,
          others,
          curEmoji,
          async (newName, emoji) => {
            const idx = this.s.projects.indexOf(name);
            if (idx < 0) return;
            // Update emoji
            if (emoji !== curEmoji) {
              this.s.projectEmojis[name] = emoji;
            }
            // Handle rename
            if (newName !== name) {
              this.s.projects[idx] = newName;
              if (this.s.activeProject === name) this.s.activeProject = newName;
              // Migrate emoji to new name
              this.s.projectEmojis[newName] = emoji;
              delete this.s.projectEmojis[name];
              await this.plugin.store.renameProject(name, newName);
            }
            await this.plugin.persist();
            this.render();
          },
        ).open();
      }),
    );
    m.addItem((it) =>
      it.setTitle(tr("menu.delete")).onClick(() => {
        new ConfirmModal(
          this.app,
          tr("modal.deleteProject.title"),
          tf("modal.deleteProject.body", { name }),
          async () => {
            // Soft delete: drop from active list, push to trash. Tasks keep
            // their `project:` field so a restore is lossless.
            this.s.projects = this.s.projects.filter((p) => p !== name);
            if (!this.s.deletedProjects.includes(name))
              this.s.deletedProjects.push(name);
            if (this.s.activeProject === name) this.s.activeProject = "All";
            await this.plugin.persist();
            this.render();
          },
        ).open();
      }),
    );
    m.showAtMouseEvent(e);
  }

  // ---------- actions ----------

  private setActiveProject(name: string): void {
    this.s.activeProject = name;
    void this.plugin.persist();
    this.render();
  }

  private openNewProject(): void {
    new NewProjectModal(this.app, this.s.projects, async (name, emoji) => {
      this.s.projects.push(name);
      this.s.projectEmojis[name] = emoji;
      this.s.activeProject = name;
      await this.plugin.persist();
      this.render();
    }).open();
  }

  private openTrashModal(): void {
    new DeletedProjectsModal(
      this.app,
      () => this.s.deletedProjects.slice(),
      // Restore: pop from trash, append to projects. If a same-named active
      // project already exists (created while it was in trash), just discard
      // the trash entry to avoid duplicates.
      async (name) => {
        this.s.deletedProjects = this.s.deletedProjects.filter(
          (p) => p !== name,
        );
        if (!this.s.projects.includes(name)) this.s.projects.push(name);
        await this.plugin.persist();
        this.render();
      },
      // Purge: drop from trash AND delete every task file that still references
      // the project. The trash row is the user's final commit point — at this
      // stage they want the project and its tasks gone for good.
      async (name) => {
        this.s.deletedProjects = this.s.deletedProjects.filter(
          (p) => p !== name,
        );
        await this.plugin.store.deleteProjectTasks(name);
        await this.plugin.persist();
        this.render();
      },
    ).open();
  }

  private openNewTask(defaultStatus?: TaskStatus): void {
    const options: { value: string; label: string }[] = [
      { value: "", label: tr("menu.projectNone") },
      ...this.s.projects.map((p) => ({ value: p, label: p })),
    ];
    const def =
      this.s.activeProject === "All"
        ? (this.s.projects[0] ?? "")
        : this.s.activeProject;
    new NewTaskModal(
      this.app,
      options,
      def,
      async (v) => {
        const file = await this.plugin.store.createTask(v);
        if (file) new Notice(tf("notice.taskCreated", { title: v.title }));
      },
      defaultStatus ? { initial: { status: defaultStatus } } : {},
    ).open();
  }

  private openColumnMenu(e: MouseEvent, status: TaskStatus): void {
    const m = new Menu();
    m.addItem((it) =>
      it
        .setTitle(tf("menu.newTaskInColumn", { label: statusLabel(status) }))
        .setIcon("plus")
        .onClick(() => {
          this.openNewTask(status);
        }),
    );
    m.showAtMouseEvent(e);
  }

  private openTaskInPane(t: Task): void {
    const file = this.app.vault.getAbstractFileByPath(t.path);
    if (file instanceof TFile) {
      void this.app.workspace.getLeaf("split").openFile(file);
    }
  }

  private openEditTask(t: Task): void {
    const options: { value: string; label: string }[] = [
      { value: "", label: tr("menu.projectNone") },
      ...this.s.projects.map((p) => ({ value: p, label: p })),
    ];
    new NewTaskModal(
      this.app,
      options,
      t.project,
      async (v) => {
        await this.plugin.store.updateTask(t.path, v);
      },
      {
        heading: tr("modal.newTask.editHeading"),
        submitText: tr("btn.save"),
        initial: {
          title: t.title,
          status: t.status,
          priority: t.priority,
          project: t.project,
          scheduled: t.scheduled,
          time: t.time,
          duration: t.duration,
          endDate: t.endDate,
          endTime: t.endTime,
          discord: t.discord,
          body: t.body,
        },
      },
    ).open();
  }
}

type KanbanShell = {
  listEl: HTMLElement;
  countEl: HTMLElement;
  colTasks: Task[];
  manualSort: boolean;
};

type CardState = {
  t: Task;
  manualCtx: { status: TaskStatus; colTasks: Task[]; index: number } | null;
};

// Encodes every field that influences how a card renders. Cards whose snapshot
// is unchanged skip the populate step entirely — only their position/manualCtx
// gets refreshed.
function snapshot(t: Task, overdue: boolean): string {
  return [
    t.title,
    t.status,
    t.priority,
    t.project,
    t.scheduled ?? "",
    t.time ?? "",
    t.duration ?? "",
    t.endDate ?? "",
    t.endTime ?? "",
    t.discord ?? "",
    overdue ? "1" : "0",
  ].join("\u0001");
}

// Format a task's date/time/duration/endDate for the kanban card.
// Same-day:  "2026/05/05 14:30-16:00"  or  "2026/05/05 14:30 (90m)"
// Cross-day: "2026/05/05 14:30 → 05/07 16:00"
function formatTaskDate(t: Task): string {
  if (!t.scheduled) return "";
  const startDate = t.scheduled.replace(/-/g, "/");
  if (!t.time) return startDate;
  let s = `${startDate} ${t.time}`;
  if (t.endTime) {
    if (t.endDate && t.endDate !== t.scheduled) {
      // Drop the leading year on the end date when it matches start year.
      const ed = t.endDate.replace(/-/g, "/");
      const compactEnd =
        t.endDate.slice(0, 4) === t.scheduled.slice(0, 4) ? ed.slice(5) : ed;
      s += ` → ${compactEnd} ${t.endTime}`;
    } else {
      s += `-${t.endTime}`;
    }
  } else if (t.duration) {
    s += ` (${formatDurationShort(t.duration)})`;
  }
  return s;
}

// A task is overdue iff it has a concrete end moment (scheduled date + start
// time + endTime) that has already passed, and it isn't already done.
function isOverdue(t: Task): boolean {
  if (t.status === "done") return false;
  if (!t.scheduled || !t.time || !t.endTime) return false;
  const ed = t.endDate || t.scheduled;
  const m = ed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = t.endTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || !tm) return false;
  const end = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(tm[1]),
    Number(tm[2]),
  );
  return end.getTime() < Date.now();
}

function formatDurationShort(mins: number): string {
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
