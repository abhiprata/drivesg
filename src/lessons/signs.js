// Road signs, redrawn from scratch as simple SVG so the app can be shared freely.
// Shapes follow the international (Vienna) convention used in Singapore:
// red circles forbid, blue circles order, triangles warn.

const RED = '#d0021b', BLUE = '#1450a3';
const svg = (inner) => `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img">${inner}</svg>`;
const ring = (inner = '') => svg(`<circle cx="50" cy="50" r="46" fill="#fff"/><circle cx="50" cy="50" r="40" fill="none" stroke="${RED}" stroke-width="11"/>${inner}`);
const blue = (inner) => svg(`<circle cx="50" cy="50" r="46" fill="${BLUE}"/>${inner}`);
const warn = (inner) => svg(`<path d="M50 6 L95 88 H5 Z" fill="#fff" stroke="${RED}" stroke-width="9" stroke-linejoin="round"/>${inner}`);
const slash = `<line x1="22" y1="22" x2="78" y2="78" stroke="${RED}" stroke-width="10"/>`;
const arrowUp = (c = '#fff') => `<path d="M50 18 L70 42 H57 V82 H43 V42 H30 Z" fill="${c}"/>`;

export const SIGNS = [
  {
    id: 'stop', name: 'Stop',
    meaning: 'Stop completely at the line, then go only when the way is clear.',
    svg: svg(`<polygon points="30,4 70,4 96,30 96,70 70,96 30,96 4,70 4,30" fill="${RED}" stroke="#fff" stroke-width="4"/><text x="50" y="61" font-family="Arial,Helvetica,sans-serif" font-weight="bold" font-size="28" fill="#fff" text-anchor="middle">STOP</text>`),
  },
  {
    id: 'give-way', name: 'Give way',
    meaning: 'Slow down and let traffic on the main road go first. Stop if you need to.',
    svg: svg(`<path d="M6 10 H94 L50 92 Z" fill="${RED}" stroke-linejoin="round"/><path d="M24 20 H76 L50 70 Z" fill="#fff"/>`),
  },
  {
    id: 'no-entry', name: 'No entry',
    meaning: 'No vehicles may enter this road from this end. Often found at the exit end of one-way roads.',
    svg: svg(`<circle cx="50" cy="50" r="46" fill="${RED}"/><rect x="18" y="41" width="64" height="18" fill="#fff"/>`),
  },
  {
    id: 'speed-50', name: 'Speed limit 50 km/h',
    meaning: 'Do not go faster than 50 km/h. This is also the default limit on Singapore roads when no other limit is shown.',
    svg: ring(`<text x="50" y="63" font-family="Arial,Helvetica,sans-serif" font-weight="bold" font-size="36" text-anchor="middle">50</text>`),
  },
  {
    id: 'no-u-turn', name: 'No U-turn',
    meaning: 'You may not make a U-turn here.',
    svg: ring(`<path d="M38 74 V44 a12 12 0 0 1 24 0 V60" fill="none" stroke="#111" stroke-width="7"/><path d="M52 58 H72 L62 72 Z" fill="#111"/>${slash}`),
  },
  {
    id: 'no-left', name: 'No left turn',
    meaning: 'Turning left is not allowed at this junction.',
    svg: ring(`<path d="M58 78 V46 H38" fill="none" stroke="#111" stroke-width="8"/><path d="M40 34 L26 46 L40 58 Z" fill="#111"/>${slash}`),
  },
  {
    id: 'no-right', name: 'No right turn',
    meaning: 'Turning right is not allowed at this junction.',
    svg: ring(`<path d="M42 78 V46 H62" fill="none" stroke="#111" stroke-width="8"/><path d="M60 34 L74 46 L60 58 Z" fill="#111"/><line x1="78" y1="22" x2="22" y2="78" stroke="${RED}" stroke-width="10"/>`),
  },
  {
    id: 'ahead-only', name: 'Ahead only',
    meaning: 'You must go straight on. No turning.',
    svg: blue(arrowUp()),
  },
  {
    id: 'keep-left', name: 'Keep left',
    meaning: 'Pass on the left of the sign, usually at a divider or traffic island.',
    svg: blue(`<g transform="rotate(-135 50 50)">${arrowUp()}</g>`),
  },
  {
    id: 'roundabout', name: 'Roundabout',
    meaning: 'Go round clockwise. Give way to traffic already on the roundabout, coming from your right.',
    svg: blue(`<g fill="none" stroke="#fff" stroke-width="7"><path d="M50 22 a28 28 0 0 1 26 18"/><path d="M76 62 a28 28 0 0 1 -38 14"/><path d="M26 64 a28 28 0 0 1 6 -34"/></g><g fill="#fff"><path d="M82 34 L80 50 L68 40 Z"/><path d="M34 84 L22 74 L38 70 Z"/><path d="M24 26 L40 22 L36 38 Z"/></g>`),
  },
  {
    id: 'signals-ahead', name: 'Traffic lights ahead',
    meaning: 'Traffic lights ahead. Be ready to stop.',
    svg: warn(`<rect x="40" y="32" width="20" height="46" rx="4" fill="#111"/><circle cx="50" cy="41" r="5" fill="${RED}"/><circle cx="50" cy="55" r="5" fill="#f5a623"/><circle cx="50" cy="69" r="5" fill="#2ecc71"/>`),
  },
  {
    id: 'crossing-ahead', name: 'Pedestrian crossing ahead',
    meaning: 'A pedestrian crossing is ahead. Slow down and be ready to give way to people crossing.',
    svg: warn(`<circle cx="52" cy="36" r="6" fill="#111"/><path d="M50 44 L42 62 L36 78 M48 54 L58 62 L62 78 M50 46 L60 56 M48 48 L38 54" stroke="#111" stroke-width="6" stroke-linecap="round" fill="none"/>`),
  },
  {
    id: 'road-narrows', name: 'Road narrows',
    meaning: 'The road gets narrower ahead. Slow down and watch for traffic beside you.',
    svg: warn(`<path d="M36 82 V62 L44 44 V32 M64 82 V62 L56 44 V32" stroke="#111" stroke-width="6" fill="none"/>`),
  },
];
