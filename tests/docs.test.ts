import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error A plain script, so that it runs without a build.
import { NOTES, readLinks, readNotes, ROOT } from '../scripts/map.mjs';

const notes: { path: string; title: string; layer?: string; links: string[] }[] = readNotes();
const text = (path: string) => readFileSync(join(NOTES, path), 'utf8');

describe('architecture notes', () => {
  it('only link to notes that exist, and the index lists every note', () => {
    const names = notes.map((n) => n.path);
    for (const note of notes) for (const to of note.links) expect(names, `${note.path} links to ${to}`).toContain(to);
    for (const name of names) expect(text('README.md')).toContain(`](${name})`);
  });
  it('only name files that exist', () => {
    for (const { path } of notes) {
      for (const [, file] of text(path).matchAll(/`((?:web|server|shared|recorder|migrations|docs|scripts)\/[^`]+)`/g)) {
        expect(existsSync(join(ROOT, file!)), `${path} names ${file}`).toBe(true);
      }
    }
  });
  it('match the map. If this fails, run node scripts/map.mjs', () => {
    const links = readLinks(notes).map((pair: string[]) => pair.join(' ')).join('; ');
    for (const file of ['map-light.svg', 'map-dark.svg']) {
      expect(text(file)).toContain(`<desc>${links}</desc>`);
      for (const note of notes) expect(text(file)).toContain(`>${note.title}</text>`);
    }
  });
});
