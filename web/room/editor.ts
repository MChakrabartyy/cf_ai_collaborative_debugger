import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, type DecorationSet, WidgetType } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { Language } from '../../shared/trace';
import type { LiveRoom } from '../live';

const setLine = StateEffect.define<{ line: number; wrong: boolean; inline: string } | null>();
/** What changed at the open step, at the end of its line. It is not part of the code. */
class Inline extends WidgetType {
  constructor(private readonly text: string) { super(); }
  override eq(other: Inline) { return other.text === this.text; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'inline';
    el.textContent = this.text;
    return el;
  }
}
/** Marks the line of the step that is open. Typing clears it. */
const runningLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setLine)) continue;
      const { value } = effect;
      if (!value || value.line < 1 || value.line > tr.state.doc.lines) return Decoration.none;
      const { from, to } = tr.state.doc.line(value.line);
      const line = Decoration.line({ class: value.wrong ? 'cm-now cm-wrong' : 'cm-now' }).range(from);
      return Decoration.set(value.inline ? [line, Decoration.widget({ widget: new Inline(value.inline), side: 1 }).range(to)] : [line]);
    }
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const colours = HighlightStyle.define([
  { tag: tags.comment, color: '#84908c' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.bool, tags.null], color: '#6fe3cb' },
  { tag: [tags.string, tags.special(tags.string)], color: '#eab78b' },
  { tag: tags.number, color: '#bfaaf7' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#e9dfa4' },
]);

const languages = { javascript: () => javascript({ typescript: true }), python: () => python() };
const language = new Compartment();
const indents = { javascript: '  ', python: '    ' };
const languageSetup = (name: Language) => [languages[name](), indentUnit.of(indents[name])];

export interface Editor {
  show(line: number | null, wrong: boolean, inline: string): void;
  setLanguage(name: Language): void;
  destroy(): void;
}

export function createEditor(parent: HTMLElement, live: LiveRoom, name: Language, readOnly: boolean, onRun: () => void): Editor {
  const undo = new Y.UndoManager(live.text);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: live.text.toString(),
      extensions: [
        keymap.of([
          { key: 'Mod-Enter', run: () => (onRun(), true) },
          ...yUndoManagerKeymap,
          ...defaultKeymap,
          indentWithTab,
        ]),
        lineNumbers(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        syntaxHighlighting(colours),
        language.of(languageSetup(name)),
        runningLine,
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({ 'aria-label': 'Code. Press Escape, then Tab, to leave the editor.' }),
        yCollab(live.text, live.who, { undoManager: undo }),
      ],
    }),
  });
  return {
    show(line, wrong, inline) {
      const effects: StateEffect<unknown>[] = [setLine.of(line === null ? null : { line, wrong, inline })];
      if (line !== null && line >= 1 && line <= view.state.doc.lines) {
        effects.push(EditorView.scrollIntoView(view.state.doc.line(line).from, { y: 'nearest', yMargin: 60 }));
      }
      view.dispatch({ effects });
    },
    setLanguage: (next) => view.dispatch({ effects: language.reconfigure(languageSetup(next)) }),
    destroy: () => {
      view.destroy();
      undo.destroy();
    },
  };
}
