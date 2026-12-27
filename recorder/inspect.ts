import { MAX_VALUE_LENGTH, type RecordedValue, type ValueKind } from '../shared/trace';

const MAX_ITEMS = 50;
const MAX_DEPTH = 3;

// The built-in getters, since a subclass can have its own.
const getter = (of: object, key: string) => Object.getOwnPropertyDescriptor(of, key)!.get!;
const mapSize = getter(Map.prototype, 'size');
const setSize = getter(Set.prototype, 'size');
const sourceOf = getter(RegExp.prototype, 'source');
const flagsOf = Object.entries({
  d: 'hasIndices', g: 'global', i: 'ignoreCase', m: 'multiline', s: 'dotAll', u: 'unicode', v: 'unicodeSets', y: 'sticky',
}).flatMap(([letter, key]) => (key in RegExp.prototype ? [[letter, getter(RegExp.prototype, key)] as const] : []));
const typedLength = getter(Object.getPrototypeOf(Uint8Array.prototype), 'length');

export function clip(text: string, length = MAX_VALUE_LENGTH): string {
  return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

export function kindOf(value: unknown): ValueKind {
  if (value === null || value === undefined) return 'nothing';
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return 'number';
    case 'string':
      return 'text';
    case 'boolean':
      return 'boolean';
    case 'function':
      return 'function';
    case 'object':
      return Array.isArray(value) ? 'list' : 'object';
    default:
      return 'other';
  }
}

export function record(value: unknown): RecordedValue {
  return { kind: kindOf(value), text: clip(inspect(value)) };
}

/** How console.log shows one argument: text is bare at the top level only. */
export function printed(value: unknown): string {
  return typeof value === 'string' ? value : inspect(value);
}

/** Prints a value without running the person's getters or toString methods. */
export function inspect(value: unknown): string {
  try {
    return write(value, 0, []);
  } catch {
    return '(could not be read)';
  }
}

function write(value: unknown, depth: number, parents: object[]): string {
  if (typeof value === 'string') return JSON.stringify(clip(value, MAX_VALUE_LENGTH * 5));
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'function') {
    const name = Object.getOwnPropertyDescriptor(value, 'name')?.value;
    return typeof name === 'string' && name ? `[function ${name}]` : '[function]';
  }
  if (typeof value !== 'object' || value === null) {
    return Object.is(value, -0) ? '-0' : String(value);
  }
  if (parents.includes(value)) return '[circular]';
  if (value instanceof Error) return `${plain(value, 'name')}: ${plain(value, 'message')}`;
  if (value instanceof Date) {
    return Number.isNaN(Date.prototype.getTime.call(value)) ? 'Invalid Date' : Date.prototype.toISOString.call(value);
  }
  if (value instanceof RegExp) return `/${sourceOf.call(value)}/${flagsOf.map(([letter, on]) => (on.call(value) ? letter : '')).join('')}`;
  if (value instanceof Promise) return 'Promise';

  const inner = [...parents, value];
  const next = (item: unknown) => write(item, depth + 1, inner);

  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const list = value as unknown as ArrayLike<unknown>;
    const length: number = Array.isArray(value) ? value.length : value instanceof DataView ? 0 : typedLength.call(value);
    if (depth >= MAX_DEPTH) return `[${length} items]`;
    const parts: string[] = [];
    for (let i = 0; i < Math.min(length, MAX_ITEMS); i++) {
      parts.push(i in list ? slot(value, i, next) : 'empty');
    }
    return wrap('[', parts, length - MAX_ITEMS, ']');
  }
  if (value instanceof Map) {
    const size: number = mapSize.call(value);
    if (depth >= MAX_DEPTH) return `Map(${size})`;
    const parts = take(Map.prototype.entries.call(value)).map(([k, v]) => `${next(k)} => ${next(v)}`);
    return wrap(`Map(${size}) {`, parts, size - MAX_ITEMS, '}');
  }
  if (value instanceof Set) {
    const size: number = setSize.call(value);
    if (depth >= MAX_DEPTH) return `Set(${size})`;
    return wrap(`Set(${size}) {`, take(Set.prototype.values.call(value)).map(next), size - MAX_ITEMS, '}');
  }

  const proto = Object.getPrototypeOf(value);
  const maker = proto && Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
  const type = typeof maker === 'function' && maker !== Object ? `${plain(maker, 'name')} ` : '';
  if (depth >= MAX_DEPTH) return `${type}{…}`;
  const keys = Object.keys(value);
  const parts = keys.slice(0, MAX_ITEMS).map((key) => {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    const shown = slot && 'value' in slot ? next(slot.value) : '[getter]';
    return `${/^[\w$]+$/.test(key) ? key : JSON.stringify(key)}: ${shown}`;
  });
  return wrap(`${type}{`, parts, keys.length - MAX_ITEMS, '}');
}

/** A text property, wherever it is inherited from, without running a getter. */
function plain(value: object, key: string): string {
  for (let o: object | null = value; o; o = Object.getPrototypeOf(o)) {
    const own = Object.getOwnPropertyDescriptor(o, key);
    if (own) return typeof own.value === 'string' ? own.value : '[getter]';
  }
  return '';
}

/** One item of a list. Somebody's getter is named, not run. */
function slot(list: object, i: number, next: (item: unknown) => string): string {
  if (!Array.isArray(list)) return next((list as ArrayLike<unknown>)[i]);
  const own = Object.getOwnPropertyDescriptor(list, i);
  return own && 'value' in own ? next(own.value) : '[getter]';
}

function take<T>(items: Iterable<T>): T[] {
  const out: T[] = [];
  for (const item of items) {
    if (out.length >= MAX_ITEMS) break;
    out.push(item);
  }
  return out;
}

function wrap(open: string, parts: string[], hidden: number, close: string): string {
  if (hidden > 0) parts.push(`${hidden} more`);
  if (parts.length === 0) return `${open}${close}`;
  const pad = open.endsWith('{') ? ' ' : '';
  return `${open}${pad}${parts.join(', ')}${pad}${close}`;
}
