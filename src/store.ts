import * as vscode from "vscode";
import { AnswerCheck, ConceptLesson, ExplanationGrade, safeDocs } from "./schema";

/** SM-2 scheduling state for one concept. */
export interface Srs {
  ease: number; // 1.3 and up
  intervalDays: number;
  reps: number; // correct reviews in a row
  due: number; // epoch ms
  lapses: number;
}

export interface StoredConcept extends ConceptLesson {
  id: string;
  createdAt: number;
  source: string;
  srs: Srs;
  nextQuestion: number; // rotates through the quiz on each review
  notes?: string; // the developer's own notes (missing on concepts saved before notes existed)
  attempts?: ExerciseAttempt[]; // exercises the developer finished
  explained?: Explained[]; // "Explain it back" answers, newest last
  timesSeen?: number; // how many lessons taught this concept (merged duplicates)
}

export interface Explained {
  text: string;
  verdict: ExplanationGrade["verdict"];
  feedback: string;
  at: number;
}

export interface AddResult {
  added: StoredConcept[]; // brand-new cards
  merged: StoredConcept[]; // existing cards strengthened with this lesson
}

export interface ExerciseAttempt {
  code: string;
  doneAt: number;
  check?: Pick<AnswerCheck, "verdict" | "feedback">; // AI feedback, when the answer was checked
}

export interface DeckStats {
  total: number;
  dueToday: number;
  mastered: number; // next review 3+ weeks away
  learning: number;
  streak: number; // days in a row with a finished review
  reviewedToday: boolean;
}

export interface ConceptSummary {
  id: string;
  name: string;
  language: string;
  difficulty: string;
  due: number;
  mastered: boolean;
}

const KEY = "learnloop.concepts.v1";
const DAYS_KEY = "learnloop.reviewDays.v1";
/** Concepts the developer said they already know: never taught again. */
const KNOWN_KEY = "learnloop.known.v1";
const DAY = 24 * 60 * 60 * 1000;

export class ConceptStore {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly state: vscode.Memento) {}

  private async save(concepts: StoredConcept[]): Promise<void> {
    await this.state.update(KEY, concepts);
    this.changed.fire();
  }

  all(): StoredConcept[] {
    return this.state.get<StoredConcept[]>(KEY, []);
  }

  due(now = Date.now()): StoredConcept[] {
    return this.all()
      .filter((c) => c.srs.due <= now)
      .sort((a, b) => a.srs.due - b.srs.due);
  }

  /** Everything the AI should not teach again: the cards, and what the developer marked as known. */
  knownNames(): string[] {
    return [...new Set([...this.all().map((c) => c.name), ...this.markedKnown()])];
  }

  markedKnown(): string[] {
    return this.state.get<string[]>(KNOWN_KEY, []);
  }

  /** True when the developer said they already know this concept (or one with the same meaning). */
  isMarkedKnown(name: string): boolean {
    return this.markedKnown().some((k) => sameConcept(k, name));
  }

  /** "I already know this": removes the card and keeps the name, so no lesson teaches it again. */
  async markKnown(id: string): Promise<StoredConcept | undefined> {
    const concept = this.all().find((c) => c.id === id);
    if (!concept) return undefined;
    if (!this.isMarkedKnown(concept.name)) await this.state.update(KNOWN_KEY, [...this.markedKnown(), concept.name].slice(-500));
    await this.remove(id);
    return concept;
  }

  /**
   * Saves new concepts. A lesson about a concept already in the deck ("useEffect cleanup" vs
   * "React useEffect cleanup") strengthens that card instead: new quiz questions, the newest
   * code example, extra doc links, and a review tomorrow.
   */
  async addMany(lessons: ConceptLesson[], source: string, now = Date.now()): Promise<AddResult> {
    const existing = this.all();
    const added: StoredConcept[] = [];
    const merged: StoredConcept[] = [];
    for (const lesson of lessons) {
      const twin = [...existing, ...added].find((c) => sameConcept(c.name, lesson.name));
      if (twin) {
        if (added.includes(twin)) continue; // the same lesson listed twice
        mergeInto(twin, lesson, now);
        if (!merged.includes(twin)) merged.push(twin);
        continue;
      }
      added.push({
        ...lesson,
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        source,
        // First review tomorrow: today you just read the lesson.
        srs: { ease: 2.5, intervalDays: 0, reps: 0, due: startOfDay(Date.now() + DAY), lapses: 0 },
        nextQuestion: 0,
        notes: "",
        attempts: [],
        timesSeen: 1,
      });
    }
    await this.save([...existing, ...added]);
    return { added, merged };
  }

  /** Saves an "Explain it back" answer with its grade (keeps the last 5). */
  async addExplanation(id: string, entry: Explained): Promise<StoredConcept | undefined> {
    const all = this.all();
    const concept = all.find((c) => c.id === id);
    if (!concept) return undefined;
    concept.explained = [...(concept.explained ?? []), entry].slice(-5);
    await this.save(all);
    return concept;
  }

  /** Records one review answer and schedules the next review. */
  async review(id: string, correct: boolean): Promise<StoredConcept | undefined> {
    const all = this.all();
    const concept = all.find((c) => c.id === id);
    if (!concept) return undefined;
    concept.srs = schedule(concept.srs, correct);
    concept.nextQuestion = (concept.nextQuestion + 1) % Math.max(concept.quiz.length, 1);
    await this.save(all);
    return concept;
  }

  /** Marks today as a review day, for the streak. */
  async recordReviewDay(now = Date.now()): Promise<void> {
    const today = dayKey(now);
    const days = this.state.get<string[]>(DAYS_KEY, []);
    if (!days.includes(today)) {
      await this.state.update(DAYS_KEY, [...days, today].slice(-400));
      this.changed.fire();
    }
  }

  stats(now = Date.now()): DeckStats {
    const all = this.all();
    const mastered = all.filter((c) => c.srs.intervalDays >= 21).length;
    const days = new Set(this.state.get<string[]>(DAYS_KEY, []));
    const reviewedToday = days.has(dayKey(now));
    // Streak counts back from today (or from yesterday if today isn't done yet).
    let streak = 0;
    let cursor = reviewedToday ? now : now - DAY;
    while (days.has(dayKey(cursor))) {
      streak++;
      cursor -= DAY;
    }
    return {
      total: all.length,
      dueToday: all.filter((c) => c.srs.due <= now).length,
      mastered,
      learning: all.length - mastered,
      streak,
      reviewedToday,
    };
  }

  recent(limit = 8): ConceptSummary[] {
    return this.all()
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((c) => ({
        id: c.id,
        name: c.name,
        language: c.language,
        difficulty: c.difficulty,
        due: c.srs.due,
        mastered: c.srs.intervalDays >= 21,
      }));
  }

  async setNotes(id: string, notes: string): Promise<StoredConcept | undefined> {
    const all = this.all();
    const concept = all.find((c) => c.id === id);
    if (!concept) return undefined;
    concept.notes = notes;
    await this.save(all);
    return concept;
  }

  /** Records a finished exercise. */
  async addAttempt(id: string, code: string, check?: ExerciseAttempt["check"]): Promise<StoredConcept | undefined> {
    const all = this.all();
    const concept = all.find((c) => c.id === id);
    if (!concept) return undefined;
    concept.attempts = [...(concept.attempts ?? []), { code, doneAt: Date.now(), ...(check ? { check } : {}) }];
    await this.save(all);
    return concept;
  }

  async remove(id: string): Promise<boolean> {
    const all = this.all();
    const left = all.filter((c) => c.id !== id);
    if (left.length === all.length) return false;
    await this.save(left);
    return true;
  }
}

/** SM-2 with two grades: correct = 4, wrong = 1. */
export function schedule(srs: Srs, correct: boolean, now = Date.now()): Srs {
  const quality = correct ? 4 : 1;
  let { ease, intervalDays, reps, lapses } = srs;
  if (correct) {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(intervalDays * ease);
  } else {
    reps = 0;
    lapses += 1;
    intervalDays = 1; // see it again tomorrow
  }
  ease = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  return { ease, intervalDays, reps, lapses, due: startOfDay(now + intervalDays * DAY) };
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const MAX_QUIZ = 9;
// Words that say which stack, not which concept: "React useEffect cleanup" = "useEffect cleanup".
const STACK_WORDS = new Set(["react", "js", "javascript", "typescript", "ts", "python", "node", "nodejs", "sql", "css", "html", "in", "the", "a", "an", "with", "using", "and", "of", "for"]);

function conceptWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STACK_WORDS.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/** Same concept: same words once stack words are ignored, or a 2+ word name contained in the other. */
export function sameConcept(a: string, b: string): boolean {
  const wa = conceptWords(a);
  const wb = conceptWords(b);
  if (!wa.length || !wb.length) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const [small, big] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  const contained = small.every((w) => big.includes(w));
  if (small.length === big.length) return contained;
  return contained && small.length >= 2;
}

function mergeInto(card: StoredConcept, lesson: ConceptLesson, now: number): void {
  const seen = new Set(card.quiz.map((q) => q.question.trim().toLowerCase()));
  const fresh = lesson.quiz.filter((q) => !seen.has(q.question.trim().toLowerCase()));
  card.quiz = [...card.quiz, ...fresh].slice(-MAX_QUIZ);
  if (lesson.codeExcerpt.trim()) {
    card.codeExcerpt = lesson.codeExcerpt; // the newest real example
    card.file = lesson.file;
  }
  const urls = new Set((card.docs ?? []).map((d) => d.url));
  card.docs = safeDocs([...(card.docs ?? []), ...(lesson.docs ?? []).filter((d) => !urls.has(d.url))]);
  card.timesSeen = (card.timesSeen ?? 1) + 1;
  // Meeting it again in real code is the best moment to review it.
  card.srs = { ...card.srs, due: Math.min(card.srs.due, startOfDay(now + DAY)) };
  card.nextQuestion = card.nextQuestion % Math.max(card.quiz.length, 1);
}
