import { describe, it, expect, vi } from "vitest";
import { LlmClient, DEFAULT_LLM_SETTINGS } from "../src/llm";
import { generateQuestions, gradeAnswer, ComprehensionQuestion } from "../src/questions";

// No network calls: chatJson is stubbed directly on a real LlmClient instance,
// so requestUrl (mocked inert by obsidian-mock) is never reached.
function fakeClient(response: unknown): LlmClient {
  const client = new LlmClient({ ...DEFAULT_LLM_SETTINGS });
  vi.spyOn(client, "chatJson").mockResolvedValue(response as never);
  return client;
}

describe("generateQuestions", () => {
  it("filters out questions with an empty/missing question string, defaults missing fields, and slices to count", async () => {
    const client = fakeClient({
      questions: [
        { question: "Q1", idealAnswer: "A1", keyPoints: ["p1", "p2"] },
        { question: "", idealAnswer: "should be dropped: empty question" },
        { question: "Q2" }, // no idealAnswer/keyPoints supplied
        { question: "Q3", keyPoints: ["p3"] },
      ],
    });

    const qs = await generateQuestions(client, "Title", "content", 2);
    expect(qs.length).toBe(2); // "" question filtered out, then sliced to 2
    expect(qs[0]).toEqual({ question: "Q1", idealAnswer: "A1", keyPoints: ["p1", "p2"] });
    expect(qs[1].idealAnswer).toBe("");
    expect(qs[1].keyPoints).toEqual([]);
  });

  it("filters non-string entries out of keyPoints", async () => {
    const client = fakeClient({
      questions: [{ question: "Q3", keyPoints: ["p3", 42, null, "p4"] }],
    });
    const qs = await generateQuestions(client, "Title", "content", 3);
    expect(qs[0].keyPoints).toEqual(["p3", "p4"]);
  });

  it("returns an empty array when the LLM response has no questions field", async () => {
    const client = fakeClient({});
    const qs = await generateQuestions(client, "Title", "content", 4);
    expect(qs).toEqual([]);
  });

  it("truncates note content over 12000 characters before sending it to the LLM", async () => {
    const client = fakeClient({ questions: [] });
    const spy = client.chatJson as unknown as ReturnType<typeof vi.fn>;

    const marker = "UNIQUE_TAIL_MARKER";
    const longContent = "x".repeat(12500) + marker; // marker sits past the 12000-char cutoff
    await generateQuestions(client, "Title", longContent, 3);

    const messages = spy.mock.calls[0][0] as Array<{ role: string; content: string }>;
    const userMessage = messages.find((m) => m.role === "user")!.content;
    expect(userMessage).not.toContain(marker);
    expect(userMessage).toContain("x".repeat(50)); // truncated content is still present
  });

  it("does not truncate note content at or under 12000 characters", async () => {
    const client = fakeClient({ questions: [] });
    const spy = client.chatJson as unknown as ReturnType<typeof vi.fn>;

    const marker = "SHORT_TAIL_MARKER";
    const shortContent = "y".repeat(100) + marker;
    await generateQuestions(client, "Title", shortContent, 3);

    const messages = spy.mock.calls[0][0] as Array<{ role: string; content: string }>;
    const userMessage = messages.find((m) => m.role === "user")!.content;
    expect(userMessage).toContain(marker);
  });
});

describe("gradeAnswer", () => {
  const question: ComprehensionQuestion = {
    question: "Why is the sky blue?",
    idealAnswer: "Rayleigh scattering.",
    keyPoints: ["scattering", "wavelength"],
  };

  it("clamps a score above 100 down to 100", async () => {
    const client = fakeClient({ score: 123.6, feedback: "great", missedPoints: [] });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.score).toBe(100);
  });

  it("clamps a negative score up to 0", async () => {
    const client = fakeClient({ score: -50, feedback: "poor", missedPoints: ["scattering"] });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.score).toBe(0);
  });

  it("rounds a fractional in-range score", async () => {
    const client = fakeClient({ score: 74.6, feedback: "ok", missedPoints: [] });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.score).toBe(75);
  });

  it("defaults score to 0 when the LLM omits it or returns a non-number", async () => {
    const client = fakeClient({ feedback: "no score given" });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.score).toBe(0);
    expect(result.feedback).toBe("no score given");
  });

  it("defaults feedback to an empty string and missedPoints to [] when absent", async () => {
    const client = fakeClient({ score: 90 });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.feedback).toBe("");
    expect(result.missedPoints).toEqual([]);
  });

  it("filters non-string entries out of missedPoints", async () => {
    const client = fakeClient({ score: 40, feedback: "partial", missedPoints: ["scattering", 7, null, "wavelength"] });
    const result = await gradeAnswer(client, question, "my answer");
    expect(result.missedPoints).toEqual(["scattering", "wavelength"]);
  });

  it("labels an empty answer as '(no answer given)' in the prompt sent to the LLM", async () => {
    const client = fakeClient({ score: 0, feedback: "", missedPoints: [] });
    const spy = client.chatJson as unknown as ReturnType<typeof vi.fn>;
    await gradeAnswer(client, question, "");
    const messages = spy.mock.calls[0][0] as Array<{ role: string; content: string }>;
    const userMessage = messages.find((m) => m.role === "user")!.content;
    expect(userMessage).toContain("(no answer given)");
  });
});
