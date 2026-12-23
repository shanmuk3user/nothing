#!/usr/bin/env python3
"""Build a character card from one of the characters in characters/.

    python make_card.py                        card/card.json and card/<name>.zip
    python make_card.py --model my-model.vrm   the zip also carries your 3D model
    python make_card.py --character rex        another character than Nova

card.json is a standard "chara_card_v3" card. The zip is AIRI's card package.
Needs only Python 3.8 or newer.
"""
import argparse
import json
import re
import struct
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read(path):
    return (ROOT / path).read_text(encoding="utf-8-sig").strip()


def build_card(character):
    persona = f"characters/{character}/persona.md"
    if not (ROOT / persona).is_file():
        raise SystemExit(f"No such character: {character}")
    match = re.match(r"---\n(.*?)\n---\n(.*)", read(persona), re.S)
    if not match:
        raise SystemExit(f"{persona} must start with a --- block holding name and greeting.")
    meta = {}
    for line in match[1].splitlines():
        key, _, value = line.partition(":")
        meta[key.strip()] = value.strip()
    name = meta.get("name")
    if not name:
        raise SystemExit(f"{persona} has no name.")

    def fill(text):
        return text.strip().replace("{name}", name)

    return {
        "spec": "chara_card_v3",
        "spec_version": "3.0",
        "data": {
            "name": name,
            "description": fill(match[2]),
            "personality": fill(read("characters/how-to-talk.md")),
            "scenario": "",
            "system_prompt": fill(read("behaviour/self-awareness.md")),
            "post_history_instructions": "",
            "first_mes": fill(meta.get("greeting", "")),
            "alternate_greetings": [],
            "group_only_greetings": [],
            "mes_example": "",
            "creator": "",
            "creator_notes": "",
            "character_version": "1.0.0",
            "tags": [],
            "extensions": {},
        },
    }


def check_vrm(path):
    """Stop early if the file is not a VRM model (a renamed .glb or .fbx, for example)."""
    with path.open("rb") as handle:
        header = handle.read(20)
        if len(header) < 20 or header[:4] != b"glTF" or header[16:20] != b"JSON":
            raise SystemExit(f"{path.name} is not a VRM file.")
        try:
            info = json.loads(handle.read(struct.unpack("<I", header[12:16])[0]))
        except ValueError:
            raise SystemExit(f"{path.name} is damaged: its model description cannot be read.")
    if not {"VRM", "VRMC_vrm"} & set(info.get("extensions", {})):
        raise SystemExit(f"{path.name} is a glTF model without VRM data. Export it as .vrm first.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=Path, help="your .vrm file")
    parser.add_argument("--character", default="nova", help="folder name in characters/")
    args = parser.parse_args()

    card = build_card(args.character)
    card_json = json.dumps(card, indent=2, ensure_ascii=False) + "\n"
    manifest = {
        "format": "airi-character-card",
        "version": 1,
        "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "card": {"path": "card.json", "spec": "chara_card_v3"},
    }
    if args.model:
        if not args.model.is_file():
            raise SystemExit(f"No such file: {args.model}")
        check_vrm(args.model)
        manifest["resources"] = {
            "displayModel": {"path": "models/body-model.vrm", "format": "vrm", "name": args.model.name}
        }

    out = ROOT / "card"
    out.mkdir(exist_ok=True)
    (out / "card.json").write_bytes(card_json.encode("utf-8"))
    slug = re.sub(r"[^\w-]+", "-", card["data"]["name"].lower()).strip("-") or "companion"
    package = out / f"{slug}.zip"
    with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, indent=2))
        archive.writestr("card.json", card_json)
        if args.model:
            archive.write(args.model, "models/body-model.vrm")
    print(f"Wrote {out / 'card.json'}")
    print(f"Wrote {package}" + (" (with your model)" if args.model else " (no model in it yet)"))


if __name__ == "__main__":
    main()
