/** Player names. */

/** Two people called "Player" in one lobby would be hard to tell apart on the scoreboard,
 *  so the second becomes "Player 2" (then "Player 3", ...). Names stay 16 characters or fewer. */
export function uniqueName(others: { name: string }[], name: string): string {
  const taken = new Set(others.map((m) => m.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const tag = ` ${n}`;
    const candidate = name.slice(0, 16 - tag.length).trimEnd() + tag;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
