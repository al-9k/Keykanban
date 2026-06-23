import {
  App,
  EventRef,
  TAbstractFile,
  TFile,
  parseYaml,
  stringifyYaml,
} from "obsidian";
import {
  PRIORITY_ORDER,
  Priority,
  STATUS_ORDER,
  TASK_TAG,
  Task,
  TaskStatus,
} from "./types";

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

type Listener = () => void;

export class TaskStore {
  private tasks = new Map<string, Task>();
  private listeners = new Set<Listener>();
  private refs: EventRef[] = [];

  constructor(
    private app: App,
    private folder: string,
  ) {}

  setFolder(folder: string) {
    if (folder === this.folder) return;
    this.folder = folder;
    void this.scanAll();
  }

  async init(): Promise<void> {
    await this.scanAll();
    this.refs.push(
      this.app.vault.on("create", (f) => {
        void this.onCreate(f);
      }),
      this.app.vault.on("modify", (f) => {
        void this.onModify(f);
      }),
      this.app.vault.on("delete", (f) => {
        this.onDelete(f.path);
      }),
      this.app.vault.on("rename", (f, oldPath) => {
        void this.onRename(f, oldPath);
      }),
      this.app.metadataCache.on("changed", (f) => {
        void this.onModify(f);
      }),
    );
  }

  destroy(): void {
    for (const r of this.refs) this.app.vault.offref(r);
    this.refs = [];
    this.listeners.clear();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  private inFolder(path: string): boolean {
    return path.startsWith(this.folder + "/") && path.endsWith(".md");
  }

  private taskDir(project: string, status: TaskStatus): string {
    return `${this.folder}/${sanitizeFolderName(project)}/${status}`;
  }

  // Move a task file into the <folder>/<project>/<status>/ subdir when its
  // project or status changes. Uses fileManager.renameFile so wiki-links
  // pointing at this task auto-update. No-op when already in the right place.
  private async relocateIfNeeded(
    file: TFile,
    project: string,
    status: TaskStatus,
  ): Promise<void> {
    const dir = this.taskDir(project, status);
    let target = `${dir}/${file.name}`;
    if (file.path === target) return;
    await this.ensureFolder(dir);
    if (await this.app.vault.adapter.exists(target)) {
      const dot = file.name.lastIndexOf(".");
      const stem = dot > 0 ? file.name.slice(0, dot) : file.name;
      const ext = dot > 0 ? file.name.slice(dot) : "";
      for (let i = 2; ; i++) {
        const candidate = `${dir}/${stem}-${i}${ext}`;
        if (!(await this.app.vault.adapter.exists(candidate))) {
          target = candidate;
          break;
        }
      }
    }
    await this.app.fileManager.renameFile(file, target);
  }

  private async parseFile(file: TFile): Promise<Task | null> {
    let content: string;
    try {
      content = await this.app.vault.read(file);
    } catch {
      return null;
    }
    const m = content.match(FRONTMATTER_RE);
    if (!m) return null;
    let fm: Record<string, unknown>;
    try {
      fm = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
    } catch {
      return null;
    }
    const tags = Array.isArray(fm.tags) ? fm.tags : [];
    if (!tags.includes(TASK_TAG)) return null;
    const status = STATUS_ORDER.includes(fm.status as TaskStatus)
      ? (fm.status as TaskStatus)
      : "none";
    const priority = PRIORITY_ORDER.includes(fm.priority as Priority)
      ? (fm.priority as Priority)
      : "none";
    const timeStr =
      typeof fm.time === "string" && /^\d{1,2}:\d{2}$/.test(fm.time)
        ? normalizeHM(fm.time)
        : null;
    const endStr =
      typeof fm.endTime === "string" && /^\d{1,2}:\d{2}$/.test(fm.endTime)
        ? normalizeHM(fm.endTime)
        : null;
    const dur =
      typeof fm.duration === "number" && fm.duration > 0
        ? Math.floor(fm.duration)
        : null;
    const endDate =
      typeof fm.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fm.endDate)
        ? fm.endDate
        : null;
    const order =
      typeof fm.order === "number" && Number.isFinite(fm.order)
        ? fm.order
        : null;
    const discord =
      typeof fm.discord === "string" && fm.discord.trim()
        ? fm.discord.trim()
        : null;
    return {
      path: file.path,
      basename: file.basename,
      title: typeof fm.title === "string" ? fm.title : file.basename,
      status,
      priority,
      project: typeof fm.project === "string" ? fm.project : "",
      scheduled: typeof fm.scheduled === "string" ? fm.scheduled : null,
      time: timeStr,
      duration: dur,
      endDate,
      endTime: endStr,
      created:
        typeof fm.created === "string"
          ? fm.created
          : new Date(file.stat.ctime).toISOString(),
      completed: typeof fm.completed === "string" ? fm.completed : null,
      order,
      discord,
      body: m[2].trim(),
    };
  }

  // Manages the `completed` frontmatter field based on a status transition.
  // Only mutates `fm` when the done-ness actually changes, so re-saving an
  // already-Done task doesn't overwrite the original completion timestamp.
  private applyCompletedField(
    fm: Record<string, unknown>,
    oldStatus: unknown,
    newStatus: TaskStatus,
  ): void {
    const wasDone = oldStatus === "done";
    const isDone = newStatus === "done";
    if (isDone && !wasDone) fm.completed = new Date().toISOString();
    else if (!isDone && wasDone) delete fm.completed;
  }

  async scanAll(): Promise<void> {
    this.tasks.clear();
    const all = this.app.vault
      .getMarkdownFiles()
      .filter((f) => this.inFolder(f.path));
    for (const f of all) {
      const t = await this.parseFile(f);
      if (t) this.tasks.set(f.path, t);
    }
    this.notify();
  }

  private async onCreate(f: TAbstractFile): Promise<void> {
    if (!(f instanceof TFile) || !this.inFolder(f.path)) return;
    const t = await this.parseFile(f);
    if (t) {
      this.tasks.set(f.path, t);
      this.notify();
    }
  }

  private async onModify(f: TAbstractFile): Promise<void> {
    if (!(f instanceof TFile) || !this.inFolder(f.path)) return;
    const t = await this.parseFile(f);
    if (t) this.tasks.set(f.path, t);
    else this.tasks.delete(f.path);
    this.notify();
  }

  private onDelete(path: string): void {
    if (this.tasks.delete(path)) this.notify();
  }

  private async onRename(f: TAbstractFile, oldPath: string): Promise<void> {
    this.tasks.delete(oldPath);
    if (f instanceof TFile && this.inFolder(f.path)) {
      const t = await this.parseFile(f);
      if (t) this.tasks.set(f.path, t);
    }
    this.notify();
  }

  list(): Task[] {
    return Array.from(this.tasks.values());
  }

  byPath(path: string): Task | undefined {
    return this.tasks.get(path);
  }

  byProject(project: string): Task[] {
    if (project === "All") return this.list();
    return this.list().filter((t) => t.project === project);
  }

  async setStatus(path: string, status: TaskStatus): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const prev = this.tasks.get(path);
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const oldStatus = fm.status;
      fm.status = status;
      this.applyCompletedField(fm, oldStatus, status);
    });
    await this.relocateIfNeeded(file, prev?.project ?? "", status);
  }

  async setTitle(path: string, title: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.title = title;
    });
  }

  async updateTask(
    path: string,
    v: {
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
    },
  ): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;

    // Read file, parse frontmatter, update it, reconstruct → single write
    const content = await this.app.vault.read(file);
    const m = content.match(FRONTMATTER_RE);
    if (!m) return;
    let fm: Record<string, unknown>;
    try {
      fm = (parseYaml(m[1]) ?? {}) as Record<string, unknown>;
    } catch {
      return;
    }

    const oldStatus = fm.status;
    fm.title = v.title;
    fm.status = v.status;
    fm.priority = v.priority;
    fm.project = v.project;
    if (v.scheduled) fm.scheduled = v.scheduled;
    else delete fm.scheduled;
    if (v.scheduled && v.time) fm.time = v.time;
    else delete fm.time;
    if (v.scheduled && v.time && v.duration && v.duration > 0)
      fm.duration = v.duration;
    else delete fm.duration;
    if (v.scheduled && v.time && v.endTime) fm.endTime = v.endTime;
    else delete fm.endTime;
    if (v.scheduled && v.endDate && v.endDate !== v.scheduled)
      fm.endDate = v.endDate;
    else delete fm.endDate;
    if (v.discord) fm.discord = v.discord;
    else delete fm.discord;
    this.applyCompletedField(fm, oldStatus, v.status);

    const newContent = `---\n${stringifyYaml(fm)}---\n${v.body}`;

    // Relocate first (file path may change), then write
    await this.relocateIfNeeded(file, v.project, v.status);
    await this.app.vault.modify(file, newContent);
  }

  async setPriority(path: string, priority: Priority): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.priority = priority;
    });
  }

  async setScheduled(path: string, dateOrNull: string | null): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (dateOrNull) {
        fm.scheduled = dateOrNull;
      } else {
        // Clearing the date also clears time/duration/endTime/endDate — they're meaningless without a date.
        delete fm.scheduled;
        delete fm.time;
        delete fm.duration;
        delete fm.endTime;
        delete fm.endDate;
      }
    });
  }

  // Move a task's scheduled date to `newDate`. If the task spans multiple days
  // (has an endDate), the endDate is shifted by the same number of days so the
  // span length is preserved. Time/endTime/duration are untouched.
  async rescheduleTo(path: string, newDate: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const oldScheduled =
        typeof fm.scheduled === "string" ? fm.scheduled : null;
      const oldEndDate =
        typeof fm.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fm.endDate)
          ? fm.endDate
          : null;
      fm.scheduled = newDate;
      if (oldScheduled && oldEndDate) {
        const delta = daysBetween(oldScheduled, newDate);
        if (delta !== null) {
          const shifted = addDays(oldEndDate, delta);
          if (shifted && shifted !== newDate) fm.endDate = shifted;
          else delete fm.endDate;
        }
      }
    });
  }

  async setOrder(path: string, order: number | null): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (order == null) delete fm.order;
      else fm.order = order;
    });
  }

  async setProject(path: string, project: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const prev = this.tasks.get(path);
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.project = project;
    });
    await this.relocateIfNeeded(file, project, prev?.status ?? "none");
  }

  async deleteTask(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await this.app.vault.delete(file);
  }

  // Delete every task file whose `project:` field matches `project`. Used when
  // permanently purging a soft-deleted project from the trash.
  async deleteProjectTasks(project: string): Promise<void> {
    for (const t of this.list()) {
      if (t.project === project) await this.deleteTask(t.path);
    }
  }

  async renameProject(oldName: string, newName: string): Promise<void> {
    for (const t of this.list()) {
      if (t.project === oldName) await this.setProject(t.path, newName);
    }
  }

  async createTask(opts: {
    title: string;
    status: TaskStatus;
    priority: Priority;
    project: string;
    scheduled: string | null;
    time?: string | null;
    duration?: number | null;
    endDate?: string | null;
    endTime?: string | null;
    discord?: string | null;
    body?: string;
  }): Promise<TFile | null> {
    const dir = this.taskDir(opts.project, opts.status);
    await this.ensureFolder(dir);
    const slug = slugify(opts.title) || "task";
    const id = randomHex(8);
    const path = `${dir}/${slug}-${id}.md`;
    const fm: Record<string, unknown> = {
      title: opts.title,
      status: opts.status,
      priority: opts.priority,
      project: opts.project,
      created: new Date().toISOString(),
      tags: [TASK_TAG],
    };
    if (opts.scheduled) fm.scheduled = opts.scheduled;
    if (opts.scheduled && opts.time) fm.time = opts.time;
    if (opts.scheduled && opts.time && opts.duration && opts.duration > 0)
      fm.duration = opts.duration;
    if (opts.scheduled && opts.time && opts.endTime) fm.endTime = opts.endTime;
    if (opts.scheduled && opts.endDate && opts.endDate !== opts.scheduled)
      fm.endDate = opts.endDate;
    if (opts.discord) fm.discord = opts.discord;
    if (opts.status === "done") fm.completed = new Date().toISOString();
    const content = `---\n${stringifyYaml(fm)}---\n${opts.body ? "\n" + opts.body : "\n"}`;
    return await this.app.vault.create(path, content);
  }

  private async ensureFolder(path: string): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (await adapter.exists(path)) return;
    const parts = path.split("/").filter(Boolean);
    let acc = "";
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      if (!(await adapter.exists(acc))) {
        await this.app.vault.createFolder(acc);
      }
    }
  }
}

// Make a project name safe to use as a folder segment. CJK is fine on
// Windows/macOS/Linux + Obsidian, so it's kept as-is; only the chars Windows
// disallows in filenames are replaced. Empty → "Default".
function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/^\.+|\.+$/g, "")
    .trim();
  return cleaned || "Default";
}

function slugify(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
}

function randomHex(n: number): string {
  let s = "";
  while (s.length < n) s += Math.floor(Math.random() * 16).toString(16);
  return s.slice(0, n);
}

function daysBetween(fromYmd: string, toYmd: string): number | null {
  const a = parseYmd(fromYmd);
  const b = parseYmd(toYmd);
  if (!a || !b) return null;
  // Local-midnight diff; DST shifts could nudge the raw ms count by ±1h, so
  // round to the nearest day.
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function addDays(ymd: string, delta: number): string | null {
  const d = parseYmd(ymd);
  if (!d) return null;
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseYmd(ymd: string): Date | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function normalizeHM(s: string): string {
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return s;
  return `${String(Math.min(23, Number(m[1]))).padStart(2, "0")}:${String(Math.min(59, Number(m[2]))).padStart(2, "0")}`;
}
