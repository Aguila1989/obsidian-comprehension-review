import { App, Modal, Notice, TFile } from "obsidian";
import { LlmClient } from "./llm";
import { ComprehensionQuestion, GradeResult, gradeAnswer } from "./questions";

interface AnsweredQuestion {
  question: ComprehensionQuestion;
  answer: string;
  grade: GradeResult;
}

/**
 * Walks the user through a review session for one note: presents each generated
 * question one at a time in a textarea, grades the answer via the LLM, shows
 * feedback, then reports the session average to `onComplete`.
 */
export class ReviewModal extends Modal {
  private index = 0;
  private answered: AnsweredQuestion[] = [];
  private submitting = false;
  private reported = false;

  constructor(
    app: App,
    private file: TFile,
    private llm: LlmClient,
    private questions: ComprehensionQuestion[],
    private onComplete: (avgScore: number) => void
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("comprehension-review-modal");
    this.renderQuestion();
  }

  onClose(): void {
    // If every question was answered/skipped but the modal was closed via Esc/X
    // instead of the "Done" button, still commit the session so the completed
    // (and already LLM-graded) session isn't silently discarded.
    if (this.questions.length > 0 && this.answered.length === this.questions.length) {
      this.report(this.averageScore());
    }
    this.contentEl.empty();
  }

  private averageScore(): number {
    return this.answered.length > 0
      ? this.answered.reduce((sum, a) => sum + a.grade.score, 0) / this.answered.length
      : 0;
  }

  private report(avgScore: number): void {
    if (this.reported) return;
    this.reported = true;
    this.onComplete(avgScore);
  }

  private renderQuestion(): void {
    const { contentEl } = this;
    contentEl.empty();

    if (this.index >= this.questions.length) {
      this.renderSummary();
      return;
    }

    const q = this.questions[this.index];

    contentEl.createEl("div", {
      cls: "comprehension-review-progress",
      text: `Question ${this.index + 1} of ${this.questions.length} — ${this.file.basename}`,
    });
    contentEl.createEl("h3", { text: q.question, cls: "comprehension-review-question" });

    const textarea = contentEl.createEl("textarea", {
      cls: "comprehension-review-answer",
      attr: { placeholder: "Type your answer in your own words..." },
    });
    textarea.focus();

    const buttonRow = contentEl.createEl("div", { cls: "comprehension-review-buttons" });
    const submitBtn = buttonRow.createEl("button", { text: "Submit answer", cls: "mod-cta" });
    const skipBtn = buttonRow.createEl("button", { text: "Skip" });

    const submit = async () => {
      if (this.submitting) return;
      this.submitting = true;
      submitBtn.setAttr("disabled", "true");
      skipBtn.setAttr("disabled", "true");
      submitBtn.setText("Grading...");
      try {
        const grade = await gradeAnswer(this.llm, q, textarea.value.trim());
        this.answered.push({ question: q, answer: textarea.value.trim(), grade });
        this.renderFeedback(grade);
      } catch (e) {
        new Notice(`Grading failed: ${e instanceof Error ? e.message : String(e)}`);
        submitBtn.removeAttribute("disabled");
        skipBtn.removeAttribute("disabled");
        submitBtn.setText("Submit answer");
        this.submitting = false;
      }
    };

    submitBtn.addEventListener("click", () => void submit());
    skipBtn.addEventListener("click", () => {
      this.answered.push({
        question: q,
        answer: "",
        grade: { score: 0, feedback: "Skipped.", missedPoints: q.keyPoints },
      });
      this.index++;
      this.renderQuestion();
    });

    // Ctrl/Cmd+Enter submits without leaving the textarea.
    textarea.addEventListener("keydown", (evt) => {
      if ((evt.ctrlKey || evt.metaKey) && evt.key === "Enter") {
        evt.preventDefault();
        void submit();
      }
    });
  }

  private renderFeedback(grade: GradeResult): void {
    const { contentEl } = this;
    contentEl.empty();
    this.submitting = false;

    contentEl.createEl("div", {
      cls: "comprehension-review-progress",
      text: `Question ${this.index + 1} of ${this.questions.length} — ${this.file.basename}`,
    });

    const scoreEl = contentEl.createEl("div", { cls: "comprehension-review-score" });
    scoreEl.createEl("span", { text: `${grade.score}/100`, cls: this.scoreClass(grade.score) });

    contentEl.createEl("p", { text: grade.feedback, cls: "comprehension-review-feedback" });

    if (grade.missedPoints.length > 0) {
      contentEl.createEl("div", { text: "Missed points:", cls: "comprehension-review-missed-label" });
      const list = contentEl.createEl("ul", { cls: "comprehension-review-missed-list" });
      for (const point of grade.missedPoints) list.createEl("li", { text: point });
    }

    const buttonRow = contentEl.createEl("div", { cls: "comprehension-review-buttons" });
    const nextLabel = this.index + 1 >= this.questions.length ? "Finish session" : "Next question";
    const nextBtn = buttonRow.createEl("button", { text: nextLabel, cls: "mod-cta" });
    nextBtn.addEventListener("click", () => {
      this.index++;
      this.renderQuestion();
    });
  }

  private renderSummary(): void {
    const { contentEl } = this;
    contentEl.empty();

    const avg = this.averageScore();

    contentEl.createEl("h3", { text: `Session complete — ${this.file.basename}` });
    contentEl.createEl("div", {
      cls: "comprehension-review-score comprehension-review-score-summary",
      text: `Average score: ${Math.round(avg)}/100`,
    });

    const list = contentEl.createEl("ul", { cls: "comprehension-review-summary-list" });
    for (const a of this.answered) {
      const item = list.createEl("li");
      item.createEl("strong", { text: `${a.grade.score}/100 ` });
      item.createSpan({ text: a.question.question });
    }

    const buttonRow = contentEl.createEl("div", { cls: "comprehension-review-buttons" });
    const doneBtn = buttonRow.createEl("button", { text: "Done", cls: "mod-cta" });
    doneBtn.addEventListener("click", () => {
      this.report(avg);
      this.close();
    });
  }

  private scoreClass(score: number): string {
    if (score >= 80) return "comprehension-review-score-good";
    if (score >= 50) return "comprehension-review-score-mid";
    return "comprehension-review-score-bad";
  }
}
