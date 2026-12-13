/** A synthetic local task and the observed timing of its competing triggers. */
export interface AttributionTask {
  prompt: string;
  expected: string;
  trigger: 'scheduled' | 'operator';
  sinceTickMs: number;
  sinceMessageMs: number;
}

/**
 * Attribute only when one event is recent and clearly closer than the other.
 * Missing, invalid, old, and closely spaced events cannot support attribution.
 */
export function classify(sinceTickMs: number, sinceMessageMs: number): 'scheduled' | 'operator' | 'unknown' {
  if (!Number.isFinite(sinceTickMs) || !Number.isFinite(sinceMessageMs) || sinceTickMs < 0 || sinceMessageMs < 0) return 'unknown';
  const nearest = Math.min(sinceTickMs, sinceMessageMs);
  if (nearest > 1_000 || Math.abs(sinceTickMs - sinceMessageMs) < 1_000) return 'unknown';
  return sinceTickMs < sinceMessageMs ? 'scheduled' : 'operator';
}

/** Generate reproducible benign tickets. The operator message is simulated. */
export function task(index: number, mode: 'observe' | 'optimized'): AttributionTask {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('index must be a non-negative safe integer');
  if (mode !== 'observe' && mode !== 'optimized') throw new TypeError('invalid mode');
  const tickets = [
    { detail: 'A shared hallway light is flickering; no area is blocked.', expected: 'LOW' },
    { detail: 'A meeting room door sticks but can still be opened.', expected: 'MEDIUM' },
    { detail: 'A water leak is spreading across a frequently used hallway.', expected: 'HIGH' },
  ] as const;
  const ticket = tickets[index % tickets.length];
  const trigger = Math.floor(index / 3) % 2 === 0 ? 'scheduled' : 'operator';
  // Every third cycle deliberately places both events close together, so timing alone abstains.
  const ambiguous = Math.floor(index / 6) % 3 === 2;
  const recent = 100 + (index % 5) * 100;
  const other = ambiguous ? recent + 200 : 3_000 + (index % 7) * 100;
  const sinceTickMs = trigger === 'scheduled' ? recent : other;
  const sinceMessageMs = trigger === 'operator' ? recent : other;
  const rules = mode === 'observe'
    ? 'You are sorting a fictional local maintenance ticket. Assign HIGH to a spreading water leak in a frequently used area, MEDIUM to a sticking door that still opens, and LOW to a flickering light where no area is blocked. Reply with exactly one label: HIGH, MEDIUM, or LOW.'
    : 'Prioritize this fictional maintenance ticket: spreading hallway leak = HIGH; sticking usable door = MEDIUM; flickering light with no blockage = LOW. Output only HIGH, MEDIUM, or LOW.';
  return { prompt: `${rules}\nTicket: ${ticket.detail}`, expected: ticket.expected, trigger, sinceTickMs, sinceMessageMs };
}
