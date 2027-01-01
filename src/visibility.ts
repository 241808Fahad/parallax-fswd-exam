export interface StudioObservation {
  batch: number;
  contrast: number;
  focus: number;
  haze: number;
  visible: number;
}

export interface CalibrationBand {
  band: string;
  lower: number;
  upper: number;
  n: number;
  empty: boolean;
  predicted: number | null;
  observed: number | null;
}

export interface ModelEvaluation {
  n: number;
  brier: number;
  bands: CalibrationBand[];
}

export function splitSessions(rows: StudioObservation[]) {
  return {
    fit: rows.filter((r) => r.batch >= 1 && r.batch <= 75),
    select: rows.filter((r) => r.batch >= 76 && r.batch <= 90),
    train: rows.filter((r) => r.batch >= 1 && r.batch <= 90),
    test: rows.filter((r) => r.batch >= 91 && r.batch <= 140),
  };
}

export function linearFeatures(s: {
  contrast: number;
  focus: number;
  haze: number;
}): number[] {
  return [1, s.contrast / 100, s.focus / 100, s.haze / 25];
}

export function interactionFeatures(s: {
  contrast: number;
  focus: number;
  haze: number;
}): number[] {
  const c = s.contrast / 100;
  const f = s.focus / 100;
  const h = s.haze / 25;
  return [1, c, f, h, c * f, c * h];
}

export function fitLogisticRegression(
  rows: StudioObservation[],
  featuresFn: (s: StudioObservation) => number[],
  epochs = 160,
  lr = 0.025,
): { weights: number[]; predict: (s: StudioObservation) => number } {
  const dim = featuresFn(rows[0]).length;
  const w = new Array(dim).fill(0);
  const predict = (s: StudioObservation) => {
    const x = featuresFn(s);
    const z = x.reduce((acc, v, i) => acc + v * w[i], 0);
    return 1 / (1 + Math.exp(-z));
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const s of rows) {
      const delta = s.visible - predict(s);
      const x = featuresFn(s);
      for (let i = 0; i < dim; i++) {
        w[i] += lr * x[i] * delta;
      }
    }
  }

  return { weights: w, predict };
}

export function evaluateModel(
  rows: StudioObservation[],
  predictFn: (s: StudioObservation) => number,
): ModelEvaluation {
  const bins: Array<{ p: number; y: number }[]> = Array.from(
    { length: 5 },
    () => [],
  );
  let brierSum = 0;

  for (const row of rows) {
    const p = predictFn(row);
    const idx = p >= 1 ? 4 : Math.max(0, Math.min(4, Math.floor(p * 5)));
    bins[idx].push({ p, y: row.visible });
    brierSum += (p - row.visible) ** 2;
  }

  const bands: CalibrationBand[] = bins.map((b, i) => {
    const lower = Number((i * 0.2).toFixed(1));
    const upper = Number(((i + 1) * 0.2).toFixed(1));
    const label = i === 4 ? `[${lower}, ${upper}]` : `[${lower}, ${upper})`;
    if (b.length === 0) {
      return {
        band: label,
        lower,
        upper,
        n: 0,
        empty: true,
        predicted: null,
        observed: null,
      };
    }
    const predMean = b.reduce((a, r) => a + r.p, 0) / b.length;
    const obsMean = b.reduce((a, r) => a + r.y, 0) / b.length;
    return {
      band: label,
      lower,
      upper,
      n: b.length,
      empty: false,
      predicted: predMean,
      observed: obsMean,
    };
  });

  return {
    n: rows.length,
    brier: rows.length > 0 ? brierSum / rows.length : 0,
    bands,
  };
}

export function findWorstSession(
  rows: StudioObservation[],
  predictFn: (s: StudioObservation) => number,
): { batch: number; n: number; brier: number } | null {
  const byBatch = new Map<number, StudioObservation[]>();
  for (const r of rows) {
    const list = byBatch.get(r.batch) ?? [];
    list.push(r);
    byBatch.set(r.batch, list);
  }
  let worst: { batch: number; n: number; brier: number } | null = null;
  for (const [batch, list] of byBatch.entries()) {
    const brier =
      list.reduce((a, r) => a + (predictFn(r) - r.visible) ** 2, 0) /
      list.length;
    if (!worst || brier > worst.brier) {
      worst = { batch, n: list.length, brier };
    }
  }
  return worst;
}

export function compareVisibilityModels(
  rows: StudioObservation[],
  deployedPredictFn?: (s: StudioObservation) => number,
) {
  const { fit, select, train, test } = splitSessions(rows);
  const posFracFit = fit.reduce((a, r) => a + r.visible, 0) / fit.length;
  const logitFit = fitLogisticRegression(fit, linearFeatures);
  const interFit = fitLogisticRegression(fit, interactionFeatures);

  const selection = {
    constant: evaluateModel(select, () => posFracFit),
    logistic: evaluateModel(select, logitFit.predict),
    interaction: evaluateModel(select, interFit.predict),
  };

  // Refit on 1..90 for final evaluation on 91..140
  const posFracTrain = train.reduce((a, r) => a + r.visible, 0) / train.length;
  const logitTrain = fitLogisticRegression(train, linearFeatures);
  const interTrain = fitLogisticRegression(train, interactionFeatures);

  const finalEval = {
    constant: evaluateModel(test, () => posFracTrain),
    logistic: evaluateModel(test, logitTrain.predict),
    interaction: evaluateModel(test, interTrain.predict),
  };

  const worstSession = findWorstSession(test, logitTrain.predict);

  let maxDeployedDiff = 0;
  if (deployedPredictFn) {
    for (const r of test) {
      const diff = Math.abs(logitTrain.predict(r) - deployedPredictFn(r));
      if (diff > maxDeployedDiff) maxDeployedDiff = diff;
    }
  }

  return {
    splits: {
      fit: fit.length,
      select: select.length,
      train: train.length,
      test: test.length,
    },
    selection,
    finalEval,
    worstSession,
    maxDeployedDiff,
  };
}
