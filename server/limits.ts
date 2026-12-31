import { LIMITS } from './config.js';
import { ToolError } from './errors.js';

// Counts points per visitor and for everyone, in this server copy's memory.
// Vercel can run more than one copy, and a new copy starts from zero, so this
// slows a stranger down but is not a hard cap. A Vercel Firewall rule sits in front
// (docs/REBUILD_PLAN.md); the hard cap is the prepaid balance with auto-reload off.
interface Window { start: number; points: number }
const visitors = new Map<string, Window>();
let total: Window = { start: 0, points: 0 };

export function spend(visitor: string, points: number, now = Date.now()) {
  const fresh = (w?: Window): Window => (w && now - w.start < LIMITS.windowMs ? w : { start: now, points: 0 });
  const mine = fresh(visitors.get(visitor));
  total = fresh(total);
  if (mine.points + points > LIMITS.visitorPoints) throw new ToolError('too_many_requests', 'visitor limit');
  if (total.points + points > LIMITS.totalPoints) throw new ToolError('too_many_requests', 'site limit', 'The site is getting many requests right now. Please wait a few minutes and try again.');
  mine.points += points;
  total.points += points;
  visitors.set(visitor, mine);
  if (visitors.size > 5_000) for (const [k, w] of visitors) if (now - w.start >= LIMITS.windowMs) visitors.delete(k);
}

export const resetLimits = () => { visitors.clear(); total = { start: 0, points: 0 }; };
