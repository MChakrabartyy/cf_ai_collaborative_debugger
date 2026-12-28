/**
 * Every control answers a press at once: it gives a little under the finger,
 * lights up from the point that was touched, and springs back on release.
 * The look is in style.css under "Press". This only marks what is pressed.
 */
const CONTROLS = 'button:not(.quiet), .button';
const HOLD = 90; // A quick tap still shows for this long.

export function press() {
  let current: HTMLElement | null = null;
  let since = 0;

  const down = (el: HTMLElement, x: number, y: number) => {
    up();
    const { width, height } = el.getBoundingClientRect();
    // The edge moves about the same distance on a small and a large control.
    el.style.setProperty('--give', String(Math.min(0.985, Math.max(0.9, 1 - 8 / (width + height)))));
    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--y', `${y}px`);
    el.dataset.press = '';
    current = el;
    since = performance.now();
  };
  const up = () => {
    const el = current;
    if (!el) return;
    current = null;
    const started = since;
    setTimeout(() => {
      if (current !== el || since === started) delete el.dataset.press;
    }, Math.max(0, HOLD - (performance.now() - started)));
  };
  const control = (target: EventTarget | null) => {
    const el = (target as Element | null)?.closest?.<HTMLElement>(CONTROLS);
    return el && !(el as HTMLButtonElement).disabled ? el : null;
  };

  addEventListener('pointerdown', (e) => {
    const el = e.button === 0 && control(e.target);
    if (!el) return;
    const box = el.getBoundingClientRect();
    down(el, e.clientX - box.left, e.clientY - box.top);
  });
  addEventListener('keydown', (e) => {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
    const el = control(e.target);
    if (el) down(el, el.offsetWidth / 2, el.offsetHeight / 2);
  });
  for (const type of ['pointerup', 'pointercancel', 'keyup', 'blur', 'dragstart']) addEventListener(type, up);
}
