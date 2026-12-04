// AI Screening: Claude reads each CV and scores candidates against the role's rubric.
// Scores are advice for a human, never an automatic decision.
// (Guided build 2 - this solution lives on the `finished` branch.)
App.register({
  id: "ai-screening",
  title: "AI Screening",
  icon: "✨",
  async render(root, data) {
    const { h } = App;
    let candidates = await App.api.listCandidates();
    let openingId = App.store.get("screeningOpening", data.openings[0].id);
    const list = h("div", {});
    const detail = h("div", {});
    const status = h("div", {});

    const FAIRNESS = "Judge only on evidence about teaching ability in the material provided. Do not consider or infer gender, age, religion, caste, marital status, or the prestige of a college. Do not penalise career breaks. If evidence for a criterion is missing, say so and give a middle score (3).";

    // 1) Resume reader: CV PDF -> structured profile
    async function readCv(c) {
      if (!c.cv) throw new Error(`${c.name} has no CV uploaded.`);
      const pdf = await App.api.fileBase64(c.cv);
      const profile = await App.ai({
        pdf,
        json: true,
        system: "You extract facts from teacher CVs for an Indian K-12 school. Never invent facts that are not in the document.",
        prompt: `Extract this teacher's CV into JSON with these keys:
name, highestDegree, bEd (true/false), totalYears (number), subjects (array), classesTaught (text),
boards (array, e.g. CBSE, ICSE, GSEB), currentSchool, certifications (array), highlights (array, max 4, short),
gaps (array: missing information or things to clarify in interview), summary (one sentence).`,
      });
      return save(c, { profile });
    }

    // 2) Screening: score against the rubric
    async function screen(c) {
      const o = App.opening(c.openingId);
      const evidence = {
        form: { qualification: c.qualification, bEd: c.bEd, experienceYears: c.experienceYears, currentSchool: c.currentSchool },
        cvProfile: c.ai && c.ai.profile ? c.ai.profile : "CV not read yet",
        introTranscript: c.transcript || null,
        aboutMe: c.aboutMe || null,
      };
      const result = await App.ai({
        json: true,
        // 4000 = the most server.js allows. Answers run ~1400-1800+ tokens; at 1800 some were cut off mid-JSON.
        maxTokens: 4000,
        system: "You are a fair, careful screening assistant for teacher hiring at an Indian CBSE school. " + FAIRNESS,
        prompt: `Role: ${o.title}
Must-haves: ${o.mustHaves.join("; ")}
Nice to have: ${o.niceToHaves.join("; ")}
Rubric (score each 1-5): ${o.rubric.map((r) => `${r.name} - ${r.guide}`).join(" | ")}

Candidate evidence (JSON): ${JSON.stringify(evidence)}

Return JSON: {
 "criteria": [{"name": <rubric name>, "score": 1-5, "reason": <one sentence citing evidence>}],
 "recommendation": "Shortlist" | "Maybe" | "Not now",
 "strengths": [max 3], "concerns": [max 3],
 "interviewQuestions": [3 questions tailored to this candidate, including their gaps]
}`,
      });
      // Work out the weighted score ourselves, so the maths is always right
      result.overall = Math.round(o.rubric.reduce((sum, r) => {
        const found = (result.criteria || []).find((x) => x.name.toLowerCase() === r.name.toLowerCase());
        return sum + ((found ? Number(found.score) : 3) / 5) * r.weight;
      }, 0));
      return save(c, { screening: result });
    }

    async function save(c, aiPatch) {
      const updated = await App.api.updateCandidate(c.id, { ai: { ...(c.ai || {}), ...aiPatch, updatedAt: new Date().toISOString() } });
      candidates = candidates.map((x) => (x.id === c.id ? updated : x));
      return updated;
    }

    // One AI request at a time: a double click used to send two (paid) requests and could show an error next to a good result.
    let busy = false;
    async function run(label, fn, c) {
      if (busy) return;
      busy = true;
      list.querySelectorAll("button").forEach((b) => (b.disabled = true));
      status.replaceChildren(App.notice(`${label} for ${c.name}…`));
      try {
        const updated = await fn(c);
        status.replaceChildren(App.notice(`Done: ${label.toLowerCase()} for ${c.name}.`, "green"));
        showDetail(updated);
      } catch (err) {
        status.replaceChildren(App.notice(err.message, "red"));
      } finally {
        busy = false;
        draw(); // redraws the buttons, enabled again
      }
    }

    const recColor = { Shortlist: "green", Maybe: "amber", "Not now": "red" };

    function draw() {
      const rows = candidates.filter((c) => c.openingId === openingId && c.stage !== "Rejected")
        .sort((a, b) => ((b.ai?.screening?.overall ?? -1) - (a.ai?.screening?.overall ?? -1)));
      list.replaceChildren(
        h("div", { class: "card" },
          App.table(
            [
              { label: "Candidate", value: (c) => h("strong", {}, c.name) },
              { label: "Stage", value: (c) => App.stageBadge(c.stage) },
              { label: "CV read", value: (c) => (c.ai?.profile ? "✅" : c.cv ? "—" : "no CV") },
              { label: "Score", value: (c) => (c.ai?.screening ? c.ai.screening.overall + "/100" : "—"), align: "right" },
              { label: "AI suggests", value: (c) => (c.ai?.screening ? App.badge(c.ai.screening.recommendation, recColor[c.ai.screening.recommendation]) : "—") },
              { label: "", value: (c) => h("div", { class: "actions" },
                  h("button", { disabled: !c.cv, onclick: (e) => { e.stopPropagation(); run("Reading CV", readCv, c); } }, "📄 Read CV"),
                  h("button", { class: "primary", onclick: (e) => { e.stopPropagation(); run("Screening", screen, c); } }, "✨ Screen")) },
            ],
            rows,
            { onRowClick: (c) => showDetail(c) }
          )
        )
      );
    }

    function showDetail(c) {
      const p = c.ai?.profile, s = c.ai?.screening;
      detail.replaceChildren(
        h("div", { class: "grid grid-2" },
          h("div", { class: "card" },
            h("h2", {}, `CV profile: ${c.name}`),
            p ? h("div", {},
              h("p", {}, p.summary),
              h("dl", { class: "kv" },
                h("dt", {}, "Degree"), h("dd", {}, p.highestDegree || "—"),
                h("dt", {}, "B.Ed"), h("dd", {}, p.bEd ? "Yes" : "No"),
                h("dt", {}, "Experience"), h("dd", {}, (p.totalYears ?? "?") + " years"),
                h("dt", {}, "Classes"), h("dd", {}, p.classesTaught || "—"),
                h("dt", {}, "Boards"), h("dd", {}, (p.boards || []).join(", ") || "—"),
                h("dt", {}, "Highlights"), h("dd", {}, h("ul", { style: { margin: 0, paddingLeft: "18px" } }, (p.highlights || []).map((x) => h("li", {}, x)))),
                h("dt", {}, "To clarify"), h("dd", {}, (p.gaps || []).join("; ") || "—")
              )) : h("p", { class: "empty" }, c.cv ? "Click “Read CV” to extract the CV." : "No CV uploaded.")
          ),
          h("div", { class: "card" },
            h("h2", {}, s ? `Screening: ${s.overall}/100 · ` : "Screening", s ? App.badge(s.recommendation, recColor[s.recommendation]) : ""),
            s ? h("div", {},
              App.table(
                [
                  { label: "Criterion", value: (x) => x.name },
                  { label: "Score", value: (x) => "★".repeat(x.score) + "☆".repeat(5 - x.score) },
                  { label: "Why", value: (x) => h("span", { style: { whiteSpace: "normal" } }, x.reason) },
                ],
                s.criteria || []
              ),
              h("p", { style: { marginTop: "10px" } }, h("strong", {}, "Strengths: "), (s.strengths || []).join("; ")),
              h("p", {}, h("strong", {}, "Concerns: "), (s.concerns || []).join("; ")),
              h("strong", {}, "Interview questions"),
              h("ol", {}, (s.interviewQuestions || []).map((x) => h("li", {}, x))),
              h("p", { class: "muted" }, "AI suggestions only. A person makes every decision.")
            ) : h("p", { class: "empty" }, "Click “Screen” to score against the rubric.")
          )
        )
      );
    }

    root.append(
      App.header("AI Screening", "Claude reads CVs and scores against the role's rubric",
        h("select", { onchange: (e) => { openingId = e.target.value; App.store.set("screeningOpening", openingId); detail.replaceChildren(); draw(); } },
          data.openings.map((o) => h("option", { value: o.id, selected: o.id === openingId }, o.title)))
      ),
      App.notice("AI scores are suggestions to help you prioritise. Read the reasons, and make the decision yourself.", "blue"),
      status,
      list,
      detail
    );
    draw();
  },
});
