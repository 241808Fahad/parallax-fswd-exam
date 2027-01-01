import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useSelector, useDispatch } from "react-redux";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Navigate,
  useSearchParams,
} from "react-router-dom";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";

const desk = createSlice({
  name: "stage",
  initialState: { show: null, events: [], score: null, analysis: null },
  reducers: { load: (s, a) => ({ ...s, ...a.payload }) },
});
const store = configureStore({ reducer: desk.reducer });
const letters = ["A", "B", "C", "D"];
const screenNames = ["East", "West", "Roof", "Fourth wall"];

function Grid({
  name,
  pixels,
  width = 3,
  height = 2,
  ghost = [],
  offset = 0,
  cells,
  onPixelClick,
  highlight = [],
}) {
  return (
    <article>
      <h3>{name}</h3>
      <div
        className="pixels"
        style={{ gridTemplateColumns: "repeat(" + width + ",1fr)" }}
      >
        {Array.from({ length: width * height }, (_, i) => {
          const p = i + offset,
            hit = pixels.includes(p),
            hi = highlight.includes(p);
          return (
            <span
              key={i}
              onClick={onPixelClick ? () => onPixelClick(p, hit) : undefined}
              role={onPixelClick ? "button" : undefined}
              tabIndex={onPixelClick ? 0 : undefined}
              className={
                (hit ? "occupied " : "") +
                (ghost.includes(p) ? "guide " : "") +
                (hi ? "ray-hit " : "")
              }
              title={"Pixel " + p}
            >
              {hit && cells ? letters[cells.indexOf(p)] : p}
            </span>
          );
        })}
      </div>
    </article>
  );
}

function Studio() {
  const dispatch = useDispatch();
  const { show: s, events, score, analysis } = useSelector((x) => x);
  const [searchParams, setSearchParams] = useSearchParams();

  const [role, R] = useState("director");
  const [pass, P] = useState("");
  const [id, I] = useState(searchParams.get("show") || "night");
  const [token, T] = useState("");
  const [error, E] = useState("");
  const [status, S] = useState("idle"); // idle | pending | accepted | refused | offline | expired
  const [at, A] = useState(searchParams.get("at") || "");
  const [target, D] = useState("");
  const [stallPreview, SP] = useState(-1);
  const [preview, V] = useState(null);
  const [plan, F] = useState(null);
  const [exactPlan, EP] = useState(null);
  const [verifyRes, VR] = useState(null);
  const [placements, PL] = useState(null);
  const [validation, VL] = useState(null);
  const [caretaker, CT] = useState(null);
  const [visReport, VIS] = useState(null);
  const [compareRes, CMP] = useState(null);
  const [rayInfo, RI] = useState(null);
  const [cubeInfo, CI] = useState(null);
  const [busy, B] = useState(false);

  const path = "api/show/" + id;
  const query = at === "" ? "" : "?at=" + at;

  function syncUrl(nextShow, nextAt) {
    const p = {};
    if (nextShow) p.show = nextShow;
    if (nextAt !== "") p.at = String(nextAt);
    setSearchParams(p, { replace: true });
  }

  async function api(url, body) {
    let res;
    try {
      res = await fetch("/" + url, {
        method: body ? "POST" : "GET",
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      S("offline");
      throw Error("Network offline — unable to reach server.");
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) {
      S("expired");
      T("");
      throw Error("Session expired. Please sign in again.");
    }
    if (!res.ok) {
      throw Error(
        Array.isArray(data.message)
          ? data.message.join("; ")
          : data.message || String(res.status),
      );
    }
    return data;
  }

  async function run(fn, isCommand = false) {
    B(true);
    E("");
    if (isCommand) S("pending");
    try {
      await fn();
      if (isCommand) S("accepted");
    } catch (e) {
      E(e.message);
      if (isCommand && status !== "offline" && status !== "expired")
        S("refused");
    } finally {
      B(false);
    }
  }

  async function refresh() {
    const [show, evs, sc, an] = await Promise.all([
      api(path + query),
      api(path + "/events"),
      api("api/score"),
      api(path + "/analysis" + query),
    ]);
    dispatch(desk.actions.load({ show, events: evs, score: sc, analysis: an }));
    if (status === "offline") S("idle");
  }

  useEffect(() => {
    if (!token) return;
    run(refresh);
    const t = setInterval(() => {
      refresh().catch((e) => E(e.message));
    }, 5000);
    return () => clearInterval(t);
  }, [token, at, id]);

  const move = () => {
    const trimmed = target.trim();
    if (!trimmed) return s ? [...s.cells] : [];
    return trimmed.split(/[ ,]+/).map(Number);
  };

  const commit = (action, extra = {}) =>
    run(async () => {
      await api(path, {
        action,
        key: crypto.randomUUID(),
        version: s.version,
        ...extra,
      });
      V(null);
      F(null);
      RI(null);
      CI(null);
      await refresh();
    }, true);

  function signOut() {
    T("");
    P("");
    E("");
    S("idle");
    V(null);
    F(null);
    EP(null);
    VR(null);
  }

  if (!token)
    return (
      <main className="login">
        <div className="brand">PARALLAX / 04</div>
        <h1>Shadow studio</h1>
        {status === "expired" && (
          <p className="badge-status refused">Session expired</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const data = await api("login", { name: role, password: pass });
              T(data.token);
              P("");
              S("idle");
              syncUrl(id, at);
            });
          }}
        >
          <label>
            Desk
            <select value={role} onChange={(e) => R(e.target.value)}>
              {["director", "operator", "critic"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Access phrase
            <input
              type="password"
              value={pass}
              onChange={(e) => P(e.target.value)}
              required
            />
          </label>
          <label>
            Show
            <input
              required
              pattern="[a-z0-9-]{1,40}"
              value={id}
              onChange={(e) => I(e.target.value)}
            />
          </label>
          <button>Enter studio</button>
        </form>
        <p role="alert">{error}</p>
      </main>
    );

  if (!s || !score) return <main>{error || "Opening stage…"}</main>;

  const qs = "?show=" + encodeURIComponent(id) + (at !== "" ? "&at=" + at : "");

  return (
    <main>
      <header>
        <b className="brand">PARALLAX / {id}</b>
        <nav className="nav-links" aria-label="Studio views">
          <NavLink to={"/stage" + qs}>Stage</NavLink>
          <NavLink to={"/score" + qs}>Score &amp; Caretaker</NavLink>
          <NavLink to={"/policy" + qs}>Policy &amp; Lighting</NavLink>
          <NavLink to={"/journal" + qs}>Journal</NavLink>
        </nav>
        <span>
          <span className={"badge-status " + status}>{status}</span>{" "}
          <strong>{role}</strong> <button onClick={signOut}>Sign out</button>
        </span>
      </header>

      <h1>{score.title}</h1>
      <div className="rail">
        <strong>
          {s.phase} · v{s.version}
        </strong>
        <span>
          Beat {s.tick} / {score.haze.length}
        </span>
        <span>Energy {s.energy}</span>
        <span>Loss {s.loss}</span>
        <span>Stall {s.fault ? "used" : "available"}</span>
        {analysis && (
          <span>
            Moves {analysis.guaranteedAdmissibleCount} /{" "}
            {analysis.geometricallyPossibleCount}
          </span>
        )}
      </div>
      <p role="alert">{error}</p>

      <Routes>
        <Route path="/" element={<Navigate to={"/stage" + qs} replace />} />
        <Route
          path="/stage"
          element={
            <>
              <div className="views">
                {s.masks.map((m, i) => (
                  <Grid
                    key={i}
                    name={screenNames[i]}
                    pixels={m}
                    width={i === 3 ? 5 : 3}
                    height={i === 2 ? 3 : 2}
                    ghost={i === 3 ? score.seal : s.next?.masks[i]}
                    highlight={
                      cubeInfo && i < 3 ? [cubeInfo.cubePixels[i]] : []
                    }
                    onPixelClick={
                      i < 3
                        ? (px, hit) => {
                            if (!hit) {
                              RI(null);
                              return;
                            }
                            run(async () => {
                              const r = await api(
                                `${path}/ray?screen=${i}&pixel=${px}${
                                  at !== "" ? "&at=" + at : ""
                                }`,
                              );
                              RI({
                                screen: screenNames[i],
                                pixel: px,
                                cubes: r.cubes.map((c) => letters[c]),
                              });
                            });
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
              {rayInfo && (
                <p className="info-bar">
                  Ray {rayInfo.screen} pixel {rayInfo.pixel}: cubes{" "}
                  <strong>{rayInfo.cubes.join(", ")}</strong>
                </p>
              )}
              {analysis?.saltWall && (
                <p className="info-bar">
                  Salt wall · Fresh:{" "}
                  {analysis.saltWall.fresh.join(", ") || "none"} · Persisting:{" "}
                  {analysis.saltWall.persisting.join(", ") || "none"} · Both:{" "}
                  {analysis.saltWall.both.join(", ") || "none"} · Visible:{" "}
                  {analysis.saltWall.visibleImage.join(", ")}{" "}
                  {analysis.saltWall.breach ? "⚠ BREACH" : "✓ Clear"}
                </p>
              )}
              <div className="views">
                {[0, 1].map((z) => (
                  <Grid
                    key={z}
                    name={"Level " + z}
                    pixels={s.cells}
                    cells={s.cells}
                    height={3}
                    offset={9 * z}
                    ghost={score.blocked}
                    highlight={cubeInfo ? [s.cells[cubeInfo.cubeIndex]] : []}
                  />
                ))}
                <article>
                  <h3>Stage coordinates (click cube)</h3>
                  {s.cells.map((p, i) => (
                    <button
                      key={i}
                      className="cube-btn"
                      onClick={() =>
                        run(async () => {
                          CI(
                            await api(
                              `${path}/cube/${i}${at !== "" ? "?at=" + at : ""}`,
                            ),
                          );
                        })
                      }
                    >
                      {letters[i]} · cell {p} ({p % 3}, {Math.floor(p / 3) % 3},{" "}
                      {Math.floor(p / 9)})
                    </button>
                  ))}
                  {cubeInfo && (
                    <small>
                      Without {cubeInfo.label}: East [
                      {cubeInfo.remainingMasks[0].join(", ")}], West [
                      {cubeInfo.remainingMasks[1].join(", ")}], Roof [
                      {cubeInfo.remainingMasks[2].join(", ")}]
                    </small>
                  )}
                </article>
              </div>
              <section>
                <h2>Control desk</h2>
                <label>
                  Version
                  <select
                    value={at}
                    onChange={(e) => {
                      const val = e.target.value;
                      A(val);
                      syncUrl(id, val);
                      F(null);
                      V(null);
                    }}
                  >
                    <option value="">Live</option>
                    {[0, ...events.map((e) => e.version)].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                {at !== "" && (
                  <p className="info-bar">Pinned historical frame v{at}</p>
                )}
                <fieldset disabled={busy || at !== ""}>
                  {role === "director" && s.phase === "Dark" && (
                    <button onClick={() => commit("open")}>Open show</button>
                  )}
                  {s.phase === "Live" && s.tick < score.haze.length && (
                    <>
                      <label>
                        Target cells in label order
                        <input
                          placeholder={s.cells.join(", ")}
                          value={target}
                          onChange={(e) => D(e.target.value)}
                        />
                      </label>
                      <label>
                        Preview outcome
                        <select
                          value={stallPreview}
                          onChange={(e) => SP(Number(e.target.value))}
                        >
                          <option value={-1}>Full execution</option>
                          {s.cells.map((_, i) => (
                            <option key={i} value={i}>
                              Stall {letters[i]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        onClick={() =>
                          run(async () =>
                            V(
                              await api(path + "/check", {
                                target: move(),
                                stall: stallPreview,
                              }),
                            ),
                          )
                        }
                      >
                        Preview
                      </button>
                      {role === "director" && (
                        <button
                          onClick={() => commit("queue", { target: move() })}
                        >
                          Queue frame
                        </button>
                      )}
                      <button
                        onClick={() =>
                          run(async () => F(await api(path + "/plan")))
                        }
                      >
                        Calculate route
                      </button>
                    </>
                  )}
                  {s.phase === "Pending" && (
                    <>
                      <p>Queued · {s.pending.join(", ")}</p>
                      {role === "operator" &&
                        [
                          -1,
                          ...s.pending
                            .map((p, i) => i)
                            .filter(
                              (i) => s.pending[i] !== s.cells[i] && !s.fault,
                            ),
                        ].map((i) => (
                          <button
                            key={i}
                            onClick={() => commit("record", { stall: i })}
                          >
                            {i < 0 ? "All moved" : "Stall " + letters[i]}
                          </button>
                        ))}
                    </>
                  )}
                  {role === "director" &&
                    s.phase === "Live" &&
                    s.tick === score.haze.length && (
                      <button onClick={() => commit("submit")}>Submit</button>
                    )}
                  {role === "critic" && s.phase === "Review" && (
                    <button onClick={() => commit("publish")}>Publish</button>
                  )}
                </fieldset>
                {preview?.preview && (
                  <div className="info-bar">
                    <strong>
                      {preview.preview.allowed ? "Allowed" : "Refused"}
                    </strong>{" "}
                    {preview.preview.reason || ""} · Proposed [
                    {preview.preview.proposedCells.join(", ")}] · Realised [
                    {preview.preview.realisedCells.join(", ")}] · Moving [
                    {preview.preview.movingLabels.join(", ") || "none"}] ·
                    Visible wall [{preview.preview.visibleWall.join(", ")}]
                  </div>
                )}
                {plan && (
                  <div>
                    <p>{plan.states} states explored</p>
                    {plan.plan?.path.map((a, i) => (
                      <button key={i} onClick={() => D(a.join(","))}>
                        {a.join(" · ")}
                      </button>
                    )) || "No route"}
                  </div>
                )}
              </section>
            </>
          }
        />

        <Route
          path="/score"
          element={
            <section>
              <h2>Score validation, placements &amp; Caretaker</h2>
              <button
                onClick={() =>
                  run(async () => {
                    const [val, pl, ct] = await Promise.all([
                      api("api/score/validate"),
                      api("api/score/placements"),
                      api("api/caretaker"),
                    ]);
                    VL(val);
                    PL(pl);
                    CT(ct);
                  })
                }
              >
                Load score analysis
              </button>
              {validation && (
                <p className="info-bar">
                  Validation: {validation.valid ? "Valid" : "Invalid"}{" "}
                  {validation.errors.join("; ")}
                </p>
              )}
              {placements && (
                <div>
                  <h3>Cue Placements</h3>
                  {placements.map((c) => (
                    <p key={c.tick}>
                      Beat {c.tick}: {c.distinctSetsCount} distinct sets,{" "}
                      {c.distinctAssignmentsCount} labelled assignments
                    </p>
                  ))}
                </div>
              )}
              {caretaker && (
                <div className="info-bar">
                  <h3>Caretaker&apos;s Experiment</h3>
                  <p>{caretaker.explanation}</p>
                  <p>
                    Full A→3 visible wall: [
                    {caretaker.fullExecution.visibleImage.join(", ")}] (breach:{" "}
                    {String(caretaker.fullExecution.breach)})
                  </p>
                  <p>
                    Stall A visible wall: [
                    {caretaker.stalledExecution.visibleImage.join(", ")}]
                    (breach: {String(caretaker.stalledExecution.breach)})
                  </p>
                </div>
              )}
            </section>
          }
        />

        <Route
          path="/policy"
          element={
            <section>
              <h2>Exact policy, verifier &amp; lighting lab</h2>
              <button
                onClick={() =>
                  run(async () => {
                    const res = await api(`${path}/exact-plan${query}`);
                    EP(res);
                    VR(null);
                  })
                }
              >
                Compute exact policy
              </button>
              {exactPlan && (
                <button
                  onClick={() =>
                    run(async () =>
                      VR(await api("api/verify", { certificate: exactPlan })),
                    )
                  }
                >
                  Verify certificate independently
                </button>
              )}
              <button
                onClick={() =>
                  run(async () => CMP(await api(`${path}/compare`)))
                }
              >
                Compare vs Manhattan-greedy
              </button>
              <button
                onClick={() =>
                  run(async () => VIS(await api("api/visibility/report")))
                }
              >
                Load lighting report
              </button>
              {exactPlan && (
                <div className="info-bar">
                  <p>
                    Feasible: {String(exactPlan.feasible)} · Guaranteed pair:{" "}
                    {exactPlan.value
                      ? `[${exactPlan.value.join(", ")}]`
                      : "N/A"}{" "}
                    · Uninterrupted:{" "}
                    {exactPlan.uninterruptedCost
                      ? `[${exactPlan.uninterruptedCost.join(", ")}]`
                      : "N/A"}
                  </p>
                  <p>
                    States: {exactPlan.statesExplored} · Elapsed:{" "}
                    {exactPlan.elapsedMs}ms · RSS:{" "}
                    {Math.round(exactPlan.peakMemoryBytes / 1024 / 1024)} MB ·
                    Model: {exactPlan.modelVersion}
                  </p>
                </div>
              )}
              {verifyRes && (
                <p className="info-bar">
                  Verifier: {verifyRes.valid ? "✓ VALID" : "✗ REJECTED"} (
                  {verifyRes.checkedNodes} nodes checked){" "}
                  {verifyRes.errors.join("; ")}
                </p>
              )}
              {compareRes && (
                <p className="info-bar">{compareRes.justification}</p>
              )}
              {visReport && (
                <div className="info-bar">
                  <h3>Visibility Model Comparison (test 91–140, n=1000)</h3>
                  <p>
                    Constant Brier:{" "}
                    {visReport.finalEval.constant.brier.toFixed(4)} · Logistic
                    Brier: {visReport.finalEval.logistic.brier.toFixed(4)} ·
                    Interaction Brier:{" "}
                    {visReport.finalEval.interaction.brier.toFixed(4)} · Max
                    offline/deployed diff:{" "}
                    {visReport.maxDeployedDiff.toExponential(2)}
                  </p>
                  <p>
                    Worst session: batch {visReport.worstSession?.batch} (Brier{" "}
                    {visReport.worstSession?.brier.toFixed(4)})
                  </p>
                </div>
              )}
            </section>
          }
        />

        <Route
          path="/journal"
          element={
            <section>
              <h2>Performance record &amp; Critic&apos;s report</h2>
              <a
                download={id + ".json"}
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(events, null, 2))
                }
              >
                Export journal (JSON)
              </a>{" "}
              <button onClick={() => window.print()}>Print report</button>
              {events.map((e) => (
                <div className="entry" key={e.version}>
                  <button
                    onClick={() => {
                      const v = String(e.version);
                      A(v);
                      syncUrl(id, v);
                    }}
                  >
                    v{e.version}
                  </button>{" "}
                  <strong>{e.actor}</strong> / {e.command.action} · cells [
                  {e.snapshot.cells.join(", ")}] · energy {e.snapshot.energy} ·
                  loss {e.snapshot.loss} · {e.at}
                </div>
              ))}
            </section>
          }
        />
      </Routes>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <BrowserRouter>
      <Studio />
    </BrowserRouter>
  </Provider>,
);
