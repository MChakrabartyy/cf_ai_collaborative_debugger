import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, type DecorationSet } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { Language } from '../../shared/trace';
import type { LiveRoom } from '../live';

const setLine = StateEffect.define<{ line: number; wrong: boolean } | null>();
/** Marks the line of the step that is open. Typing clears it. */
const runningLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setLine)) continue;
      const { value } = effect;
      if (!value || value.line < 1 || value.line > tr.state.doc.lines) return Decoration.none;
      const at = tr.state.doc.line(value.line).from;
      return Decoration.set(Decoration.line({ class: value.wrong ? 'cm-now cm-wrong' : 'cm-now' }).range(at));
    }
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const colours = HighlightStyle.define([
  { tag: tags.comment, color: '#6a6671', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.operatorKeyword], color: '#1f4fd8' },
  { tag: [tags.string, tags.special(tags.string)], color: '#8a4b00' },
  { tag: [tags.number, tags.bool, tags.null], color: '#7a1fa2' },
]);

const languages = { javascript: () => javascript({ typescript: true }), python: () => python() };
const language = new Compartment();
const indents = { javascript: '  ', python: '    ' };
const languageSetup = (name: Language) => [languages[name](), indentUnit.of(indents[name])];

export interface Editor {
  show(line: number | null, wrong: boolean): void;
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
    show(line, wrong) {
      const effects: StateEffect<unknown>[] = [setLine.of(line === null ? null : { line, wrong })];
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
