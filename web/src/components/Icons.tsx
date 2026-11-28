type IconProps = { size?: number; className?: string };

/** Einheitliches Lucide-artiges Strichgitter: 24er Viewbox, 2px Strich. */
function svg(path: React.ReactNode, { size = 18, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {path}
    </svg>
  );
}

export const IconLibrary = (p: IconProps) =>
  svg(
    <>
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
    </>,
    p,
  );

export const IconWish = (p: IconProps) =>
  svg(
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />,
    p,
  );

export const IconPrinter = (p: IconProps) =>
  svg(
    <>
      <path d="M6 9V2h12v7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" rx="1" />
    </>,
    p,
  );

export const IconStats = (p: IconProps) =>
  svg(
    <>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="M7 16v-3M12 16V8M17 16v-5" />
    </>,
    p,
  );

export const IconUsers = (p: IconProps) =>
  svg(
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>,
    p,
  );

export const IconSearch = (p: IconProps) =>
  svg(
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>,
    p,
  );

export const IconPlus = (p: IconProps) => svg(<path d="M12 5v14M5 12h14" />, p);

export const IconMenu = (p: IconProps) => svg(<path d="M4 6h16M4 12h16M4 18h16" />, p);

export const IconClose = (p: IconProps) => svg(<path d="M18 6 6 18M6 6l12 12" />, p);

export const IconStar = (p: IconProps & { filled?: boolean }) => (
  <svg
    width={p.size ?? 18}
    height={p.size ?? 18}
    viewBox="0 0 24 24"
    fill={p.filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={p.className}
    aria-hidden="true"
  >
    <path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
  </svg>
);

export const IconDownload = (p: IconProps) =>
  svg(
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M7 10l5 5 5-5M12 15V3" />
    </>,
    p,
  );

export const IconUpload = (p: IconProps) =>
  svg(
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8l-5-5-5 5M12 3v12" />
    </>,
    p,
  );

export const IconTrash = (p: IconProps) =>
  svg(
    <>
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    </>,
    p,
  );

export const IconExternal = (p: IconProps) =>
  svg(
    <>
      <path d="M15 3h6v6M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </>,
    p,
  );

export const IconSlice = (p: IconProps) =>
  svg(
    <>
      <path d="M12 2 2 7l10 5 10-5-10-5z" />
      <path d="m2 17 10 5 10-5M2 12l10 5 10-5" />
    </>,
    p,
  );

export const IconPause = (p: IconProps) =>
  svg(
    <>
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </>,
    p,
  );

export const IconPlay = (p: IconProps) => svg(<path d="m6 3 14 9-14 9V3z" />, p);

export const IconStop = (p: IconProps) => svg(<rect x="5" y="5" width="14" height="14" rx="2" />, p);

export const IconBulb = (p: IconProps) =>
  svg(
    <>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 22h4" />
    </>,
    p,
  );

export const IconRefresh = (p: IconProps) =>
  svg(
    <>
      <path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 6.7 3L21 8" />
      <path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9 9 0 0 1-6.7-3L3 16" />
      <path d="M3 21v-5h5" />
    </>,
    p,
  );

export const IconLogout = (p: IconProps) =>
  svg(
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </>,
    p,
  );

export const IconSettings = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>,
    p,
  );

export const IconArrowLeft = (p: IconProps) => svg(<path d="M19 12H5M12 19l-7-7 7-7" />, p);

export const IconFile = (p: IconProps) =>
  svg(
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
      <path d="M14 2v5h6" />
    </>,
    p,
  );

export const IconClock = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>,
    p,
  );

export const IconLink = (p: IconProps) =>
  svg(
    <>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </>,
    p,
  );

export const IconCheck = (p: IconProps) => svg(<path d="M20 6 9 17l-5-5" />, p);

export const IconHome = (p: IconProps) =>
  svg(
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
      <path d="M9.5 21v-6h5v6" />
    </>,
    p,
  );

/** Filamentrolle — Nabe mit Wickel, in AMS-Listen und auf den Zahlenkacheln. */
export const IconSpool = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v3.5M21 12h-3.5M12 21v-3.5M3 12h3.5" />
    </>,
    p,
  );

export const IconLayers = (p: IconProps) =>
  svg(
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z" />
      <path d="m3 12 9 4.5L21 12M3 16.5 12 21l9-4.5" />
    </>,
    p,
  );

export const IconFlame = (p: IconProps) =>
  svg(
    <path d="M12 22c3.9 0 6.5-2.5 6.5-6 0-3.6-2.8-5.7-4.2-9.4-.3-.8-1.4-.8-1.8-.1-.9 1.7-2 2.7-3.4 4.1C7.1 12.4 5.5 14 5.5 16c0 3.5 2.6 6 6.5 6z" />,
    p,
  );

export const IconFan = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M12 10c0-3.5-1-6-3.5-6S5 7 8.5 9.2c1.6 1 3.5.8 3.5.8z" />
      <path d="M14 12c3.5 0 6-1 6-3.5S17 5 14.8 8.5c-1 1.6-.8 3.5-.8 3.5z" />
      <path d="M12 14c0 3.5 1 6 3.5 6s3.5-3-.5-5.2c-1.6-1-3-.8-3-.8z" />
      <path d="M10 12c-3.5 0-6 1-6 3.5S7 19 9.2 15.5c1-1.6.8-3.5.8-3.5z" />
    </>,
    p,
  );

export const IconTrophy = (p: IconProps) =>
  svg(
    <>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4.5a2.5 2.5 0 0 0 2.8 2.5M17 6h2.5a2.5 2.5 0 0 1-2.8 2.5" />
      <path d="M12 14v3M9 21h6M10 17h4" />
    </>,
    p,
  );

export const IconSparkle = (p: IconProps) =>
  svg(
    <>
      <path d="m12 3 1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3z" />
      <path d="M18.5 16.5 19 18l1.5.5L19 19l-.5 1.5-.5-1.5L16.5 18l1.5-.5.5-1z" />
    </>,
    p,
  );

export const IconCopy = (p: IconProps) =>
  svg(
    <>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>,
    p,
  );

/** Kompass — steht für „woanders nach Modellen stöbern“. */
export const IconCompass = (p: IconProps) =>
  svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1z" />
    </>,
    p,
  );

export const IconChevronDown = (p: IconProps) => svg(<path d="m6 9 6 6 6-6" />, p);

/** Pfeil in eine Kiste: etwas von außen in die Bibliothek holen. */
export const IconImport = (p: IconProps) =>
  svg(
    <>
      <path d="M12 3v9m0 0 3.5-3.5M12 12 8.5 8.5" />
      <path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </>,
    p,
  );

export const IconFolder = (p: IconProps) =>
  svg(
    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />,
    p,
  );

/** BambuGarden-Logo: 3D-Druck-Düse über Bambushalm mit Blättern und Druckbett. */
export const IconBrand = ({ size = 26, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="bg-brand-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#00c44b" />
        <stop offset="100%" stopColor="#008934" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="15" fill="url(#bg-brand-grad)" />
    <path d="M25 8h14v5l-4.5 5h-5L25 13V8z" fill="#ffffff" opacity="0.95" />
    <rect x="23" y="7" width="18" height="3" rx="1.5" fill="#c8ffd9" />
    <rect x="28.5" y="21" width="7" height="12" rx="2" fill="#ffffff" />
    <rect x="28.5" y="36" width="7" height="12" rx="2" fill="#ffffff" />
    <rect x="26.5" y="33" width="11" height="2.6" rx="1.3" fill="#c8ffd9" />
    <path d="M36 31c6.5-5 13-5.5 16-3.5-2 4.5-7 8-14.5 7.5" fill="#c8ffd9" />
    <path d="M28 38c-6.5-4-12.5-3.5-15.5-1.5 2 4.5 7 7 14 6" fill="#c8ffd9" />
    <path d="M14 50.5h36" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M19 55.5h26" stroke="#c8ffd9" strokeWidth="2.6" strokeLinecap="round" opacity="0.9" />
  </svg>
);
