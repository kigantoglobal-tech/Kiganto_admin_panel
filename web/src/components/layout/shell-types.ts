/**
 * What the shell shows about the signed-in person: only these fields cross
 * to the browser, not the whole me() row.
 */
export interface ShellPerson {
  name: string;
  /** The role as docs/04 §1 names it, e.g. "Head of Sales". */
  roleLabel: string;
  initials: string;
  email: string;
}

/** "Asha Test" -> "AT", "Nikhil" -> "NI". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
