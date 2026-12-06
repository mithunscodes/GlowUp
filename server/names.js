// One check for every ENS name the server accepts: lower case, ending in .eth,
// letters, digits and hyphens only, each label 1-63 long, and 255 in all.
const LABEL = /^[a-z0-9-]{1,63}$/;

export function cleanName(raw) {
  const name = String(raw ?? '').trim().toLowerCase();
  if (!name || name.length > 255 || !name.endsWith('.eth')) return null;
  const labels = name.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  return name;
}
