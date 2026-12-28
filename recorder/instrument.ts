import { parse, type Comment } from 'acorn';
import { clip } from './inspect';

/**
 * Rewrites JavaScript so that it reports each step as it runs. The rewrite only
 * inserts text and never adds a line break, so every line keeps its number.
 *
 * Inserted names: `__f` is the current call (see Frame in javascript.ts),
 * or a longer name if the program uses that one.
 *   __f.l = 4;                    the line that is about to run
 *   __f.s(4, {x: () => x}, 'line')  a step, after the line ran
 *   __f.v(4, value, {...}, 'test')  a step that also passes a value through
 *   __f.n(g, 'name')              a function that had to be declared under another name
 *   __f.r(await __f.w(value))     a pause, so other calls are not taken for this one's
 *   __f.r(yield* __f.d(inner))    the same for each pause of an inner generator or a for await
 *   throw __f.t(error)            a new start for an error that was handled before
 */

// Acorn's node types are a closed union that makes generic walking noisy.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

interface Scope {
  names: Set<string>;
  parent: Scope | null;
  /** Set on the outermost scope of a function (or of the program). */
  fn: { used: Set<string>; usesThis: boolean } | null;
}

export class UnsupportedCode extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
  }
}

const LOOPS = new Set([
  'ForStatement',
  'ForOfStatement',
  'ForInStatement',
  'WhileStatement',
  'DoWhileStatement',
]);
const FUNCTIONS = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

/** The rewritten program, and the name it uses for the current call. */
export function instrument(source: string): { code: string; me: string } {
  const comments: Comment[] = [];
  const words = new Set<string>();
  const program: Node = parse(source, {
    onComment: comments,
    onToken: (token) => {
      const { value } = token as unknown as { value: unknown }; // Missing from acorn's types.
      if (typeof value === 'string') words.add(value);
    },
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
  });
  // No name in the program starts with this, so nothing inserted can clash with it.
  let me = '__f';
  while ([...words].some((word) => word.startsWith(me))) me = `_${me}`;
  const edits: { at: number; text: string }[] = [];
  const put = (at: number, text: string) => edits.push({ at, text });
  const lineOf = (node: Node): number => node.loc.start.line;

  /** Names that a catch around this place gave to its error. */
  let caught: string[] = [];
  let isAsync = true;
  /** The loops around this place, with the line to go back to if one asks for its next item on its own. */
  let loops: { labels: string[]; line: number | null }[] = [];

  const top: Scope = { names: new Set(), parent: null, fn: { used: new Set(), usesThis: false } };
  collectVars(program, top.names);
  statements(program.body, top);

  // Edits were made in visiting order, which is also the right order for edits
  // that share a position, and Array.prototype.sort is stable.
  edits.sort((a, b) => a.at - b.at);
  let out = '';
  let from = 0;
  for (const edit of edits) {
    out += source.slice(from, edit.at) + edit.text;
    from = edit.at;
  }
  return { code: out + source.slice(from), me };

  function seen(scope: Scope): string {
    const names: string[] = [];
    let used: Set<string> | null = null;
    let usesThis = false;
    for (let s: Scope | null = scope; s; s = s.parent) {
      const visible = [...s.names].filter((n) => (used === null || used.has(n)) && !names.includes(n));
      names.unshift(...visible);
      if (s.fn && used === null) {
        used = s.fn.used;
        usesThis = s.fn.usesThis;
      }
    }
    // In an object literal, only brackets make __proto__ a name like any other.
    const parts = names.map((n) => `${n === '__proto__' ? '["__proto__"]' : n}:()=>${n}`);
    if (usesThis) parts.unshift('this:()=>this');
    return `{${parts.join(',')}}`;
  }

  function passThrough(node: Node, scope: Scope, event: string, at = node) {
    const line = lineOf(at);
    put(node.start, `${me}.v(${line},(${me}.l=${line},`);
    visit(node, scope);
    put(node.end, `),${seen(scope)},'${event}')`);
  }

  /** Something that runs away from the statement before it, such as the last part of a for loop. */
  function onItsLine(node: Node, scope: Scope) {
    if (!node) return;
    put(node.start, `(${me}.l=${lineOf(node)},(`);
    visit(node, scope);
    put(node.end, '))');
  }

  function statements(list: Node[], scope: Scope) {
    for (const node of list) collectLexical(node, scope.names);
    for (const node of list) statement(node, scope);
  }

  /** A statement that sits in a list, so text can go before and after it. */
  function statement(node: Node, scope: Scope) {
    const line = lineOf(node);
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
      case 'ExportAllDeclaration':
        throw new UnsupportedCode('import and export are not available in a room. Put the code in one file.', line);
      case 'FunctionDeclaration':
      case 'EmptyStatement':
        return visit(node, scope);
      case 'BreakStatement':
      case 'ContinueStatement':
        put(node.start, `${me}.l=${line};${me}.s(${line},${seen(scope)},'line');`);
        if (node.type === 'ContinueStatement') {
          const loop = loops.findLast((l) => !node.label || l.labels.includes(node.label.name));
          if (loop?.line) put(node.start, `${me}.l=${loop.line};`);
        }
        return;
    }
    if (node.directive) return;
    put(node.start, `${me}.l=${line};`);
    visit(node, scope);
    const declares = node.type === 'VariableDeclaration' && node.declarations.some((d: Node) => d.init);
    if (declares || node.type === 'ExpressionStatement') {
      put(node.end, `;${me}.s(${line},${seen(scope)},'line');`);
    }
  }

  /** The body of an if or a loop, which may not have braces yet. */
  function body(node: Node, scope: Scope, first = '', last = '') {
    if (node.type === 'BlockStatement') {
      put(node.start + 1, first);
      statements(node.body, child(scope));
      put(node.end - 1, last);
      return;
    }
    put(node.start, `{${first}`);
    statement(node, child(scope));
    put(node.end, `${last}}`);
  }

  function func(node: Node, scope: Scope, name: string) {
    const outer = { isAsync, loops };
    isAsync = node.async;
    loops = [];
    funcBody(node, scope, name);
    ({ isAsync, loops } = outer);
  }

  function funcBody(node: Node, scope: Scope, name: string) {
    const inner: Scope = { names: new Set(), parent: scope, fn: usage(node) };
    // Inside a named function expression, its own name refers to itself.
    for (const param of node.params) {
      collectPattern(param, inner.names);
      visit(param, scope);
    }
    const open = `const ${me}c=${me};{const ${me}=${me}c.enter(${JSON.stringify(clip(name))},${lineOf(node)});try{`;
    const close = `}catch(${me}e){throw ${me}.fail(${me}e)}finally{${me}.exit()}}`;
    if (node.body.type === 'BlockStatement') {
      collectVars(node.body, inner.names);
      put(node.body.start + 1, open);
      shareNames(node.body);
      statements(node.body.body, inner);
      put(node.body.end - 1, close);
    } else {
      // The body becomes a block. It starts right after the arrow, because an
      // object literal has parentheses that are not part of its own node.
      let arrow = source.lastIndexOf('=>', node.body.start);
      while (comments.some((c) => c.start <= arrow && arrow < c.end)) arrow = source.lastIndexOf('=>', arrow - 1);
      const line = lineOf(node.body);
      put(arrow + 2, `{${open}return ${me}.v(${line},(${me}.l=${line},(`);
      visit(node.body, inner);
      put(node.end, `)),${seen(inner)},'return');${close}}`);
    }
  }

  /**
   * Inside the inserted block a function may no longer share its name with a var
   * or another function, as it may directly inside a function. So it gets a name
   * of its own there, and a var with the shared name starts out holding it.
   */
  function shareNames(block: Node) {
    const taken = new Set<string>();
    collectVars(block, taken);
    const declared: Node[] = block.body.filter((n: Node) => n.type === 'FunctionDeclaration');
    const count = (name: string) => declared.filter((n) => n.id.name === name).length;
    declared.filter((n) => taken.has(n.id.name) || count(n.id.name) > 1).forEach((n, i) => {
      const { name, end } = n.id;
      put(block.start + 1, `var ${name}=${me}.n(${name}${me}${i},'${name}');`);
      put(end, `${me}${i}`);
    });
  }

  function loop(node: Node, scope: Scope, labels: string[] = []) {
    const asks = node.type === 'ForOfStatement' || node.type === 'ForInStatement';
    loops.push({ labels, line: asks ? lineOf(node) : null });
    parts(node, scope);
    loops.pop();
  }

  function visit(node: Node, scope: Scope, name = 'function'): void {
    if (!node) return;
    if (LOOPS.has(node.type)) return loop(node, scope);
    parts(node, scope, name);
  }

  function parts(node: Node, scope: Scope, name = 'function'): void {
    if (FUNCTIONS.has(node.type)) return func(node, scope, node.id?.name ?? name);

    switch (node.type) {
      case 'BlockStatement':
      case 'StaticBlock':
        return statements(node.body, child(scope));
      case 'IfStatement':
        passThrough(node.test, scope, 'test');
        body(node.consequent, scope);
        if (node.alternate?.type === 'IfStatement') return visit(node.alternate, scope);
        if (node.alternate) body(node.alternate, scope);
        return;
      case 'WhileStatement':
        passThrough(node.test, scope, 'test');
        return body(node.body, scope);
      case 'DoWhileStatement':
        body(node.body, scope);
        return passThrough(node.test, scope, 'test');
      case 'ForStatement': {
        const inner = child(scope);
        collectLexical(node.init, inner.names);
        visit(node.init, inner);
        if (node.test) passThrough(node.test, inner, 'test');
        onItsLine(node.update, inner);
        const line = lineOf(node);
        return body(node.body, inner, node.test ? '' : `${me}.s(${line},${seen(inner)},'loop');`);
      }
      case 'ForOfStatement':
      case 'ForInStatement': {
        const inner = child(scope);
        collectLexical(node.left, inner.names);
        visit(node.left, inner);
        // A for await waits before each round, without a word in the code that says so.
        if (node.await) put(node.right.start, `${me}.d((`);
        visit(node.right, scope);
        if (node.await) put(node.right.end, '),true)');
        const line = lineOf(node);
        return body(node.body, inner, `${me}.l=${line};${me}.s(${line},${seen(inner)},'loop');`, `;${me}.l=${line};`);
      }
      case 'LabeledStatement': {
        const names = [node.label.name];
        let target = node.body;
        for (; target.type === 'LabeledStatement'; target = target.body) names.push(target.label.name);
        // A continue needs its label directly on the loop, or on that loop's other labels.
        if (LOOPS.has(target.type)) return loop(target, scope, names);
        return body(target, scope);
      }
      case 'SwitchStatement': {
        passThrough(node.discriminant, scope, 'test');
        const inner = child(scope);
        for (const c of node.cases) for (const s of c.consequent) collectLexical(s, inner.names);
        for (const c of node.cases) {
          onItsLine(c.test, inner);
          for (const s of c.consequent) statement(s, inner);
        }
        return;
      }
      case 'TryStatement':
        visit(node.block, scope);
        if (node.handler) {
          const inner = child(scope);
          if (node.handler.param) {
            collectPattern(node.handler.param, inner.names);
            visit(node.handler.param, inner);
          }
          const outer = caught;
          caught = node.handler.param?.type === 'Identifier' ? [...caught, node.handler.param.name] : caught;
          visit(node.handler.body, inner);
          caught = outer;
        }
        if (node.finalizer) {
          // What was under way before it, such as an error, goes on after it.
          put(node.finalizer.start + 1, `const ${me}l=${me}.l;`);
          visit(node.finalizer, scope);
          put(node.finalizer.end - 1, `;${me}.l=${me}l;`);
        }
        return;
      case 'ThrowStatement':
        // Throwing on what was just caught keeps the line it came from.
        if (caught.includes(node.argument.name)) return;
        put(node.argument.start, `${me}.t((`);
        visit(node.argument, scope);
        put(node.argument.end, '))');
        return;
      case 'ReturnStatement':
        if (node.argument) return passThrough(node.argument, scope, 'return', node);
        put(node.start + 6, ` ${me}.v(${lineOf(node)},void 0,${seen(scope)},'return')`);
        return;
      case 'VariableDeclarator':
        visit(node.id, scope);
        return visit(node.init, scope, node.id.name);
      case 'AssignmentExpression':
        visit(node.left, scope);
        return visit(node.right, scope, node.left.name ?? node.left.property?.name);
      case 'Property':
      case 'PropertyDefinition':
      case 'MethodDefinition':
        if (node.computed) visit(node.key, scope);
        return visit(node.value, scope, node.key.name ?? String(node.key.value ?? 'function'));
      case 'AwaitExpression':
      case 'YieldExpression':
        put(node.start, `${me}.r(`);
        if (node.delegate) {
          put(node.argument.start, `${me}.d((`);
          visit(node.argument, scope);
          put(node.argument.end, `),${isAsync})`);
          put(node.end, ')');
          return;
        }
        // Both words have five letters. What follows may start with a bracket.
        // An async generator also waits at a yield, so it gives control away as an await does.
        put(node.start + 5, isAsync ? ` ${me}.w(` : ` ${me}.y(`);
        visit(node.argument, scope);
        put(node.end, '))');
        return;
      case 'ImportExpression':
        throw new UnsupportedCode('import is not available in a room. Put the code in one file.', lineOf(node));
    }
    for (const part of children(node)) visit(part, scope);
  }
}

function child(parent: Scope): Scope {
  return { names: new Set(), parent, fn: null };
}

function children(node: Node): Node[] {
  const found: Node[] = [];
  for (const key of Object.keys(node)) {
    if (key === 'loc') continue;
    const value = node[key];
    if (Array.isArray(value)) found.push(...value.filter((v) => v && typeof v.type === 'string'));
    else if (value && typeof value.type === 'string') found.push(value);
  }
  return found;
}

/** Names a pattern declares: x, {a, b: c}, [d, ...e], f = 1. */
function collectPattern(node: Node, into: Set<string>): void {
  if (!node) return;
  switch (node.type) {
    case 'Identifier':
      into.add(node.name);
      return;
    case 'ObjectPattern':
      for (const p of node.properties) collectPattern(p.type === 'Property' ? p.value : p, into);
      return;
    case 'ArrayPattern':
      for (const e of node.elements) collectPattern(e, into);
      return;
    case 'RestElement':
      return collectPattern(node.argument, into);
    case 'AssignmentPattern':
      return collectPattern(node.left, into);
  }
}

/** let, const, class and function names declared directly by this statement. */
function collectLexical(node: Node, into: Set<string>): void {
  if (!node) return;
  if (node.type === 'VariableDeclaration' && node.kind !== 'var') {
    for (const d of node.declarations) collectPattern(d.id, into);
  } else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
    into.add(node.id.name);
  }
}

/** var names anywhere in this function, but not in functions inside it. */
function collectVars(node: Node, into: Set<string>): void {
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const d of node.declarations) collectPattern(d.id, into);
  }
  for (const part of children(node)) if (!FUNCTIONS.has(part.type)) collectVars(part, into);
}

function usage(fn: Node): { used: Set<string>; usesThis: boolean } {
  const used = new Set<string>();
  let usesThis = false;
  const walk = (node: Node) => {
    if (node.type === 'Identifier') used.add(node.name);
    if (node.type === 'ThisExpression') usesThis = true;
    for (const part of children(node)) walk(part);
  };
  walk(fn);
  return { used, usesThis };
}
