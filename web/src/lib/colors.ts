/**
 * Der Drucker meldet Filamentfarben nur als Hex. Für die Anzeige brauchen wir
 * daraus zwei Dinge: einen lesbaren deutschen Namen und die Information, ob
 * auf der Farbe schwarze oder weiße Schrift steht.
 */

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.replace(/./g, (c) => c + c) : value.padEnd(6, '0');
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0,
  };
}

function toHsl(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgb(hex);
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = 60 * (((gn - bn) / delta) % 6);
  else if (max === gn) h = 60 * ((bn - rn) / delta + 2);
  else h = 60 * ((rn - gn) / delta + 4);

  return { h: (h + 360) % 360, s, l };
}

/** Relative Helligkeit nach WCAG — entscheidet über die Schriftfarbe darauf. */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function textOn(hex: string): string {
  return luminance(hex) > 0.42 ? '#101012' : '#ffffff';
}

/** Sehr dunkle Spulen verschwinden sonst im dunklen Hintergrund. */
export function isDark(hex: string): boolean {
  return luminance(hex) < 0.08;
}

const HUES: { upTo: number; name: string }[] = [
  { upTo: 12, name: 'Rot' },
  { upTo: 40, name: 'Orange' },
  { upTo: 66, name: 'Gelb' },
  { upTo: 95, name: 'Limette' },
  { upTo: 152, name: 'Grün' },
  { upTo: 175, name: 'Mint' },
  { upTo: 195, name: 'Türkis' },
  { upTo: 240, name: 'Blau' },
  { upTo: 272, name: 'Indigo' },
  { upTo: 300, name: 'Violett' },
  { upTo: 330, name: 'Magenta' },
  { upTo: 348, name: 'Pink' },
  { upTo: 361, name: 'Rot' },
];

/** Grober deutscher Farbname — reicht, um Spulen im Gespräch auseinanderzuhalten. */
export function colorName(hex: string): string {
  const { h, s, l } = toHsl(hex);

  if (l < 0.07) return 'Schwarz';
  if (l > 0.93 && s < 0.12) return 'Weiß';
  if (s < 0.12) return l > 0.68 ? 'Hellgrau' : l > 0.34 ? 'Grau' : 'Dunkelgrau';

  const base = HUES.find((entry) => h < entry.upTo)?.name ?? 'Bunt';

  // Gedecktes Orange/Gelb liest sich als Braun bzw. Beige, nicht als „dunkles Orange“.
  if (h >= 12 && h < 50 && s < 0.6 && l < 0.42) return 'Braun';
  if (h >= 20 && h < 60 && s < 0.45 && l > 0.68) return 'Beige';

  if (l < 0.28) return `Dunkel${base.toLowerCase()}`;
  if (l > 0.76) return `Hell${base.toLowerCase()}`;
  return base;
}
