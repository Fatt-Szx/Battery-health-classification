import csv
import math
import random
from collections import defaultdict
from pathlib import Path


SOURCE = Path("battery_cycle_level_dataset_CLEAN_FINAL.csv")
OUTPUT = Path("battery_degraded_synthetic_600.csv")
SEED = 20260914
SAMPLE_COUNT = 600

# Rentang ini mengikuti audit dataset sumber dan dipakai untuk memulihkan
# angka yang rusak karena tanda titik berulang.
VALID_RANGES = {
    "voltage": (2.0, 5.0),
    "temperature": (10.0, 100.0),
    "capacity": (0.4, 3.0),
    "soh": (0.5, 1.2),
}


def parse_repeated_dot(value: str, column: str) -> float:
    text = (value or "").strip().replace(",", ".")
    low, high = VALID_RANGES[column]

    try:
        parsed = float(text)
        if math.isfinite(parsed) and low <= parsed <= high:
            return parsed
    except ValueError:
        pass

    digits = text.replace(".", "")
    candidates = []
    for split_at in range(len(digits) + 1):
        candidate_text = (
            f"0.{digits}" if split_at == 0 else f"{digits[:split_at]}.{digits[split_at:]}"
        )
        try:
            candidate = float(candidate_text)
        except ValueError:
            continue
        if low <= candidate <= high:
            candidates.append(candidate)

    if len(candidates) != 1:
        raise ValueError(
            f"Nilai {column} tidak dapat dipulihkan secara unik: {value!r} -> {candidates}"
        )
    return candidates[0]


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def load_degraded_rows() -> list[dict[str, float | int | str]]:
    rows = []
    with SOURCE.open("r", encoding="utf-8-sig", newline="") as handle:
        for raw in csv.DictReader(handle, delimiter=";"):
            row = {
                "battery_id": raw["battery_id"],
                "cycle": int(raw["cycle"]),
                "voltage": parse_repeated_dot(raw["voltage"], "voltage"),
                "temperature": parse_repeated_dot(raw["temperature"], "temperature"),
                "capacity": parse_repeated_dot(raw["capacity"], "capacity"),
                "soh": parse_repeated_dot(raw["soh"], "soh"),
                "rul": int(raw["rul"]),
            }
            if row["soh"] < 0.70:
                rows.append(row)

    if not rows:
        raise RuntimeError("Dataset sumber tidak memiliki baris SoH di bawah 0,70.")
    return rows


def generate_rows(source_rows: list[dict[str, float | int | str]]) -> list[dict[str, str | int]]:
    rng = random.Random(SEED)
    by_battery = defaultdict(list)
    for row in source_rows:
        by_battery[row["battery_id"]].append(row)

    limits = {
        key: (min(float(row[key]) for row in source_rows), max(float(row[key]) for row in source_rows))
        for key in ("voltage", "temperature", "capacity", "soh")
    }
    cycle_limits = (
        min(int(row["cycle"]) for row in source_rows),
        max(int(row["cycle"]) for row in source_rows),
    )
    rul_limits = (
        min(int(row["rul"]) for row in source_rows),
        max(int(row["rul"]) for row in source_rows),
    )

    generated = []
    signatures = set()
    while len(generated) < SAMPLE_COUNT:
        anchor = rng.choice(source_rows)
        peers = by_battery[anchor["battery_id"]]
        peer = rng.choice(peers if len(peers) > 1 else source_rows)
        mix = rng.betavariate(2.0, 2.0)

        def blend(key: str) -> float:
            return (1.0 - mix) * float(anchor[key]) + mix * float(peer[key])

        base_soh = blend("soh")
        soh = clamp(base_soh + rng.gauss(0.0, 0.004), limits["soh"][0], 0.699)

        # Kapasitas digerakkan searah dengan perubahan SoH agar kombinasinya
        # tetap konsisten, lalu diberi variasi pengukuran kecil.
        capacity = blend("capacity") * (soh / base_soh) * (1.0 + rng.gauss(0.0, 0.008))
        capacity = clamp(capacity, *limits["capacity"])

        voltage = blend("voltage") + 0.25 * (soh - base_soh) + rng.gauss(0.0, 0.006)
        voltage = clamp(voltage, *limits["voltage"])
        temperature = clamp(blend("temperature") + rng.gauss(0.0, 0.35), *limits["temperature"])

        cycle = round(blend("cycle") + rng.uniform(-2.0, 2.0))
        cycle = int(clamp(cycle, *cycle_limits))
        rul = round(blend("rul") + rng.uniform(-2.0, 2.0))
        rul = int(clamp(rul, *rul_limits))

        signature = (
            cycle,
            round(voltage, 6),
            round(temperature, 6),
            round(capacity, 6),
            round(soh, 6),
            rul,
        )
        if signature in signatures:
            continue
        signatures.add(signature)

        generated.append(
            {
                "battery_id": f"SYN_DEG_{len(generated) + 1:04d}",
                "cycle": cycle,
                "voltage": f"{voltage:.6f}",
                "temperature": f"{temperature:.6f}",
                "capacity": f"{capacity:.6f}",
                "soh": f"{soh:.6f}",
                "rul": rul,
            }
        )
    return generated


def main() -> None:
    source_rows = load_degraded_rows()
    generated = generate_rows(source_rows)
    fieldnames = ["battery_id", "cycle", "voltage", "temperature", "capacity", "soh", "rul"]
    with OUTPUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, delimiter=";")
        writer.writeheader()
        writer.writerows(generated)

    soh_values = [float(row["soh"]) for row in generated]
    print(f"output={OUTPUT.resolve()}")
    print(f"rows={len(generated)}")
    print(f"soh_below_0.70={sum(value < 0.70 for value in soh_values)}")
    print(f"soh_min={min(soh_values):.6f}")
    print(f"soh_max={max(soh_values):.6f}")
    print(f"seed={SEED}")


if __name__ == "__main__":
    main()
