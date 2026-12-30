// Undo and redo. Each step keeps the text of every item it touched, before and after,
// so undoing restores the exact original text.

export class History {
  #done = [];
  #undone = [];

  constructor(document) {
    this.document = document;
  }

  /** Runs `edit(raw)` on each item. Returns the step, or null if nothing changed. */
  apply(label, items, edit) {
    // Work everything out before changing anything, so a failure can't leave half an edit.
    const changes = [];
    for (const item of items) {
      const after = edit(item.raw);
      if (after !== item.raw) changes.push({ item, before: item.raw, after });
    }
    if (!changes.length) return null;
    const step = { label, changes };
    for (const { item, after } of changes) this.document.setRaw(item, after);
    this.#done.push(step);
    this.#undone = [];
    return step;
  }

  undo() {
    const step = this.#done.pop();
    if (!step) return null;
    for (const { item, before } of step.changes) this.document.setRaw(item, before);
    this.#undone.push(step);
    return step;
  }

  redo() {
    const step = this.#undone.pop();
    if (!step) return null;
    for (const { item, after } of step.changes) this.document.setRaw(item, after);
    this.#done.push(step);
    return step;
  }

  get undoLabel() {
    return this.#done.at(-1)?.label ?? null;
  }

  get redoLabel() {
    return this.#undone.at(-1)?.label ?? null;
  }
}
