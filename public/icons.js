// The portal's own icon set, shared by every page (and the demo). Each icon is
// solid and two-tone: one shape in the text colour, its partner dimmed. Tiny
// controls such as arrows and close marks stay simple strokes.
//
// <i data-icon="calendar"></i> becomes an <svg> through NutcIcons.render();
// scripts that build their own elements call NutcIcons.create("calendar").
(() => {
  "use strict";

  const box = (x, y, w, h, r) =>
    `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

  const FILE = "M6.5 2H14l6 6v11.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z";
  const FOLD = "M14 2l6 6h-4.5A1.5 1.5 0 0 1 14 6.5z";
  const BOARD = box(4, 4, 16, 18, 3);
  const BOARD_CLIP = box(8, 2, 8, 4.6, 1.5);
  const DISC = dot(12, 12, 10);
  const SHIELD = "M12 2 4 5v6.5c0 5 3.3 8.6 8 10.5 4.7-1.9 8-5.5 8-10.5V5z";
  const HEART = "M12 21S2.5 15.3 2.5 8.8A5.3 5.3 0 0 1 12 5.6a5.3 5.3 0 0 1 9.5 3.2C21.5 15.3 12 21 12 21z";
  const EYE = "M1.8 12S5.3 5 12 5s10.2 7 10.2 7-3.5 7-10.2 7S1.8 12 1.8 12z";
  const PIN = "M8 2.5h8v1.8l-1.2 1V10l3.2 3v2H6v-2l3.2-3V5.3L8 4.3z";
  const PAGE_LEFT = "M11 6.2C8.8 4.6 6 4 3 4a1 1 0 0 0-1 1v12.5a1 1 0 0 0 1 1c3 0 5.8.6 8 2.2z";
  const PAGE_RIGHT = "M13 6.2C15.2 4.6 18 4 21 4a1 1 0 0 1 1 1v12.5a1 1 0 0 1-1 1c-3 0-5.8.6-8 2.2z";
  const SMALL_PHOTO = { dim: box(2, 6.5, 15, 15, 3), fill: `${dot(6.6, 11.2, 1.6)}M2.6 19.7l3.7-3.8a1.3 1.3 0 0 1 1.9 0l1.3 1.3 2-2.1a1.3 1.3 0 0 1 1.9 0l3.6 3.8v-.4a3 3 0 0 1-3 3H5a3 3 0 0 1-2.4-1.8z` };

  // dim/fill are filled shapes, dimLine/line are strokes; width is the stroke.
  const SHAPES = {
    // Places and modules
    home: { dim: box(4.5, 10.5, 15, 11, 1.8), fill: "M11.3 2.8a1.1 1.1 0 0 1 1.4 0l9.2 8.1a1.1 1.1 0 0 1-.7 1.9H2.8a1.1 1.1 0 0 1-.7-1.9zM9.6 21.5v-3.6a2.4 2.4 0 0 1 4.8 0v3.6z" },
    grid: { dim: box(13, 3, 8, 8, 1.6) + box(3, 13, 8, 8, 1.6), fill: `${box(3, 3, 8, 8, 1.6)}M13 21v-4a4 4 0 0 1 8 0v4z` },
    door: { dim: "M3.5 21.5V11a8.5 8.5 0 0 1 17 0v10.5z", fill: "M8 21.5V11.5a4 4 0 0 1 8 0v10z" },
    "graduation-cap": { dim: "M5.5 13.2v4c1.6 1.9 3.8 2.8 6.5 2.8s4.9-.9 6.5-2.8v-4L12 16.5z", fill: "M12 4 23 9.5 12 15 1 9.5z", line: "M21.3 10.5v6", width: 1.8 },
    library: { dim: `${box(3, 3.5, 4.4, 17, 1.2)}M14.6 5.6a1 1 0 0 1 .7-1.2l2.6-.7a1 1 0 0 1 1.2.7l3.5 13.2a1 1 0 0 1-.7 1.2l-2.6.7a1 1 0 0 1-1.2-.7z`, fill: box(8.6, 3.5, 4.4, 17, 1.2) },
    book: { dim: PAGE_RIGHT, fill: PAGE_LEFT },
    "book-check": { dim: PAGE_RIGHT, fill: PAGE_LEFT, line: "m15.4 11.7 1.7 1.7 2.9-3.3", width: 1.9 },
    mail: { dim: box(2, 4.5, 20, 15, 3), fill: "M2.5 6A3 3 0 0 1 5 4.5h14A3 3 0 0 1 21.5 6l-8.2 6.2a2.2 2.2 0 0 1-2.6 0z" },
    route: { dimLine: "M9 18.5h6.25a3.25 3.25 0 0 0 0-6.5h-6.5a3.25 3.25 0 0 1 0-6.5H15", fill: dot(5.5, 18.5, 3.2) + dot(18.5, 5.5, 3.2), width: 2.4 },
    code: { dimLine: "M14 4.5 10 19.5", line: "M7 7 2.5 12 7 17M17 7l4.5 5-4.5 5", width: 2.6 },
    compass: { dim: DISC, fill: "M16.8 7.2 14.3 14.3 7.2 16.8 9.7 9.7z" },
    globe: { dim: DISC, line: "M12 3c3 2.5 4.3 5.5 4.3 9S15 18.5 12 21c-3-2.5-4.3-5.5-4.3-9S9 5.5 12 3zM3 12h18", width: 1.7 },
    card: { dim: box(2, 4.5, 20, 15, 3), fill: "M2 8.3h20v3.6H2z", line: "M6 15.8h4" },
    wrench: { dim: dot(6.6, 6.6, 4.2), fill: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" },
    talk: { dim: "M12 2.5a9.5 9.5 0 1 1-4.6 17.8L3 21.5a.6.6 0 0 1-.7-.7l1.2-4.3A9.5 9.5 0 0 1 12 2.5z", fill: "M12 17.2s-5-2.9-5-6.3a2.7 2.7 0 0 1 5-1.5 2.7 2.7 0 0 1 5 1.5c0 3.4-5 6.3-5 6.3z" },
    pulse: { dim: HEART, line: "M4.5 12.5h4l1.7-3.2 2.9 5.8 1.7-2.6h4.7", width: 1.9 },
    flask: { dim: "M9.5 4h5v5.5l5.3 9.3a1.8 1.8 0 0 1-1.5 2.7H5.7a1.8 1.8 0 0 1-1.5-2.7L9.5 9.5z", fill: `${box(8, 2, 8, 2.4, 1.2)}M7.4 13.2h9.2l3.2 5.6a1.8 1.8 0 0 1-1.5 2.7H5.7a1.8 1.8 0 0 1-1.5-2.7z` },
    mobile: { dim: box(6, 2, 12, 20, 3), fill: box(8.3, 5.2, 7.4, 10.6, 1.2), line: "M11.2 18.9h1.6" },
    database: { dim: "M3.5 8.5C5 10.3 8.2 11.2 12 11.2s7-.9 8.5-2.7V18c0 2.1-3.5 3.5-8.5 3.5S3.5 20.1 3.5 18z", fill: "M12 2.5c5 0 8.5 1.4 8.5 3.5S17 9.5 12 9.5 3.5 8.1 3.5 6 7 2.5 12 2.5z" },

    // School life
    calendar: { dim: box(3, 4.5, 18, 17, 3), fill: `M6 4.5h12a3 3 0 0 1 3 3V10H3V7.5a3 3 0 0 1 3-3z${box(6.8, 13, 3.8, 3.8, 1)}${box(13.4, 13, 3.8, 3.8, 1)}`, line: "M8 3v3M16 3v3" },
    clipboard: { dim: BOARD, fill: BOARD_CLIP, line: "M8 12h8M8 16.5h5" },
    "clipboard-check": { dim: BOARD, fill: BOARD_CLIP, line: "m8.3 14 2.5 2.5 4.9-5.2", width: 2.2 },
    "clipboard-paste": { dim: BOARD, fill: BOARD_CLIP, line: "M12 9.8v7.4M8.8 14.2l3.2 3.2 3.2-3.2" },
    chart: { dim: box(3, 12, 4.6, 9, 1.3) + box(16.4, 8, 4.6, 13, 1.3), fill: box(9.7, 3, 4.6, 18, 1.3) },
    bell: { dim: "M8.5 19h7a3.5 3.5 0 0 1-7 0z", fill: "M12 2a6.5 6.5 0 0 0-6.5 6.5v3.6l-1.8 3.4a1.2 1.2 0 0 0 1 1.9h14.6a1.2 1.2 0 0 0 1-1.9l-1.8-3.4V8.5A6.5 6.5 0 0 0 12 2z" },
    award: { dim: "M8 13.5 6.5 21.5a.6.6 0 0 0 .9.6L12 19.5l4.6 2.6a.6.6 0 0 0 .9-.6L16 13.5z", fill: dot(12, 8.8, 6.6) },
    file: { dim: FILE, fill: FOLD, line: "M8 13h8M8 17h5" },
    "file-check": { dim: FILE, fill: FOLD, line: "m8.3 15 2.5 2.5 4.9-5.2", width: 2.2 },
    pencil: { dim: "M14.9 4 16.6 2.3a2 2 0 0 1 2.9 0l2.2 2.2a2 2 0 0 1 0 2.9L20 9.1z", fill: "M13.5 5.4l5.1 5.1-10 10-5.4.9a.5.5 0 0 1-.6-.6l.9-5.4z" },
    clip: { line: "M21 11.3 12.2 20a5.9 5.9 0 0 1-8.3-8.3l8.9-8.9a3.9 3.9 0 0 1 5.6 5.5l-8.9 8.9a2 2 0 0 1-2.8-2.8l8.2-8.2", width: 2.2 },
    play: { dim: DISC, fill: "M9.8 8.2v7.6a.7.7 0 0 0 1.1.6l5.8-3.8a.7.7 0 0 0 0-1.2l-5.8-3.8a.7.7 0 0 0-1.1.6z" },
    list: { dim: box(8.5, 4.6, 13, 2.8, 1.4) + box(8.5, 10.6, 13, 2.8, 1.4) + box(8.5, 16.6, 13, 2.8, 1.4), fill: dot(4.4, 6, 2) + dot(4.4, 12, 2) + dot(4.4, 18, 2) },
    clock: { dim: DISC, line: "M12 6.5V12l3.6 2.2", width: 2.2 },

    // People and account
    user: { dim: "M3.5 20.8a8.5 7.3 0 0 1 17 0 .9.9 0 0 1-.9.9H4.4a.9.9 0 0 1-.9-.9z", fill: dot(12, 7.3, 4.8) },
    users: { dim: `${dot(16.8, 8.2, 3.4)}M14.8 13.5a6.6 6.6 0 0 1 7.7 6.4.8.8 0 0 1-.8.8h-4.4c0-3-.8-5.3-2.5-7.2z`, fill: `${dot(8.4, 8, 4)}M1.4 20a7 6.5 0 0 1 14 0 .8.8 0 0 1-.8.8H2.2a.8.8 0 0 1-.8-.8z` },
    "user-cog": { dim: "M2 20.8a8 7.3 0 0 1 11.5-6.5 5.8 5.8 0 0 0-.7 7.4H2.9a.9.9 0 0 1-.9-.9z", fill: dot(10, 7.3, 4.8), line: `${dot(18, 18, 2)}M18 13.7v1M18 21.3v1M13.7 18h1M21.3 18h1`, width: 1.9 },
    id: { dim: box(2, 4, 20, 16, 3), fill: `${dot(8, 9.8, 2.3)}M4.2 16.3a3.8 3.4 0 0 1 7.6 0z`, line: "M14.8 9.8h3.7M14.8 14h3.7", width: 1.8 },
    "map-pin": { dim: "M12 2a7.5 7.5 0 0 0-7.5 7.5C4.5 15 12 22 12 22s7.5-7 7.5-12.5A7.5 7.5 0 0 0 12 2z", fill: dot(12, 9.5, 3.2) },
    phone: { dimLine: "M14.8 3.5a6 6 0 0 1 5.7 5.7", fill: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" },
    lock: { dimLine: "M7.5 11V7.3a4.5 4.5 0 0 1 9 0V11", fill: box(4, 10.5, 16, 11, 3), width: 2.4 },
    key: { dimLine: "M11.2 12.3 19.5 4M15.9 7.6l3 3", line: dot(7.8, 15.8, 3.9), width: 2.8 },
    shield: { dim: SHIELD, fill: "M12 2 4 5v6.5c0 5 3.3 8.6 8 10.5z" },
    "log-in": { dim: box(11, 3, 10, 18, 3), line: "M2.5 12H15M10.5 7.5 15 12l-4.5 4.5", width: 2.3 },
    "log-out": { dim: box(3, 3, 10, 18, 3), line: "M9 12h12.3M16.8 7.5l4.5 4.5-4.5 4.5", width: 2.3 },

    // Actions
    search: { dim: dot(10.5, 10.5, 6.8), line: `${dot(10.5, 10.5, 6.8)}M15.8 15.8l5 5`, width: 2.2 },
    download: { dim: "M3 14.5h3.6L8.2 17h7.6l1.6-2.5H21v4a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z", line: "M12 3v10M8 9.2l4 4 4-4", width: 2.3 },
    send: { dim: "M20.8 2.1 3 9.2a.8.8 0 0 0 0 1.5l7.5 2.8z", fill: "M21.9 3.2 14.8 21a.8.8 0 0 1-1.5 0l-2.8-7.5z" },
    heart: { dim: HEART, line: HEART, width: 1.7 },
    eye: { dim: EYE, fill: dot(12, 12, 3.6) },
    "eye-off": { dim: EYE, line: "M4 3.5 20 20.5", width: 2.2 },
    external: { dim: box(3, 6, 15, 15, 3), line: "M11.5 12.5 20.5 3.5M14.5 3H21v6.5", width: 2.2 },
    link: { dimLine: "M14 7.5h2.5a4.5 4.5 0 0 1 0 9H14", line: "M10 7.5H7.5a4.5 4.5 0 0 0 0 9H10M8.5 12h7", width: 2.5 },
    settings: { dim: "M9.97 4.68L10.04 1.79L13.96 1.79L14.03 4.68L15.75 5.39L17.83 3.39L20.61 6.17L18.61 8.25L19.32 9.97L22.21 10.04L22.21 13.96L19.32 14.03L18.61 15.75L20.61 17.83L17.83 20.61L15.75 18.61L14.03 19.32L13.96 22.21L10.04 22.21L9.97 19.32L8.25 18.61L6.17 20.61L3.39 17.83L5.39 15.75L4.68 14.03L1.79 13.96L1.79 10.04L4.68 9.97L5.39 8.25L3.39 6.17L6.17 3.39L8.25 5.39z", fill: dot(12, 12, 3.7) },
    palette: { dim: "M12 2a10 10 0 0 0 0 20c1.5 0 2.2-1 2.2-2.1 0-1.5-1-1.8-1-3 0-1 .8-1.7 1.9-1.7H18a4 4 0 0 0 4-4C22 6 17.5 2 12 2z", fill: dot(6.6, 11.6, 1.6) + dot(9, 7, 1.6) + dot(14.2, 6.2, 1.6) + dot(18, 10, 1.6) },
    image: { dim: box(2.5, 3.5, 19, 17, 3), fill: `${dot(8, 8.8, 2)}M3.1 19l4.9-5a1.5 1.5 0 0 1 2.1 0l1.8 1.8 3-3.2a1.5 1.5 0 0 1 2.2 0l4.4 4.7v.2a3 3 0 0 1-3 3h-13A3 3 0 0 1 3.1 19z` },
    "image-up": { ...SMALL_PHOTO, line: "M19.8 9V2.5M16.9 5.2l2.9-2.9 2.9 2.9" },
    "image-plus": { ...SMALL_PHOTO, line: "M19.5 2v6.5M16.25 5.25h6.5" },
    "image-minus": { ...SMALL_PHOTO, line: "M16.25 5.25h6.5" },
    folder: { dim: "M2 6a2.5 2.5 0 0 1 2.5-2.5h4L11 6h7A2.5 2.5 0 0 1 20.5 8.5V9H7a3 3 0 0 0-2.8 2.1L2 18z", fill: "M7.3 10.5h14a1 1 0 0 1 1 1.3L20 19.2a2 2 0 0 1-1.9 1.3H3.7a1 1 0 0 1-1-1.3l2.7-7.4a2 2 0 0 1 1.9-1.3z" },
    pin: { dimLine: "M12 15.5v6", fill: PIN },
    "pin-off": { dimLine: "M12 15.5v6", fill: PIN, line: "M4 3 20 20" },
    trash: { dim: "M5.2 8.7h13.6l-.9 11a2.3 2.3 0 0 1-2.3 2.1H8.4a2.3 2.3 0 0 1-2.3-2.1z", fill: box(3.5, 4.2, 17, 2.9, 1.4) + box(9, 2, 6, 3.4, 1.2) },
    sparkles: { dim: "M18.5 2.5c.4 2.3 1.2 3.1 3.5 3.5-2.3.4-3.1 1.2-3.5 3.5-.4-2.3-1.2-3.1-3.5-3.5 2.3-.4 3.1-1.2 3.5-3.5zM18.5 15c.3 1.9 1 2.6 3 3-2 .4-2.7 1.1-3 3-.3-1.9-1-2.6-3-3 2-.4 2.7-1.1 3-3z", fill: "M9.8 3.5c1 5.3 2.7 7 8 8-5.3 1-7 2.7-8 8-1-5.3-2.7-7-8-8 5.3-1 7-2.7 8-8z" },

    // Exam paper tools
    highlighter: { dim: "M8.4 11.2l4.7 4.7-2.3 2.3H5.4l-1.2-1.2z", fill: "M9.6 10l4.7 4.7 6.6-6.8a1.7 1.7 0 0 0 0-2.4L18.7 3.3a1.7 1.7 0 0 0-2.4 0z", line: "M3.5 21.5h17", width: 1.8 },
    eraser: { dim: "M8.2 9.6l7.2 7.2-3.1 3.1H7.6l-4.5-4.5a2 2 0 0 1 0-2.8z", fill: "M9.3 8.5l4.7-4.7a2 2 0 0 1 2.9 0l4.3 4.3a2 2 0 0 1 0 2.9l-4.7 4.7z", line: "M7 21.5h13.5", width: 1.8 },
    hand: { dim: "M5.7 12h13.6v3a6.5 6.5 0 0 1-6.5 6.5h-.8a7 7 0 0 1-5-2.1l-3.7-3.9a1.5 1.5 0 0 1 2.2-2z", line: "M7.1 11.5v-5M10.7 11V4M14.3 11V4.5M17.9 12V7.5", width: 2.7 },
    undo: { dimLine: "M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3", line: "M8.7 5.2 4.3 9.5l4.4 4.3", width: 2.3 },
    redo: { dimLine: "M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3", line: "m15.3 5.2 4.4 4.3-4.4 4.3", width: 2.3 },
    sliders: { dimLine: "M3 7h18M3 17h18", fill: dot(15.5, 7, 3.1) + dot(8.5, 17, 3.1), width: 2.3 },
    "file-up": { dim: FILE, fill: FOLD, line: "M12 18.5v-6.5M9 14.7l3-3 3 3" },

    // States
    alert: { dim: DISC, line: "M12 7v6M12 16.8v.01", width: 2.4 },
    warning: { dim: "M10.3 3.6a2 2 0 0 1 3.4 0l8.2 14.2a2 2 0 0 1-1.7 3H3.8a2 2 0 0 1-1.7-3z", line: "M12 9v4.5M12 17v.01", width: 2.3 },
    "shield-alert": { dim: SHIELD, line: "M12 7.3v5M12 16.2v.01", width: 2.3 },
    "circle-check": { dim: DISC, line: "m7.5 12.3 3.1 3.1 5.9-6.3", width: 2.4 },
    loader: { dimLine: dot(12, 12, 8.5), line: "M12 3.5a8.5 8.5 0 0 1 8.5 8.5", width: 2.6 },

    // Small controls
    check: { line: "m5 12.7 4.6 4.5L19 7.2", width: 2.5 },
    close: { line: "M6 6l12 12M18 6 6 18", width: 2.3 },
    plus: { line: "M12 5v14M5 12h14", width: 2.4 },
    minus: { line: "M5 12h14", width: 2.4 },
    right: { line: "m9.5 5.5 6.5 6.5-6.5 6.5", width: 2.2 },
    left: { line: "M14.5 5.5 8 12l6.5 6.5", width: 2.2 },
    down: { line: "m5.5 9.2 6.5 6.5 6.5-6.5", width: 2.2 },
    up: { line: "m5.5 14.8 6.5-6.5 6.5 6.5", width: 2.2 },
    "arrow-right": { dimLine: "M4 12h15", line: "m13 6 6 6-6 6", width: 2.3 },
    "arrow-left": { dimLine: "M20 12H5", line: "m11 6-6 6 6 6", width: 2.3 },
    refresh: { dimLine: "M3.8 12.5a8.2 8.2 0 0 0 14.7 4.3M18.7 21.3v-4.6h-4.6", line: "M20.2 11.5A8.2 8.2 0 0 0 5.5 7.2M5.3 2.7v4.6h4.6", width: 2.2 },
    spark: { line: "M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7", width: 2.1 },
  };

  // One meaning, one icon: other names in use point at the shape above.
  const ALIASES = {
    "calendar-days": "calendar", "clipboard-list": "clipboard", "bar-chart-3": "chart", "book-open-check": "book-check",
    "code-2": "code", languages: "globe", "credit-card": "card", "message-circle-heart": "talk", "heart-pulse": "pulse",
    "flask-conical": "flask", smartphone: "mobile", "external-link": "external", "link-2": "link", "key-round": "key",
    "user-round": "user", "user-round-cog": "user-cog", "triangle-alert": "warning", "circle-alert": "alert",
    "loader-2": "loader", "loader-circle": "loader", "refresh-cw": "refresh", "rotate-cw": "refresh", "folder-open": "folder",
    "trash-2": "trash", x: "close", arrow: "arrow-right", logout: "log-out", homework: "pencil", exam: "file-check",
    "chevron-down": "down", "chevron-up": "up", "chevron-right": "right", "chevron-left": "left",
  };

  const resolve = (name) => (SHAPES[name] ? name : ALIASES[name]);
  const has = (name) => Boolean(resolve(name));

  function markup(name) {
    const { dim, fill, dimLine, line, width = 2 } = SHAPES[resolve(name) || "file"];
    const solid = (d, extra = "") => (d ? `<path fill="currentColor" stroke="none"${extra} d="${d}"/>` : "");
    const stroke = (d, extra = "") =>
      d ? `<path fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra} d="${d}"/>` : "";
    const faded = ' opacity=".45"';
    return solid(dim, faded) + stroke(dimLine, faded) + solid(fill) + stroke(line);
  }

  const templates = new Map();
  function create(name, className = "") {
    const key = resolve(name) || "file";
    let template = templates.get(key);
    if (!template) {
      const holder = document.createElement("span");
      holder.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${markup(key)}</svg>`;
      template = holder.firstChild;
      templates.set(key, template);
    }
    const svg = template.cloneNode(true);
    if (className) svg.setAttribute("class", className);
    return svg;
  }

  // Swaps every <i data-icon="name"> for its drawing, keeping its classes.
  function render(root) {
    for (const placeholder of (root || document).querySelectorAll("i[data-icon]")) {
      const svg = create(placeholder.dataset.icon, placeholder.className);
      if (placeholder.id) svg.id = placeholder.id;
      svg.setAttribute("data-icon", placeholder.dataset.icon);
      placeholder.replaceWith(svg);
    }
  }

  window.NutcIcons = { names: [...Object.keys(SHAPES), ...Object.keys(ALIASES)], has, markup, create, render };
})();
