"""Build the bundled Kanto data set and download card artwork.

The source data and sprites come from PokeAPI. Re-running this script is safe:
existing artwork files are kept and the generated JavaScript is replaced.
"""

from __future__ import annotations

import csv
import io
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path


ROOT = Path(__file__).resolve().parent
ASSET_DIR = ROOT / "assets" / "pokemon"
CACHE_DIR = ROOT / ".cache"
DATA_URL = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv"
ART_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{id}.png"
LANGUAGE_ID = 12  # Simplified Chinese
SPECIES_LIMIT = 151

TYPE_NAMES = {
    "normal": "一般",
    "fighting": "格斗",
    "flying": "飞行",
    "poison": "毒",
    "ground": "地面",
    "rock": "岩石",
    "bug": "虫",
    "ghost": "幽灵",
    "steel": "钢",
    "fire": "火",
    "water": "水",
    "grass": "草",
    "electric": "电",
    "psychic": "超能力",
    "ice": "冰",
    "dragon": "龙",
    "dark": "恶",
    "fairy": "妖精",
}

STAT_KEYS = {
    "hp": "hp",
    "attack": "attack",
    "defense": "defense",
    "special-attack": "specialAttack",
    "special-defense": "specialDefense",
    "speed": "speed",
}


def fetch_text(name: str) -> str:
    cached = CACHE_DIR / name
    if cached.exists() and cached.stat().st_size > 0:
        return cached.read_text(encoding="utf-8")
    request = urllib.request.Request(
        f"{DATA_URL}/{name}",
        headers={"User-Agent": "pokemon-archive-build/1.0"},
    )
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                payload = response.read().decode("utf-8")
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            cached.write_text(payload, encoding="utf-8")
            return payload
        except Exception as error:  # Network retries make the bulk build resumable.
            last_error = error
            time.sleep(1 + attempt * 2)
    raise RuntimeError(f"Could not download {name}: {last_error}")


def read_csv(name: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(fetch_text(name))))


def normalize_text(value: str) -> str:
    value = value.replace("\u000c", " ").replace("\n", " ")
    return re.sub(r"\s+", " ", value).strip()


def rarity_for(base_total: int, legendary: bool, mythical: bool) -> str:
    if legendary or mythical:
        return "EX"
    if base_total >= 520:
        return "UR"
    if base_total >= 450:
        return "R"
    if base_total >= 360:
        return "UC"
    return "C"


def build_data() -> list[dict]:
    species_rows = read_csv("pokemon_species.csv")
    name_rows = read_csv("pokemon_species_names.csv")
    pokemon_rows = read_csv("pokemon.csv")
    type_rows = read_csv("pokemon_types.csv")
    type_name_rows = read_csv("types.csv")
    stat_rows = read_csv("pokemon_stats.csv")
    stat_name_rows = read_csv("stats.csv")
    flavor_rows = read_csv("pokemon_species_flavor_text.csv")

    species = {int(row["id"]): row for row in species_rows if int(row["id"]) <= SPECIES_LIMIT}
    pokemon = {
        int(row["species_id"]): row
        for row in pokemon_rows
        if int(row["species_id"]) <= SPECIES_LIMIT and row["is_default"] == "1"
    }
    chinese_names = {
        int(row["pokemon_species_id"]): row
        for row in name_rows
        if int(row["pokemon_species_id"]) <= SPECIES_LIMIT
        and row["local_language_id"] == str(LANGUAGE_ID)
    }
    type_ids = {int(row["id"]): row["identifier"] for row in type_name_rows}
    stat_ids = {int(row["id"]): row["identifier"] for row in stat_name_rows}

    pokemon_types: dict[int, list[str]] = {}
    for row in type_rows:
        species_id = int(row["pokemon_id"])
        if species_id in pokemon:
            pokemon_types.setdefault(species_id, []).append(type_ids[int(row["type_id"])])

    pokemon_stats: dict[int, dict[str, int]] = {}
    for row in stat_rows:
        species_id = int(row["pokemon_id"])
        if species_id not in pokemon:
            continue
        key = STAT_KEYS.get(stat_ids[int(row["stat_id"])])
        if key:
            pokemon_stats.setdefault(species_id, {})[key] = int(row["base_stat"])

    flavor_candidates: dict[int, list[tuple[int, str]]] = {}
    for row in flavor_rows:
        species_id = int(row["species_id"])
        if species_id > SPECIES_LIMIT or row["language_id"] != str(LANGUAGE_ID):
            continue
        text = normalize_text(row["flavor_text"])
        if len(text) >= 8:
            flavor_candidates.setdefault(species_id, []).append((int(row["version_id"]), text))

    result: list[dict] = []
    for species_id in range(1, SPECIES_LIMIT + 1):
        species_row = species[species_id]
        pokemon_row = pokemon[species_id]
        name_row = chinese_names[species_id]
        stats = pokemon_stats[species_id]
        base_total = sum(stats.values())
        types = pokemon_types[species_id]
        candidates = flavor_candidates.get(species_id, [])
        flavor = max(candidates, default=(0, "等待新的图鉴记录。"))[1]
        legendary = species_row["is_legendary"] == "1"
        mythical = species_row["is_mythical"] == "1"
        result.append(
            {
                "id": species_id,
                "slug": pokemon_row["identifier"],
                "name": name_row["name"],
                "genus": name_row["genus"],
                "types": types,
                "typeLabels": [TYPE_NAMES[type_name] for type_name in types],
                "stats": stats,
                "baseTotal": base_total,
                "height": int(pokemon_row["height"]) / 10,
                "weight": int(pokemon_row["weight"]) / 10,
                "captureRate": int(species_row["capture_rate"]),
                "rarity": rarity_for(base_total, legendary, mythical),
                "legendary": legendary,
                "mythical": mythical,
                "flavor": flavor,
                "image": f"assets/pokemon/{species_id:03d}.png",
            }
        )
    return result


def download_art(species_id: int) -> tuple[int, bool]:
    target = ASSET_DIR / f"{species_id:03d}.png"
    if target.exists() and target.stat().st_size > 1024:
        return species_id, False
    request = urllib.request.Request(
        ART_URL.format(id=species_id),
        headers={"User-Agent": "pokemon-archive-build/1.0"},
    )
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                target.write_bytes(response.read())
            return species_id, True
        except Exception as error:
            last_error = error
            time.sleep(1 + attempt * 2)
    raise RuntimeError(f"Could not download artwork {species_id}: {last_error}")


def main() -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    flavor_cache = CACHE_DIR / "pokemon_species_flavor_text.csv"
    if not flavor_cache.exists() and Path("/tmp/poke-flavor.csv").exists():
        flavor_cache.write_bytes(Path("/tmp/poke-flavor.csv").read_bytes())
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    data = build_data()
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "data.js").write_text(
        "/* Generated from PokeAPI. Run build_data.py to refresh. */\n"
        f"const POKEMON_DATA = {payload};\n",
        encoding="utf-8",
    )

    downloaded = 0
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = [executor.submit(download_art, species_id) for species_id in range(1, SPECIES_LIMIT + 1)]
        for future in as_completed(futures):
            _, created = future.result()
            downloaded += int(created)

    print(f"Wrote {len(data)} Pokemon records and {downloaded} new artwork files.")


if __name__ == "__main__":
    main()
