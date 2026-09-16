import csv
import importlib.util
import random
from pathlib import Path


SOURCE = Path("battery_cycle_level_dataset_CLEAN_FINAL.csv")
SYNTHETIC = Path("battery_degraded_synthetic_600.csv")
OUTPUT = Path("battery_dataset_replaced_600_degraded.csv")
SEED = 20260915
REMOVE_HEALTHY_COUNT = 600


def load_generator_module():
    spec = importlib.util.spec_from_file_location(
        "degraded_generator", Path("generate_degraded_600.py")
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("Generator data Degraded tidak dapat dimuat.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def clean_original_rows(parser) -> list[dict[str, str]]:
    cleaned = []
    with SOURCE.open("r", encoding="utf-8-sig", newline="") as handle:
        for raw in csv.DictReader(handle, delimiter=";"):
            cleaned.append(
                {
                    "battery_id": raw["battery_id"],
                    "cycle": str(int(raw["cycle"])),
                    "voltage": f"{parser(raw['voltage'], 'voltage'):.6f}",
                    "temperature": f"{parser(raw['temperature'], 'temperature'):.6f}",
                    "capacity": f"{parser(raw['capacity'], 'capacity'):.6f}",
                    "soh": f"{parser(raw['soh'], 'soh'):.6f}",
                    "rul": str(int(raw["rul"])),
                }
            )
    return cleaned


def load_synthetic_rows() -> list[dict[str, str]]:
    with SYNTHETIC.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle, delimiter=";"))


def main() -> None:
    generator = load_generator_module()
    original = clean_original_rows(generator.parse_repeated_dot)
    synthetic = load_synthetic_rows()

    healthy_indices = [
        index for index, row in enumerate(original) if float(row["soh"]) > 0.70
    ]
    if len(healthy_indices) < REMOVE_HEALTHY_COUNT:
        raise RuntimeError(
            f"Hanya ada {len(healthy_indices)} data Healthy; tidak cukup untuk menghapus "
            f"{REMOVE_HEALTHY_COUNT} baris."
        )
    if len(synthetic) != REMOVE_HEALTHY_COUNT:
        raise RuntimeError(
            f"Data sintetis harus {REMOVE_HEALTHY_COUNT} baris, ditemukan {len(synthetic)}."
        )
    if any(float(row["soh"]) >= 0.70 for row in synthetic):
        raise RuntimeError("Data sintetis memuat SoH yang bukan kelas Degraded.")

    rng = random.Random(SEED)
    removed_indices = set(rng.sample(healthy_indices, REMOVE_HEALTHY_COUNT))
    retained = [row for index, row in enumerate(original) if index not in removed_indices]
    combined = retained + synthetic

    fieldnames = [
        "battery_id",
        "cycle",
        "voltage",
        "temperature",
        "capacity",
        "soh",
        "rul",
    ]
    with OUTPUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, delimiter=";")
        writer.writeheader()
        writer.writerows(combined)

    degraded = sum(float(row["soh"]) < 0.70 for row in combined)
    healthy = sum(float(row["soh"]) > 0.70 for row in combined)
    equal = sum(float(row["soh"]) == 0.70 for row in combined)
    print(f"output={OUTPUT.resolve()}")
    print(f"original_rows={len(original)}")
    print(f"removed_healthy={len(removed_indices)}")
    print(f"added_synthetic_degraded={len(synthetic)}")
    print(f"final_rows={len(combined)}")
    print(f"final_degraded={degraded}")
    print(f"final_healthy={healthy}")
    print(f"final_equal_0.70={equal}")
    print(f"seed={SEED}")


if __name__ == "__main__":
    main()
