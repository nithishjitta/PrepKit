/** Minimal RFC 9309 robots.txt parser/matcher. */
export function parseRobots(body, agent = 'prepkitbot') {
  const groups = [];
  let cur = null; let lastWasAgent = false;
  for (const raw of String(body).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':'); if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase(); const val = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [], delay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true;
    } else if (cur && (key === 'allow' || key === 'disallow')) {
      cur.rules.push({ allow: key === 'allow', path: val }); lastWasAgent = false;
    } else if (cur && key === 'crawl-delay') { const d = Number(val); if (Number.isFinite(d)) cur.delay = d; lastWasAgent = false; }
    else lastWasAgent = false;
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes('*'));
  return { rules: chosen.flatMap((g) => g.rules), crawlDelay: chosen.map((g) => g.delay).find((d) => d != null) ?? null };
}

function toRegex(pattern) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Longest matching rule wins; allow wins ties. Empty Disallow means allow. */
export function isAllowed(robots, pathWithQuery) {
  let best = null;
  for (const r of robots.rules) {
    if (!r.path) continue;
    if (toRegex(r.path).test(pathWithQuery)) {
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
    }
  }
  return best ? best.allow : true;
}
