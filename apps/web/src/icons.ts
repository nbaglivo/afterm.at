/** Stroke colour and light fill for each tone. Ink tones draw grayscale, with no fill. */
const TONES = {
  ink: ['#2A2438', ''],
  mid: ['#6B6280', ''],
  rose: ['#C4305E', '#FFE4EE'],
  green: ['#17695B', '#DDF4EB'],
  rust: ['#B5541F', '#FFE8D9'],
  plum: ['#6A4BC4', '#ECE6FF'],
  blue: ['#2D6CB0', '#E2EEFB'],
  gold: ['#A97A0C', '#FBF0D2']
} as const;
type Tone = keyof typeof TONES;

/**
 * Fine-line expense icons on a 24px grid. In each body, `.t` is the light
 * fill and `.d` a solid dot, both in the icon's tone.
 */
const ICONS = {
  pizza: ['rust', '<path class="t" d="M4.5 6.5Q12 3.5 19.5 6.5L12 21z"/><path d="M4 5Q12 2 20 5L12 21z"/><path d="M5.2 7.6Q12 5 18.8 7.6"/><circle cx="10" cy="10.5" r="1.2"/><circle cx="14.2" cy="11.8" r="1.1"/><circle cx="12" cy="15.6" r=".9"/>'],
  bowl: ['ink', '<path d="M3 12h18c0 4.5-4 8-9 8s-9-3.5-9-8z"/><path d="M14.5 3L10 12M19 4.5L13 12"/>'],
  taco: ['gold', '<path class="t" d="M3 17a9 9 0 0 1 18 0z"/><path d="M3 17a9 9 0 0 1 18 0z"/><path d="M5.6 12.6c1-.9 1.9.9 2.9 0s1.9.9 2.9 0 1.9.9 2.9 0 1.9.9 2.9 0"/>'],
  burger: ['ink', '<path d="M4 11a8 5.5 0 0 1 16 0z"/><path d="M3.5 14c1.4-1 2.8 1 4.2 0s2.8 1 4.3 0 2.8 1 4.3 0 2.8 1 4.2 0"/><path d="M4.5 17h15v1a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/>'],
  beer: ['gold', '<path class="t" d="M6 8h9v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/><path d="M6 8h9v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/><path d="M15 10.5h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2"/><path d="M5.5 8a2 2 0 0 1 2-3.2 2.6 2.6 0 0 1 4.4-.4 2.2 2.2 0 0 1 3.6 3.6"/><path d="M9 11.5v5.5M12 11.5v5.5"/>'],
  wine: ['rose', '<path class="t" d="M8.3 6.5h7.4l-.2 1.8a3.5 3.5 0 0 1-7 0z"/><path d="M8 3h8l-.5 5.3a3.5 3.5 0 0 1-7 0z"/><path d="M8.3 6.5h7.4"/><path d="M12 11.8V20.5M8.5 20.5h7"/>'],
  coffee: ['ink', '<path d="M5 9h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10.5h1.5a2 2 0 0 1 0 4H16"/><path d="M8.5 2.8c-.9.9.9 1.9 0 3M12 2.8c-.9.9.9 1.9 0 3"/><path d="M4 21h13"/>'],
  croissant: ['gold', '<path class="t" d="M3 15c2-6 5.5-9 9-9s7 3 9 9c-2 1.2-4 .4-5.2-.8C14.8 16.5 13.2 17.5 12 17.5s-2.8-1-3.8-3.3C7 15.4 5 16.2 3 15z"/><path d="M3 15c2-6 5.5-9 9-9s7 3 9 9c-2 1.2-4 .4-5.2-.8C14.8 16.5 13.2 17.5 12 17.5s-2.8-1-3.8-3.3C7 15.4 5 16.2 3 15z"/><path d="M9.2 7l-1 7.2M14.8 7l1 7.2M12 6v11.5"/>'],
  icecream: ['rose', '<path class="t" d="M7.5 11a4.5 4.5 0 1 1 9 0z"/><path d="M7.5 11a4.5 4.5 0 1 1 9 0z"/><path d="M7.5 11h9L12 21.5z"/><path d="M9.6 13.6l4.6-2.2M10.7 16.6l3.5-1.7"/>'],
  cake: ['rose', '<path class="t" d="M4 13h16v7H4z"/><path d="M4 13h16v7H4zM6.5 9.5h11V13h-11z"/><path d="M4 16c1.3 1 2.7 1 4 0s2.7 1 4 0 2.7 1 4 0 2.7 1 4 0"/><path d="M12 6.5v3"/><path class="d" d="M12 2.5c.9 1 .9 2 0 3-.9-1-.9-2 0-3z"/>'],
  mountain: ['blue', '<path class="t" d="M2 20l7-11 4 5 3-3.5L22 20z"/><path d="M2 20l7-11 4 5 3-3.5L22 20z"/><path d="M6.7 12.6l1.8.9 1.6-1.6 1.2 1.1"/>'],
  plate: ['ink', '<circle cx="12.5" cy="12" r="5.5"/><circle cx="12.5" cy="12" r="3.2"/><path d="M3 3.5v4a1.1 1.1 0 0 0 2.2 0v-4M4.1 7.5v13"/><path d="M21.5 3.5c-1.5 1-2 3-2 6.5h2v10.5"/>'],
  cart: ['green', '<path class="t" d="M6.4 8h14.1l-1.6 6.6a1 1 0 0 1-1 .8H8.6a1 1 0 0 1-1-.8z"/><path d="M2.5 4h2.7l2.4 10.6a1 1 0 0 0 1 .8h9.3a1 1 0 0 0 1-.8L20.5 8H6.2"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="17" cy="19" r="1.3"/>'],
  taxi: ['gold', '<path class="t" d="M3 16.5v-3.2L5.2 8.5h13.6l2.2 4.8v3.2z"/><path d="M3 16.5v-3.2L5.2 8.5h13.6l2.2 4.8v3.2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M4 13.3h16M10 8.5V6.3h4v2.2"/><circle class="d" cx="7" cy="15.4" r=".8"/><circle class="d" cx="17" cy="15.4" r=".8"/>'],
  train: ['ink', '<rect x="4" y="3" width="16" height="14" rx="2"/><path d="M4 10h16M12 3v7M8 17l-2 4M16 17l2 4"/><circle class="d" cx="8" cy="13.6" r=".9"/><circle class="d" cx="16" cy="13.6" r=".9"/>'],
  plane: ['blue', '<path class="t" d="M12 2c.8 0 1.3 1 1.3 2.5V9l7.7 4.5v2l-7.7-2.2V18l2.2 1.7V21L12 20l-3.5 1v-1.3l2.2-1.7v-4.7L3 15.5v-2l7.7-4.5V4.5C10.7 3 11.2 2 12 2z"/><path d="M12 2c.8 0 1.3 1 1.3 2.5V9l7.7 4.5v2l-7.7-2.2V18l2.2 1.7V21L12 20l-3.5 1v-1.3l2.2-1.7v-4.7L3 15.5v-2l7.7-4.5V4.5C10.7 3 11.2 2 12 2z"/>'],
  fuel: ['ink', '<path d="M4.5 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16M3 21h12"/><path d="M7 6h4v4H7z"/><path d="M13.5 10.5h1.3a1.5 1.5 0 0 1 1.5 1.5v4a1.4 1.4 0 0 0 2.8 0V8.3L17 6"/>'],
  car: ['ink', '<path d="M2.5 16v-3l2.6-4.6h10.2L19 12.6l2.5.8V16h-1.7M5 16h-2.5M9 16h6.2"/><path d="M5.6 12.6H19M11 8.4v4.2"/><circle cx="7" cy="16.3" r="1.9"/><circle cx="17.1" cy="16.3" r="1.9"/>'],
  ticket: ['plum', '<path class="t" d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z"/><path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z"/><path d="M15 6.5v11" stroke-dasharray="1.4 2.2"/><path d="M6.5 10h5M6.5 13.5h3.5"/>'],
  bed: ['plum', '<path class="t" d="M11 14V9h7a3 3 0 0 1 3 3v2z"/><path d="M3 5.5V19M3 14h18v5M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="6.8" cy="11.3" r="1.7"/>'],
  home: ['ink', '<path d="M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5"/>'],
  bulb: ['gold', '<path class="t" d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/><path d="M9.5 18.5h5M10.5 21h3"/>'],
  drop: ['blue', '<path class="t" d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z"/><path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z"/><path d="M9 14.5a3 3 0 0 0 2.5 3"/>'],
  wifi: ['ink', '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle class="d" cx="12" cy="19.3" r="1"/>'],
  washer: ['ink', '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 7h16"/><circle cx="12" cy="14" r="4"/><path d="M9.6 14.6c.8-.6 1.6.6 2.4 0s1.6.6 2.4 0"/><circle class="d" cx="7" cy="5" r=".7"/><circle class="d" cx="9.3" cy="5" r=".7"/>'],
  roll: ['mid', '<path d="M7 4.5h10c1.9 0 3.5 2.5 3.5 5.5V20h-8v-4.5H7"/><ellipse cx="7" cy="10" rx="3.5" ry="5.5"/><ellipse cx="7" cy="10" rx="1.1" ry="1.8"/>'],
  clapper: ['mid', '<path d="M4 10h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 10l-.6-2.6a1 1 0 0 1 .8-1.2l13.8-2.6a1 1 0 0 1 1.2.8L19.6 7z"/><path d="M8.2 5.6l2.2 3.4M13.2 4.7l2.2 3.4"/>'],
  dumbbell: ['ink', '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>'],
  gift: ['rose', '<path class="t" d="M5 13h14v7H5z"/><rect x="3.5" y="9" width="17" height="4" rx=".8"/><path d="M5 13v7h14v-7M12 9v11"/><path d="M12 9C10.5 6 7 5 7 7.4S10 9 12 9c2 0 5-.6 5-1.6S13.5 6 12 9z"/>'],
  receipt: ['ink', '<path d="M6 3h12v18l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3L6 21z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>']
} satisfies Record<string, [Tone, string]>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Whether the icon is drawn in colour, rather than in ink. */
export const coloured = (name: IconName) => TONES[ICONS[name][0]][1] !== '';

/** The icon's stroke colour, light fill and SVG body, for drawing it in JSX. */
export function iconParts(name: IconName) {
  const [tone, body] = ICONS[name];
  const [stroke, tint] = TONES[tone];
  return { stroke, tint, body };
}

/** The icon as an SVG element, for the animations that build their own DOM. */
export function iconElement(name: IconName): SVGSVGElement {
  const [tone, body] = ICONS[name];
  const [stroke, tint] = TONES[tone];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.setProperty('--c', stroke);
  if (tint) svg.style.setProperty('--tint', tint);
  svg.innerHTML = body;
  return svg;
}
