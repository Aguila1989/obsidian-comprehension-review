// Generates comprehension questions from note content and grades free-text answers,
// via the shared LLM client.
import { LlmClient } from "./llm";

export interface ComprehensionQuestion {
  question: string;
  idealAnswer: string;
  keyPoints: string[];
}

export interface GradeResult {
  score: number; // 0-100
  feedback: string;
  missedPoints: string[];
}

interface RawQuestionsResponse {
  questions?: Array<{ question?: string; idealAnswer?: string; keyPoints?: string[] }>;
}

interface RawGradeResponse {
  score?: number;
  feedback?: string;
  missedPoints?: string[];
}

/** Asks the LLM for 3-5 open comprehension questions covering the note's content. */
export async function generateQuestions(
  llm: LlmClient,
  noteTitle: string,
  noteContent: string,
  count: number
): Promise<ComprehensionQuestion[]> {
  const truncated = noteContent.length > 12000 ? noteContent.slice(0, 12000) : noteContent;
  const raw = await llm.chatJson<RawQuestionsResponse>([
    {
      role: "system",
      content:
        "You write open-ended comprehension questions that test understanding of a text, not recall of trivia. " +
        "Questions must require synthesis or explanation in the reader's own words, not a quote lookup. " +
        `Respond ONLY with JSON: {"questions": [{"question": string, "idealAnswer": string, "keyPoints": string[]}]}. ` +
        "keyPoints should be 2-4 short bullet facts the ideal answer covers.",
    },
    {
      role: "user",
      content:
        `Note title: ${noteTitle}\n\nNote content:\n${truncated}\n\n` +
        `Generate exactly ${count} open comprehension questions about this note.`,
    },
  ]);

  const questions = raw.questions ?? [];
  return questions
    .filter((q) => typeof q.question === "string" && q.question.length > 0)
    .map((q) => ({
      question: q.question ?? "",
      idealAnswer: q.idealAnswer ?? "",
      keyPoints: Array.isArray(q.keyPoints) ? q.keyPoints.filter((p) => typeof p === "string") : [],
    }))
    .slice(0, count);
}

/** Grades a free-text answer against the ideal answer and key points. */
export async function gradeAnswer(
  llm: LlmClient,
  question: ComprehensionQuestion,
  userAnswer: string
): Promise<GradeResult> {
  const raw = await llm.chatJson<RawGradeResponse>([
    {
      role: "system",
      content:
        "You grade a learner's free-text answer to a comprehension question, comparing it against an ideal answer " +
        "and a list of key points. Be fair: partial credit for partially correct or differently-worded but correct answers. " +
        `Respond ONLY with JSON: {"score": number (0-100), "feedback": string, "missedPoints": string[]}. ` +
        "missedPoints lists which key points (verbatim from the provided list, if any) the answer failed to address.",
    },
    {
      role: "user",
      content:
        `Question: ${question.question}\n\n` +
        `Ideal answer: ${question.idealAnswer}\n\n` +
        `Key points: ${question.keyPoints.join("; ")}\n\n` +
        `Learner's answer: ${userAnswer || "(no answer given)"}\n\n` +
        "Grade the learner's answer.",
    },
  ]);

  const score = typeof raw.score === "number" ? Math.max(0, Math.min(100, Math.round(raw.score))) : 0;
  return {
    score,
    feedback: raw.feedback ?? "",
    missedPoints: Array.isArray(raw.missedPoints) ? raw.missedPoints.filter((p) => typeof p === "string") : [],
  };
}
