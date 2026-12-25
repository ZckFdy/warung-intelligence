"""Forecast recorded unit sales from completed Jakarta days, without store identifiers."""
from functools import lru_cache

DAYS = 180
MODELS = ("Moving Average", "Linear Regression", "Random Forest")


def features(history):
    import numpy as np

    recent = history[:, -28:]
    scale = recent.mean(axis=1)
    denominator = np.where(scale > 0, scale, 1)
    x = np.column_stack([
        recent[:, -7:].mean(axis=1) / denominator,
        recent[:, -14:].mean(axis=1) / denominator,
        recent[:, -1] / denominator,
        recent.std(axis=1) / denominator,
        (recent > 0).mean(axis=1),
        (recent[:, -7:] > 0).mean(axis=1),
    ])
    return x, scale


def predict(history, horizon):
    """At each origin, fit only labels ending at or before that origin."""
    import numpy as np
    from sklearn.ensemble import RandomForestRegressor
    from sklearn.linear_model import LinearRegression

    xs, ys = [], []
    for t in range(history.shape[1] - horizon, 27, -3):
        x, scale = features(history[:, :t])
        keep = scale > 0
        xs.append(x[keep])
        ys.append(history[keep, t:t+horizon].mean(axis=1) / scale[keep])
    x, scale = features(history)
    baseline = scale * horizon
    train, target = np.vstack(xs), np.concatenate(ys)
    if not len(target):
        return np.column_stack([baseline] * 3)
    if len(target) > 12000:
        sample = np.random.default_rng(42).choice(len(target), 12000, replace=False)
        train, target = train[sample], target[sample]
    models = [LinearRegression(), RandomForestRegressor(
        n_estimators=32, min_samples_leaf=4, max_depth=8, random_state=42, n_jobs=1)]
    forecasts = [baseline]
    for model in models:
        ratio = model.fit(train, target).predict(x)
        # Guard against extrapolation when a product has very sporadic demand.
        forecasts.append(baseline * np.clip(ratio, 0, 3))
    return np.column_stack(forecasts)


@lru_cache(maxsize=2)
def compare(series, horizon):
    """Select per SKU on three non-overlapping windows. Ties favor the baseline."""
    import numpy as np

    if horizon not in (7, 30) or any(len(row) != DAYS for row in series):
        raise ValueError("Expected 180 days and a 7 or 30 day horizon")
    if not series:
        return ()
    data = np.array(series, dtype=float)
    errors = np.zeros((len(data), len(MODELS)))
    totals = np.zeros(len(data))
    trials = []
    squared = np.zeros_like(errors)
    for origin in range(DAYS - 3*horizon, DAYS, horizon):
        actual = data[:, origin:origin+horizon].sum(axis=1)
        estimates = predict(data[:, :origin], horizon)
        trials.append((actual, estimates))
        difference = estimates - actual[:, None]
        errors += np.abs(difference)
        squared += difference ** 2
        totals += actual
    future = predict(data, horizon)
    results = []
    for i, row in enumerate(errors):
        best = int(row.argmin()) if totals[i] else 0
        scores = [dict(model=name, mae=round(float(error)/3, 2),
                       wape=round(float(error)*100/totals[i], 2) if totals[i] else None,
                       units=round(float(future[i, j]), 2)) for j, (name, error) in enumerate(zip(MODELS, row))]
        windows = [dict(actual=int(actual[i]), predicted=estimates[i].round(2).tolist())
                   for actual, estimates in trials]
        results.append(dict(model=MODELS[best], units=scores[best]["units"], scores=scores,
                            rmse=np.sqrt(squared[i]/len(trials)).round(2).tolist(), windows=windows))
    return tuple(results)
