// Keyboard and mouse input. The game reads keys by their physical code so WASD and the
// arrow keys both work, and the menus are clickable: every button on screen reports its
// rectangle to `clickable` and the click handler answers which one was hit.

export const KEY_UP = ['KeyW', 'ArrowUp'];
export const KEY_DOWN = ['KeyS', 'ArrowDown'];
export const KEY_LEFT = ['KeyA', 'ArrowLeft'];
export const KEY_RIGHT = ['KeyD', 'ArrowRight'];
export const KEY_DRIFT = ['Space'];
export const KEY_PAUSE = ['KeyP', 'Escape'];
export const KEY_RESTART = ['KeyR'];
export const KEY_MUTE = ['KeyM'];
export const KEY_CONFIRM = ['Enter'];
export const KEY_BACK = ['Escape', 'Backspace'];

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, clicked: false };
    this.clickables = [];
    this.canvas = canvas;
    canvas.addEventListener('keydown', (event) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
      if (!event.repeat) this.pressed.add(event.code);
      this.keys.add(event.code);
    });
    canvas.addEventListener('keyup', (event) => this.keys.delete(event.code));
    canvas.addEventListener('blur', () => { this.keys.clear(); this.pressed.clear(); });
    canvas.addEventListener('mousemove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = (event.clientX - rect.left) * (canvas.width / rect.width);
      this.mouse.y = (event.clientY - rect.top) * (canvas.height / rect.height);
    });
    canvas.addEventListener('mousedown', (event) => {
      canvas.focus();
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = (event.clientX - rect.left) * (canvas.width / rect.width);
      this.mouse.y = (event.clientY - rect.top) * (canvas.height / rect.height);
      this.mouse.clicked = true;
    });
    canvas.tabIndex = 0;
  }

  down(codes) { return codes.some((code) => this.keys.has(code)); }
  hit(codes) { return codes.some((code) => this.pressed.has(code)); }

  /** Register a rectangle the mouse can click this frame; returns its id when clicked. */
  button(id, x, y, width, height) {
    this.clickables.push({ id, x, y, width, height });
    if (!this.mouse.clicked) return false;
    return this.mouse.x >= x && this.mouse.x <= x + width && this.mouse.y >= y && this.mouse.y <= y + height;
  }

  /** Call once per frame after the game has read the input. */
  endFrame() {
    this.pressed.clear();
    this.mouse.clicked = false;
    this.clickables = [];
  }
}
