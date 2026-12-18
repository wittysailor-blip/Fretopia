"""Fit the offline Lab strum gate using JIM2012 development takes and generated negatives.

Run python tools/train_strum.py /path/to/Guitar_Only to print the JS parameters.
The production feature extractor runs under Node. No audio is sent anywhere.
"""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler


def fit(x, y):
    scaler = StandardScaler().fit(x)
    model = LogisticRegression(C=1, max_iter=1000, tol=1e-9).fit(scaler.transform(x), y)
    # Fold standardisation into the coefficients for a single dot product.
    weights = model.coef_[0] / scaler.scale_
    return weights, model.intercept_[0] - scaler.mean_ @ weights


def train(rows):
    valid = [r for r in rows if r['features'] is not None]
    names = list(valid[0]['features'])
    x = np.array([[r['features'][name] for name in names] for r in valid])
    y = np.array([r['label'] is not None for r in valid])
    folds = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    scores = np.zeros(len(valid))
    for learn, val in folds.split(x, y):
        w, b = fit(x[learn], y[learn])
        scores[val] = 1 / (1 + np.exp(-(x[val] @ w + b)))
    # Favour recall. Phase 1 still requires strong independent pitches.
    threshold = np.quantile(scores[y], .01, method='lower')
    weights, bias = fit(x, y)
    params = {'bias': bias, **dict(zip(names, weights))}
    print('const STRUM_MODEL=' + json.dumps({k: round(v, 7) for k, v in params.items()}) + ';')
    print(f'const STRUM_THRESHOLD={threshold:.7f};')


if __name__ == '__main__':
    script = Path(__file__).resolve().parents[1] / 'tests' / 'strum_samples.js'
    output = subprocess.check_output(['node', script, sys.argv[1], 'dev'], text=True)
    train([json.loads(line) for line in output.splitlines()])
