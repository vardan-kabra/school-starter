// Candidate Pipeline: every applicant by stage, with their CV, recording and a stage changer.
// (Guided build 1 - this solution lives on the `finished` branch.)
App.register({
  id: "pipeline",
  title: "Pipeline",
  icon: "🗂️",
  async render(root, data) {
    const { h } = App;
    let candidates = await App.api.listCandidates();
    let openingFilter = App.store.get("pipelineOpening", "");
    let q = "";
    let selectedId = null;

    const board = h("div", {});
    const detail = h("div", {});

    const draw = () => {
      const rows = candidates.filter((c) => (!openingFilter || c.openingId === openingFilter) && (!q || c.name.toLowerCase().includes(q)));
      board.replaceChildren(
        h("div", { class: "board" },
          App.STAGES.map((stage) => {
            const inStage = rows.filter((c) => c.stage === stage);
            return h("div", { class: "column" },
              h("div", { class: "column-head" }, App.stageBadge(stage), h("span", { class: "muted" }, inStage.length)),
              inStage.map((c) =>
                h("div", { class: "cand" + (c.id === selectedId ? " selected" : ""), onclick: () => { selectedId = c.id; draw(); showDetail(c); } },
                  h("strong", {}, c.name),
                  h("div", { class: "muted" }, `${c.experienceYears} yrs · ${App.opening(c.openingId).subject}`),
                  h("div", { class: "muted" }, [c.cv ? "📄 CV" : "", c.recording ? "🎙️ intro" : "", c.ai && c.ai.screening ? `⭐ ${c.ai.screening.overall}` : ""].filter(Boolean).join("  "))
                )
              )
            );
          })
        )
      );
    };

    async function showDetail(c) {
      const cvUrl = await App.api.fileUrl(c.cv);
      const recUrl = await App.api.fileUrl(c.recording);
      const stageSelect = h("select", {
        onchange: async (e) => {
          const updated = await App.api.updateCandidate(c.id, { stage: e.target.value });
          candidates = candidates.map((x) => (x.id === c.id ? updated : x));
          draw();
          showDetail(updated);
        },
      }, App.STAGES.map((s) => h("option", { value: s, selected: s === c.stage }, s)));

      detail.replaceChildren(
        h("div", { class: "card" },
          h("div", { class: "page-header", style: { marginBottom: "12px" } },
            h("div", {}, h("h2", { style: { margin: 0 } }, c.name), h("p", { class: "muted" }, `${App.opening(c.openingId).title} · applied ${App.date(c.appliedOn)} via ${c.source || "Website"}`)),
            h("div", { class: "actions" }, h("span", { class: "muted", style: { alignSelf: "center" } }, "Stage"), stageSelect)
          ),
          h("div", { class: "grid grid-2" },
            h("dl", { class: "kv" },
              h("dt", {}, "Email"), h("dd", {}, c.email),
              h("dt", {}, "Phone"), h("dd", {}, c.phone || "—"),
              h("dt", {}, "Experience"), h("dd", {}, `${c.experienceYears} years`),
              h("dt", {}, "Qualification"), h("dd", {}, c.qualification || "—"),
              h("dt", {}, "B.Ed"), h("dd", {}, c.bEd ? "Yes" : "No"),
              h("dt", {}, "Current school"), h("dd", {}, c.currentSchool || "—"),
              h("dt", {}, "CV"), h("dd", {}, cvUrl ? h("a", { href: cvUrl, target: "_blank" }, "📄 " + c.cv.name) : "Not uploaded")
            ),
            h("div", {},
              recUrl ? h("div", { class: "field" }, h("label", {}, `Intro recording (${c.recording.seconds || "?"}s)`), h("audio", { controls: true, src: recUrl, style: { width: "100%" } })) : null,
              c.transcript ? h("div", { class: "field" }, h("label", {}, "Transcript"), h("p", {}, c.transcript)) : null,
              c.aboutMe ? h("div", { class: "field" }, h("label", {}, "About them"), h("p", {}, c.aboutMe)) : null
            )
          )
        )
      );
      detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    root.append(
      App.header("Pipeline", `${candidates.length} candidates`,
        h("input", { placeholder: "Search name…", oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }),
        h("select", { onchange: (e) => { openingFilter = e.target.value; App.store.set("pipelineOpening", openingFilter); draw(); } },
          h("option", { value: "" }, "All roles"),
          data.openings.map((o) => h("option", { value: o.id, selected: o.id === openingFilter }, o.title)))
      ),
      board,
      detail
    );
    draw();
  },
});
