// A profile picture for an agent that has none: a glowing ring drawn from a hash
// of its ENS name. The same name always gets the same picture, and no text from
// the name or anywhere else goes into the SVG, so there is nothing to inject.
// Returned as a data: URI, which ENSIP-12 allows in the avatar record.
import { keccak256, stringToBytes } from 'viem';

export function avatarSvg(name) {
  const seed = keccak256(stringToBytes(String(name ?? '').trim().toLowerCase())).slice(2);
  const byte = (i) => parseInt(seed.slice(i * 2, i * 2 + 2), 16);
  const hue = 28 + (byte(0) % 24); // amber to gold
  const accent = (hue + 150 + (byte(1) % 60)) % 360; // a cool contrast for the inner pattern
  const ring = 3 + (byte(2) % 6); // ring thickness
  const dots = 5 + (byte(3) % 7); // points of the inner pattern
  const inner = 10 + (byte(4) % 9); // radius of the inner pattern
  const turn = byte(5) % 360;
  const pattern = byte(6) % 3;
  const r1 = (n) => Math.round(n * 10) / 10;

  let shapes = '';
  for (let i = 0; i < dots; i++) {
    const a = ((turn + (360 / dots) * i) * Math.PI) / 180;
    const x = r1(48 + inner * Math.cos(a));
    const y = r1(48 + inner * Math.sin(a));
    if (pattern === 0) shapes += `<circle cx="${x}" cy="${y}" r="${r1(1.5 + (byte(7 + i) % 3) / 2)}"/>`;
    else if (pattern === 1) shapes += `<line x1="48" y1="48" x2="${x}" y2="${y}"/>`;
    else shapes += `<circle cx="${x}" cy="${y}" r="${r1(inner / 2.2)}" fill="none"/>`;
  }
  const stroke = pattern === 0 ? '' : ` stroke="hsl(${accent} 70% 70%)" stroke-width="1.2" stroke-opacity=".8"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">`
    + `<defs><radialGradient id="g"><stop offset="0" stop-color="hsl(${hue} 100% 60%)" stop-opacity=".55"/><stop offset="1" stop-color="#08070a" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="96" height="96" fill="#08070a"/><circle cx="48" cy="48" r="46" fill="url(#g)"/>`
    + `<circle cx="48" cy="48" r="30" fill="none" stroke="hsl(${hue} 100% 62%)" stroke-width="${ring}"/>`
    + `<circle cx="48" cy="48" r="30" fill="none" stroke="hsl(${hue} 100% 88%)" stroke-width="${r1(ring / 3)}"/>`
    + `<g fill="hsl(${accent} 70% 70%)"${stroke}>${shapes}</g></svg>`;
}

export function avatarDataUri(name) {
  return `data:image/svg+xml;base64,${btoa(avatarSvg(name))}`;
}
