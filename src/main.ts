import { ItemView, MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { LlmClient } from "./llm";
import { ComprehensionReviewSettingTab, ComprehensionReviewSettings, DEFAULT_SETTINGS } from "./settings";
import { generateQuestions } from "./questions";
import { ReviewModal } from "./reviewModal";
import { computeNextSchedule, countDue, dueNotePaths, isDue, SchedulerData } from "./scheduler";

const DUE_VIEW_TYPE = "comprehension-review-due-view";

interface PluginData {
  settings: ComprehensionReviewSettings;
  schedule: SchedulerData;
}

export default class ComprehensionReviewPlugin extends Plugin {
  settings: ComprehensionReviewSettings = DEFAULT_SETTINGS;
  schedule: SchedulerData = {};
  private statusBarEl: HTMLElement | null = null;

  async onload(): Promise<void> {
    await this.loadPluginData();

    this.addSettingTab(new ComprehensionReviewSettingTab(this.app, this));

    this.registerView(DUE_VIEW_TYPE, (leaf) => new DueNotesView(leaf, this));

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("comprehension-review-status");
    this.statusBarEl.addEventListener("click", () => {
      void this.activateDueView();
    });
    this.refreshStatusBar();
    // The vault index may not be complete during onload; recompute once layout is ready.
    this.app.workspace.onLayoutReady(() => this.refreshStatusBar());

    this.addCommand({
      id: "review-this-note",
      name: "Review this note",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
        if (!file) return false;
        if (!checking) void this.reviewNote(file);
        return true;
      },
    });

    this.addCommand({
      id: "review-due-notes",
      name: "Review due notes",
      callback: () => void this.reviewNextDueNote(),
    });

    this.addCommand({
      id: "open-due-notes-panel",
      name: "Open due notes panel",
      callback: () => void this.activateDueView(),
    });

    this.addRibbonIcon("brain-circuit", "Review due notes", () => {
      void this.reviewNextDueNote();
    });

    // Recompute the due count periodically so the status bar stays fresh across midnight.
    this.registerInterval(window.setInterval(() => this.refreshStatusBar(), 5 * 60 * 1000));
  }

  // Leaves are intentionally NOT detached in onunload — per Obsidian's plugin
  // guidelines the app cleans up registered views, and detaching here would
  // wipe the user's saved panel layout on every plugin update.

  private async loadPluginData(): Promise<void> {
    const data = (await this.loadData()) as Partial<PluginData> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...(data?.settings ?? {}) };
    this.schedule = data?.schedule ?? {};
  }

  async saveSettings(): Promise<void> {
    await this.persist();
  }

  async saveSchedule(): Promise<void> {
    await this.persist();
    this.refreshStatusBar();
  }

  private async persist(): Promise<void> {
    const data: PluginData = { settings: this.settings, schedule: this.schedule };
    await this.saveData(data);
  }

  private allNotePaths(): string[] {
    return this.app.vault.getMarkdownFiles().map((f) => f.path);
  }

  refreshStatusBar(): void {
    if (!this.statusBarEl) return;
    const due = countDue(this.schedule, new Set(this.allNotePaths()));
    this.statusBarEl.setText(due > 0 ? `Review: ${due} due` : "Review: none due");
    this.refreshDueView();
  }

  private refreshDueView(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(DUE_VIEW_TYPE)) {
      if (leaf.view instanceof DueNotesView) leaf.view.refresh();
    }
  }

  async activateDueView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(DUE_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice("Could not open the due notes panel: no available leaf.");
      return;
    }
    await leaf.setViewState({ type: DUE_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  getDueFiles(): TFile[] {
    const paths = dueNotePaths(this.schedule, this.allNotePaths());
    const files: TFile[] = [];
    for (const p of paths) {
      const f = this.app.vault.getAbstractFileByPath(p);
      if (f instanceof TFile) files.push(f);
    }
    return files;
  }

  isNoteDue(file: TFile): boolean {
    return isDue(this.schedule[file.path]);
  }

  private makeClient(): LlmClient | null {
    const client = new LlmClient(this.settings);
    if (!client.configured()) {
      new Notice("Comprehension Review: configure your LLM connection in plugin settings first.");
      return null;
    }
    return client;
  }

  /** Generates questions for `file` and runs a full review session in a modal. */
  async reviewNote(file: TFile): Promise<void> {
    const client = this.makeClient();
    if (!client) return;

    const content = await this.app.vault.cachedRead(file);
    if (!content.trim()) {
      new Notice(`"${file.basename}" is empty — nothing to review.`);
      return;
    }

    const notice = new Notice("Generating comprehension questions...", 0);
    let questions;
    try {
      questions = await generateQuestions(client, file.basename, content, this.settings.questionsPerNote);
    } catch (e) {
      notice.hide();
      new Notice(`Failed to generate questions: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    notice.hide();

    if (questions.length === 0) {
      new Notice("The LLM did not return any usable questions for this note.");
      return;
    }

    new ReviewModal(this.app, file, client, questions, (avgScore) => {
      void this.finishSession(file, avgScore);
    }).open();
  }

  private async finishSession(file: TFile, avgScore: number): Promise<void> {
    const prev = this.schedule[file.path];
    this.schedule[file.path] = computeNextSchedule(prev, avgScore);
    await this.saveSchedule();

    const passed = avgScore >= this.settings.passThreshold;
    const dueDate = this.schedule[file.path].dueDate;
    new Notice(
      `${file.basename}: ${Math.round(avgScore)}/100 (${passed ? "pass" : "below threshold"}). ` +
        `Next review: ${dueDate}.`
    );
  }

  /** Opens the earliest-due note and starts its review session, or reports nothing is due. */
  async reviewNextDueNote(): Promise<void> {
    const due = this.getDueFiles();
    if (due.length === 0) {
      new Notice("No notes are due for review.");
      return;
    }
    const file = due[0];
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    await this.reviewNote(file);
  }
}

/** Side panel listing notes currently due for review. */
class DueNotesView extends ItemView {
  constructor(leaf: WorkspaceLeaf, private plugin: ComprehensionReviewPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return DUE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Due for review";
  }

  getIcon(): string {
    return "brain-circuit";
  }

  async onOpen(): Promise<void> {
    this.refresh();
  }

  refresh(): void {
    const container = this.contentEl;
    container.empty();
    container.addClass("comprehension-review-due-panel");

    container.createEl("h4", { text: "Due for review" });

    const files = this.plugin.getDueFiles();
    if (files.length === 0) {
      container.createEl("p", { text: "Nothing due. Nice work!", cls: "comprehension-review-empty" });
      return;
    }

    const list = container.createEl("ul", { cls: "comprehension-review-due-list" });
    for (const file of files) {
      const item = list.createEl("li");
      const link = item.createEl("a", { text: file.basename, cls: "comprehension-review-due-link" });
      link.addEventListener("click", (evt) => {
        evt.preventDefault();
        void this.plugin.reviewNote(file);
      });
    }
  }
}
