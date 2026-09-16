# Runtime inference for the exported ELM model.
from pathlib import Path
import argparse
import json
import pickle
import sys
import numpy as np

# Pickles created with NumPy 2.x use the private numpy._core namespace.
# Map it to the public NumPy 1.x namespace for compatibility.

_MODEL_PATH = Path(__file__).with_name("elm_model.pkl")
with _MODEL_PATH.open("rb") as _file:
    _BUNDLE = pickle.load(_file)

FEATURES = tuple(_BUNDLE["feature_names"])
CLASSES = tuple(_BUNDLE["classes"])

def _activation(values):
    name = _BUNDLE["activation"]
    if name == "sigmoid":
        values = np.clip(values, -700, 700)
        return 1.0 / (1.0 + np.exp(-values))
    if name == "tanh":
        return np.tanh(values)
    if name == "relu":
        return np.maximum(0, values)
    raise ValueError(f"Aktivasi tidak didukung: {name}")

def _score_to_probability(score):
    # Output layer ELM adalah solusi least-squares terhadap label 0/1,
    # sehingga skor kontinu dapat dibaca sebagai estimasi probabilitas
    # kelas positif setelah dibatasi ke rentang [0, 1].
    calibration = _BUNDLE.get("calibration", {})
    temperature = max(float(calibration.get("temperature", 2.0)), 1e-6)
    bias = float(calibration.get("bias", 0.0))
    value = np.clip((score + bias) / temperature, -60.0, 60.0)
    return float(1.0 / (1.0 + np.exp(-value)))

def _validate_input_distribution(values, scaler):
    feature_range = np.asarray(scaler.get("feature_range", [0.0, 1.0]), dtype=np.float64)
    scale = np.asarray(scaler["scale_"], dtype=np.float64)
    offset = np.asarray(scaler["min_"], dtype=np.float64)
    scaled = values * scale + offset
    tolerance = 1e-9
    outside = (scaled[0] < feature_range[0] - tolerance) | (scaled[0] > feature_range[1] + tolerance)
    if not np.any(outside):
        return scaled

    violations = []
    for index in np.flatnonzero(outside):
        bounds = (feature_range - offset[index]) / scale[index]
        lower, upper = sorted(float(bound) for bound in bounds)
        violations.append(
            f"{FEATURES[index]}={values[0, index]:g} di luar batas [{lower:.6g}, {upper:.6g}]"
        )
    raise ValueError(
        "Input di luar distribusi data pelatihan (OOD): " + "; ".join(violations)
    )

def predict_one(payload):
    # Predict one JSON-compatible feature dictionary.
    missing = [name for name in FEATURES if name not in payload]
    if missing:
        raise ValueError(f"Fitur wajib belum diisi: {missing}")
    try:
        values = np.asarray([[float(str(payload[name]).strip().replace(",", ".")) for name in FEATURES]], dtype=np.float64)
    except (TypeError, ValueError) as exc:
        raise ValueError("Semua nilai fitur harus berupa angka") from exc
    if not np.all(np.isfinite(values)):
        raise ValueError("Semua nilai fitur harus berupa angka yang valid")
    scaler = _BUNDLE["scaler"]
    scaled = _validate_input_distribution(values, scaler)
    hidden = _activation(scaled @ _BUNDLE["input_weights"] + _BUNDLE["bias"])
    score = float((hidden @ _BUNDLE["output_weights"])[0])
    if not np.isfinite(score):
        raise ValueError("Model menghasilkan skor yang tidak valid")
    positive_probability = _score_to_probability(score)
    probabilities = {
        CLASSES[0]: 1.0 - positive_probability,
        CLASSES[1]: positive_probability,
    }
    # Tentukan kelas dari probabilitas yang sudah dikalibrasi agar class_name,
    # confidence, dan probabilitas terbesar selalu konsisten.
    index = int(positive_probability > 0.5)
    index = min(index, len(CLASSES) - 1)
    return {
        "class_id": index,
        "class_name": CLASSES[index],
        "score": score,
        "confidence": probabilities[CLASSES[index]],
        "probabilities": probabilities,
    }

def predict_batch(payloads):
    return [predict_one(payload) for payload in payloads]

def get_model_info():
    scaler = _BUNDLE["scaler"]
    feature_range = np.asarray(scaler.get("feature_range", [0.0, 1.0]), dtype=np.float64)
    scale = np.asarray(scaler["scale_"], dtype=np.float64)
    offset = np.asarray(scaler["min_"], dtype=np.float64)
    bounds = {}
    for index, feature in enumerate(FEATURES):
        feature_bounds = (feature_range - offset[index]) / scale[index]
        lower, upper = sorted(float(bound) for bound in feature_bounds)
        bounds[feature] = {"minimum": lower, "maximum": upper}
    return {
        "model_type": _BUNDLE.get("model_type", "ELMClassifier"),
        "hidden_neurons": int(_BUNDLE["hidden_neurons"]),
        "activation": _BUNDLE["activation"],
        "classes": list(CLASSES),
        "features": list(FEATURES),
        "feature_bounds": bounds,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="ELM model inference bridge")
    parser.add_argument("--stdin", action="store_true", help="Read one JSON payload from stdin")
    parser.add_argument("--info", action="store_true", help="Print model metadata as JSON")
    args = parser.parse_args()
    if args.info:
        print(json.dumps(get_model_info(), ensure_ascii=False))
    elif args.stdin:
        try:
            payload = json.load(sys.stdin)
            print(json.dumps(predict_one(payload), ensure_ascii=False))
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            print(str(exc), file=sys.stderr)
            raise SystemExit(2)
