import * as vscode from "vscode";
import { AnswerCheck, ConceptLesson } from "./schema";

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

  knownNames(): string[] {
    return this.all().map((c) => c.name);
  }

  /** Saves new concepts. A concept with the same name as an existing one is skipped. */
  async addMany(lessons: ConceptLesson[], source: string): Promise<StoredConcept[]> {
    const existing = this.all();
    const names = new Set(existing.map((c) => c.name.toLowerCase()));
    const added: StoredConcept[] = [];
    for (const lesson of lessons) {
      if (names.has(lesson.name.toLowerCase())) continue;
      names.add(lesson.name.toLowerCase());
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
      });
    }
    await this.save([...existing, ...added]);
    return added;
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

  async remove(id: string): Promise<void> {
    await this.save(this.all().filter((c) => c.id !== id));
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
