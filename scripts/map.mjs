/**
 * Draws docs/architecture as a graph, from the links between its notes.
 * `node scripts/map.mjs` writes map-light.svg and map-dark.svg.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const NOTES = join(ROOT, 'docs/architecture');
const WIDTH = 1200;
const HEIGHT = 760;

/** Every note, with the notes it links to. The index links to all of them, so it says nothing here. */
export function readNotes() {
  return readdirSync(NOTES, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith('.md') && path !== 'README.md')
    .sort()
    .map((path) => {
      const text = readFileSync(join(NOTES, path), 'utf8');
      const links = [...text.matchAll(/\]\(([^):#]+\.md)\)/g)].map((m) => normalize(join(dirname(path), m[1])));
      return { path, title: text.match(/^# (.+)/)[1], layer: text.match(/^Layer: (\w+)/m)?.[1], links: [...new Set(links)] };
    });
}

/** Each pair of linked notes once, whichever way the link goes. */
export function readLinks(notes) {
  const pairs = notes.flatMap((n) => n.links.filter((to) => to !== 'README.md').map((to) => [n.path, to].sort().join(' ')));
  return [...new Set(pairs)].sort().map((pair) => pair.split(' '));
}

/** Pushes all notes apart and pulls linked ones together until they settle. Always gives the same picture. */
function place(notes, links) {
  const at = new Map(notes.map((n, i) => {
    const angle = i * 2.1;
    const far = 60 + 22 * i;
    return [n.path, { x: Math.cos(angle) * far, y: Math.sin(angle) * far * 0.6 }];
  }));
  const points = [...at.values()];
  for (let round = 0; round < 1500; round++) {
    const heat = 12 * (1 - round / 1500);
    const push = points.map(() => ({ x: 0, y: 0 }));
    points.forEach((a, i) => points.forEach((b, j) => {
      if (i === j) return;
      // Labels are wide, so notes need more room beside each other than above.
      const dx = (a.x - b.x) / 1.5;
      const dy = a.y - b.y;
      const d = Math.max(Math.hypot(dx, dy), 1);
      push[i].x += (dx / d) * (22_000 / d ** 2) * 1.5;
      push[i].y += (dy / d) * (22_000 / d ** 2);
    }));
    for (const [from, to] of links) {
      const [a, b] = [at.get(from), at.get(to)];
      const [i, j] = [points.indexOf(a), points.indexOf(b)];
      for (const axis of ['x', 'y']) {
        const pull = (b[axis] - a[axis]) * 0.012;
        push[i][axis] += pull;
        push[j][axis] -= pull;
      }
    }
    points.forEach((p, i) => {
      push[i].x -= p.x * 0.006;
      push[i].y -= p.y * 0.012;
      const size = Math.max(Math.hypot(push[i].x, push[i].y), 0.001);
      p.x += (push[i].x / size) * Math.min(size, heat);
      p.y += (push[i].y / size) * Math.min(size, heat);
    });
  }
  const fit = (axis, room, edge) => {
    const all = points.map((p) => p[axis]);
    const [low, high] = [Math.min(...all), Math.max(...all)];
    for (const p of points) p[axis] = Math.round(edge + ((p[axis] - low) / (high - low)) * (room - 2 * edge));
  };
  fit('x', WIDTH, 130);
  fit('y', HEIGHT - 50, 50);
  return at;
}

const THEMES = {
  dark: { back: '#1e1e1e', line: '#4a4a4a', text: '#dadada', browser: '#7fb4ff', shared: '#f2c55c', server: '#a88bfa', decision: '#8a8a8a', across: '#5fd0a5' },
  light: { back: '#ffffff', line: '#cfcfcf', text: '#2a2a2a', browser: '#2f6fdb', shared: '#c98a00', server: '#7a4ee0', decision: '#9a9a9a', across: '#1c8f66' },
};
const LAYERS = { browser: 'In the browser', shared: 'Shared', server: 'On the server', across: 'Across the parts', decision: 'Decision' };

function draw(notes, links, colours) {
  const at = place(notes, links);
  const count = (path) => links.filter((pair) => pair.includes(path)).length;
  const lines = links.map(([a, b]) => `<line x1="${at.get(a).x}" y1="${at.get(a).y}" x2="${at.get(b).x}" y2="${at.get(b).y}"/>`);
  const dots = notes.map((n) => {
    const { x, y } = at.get(n.path);
    const r = 7 + count(n.path) * 1.7;
    const part = n.layer !== 'decision';
    return `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${colours[n.layer]}"/>` +
      `<text x="${x}" y="${(y + r + (part ? 20 : 17)).toFixed(1)}" font-size="${part ? 17 : 14}">${n.title}</text>`;
  });
  const key = Object.entries(LAYERS).map(([layer, name], i) =>
    `<circle cx="${230 + i * 170}" cy="${HEIGHT - 22}" r="6" fill="${colours[layer]}"/><text x="${243 + i * 170}" y="${HEIGHT - 17}" font-size="14" text-anchor="start">${name}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="ui-sans-serif, system-ui, sans-serif" text-anchor="middle" role="img">
<title>How the parts of CollabCode depend on each other</title>
<desc>${links.map((pair) => pair.join(' ')).join('; ')}</desc>
<rect width="${WIDTH}" height="${HEIGHT}" rx="10" fill="${colours.back}"/>
<g stroke="${colours.line}" stroke-width="1.2">
${lines.join('\n')}
</g>
<g fill="${colours.text}" stroke="${colours.back}" stroke-width="4" paint-order="stroke" stroke-linejoin="round">
${dots.join('\n')}
${key.join('\n')}
</g>
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const notes = readNotes();
  const links = readLinks(notes);
  for (const [name, colours] of Object.entries(THEMES)) {
    const file = join(NOTES, `map-${name}.svg`);
    writeFileSync(file, draw(notes, links, colours));
    console.log(relative(ROOT, file));
  }
}
