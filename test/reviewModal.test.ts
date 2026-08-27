import { describe, it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import { LlmClient, DEFAULT_LLM_SETTINGS } from "../src/llm";
import { ReviewModal } from "../src/reviewModal";
import { ComprehensionQuestion, GradeResult } from "../src/questions";

// ReviewModal renders through the obsidian-mock's Proxy-based contentEl stubs,
// so DOM output can't be asserted meaningfully here. These tests target the
// session-completion bookkeeping instead: averaging, single-report guarantee,
// and the "commit on close only if fully answered" rule described in onClose().
function makeModal(questionCount: number, onComplete = vi.fn()) {
  const file = new TFile();
  file.basename = "Test Note";
  const client = new LlmClient({ ...DEFAULT_LLM_SETTINGS });
  const questions: ComprehensionQuestion[] = Array.from({ length: questionCount }, (_, i) => ({
    question: `Q${i + 1}`,
    idealAnswer: "",
    keyPoints: [],
  }));
  const modal = new ReviewModal({} as never, file, client, questions, onComplete);
  return { modal, onComplete, questions };
}

function grade(score: number): GradeResult {
  return { score, feedback: "", missedPoints: [] };
}

describe("ReviewModal session completion", () => {
  it("reports the average score once every question has been answered/skipped and the modal closes", () => {
    const onComplete = vi.fn();
    const { modal } = makeModal(2, onComplete);
    // Simulate two answered questions (private field access is intentional for this test).
    (modal as any).answered = [
      { question: {}, answer: "a", grade: grade(80) },
      { question: {}, answer: "b", grade: grade(40) },
    ];

    modal.onClose();

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(60); // (80 + 40) / 2
  });

  it("does not report on close if the session was abandoned before all questions were answered", () => {
    const onComplete = vi.fn();
    const { modal } = makeModal(3, onComplete);
    (modal as any).answered = [{ question: {}, answer: "a", grade: grade(80) }]; // 1 of 3

    modal.onClose();

    expect(onComplete).not.toHaveBeenCalled();
  });

  it("never reports twice, even if report() is invoked again after the summary already reported", () => {
    const onComplete = vi.fn();
    const { modal } = makeModal(1, onComplete);
    (modal as any).answered = [{ question: {}, answer: "a", grade: grade(100) }];

    // First report happens via the "Done" button path in real usage.
    (modal as any).report(100);
    // Then onClose() (Esc/X) would try to report again since answered.length === questions.length.
    modal.onClose();

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("averages to 0 for a session with zero answered questions (guards against NaN)", () => {
    const { modal } = makeModal(0);
    expect((modal as any).averageScore()).toBe(0);
  });
});
