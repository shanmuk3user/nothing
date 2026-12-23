// Where the companion's window goes. The "anchor" is the point between its feet, in
// screen pixels; the window is built around it, with the chat panel beside it when open.
'use strict';

const BUBBLE = 170; // room above the head for the speech bubble
const PANEL = { width: 370, height: 600, least: 420 };
const SMALLEST = 220;
const LARGEST = 900;

const petSize = (height) => ({ width: Math.max(300, Math.round(height * 0.72)), height: height + BUBBLE });

const clampHeight = (height, area) =>
  Math.round(Math.min(Math.max(height, SMALLEST), LARGEST, area.height - BUBBLE));

const defaultHeight = (area) => clampHeight(area.height * 0.45, area);

/** Keep the feet on the screen. */
function clampAnchor(anchor, height, area) {
  const half = Math.round(height * 0.2);
  return {
    x: Math.round(Math.min(Math.max(anchor.x, area.x + half), area.x + area.width - half)),
    y: Math.round(Math.min(Math.max(anchor.y, area.y + Math.round(height * 0.6)), area.y + area.height)),
  };
}

/** The window's bounds, and where the character and the panel sit inside it. */
function layout(anchor, height, open, area) {
  const pet = petSize(height);
  let x = anchor.x - Math.round(pet.width / 2);
  let y = anchor.y - pet.height;
  let width = pet.width;
  let windowHeight = pet.height;
  let petLeft = 0;
  let panel = null;
  if (open) {
    const side = anchor.x - area.x > area.width / 2 ? 'left' : 'right';
    const panelHeight = Math.round(Math.min(Math.max(anchor.y - area.y, PANEL.least), PANEL.height));
    windowHeight = Math.max(pet.height, panelHeight);
    width = pet.width + PANEL.width;
    if (side === 'left') {
      x -= PANEL.width;
      petLeft = PANEL.width;
    }
    x = Math.min(Math.max(x, area.x), Math.max(area.x, area.x + area.width - width));
    petLeft = side === 'left' ? PANEL.width : 0;
    y = Math.max(area.y, anchor.y - windowHeight);
    panel = {
      left: side === 'left' ? 0 : pet.width,
      top: Math.max(0, windowHeight - panelHeight),
      width: PANEL.width,
      height: panelHeight,
      side,
    };
  }
  return {
    bounds: { x, y, width, height: windowHeight },
    view: { petLeft, petTop: anchor.y - pet.height - y, petWidth: pet.width, petHeight: pet.height, panel },
  };
}

module.exports = { BUBBLE, PANEL, SMALLEST, LARGEST, petSize, clampHeight, defaultHeight, clampAnchor, layout };
