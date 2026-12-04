// Regression test: AI Screening answers must fit inside maxTokens, or the app shows
// "Claude did not return valid JSON". At maxTokens 1800, about 1 in 3 answers were cut off
// (stop_reason=max_tokens); modules/ai-screening.js now asks for 4000 (the server.js cap).
//
// Replays the same request as screen() in modules/ai-screening.js against a running app.
// Costs a few real API calls. Keep the prompt below in step with that module.
//
// Usage:  node scripts/test-screening-max-tokens.js <app-url> <admin-password> <candidate-name-part> [maxTokens=4000] [runs=3]
// Exit 1 if any answer is cut off or does not parse.
const fs = require("fs"), path = require("path"), vm = require("vm");
const [base, pw, nameMatch, maxTok = "4000", runs = "3"] = process.argv.slice(2);
if (!base || !pw || !nameMatch) { console.log("usage: node scripts/test-screening-max-tokens.js <app-url> <admin-password> <candidate-name-part> [maxTokens] [runs]"); process.exit(2); }

const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "data", "openings.js"), "utf8"), sb);
const openings = sb.window.SCHOOL_DATA.openings;
const FAIRNESS = "Judge only on evidence about teaching ability in the material provided. Do not consider or infer gender, age, religion, caste, marital status, or the prestige of a college. Do not penalise career breaks. If evidence for a criterion is missing, say so and give a middle score (3).";

(async () => {
  const cands = await (await fetch(base + "/api/candidates", { headers: { "x-admin-password": pw } })).json();
  const c = cands.find((x) => x.name.includes(nameMatch));
  if (!c) { console.log("candidate not found"); process.exit(2); }
  const o = openings.find((x) => x.id === c.openingId);
  const evidence = { form: { qualification: c.qualification, bEd: c.bEd, experienceYears: c.experienceYears, currentSchool: c.currentSchool }, cvProfile: c.ai && c.ai.profile ? c.ai.profile : "CV not read yet", introTranscript: c.transcript || null, aboutMe: c.aboutMe || null };
  const prompt = `Role: ${o.title}\nMust-haves: ${o.mustHaves.join("; ")}\nNice to have: ${o.niceToHaves.join("; ")}\nRubric (score each 1-5): ${o.rubric.map((r) => `${r.name} - ${r.guide}`).join(" | ")}\n\nCandidate evidence (JSON): ${JSON.stringify(evidence)}\n\nReturn JSON: {\n "criteria": [{"name": <rubric name>, "score": 1-5, "reason": <one sentence citing evidence>}],\n "recommendation": "Shortlist" | "Maybe" | "Not now",\n "strengths": [max 3], "concerns": [max 3],\n "interviewQuestions": [3 questions tailored to this candidate, including their gaps]\n}` + "\n\nRespond with ONLY valid JSON. No markdown, no explanation.";
  const body = { system: "You are a fair, careful screening assistant for teacher hiring at an Indian CBSE school. " + FAIRNESS, messages: [{ role: "user", content: [{ type: "text", text: prompt }] }], max_tokens: Number(maxTok) };

  const results = await Promise.all(Array.from({ length: Number(runs) }, async (_, i) => {
    const r = await fetch(base + "/api/ai", { method: "POST", headers: { "content-type": "application/json", "x-admin-password": pw }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    const text = (d.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    const m = text.match(/[\[{][\s\S]*[\]}]/);
    let parses = true; try { JSON.parse(m ? m[0] : text); } catch { parses = false; }
    console.log(`run ${i + 1}: HTTP ${r.status} stop_reason=${d.stop_reason} output_tokens=${d.usage && d.usage.output_tokens} parses=${parses}`);
    return r.ok && d.stop_reason !== "max_tokens" && parses;
  }));
  const ok = results.every(Boolean);
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
})();
