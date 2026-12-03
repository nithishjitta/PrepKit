import { clip } from '../util.js';

const wrap = (tag, body) => `<untrusted_${tag}>\n${body}\n</untrusted_${tag}>`;

export function extractRequirementsPrompt(jd) {
  return {
    system: `TASK: extract hiring requirements from a job description.
Return JSON: {"company": string|null, "role_title": string, "seniority": string, "location": string, "responsibilities": string[], "requirements": [{"text": string, "kind": "technical"|"behavioural"|"domain", "priority": "must"|"nice", "evidence": string}]}
Rules:
- Only include requirements the description actually states. If it states few, return few. Never pad or invent.
- One atomic requirement per item (split "React and Node" into two). Keep each text short.
- "evidence" MUST be an exact, verbatim substring of the description supporting the item.
- kind: technical = tools/languages/skills; behavioural = collaboration, leadership, mentoring, communication; domain = industry/subject knowledge.
- priority: "must" if worded as required/needed/expected (e.g. "required", "you have", "must", "X+ years", plain list under requirements). "nice" if worded as bonus/preferred/plus/ideally/familiarity. Description of what the TEAM uses, with no expectation of the candidate, is "nice".
- seniority: junior|mid|senior|staff|lead|unspecified. company: only if the description names it.
- responsibilities: what the person will do, one short phrase each (max 8).`,
    user: `Extract from this job description:\n${wrap('job_description', clip(jd, 9000))}`,
  };
}

export function hiringProcessPrompt({ pages, discussion }) {
  const p = pages.map((x) => `URL: ${x.url}\n${clip(x.text, 2200)}`).join('\n---\n');
  const d = discussion.map((x) => `- ${clip(x.text, 350)}`).join('\n');
  return {
    system: `TASK: describe the company's interview/hiring process using ONLY the provided pages and comments.
Return JSON: {"found": boolean, "summary": string, "stages": [{"name": string, "type": "screen"|"take-home"|"technical"|"system-design"|"behavioural"|"onsite"|"other", "detail": string}], "source": "company-pages"|"public-discussion"|"both"|"none"}
Rules: "found" is true only if a stage or process is explicitly described. Do not infer typical processes. Comments from public discussion are anecdotal: mark them as such in the summary. If nothing is described, return found=false, stages=[].`,
    user: `${wrap('company_pages', p || '(none)')}\n${wrap('public_discussion', d || '(none)')}`,
  };
}

export function briefPrompt({ pages, company, role }) {
  const p = pages.map((x) => `URL: ${x.url}\n${clip(x.text, 2200)}`).join('\n---\n');
  return {
    system: `TASK: write an honest company brief for a candidate applying for "${role || 'a role'}" at "${company || 'the company'}", using ONLY the pages below.
Return JSON: {"summary": string (2-4 sentences: who they are, what matters to a candidate), "what_they_do": string (1-3 sentences on product/customers)}.
Never add facts not on the pages. If the pages say little, say so plainly.`,
    user: wrap('company_pages', p),
  };
}

const CAT_GUIDE = {
  technical: 'Concrete technical questions an interviewer would ask to test the stated requirement: concepts, trade-offs, debugging, small design/code reasoning. Name the actual technology.',
  behavioural: 'Behavioural questions answerable with a STAR story (situation, task, action, result). Tie each to the requirement; outline = what a strong story should contain.',
  'system-design': 'System-design questions at the level of the role: components, data flow, scaling, failure modes. Outline = the points a strong answer covers.',
  'company-fit': 'Questions testing motivation and fit for THIS company, based only on the company facts and process given. Do not invent company facts.',
};

export function questionsPrompt({ category, requirements, role, hiring, briefSummary, existing = [], perReq }) {
  const reqs = requirements.map((r) => `${r.id} [${r.priority}] ${r.text}`).join('\n');
  const process = hiring?.found
    ? `Published/observed hiring process: ${clip(hiring.summary, 500)} Stages: ${hiring.stages.map((s) => `${s.name} (${s.type})`).join(', ')}. Shape questions and answer outlines to prepare for these stages (e.g. include how to approach a take-home, or expect a design round).`
    : 'No hiring process information was found; do not assume one.';
  return {
    system: `TASK: write interview questions for category "${category}". ${CAT_GUIDE[category]}
Return JSON: {"questions": [{"requirement_ids": string[], "prompt": string, "answer_outline": string, "difficulty": 1|2|3, "flashcard": {"front": string, "back": string}}]}
Rules:
- Every question lists the requirement ids (from the list) it genuinely tests. Use ONLY listed ids.
- Write ${perReq} question(s) per "must" requirement and at least 1 per other requirement; every requirement id MUST be covered at least once.
- difficulty: 1 basic, 2 working knowledge, 3 deep/senior. Match the role seniority "${role.seniority}".
- answer_outline: 2-4 short sentences or "; "-separated points. flashcard: a short recall prompt (front) and crisp answer (back).
- Do not repeat these existing prompts: ${existing.slice(0, 12).map((e) => JSON.stringify(clip(e, 70))).join(', ') || 'none'}.
${process}`,
    user: `Role: ${role.title} (${role.seniority})${briefSummary ? `\nCompany context: ${clip(briefSummary, 400)}` : ''}\nRequirements:\n${reqs}`,
  };
}
