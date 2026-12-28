import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awareness from 'y-protocols/awareness';
import * as sync from 'y-protocols/sync';
import * as Y from 'yjs';
import type { LiveEvent } from '../shared/api';

const SYNC = 0;
const AWARENESS = 1;
const PING_MS = 25_000;
/** Moving fast through the steps tells the others where you are this often, not at every step. */
const TELL_MS = 100;
const REMOTE = Symbol('remote');

export type LiveStatus = 'connecting' | 'online' | 'offline' | 'closed';

/**
 * Keeps one shared text in step with the room. Typing works while offline: the
 * edits stay in the document and are merged when the connection returns.
 */
export class LiveRoom {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText('code');
  readonly who = new awareness.Awareness(this.doc);
  status: LiveStatus = 'connecting';
  synced = false;
  /** False from the first keystroke until the room says it has stored it. */
  saved = true;

  /** Shows the room that a new connection comes from this same tab. */
  private readonly tab = crypto.randomUUID();
  private telling: ReturnType<typeof setTimeout> | undefined;
  private socket: WebSocket | null = null;
  private tries = 0;
  private heard = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly onEvent: (event: LiveEvent) => void = () => {},
  ) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      this.saved = false;
      this.send(SYNC, (out) => sync.writeUpdate(out, update));
      this.changed();
    });
    this.who.on('update', ({ added, updated, removed }: Record<string, number[]>, origin: unknown) => {
      if (origin === REMOTE) return;
      if (removed!.includes(this.doc.clientID)) this.tell();
      else if ([...added!, ...updated!].includes(this.doc.clientID)) this.telling ??= setTimeout(() => this.tell(), TELL_MS);
    });
    this.connect();
  }

  /** Calls back whenever status, synced or saved changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  close(): void {
    this.status = 'closed';
    clearTimeout(this.retry);
    clearInterval(this.ping);
    awareness.removeAwarenessStates(this.who, [this.doc.clientID], 'closing');
    clearTimeout(this.telling);
    this.socket?.close(1000);
    this.who.destroy();
    this.doc.destroy();
  }

  /** Drops the connection without closing the room. Used by tests. */
  disconnect(): void {
    this.socket?.close(1000);
  }

  connect(): void {
    if (this.status === 'closed') return;
    clearTimeout(this.retry);
    const socket = new WebSocket(`${this.url}?client=${this.doc.clientID}&tab=${this.tab}`, ['collabcode', this.key]);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onopen = () => {
      this.tries = 0;
      this.status = 'online';
      this.send(SYNC, (out) => sync.writeSyncStep1(out, this.doc));
      this.tell();
      clearInterval(this.ping);
      this.heard = Date.now();
      this.ping = setInterval(() => {
        // A laptop that slept can hold a connection that looks open but is dead.
        if (Date.now() - this.heard > PING_MS * 2.5) return this.lost(socket, 0);
        if (socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, PING_MS);
      this.changed();
    };
    socket.onmessage = ({ data }) => this.receive(data);
    socket.onclose = ({ code }) => this.lost(socket, code);
  }

  private lost(socket: WebSocket, code: number): void {
    if (this.socket !== socket || this.status === 'closed') return;
    this.socket = null;
    socket.close();
    clearInterval(this.ping);
    this.synced = false;
    this.status = 'offline';
    awareness.removeAwarenessStates(this.who, [...this.who.getStates().keys()].filter((id) => id !== this.doc.clientID), REMOTE);
    // 4003 and 4004 mean the link was reset or the room was deleted.
    if (code !== 4003 && code !== 4004) {
      const wait = Math.min(15_000, 500 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6);
      this.retry = setTimeout(() => this.connect(), wait);
    }
    this.changed();
  }

  private receive(data: string | ArrayBuffer): void {
    this.heard = Date.now();
    if (typeof data === 'string') {
      if (data === 'pong') return;
      const event = JSON.parse(data) as LiveEvent;
      if (event.type === 'who') this.tell();
      if (event.type === 'left') awareness.removeAwarenessStates(this.who, [event.client], REMOTE);
      if (event.type === 'saved') {
        this.saved = true;
        this.changed();
      }
      this.onEvent(event);
      return;
    }
    const decoder = decoding.createDecoder(new Uint8Array(data));
    const type = decoding.readVarUint(decoder);
    if (type === AWARENESS) {
      awareness.applyAwarenessUpdate(this.who, decoding.readVarUint8Array(decoder), REMOTE);
    } else if (type === SYNC) {
      const reply = encoding.createEncoder();
      encoding.writeVarUint(reply, SYNC);
      const kind = sync.readSyncMessage(decoder, reply, this.doc, REMOTE);
      if (encoding.length(reply) > 1) this.socket?.send(encoding.toUint8Array(reply));
      if (kind === sync.messageYjsSyncStep2 && !this.synced) {
        this.synced = true;
        this.changed();
      }
    }
  }

  private tell(): void {
    clearTimeout(this.telling);
    this.telling = undefined;
    if (this.who.getLocalState() === null && this.status !== 'closed') return;
    this.send(AWARENESS, (out) => encoding.writeVarUint8Array(out, awareness.encodeAwarenessUpdate(this.who, [this.doc.clientID])));
  }

  private send(type: number, write: (out: encoding.Encoder) => void): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const out = encoding.createEncoder();
    encoding.writeVarUint(out, type);
    write(out);
    this.socket.send(encoding.toUint8Array(out));
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
