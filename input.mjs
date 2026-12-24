// Keyboard to {throttle, steer, action, reset}. Keys go by place on the board, so WASD works on any layout.
const KEYS = {
  KeyW: 'ahead', ArrowUp: 'ahead', KeyS: 'astern', ArrowDown: 'astern',
  KeyA: 'port', ArrowLeft: 'port', KeyD: 'starboard', ArrowRight: 'starboard',
  Space: 'action', KeyR: 'reset',
};

// 1 to 6 on either part of the keyboard: which layer of the picture to switch, 0 to 5. Anything else is -1.
export function layerKey(e) {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return -1;
  return Number(/^(?:Digit|Numpad)([1-6])$/.exec(e.code)?.[1] ?? 0) - 1;
}

export function createKeyboard(target) {
  const down = new Set();
  let reset = false, listening = true;
  const on = (name) => [...down].some((code) => KEYS[code] === name);
  target.addEventListener('keydown', (e) => {
    const name = KEYS[e.code];
    if (!listening || !name || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat) return;
    if (name === 'reset') reset = true;
    else down.add(e.code);
  });
  target.addEventListener('keyup', (e) => down.delete(e.code));
  // A key let go while another window has the focus is never reported.
  target.addEventListener('blur', () => down.clear());
  return {
    // While a menu is open, its keys are its own.
    listen(yes) { listening = yes; down.clear(); },
    reset() { reset = true; },
    read() {
      const now = { throttle: on('ahead') - on('astern'), steer: on('starboard') - on('port'), action: on('action'), reset };
      reset = false;
      return now;
    },
  };
}
