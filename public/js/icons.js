// Inline stroke icons from the design (2px, round caps). Never emoji (design.md).

function stroke(size, paths, width = 2) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const icons = {
  target: (size = 26, width = 2) => stroke(size, '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1"></circle>', width),
  back: (size = 22) => stroke(size, '<path d="M19 12H5M11 6l-6 6 6 6"></path>'),
  calendar: (size = 18) => stroke(size, '<rect x="3.5" y="5" width="17" height="15" rx="2"></rect><path d="M3.5 10h17M8 3v4M16 3v4"></path>'),
  flag: (size = 18) => stroke(size, '<path d="M5 21V4M5 4h11l-2 4 2 4H5"></path>'),
  people: (size = 20) => stroke(size, '<circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20a6.5 6.5 0 0 1 13 0"></path><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"></path>'),
  plus: (size = 22, width = 2.2) => stroke(size, '<path d="M12 5v14M5 12h14"></path>', width),
  check: (size = 18, width = 2.4) => stroke(size, '<path d="M5 12.5l4.5 4.5L19 7.5"></path>', width),
  grip: (size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"></path></svg>`,
  list: (size = 28) => stroke(size, '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"></path>'),
  clock: (size = 20) => stroke(size, '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>'),
  sparkle: (size = 14) => stroke(size, '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"></path>'),
  mail: (size = 28) => stroke(size, '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 7l9 6 9-6"></path>'),
  mailOff: (size = 28) => stroke(size, '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 7l9 6 9-6"></path><path d="M2 2l20 20"></path>'),
  lock: (size = 18) => stroke(size, '<rect x="4.5" y="10.5" width="15" height="10" rx="2"></rect><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"></path>'),
  alert: (size = 18) => stroke(size, '<path d="M10.3 3.9L2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><path d="M12 9v4M12 17h.01"></path>', 2.2),
  errorCircle: (size = 16) => stroke(size, '<circle cx="12" cy="12" r="9"></circle><path d="M12 8v4.5M12 16h.01"></path>'),
  cloudOff: (size = 30) => stroke(size, '<path d="M3 3l18 18"></path><path d="M8.5 6.3A6 6 0 0 1 17.7 10H18a4 4 0 0 1 2.4 7.2M17 19H7a5 5 0 0 1-2.6-9.3"></path>'),
  refresh: (size = 18) => stroke(size, '<path d="M20 11a8 8 0 1 0-2.3 5.7"></path><path d="M20 4v7h-7"></path>', 2.2),
  linkOff: (size = 28) => stroke(size, '<path d="M9 15l6-6"></path><path d="M10.5 6.5l1.8-1.8a4 4 0 0 1 5.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 0 1-5.7-5.7l1.8-1.8"></path>'),
  sun: (size = 18) => stroke(size, '<circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"></path>'),
  moon: (size = 18) => stroke(size, '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"></path>'),
  phone: (size = 20) => stroke(size, '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"></rect><path d="M11 18h2"></path>'),
  gear: (size = 18) => stroke(size, '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"></path>'),
  trash: (size = 18) => stroke(size, '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path>'),
};

export const spinnerRing = `<svg class="spinner-ring" width="104" height="104" viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="48" fill="none" stroke="var(--border)" stroke-width="4"></circle><path d="M52 4a48 48 0 0 1 48 48" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"></path></svg>`;
