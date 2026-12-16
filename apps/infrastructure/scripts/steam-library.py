"""Export only display metadata. No added title can become a Sunshine launcher."""
import argparse
import json
import re
import struct
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path


class Cache(BytesIO):
    """Steam's binary KeyValues records, appinfo v41 and packageinfo v40."""
    def uint(self):
        return struct.unpack("<I", self.read(4))[0]

    def string(self):
        start = self.tell()
        end = self.getvalue().index(b"\0", start)
        self.seek(end + 1)
        return self.getvalue()[start:end].decode("utf8", errors="replace")

    def fields(self, keys=None):
        data = {}
        while (kind := self.read(1)) != b"\x08":
            key = keys[self.uint()] if keys else self.string()
            if kind == b"\0":
                data[key] = self.fields(keys)
            elif kind == b"\x01":
                data[key] = self.string()
            elif kind == b"\x02":
                data[key] = self.uint()
            elif kind in (b"\x03", b"\x04", b"\x06"):
                self.read(4)
            elif kind in (b"\x07", b"\x0a"):
                self.read(8)
            else:
                raise ValueError(f"Unknown Steam field {kind!r}")
        return data


def package_games(root):
    packages = Cache((root / "appcache/packageinfo.vdf").read_bytes())
    if packages.uint() != 0x06565528:
        raise ValueError("Unsupported packageinfo version. Supply GetOwnedGames JSON instead.")
    packages.read(4)
    members = set()
    while (package := packages.uint()) != 0xffffffff:
        packages.read(32)
        info = packages.fields()[str(package)]
        if package:  # package zero is the default Steam subscription, shared by every account
            members.update(info.get("appids", {}).values())

    apps = Cache((root / "appcache/appinfo.vdf").read_bytes())
    if apps.uint() != 0x07564429:
        raise ValueError("Unsupported appinfo version. Supply GetOwnedGames JSON instead.")
    apps.read(4)
    offset, = struct.unpack("<Q", apps.read(8))
    keys = apps.getvalue()[offset+4:].decode("utf8").split("\0")
    while app := apps.uint():
        size = apps.uint()
        end = apps.tell() + size
        if app in members:
            apps.read(60)
            common = apps.fields(keys)["appinfo"].get("common", {})
            if common.get("type", "").lower() == "game" and common.get("name"):
                yield app, common
        apps.seek(end)


def history(profile):
    text = profile.read_text(encoding="utf-8-sig")
    return {int(app): int(stamp) for app, stamp in re.findall(
        r'"(\d+)"\s*\{[^{}]*?"LastPlayed"\s+"(\d+)"', text, re.I)}


def collect(root, account=None, owned=None):
    profiles = list(root.glob("userdata/*/config/localconfig.vdf"))
    if account is None:
        profile = max(profiles, key=lambda p: p.stat().st_mtime)
    else:
        profile = root / "userdata" / str(account) / "config/localconfig.vdf"
    played = history(profile)
    cloud = profile.parent / "cloudstorage/cloud-storage-namespace-1.json"
    hidden = set()
    if cloud.exists():
        entries = dict(json.loads(cloud.read_text(encoding="utf-8-sig")))
        entry = entries.get("user-collections.hidden", {}).get("value")
        if entry:
            hidden.update(map(int, json.loads(entry).get("added", [])))

    details = {}
    if owned:
        # Optional official Steam GetOwnedGames export with include_appinfo enabled.
        games = json.loads(owned.read_text(encoding="utf-8-sig"))["response"]["games"]
        names = {int(g["appid"]): g["name"] for g in games}
        for game in games:
            app = int(game["appid"])
            played[app] = max(played.get(app, 0), game.get("rtime_last_played", 0))
    else:
        # Machine-wide packages can include another user's library. Require a trace
        # on this account, even for games that have never been launched.
        evidence = set(played)
        evidence.update(int(p.stem) for p in (profile.parent / "librarycache").glob("*.json")
                        if p.stem.isdigit())
        details = dict(package_games(root))
        names = {app: item["name"] for app, item in details.items() if app in evidence}

    installed = set()
    paths = [root]
    folders = root / "steamapps/libraryfolders.vdf"
    if folders.exists():
        paths.extend(Path(path.replace("\\\\", "\\")) for path in re.findall(
            r'"path"\s+"([^"]+)"', folders.read_text(encoding="utf-8-sig"), re.I))
    for directory in set(paths):
        for manifest in (directory / "steamapps").glob("appmanifest_*.acf"):
            fields = dict(re.findall(r'"([^"]+)"\s+"([^"]*)"', manifest.read_text(encoding="utf-8-sig")))
            app = int(fields["appid"])
            if int(fields.get("StateFlags", 0)) & 4:
                installed.add(app)
                played[app] = max(played.get(app, 0), int(fields.get("LastPlayed", 0)))

    rows = []
    for app in sorted(set(names) | installed | hidden):
        common = details.get(app, {})
        stamp = common.get("original_release_date") or common.get("steam_release_date")
        developer = next((studio["name"] for studio in common.get("associations", {}).values()
                          if studio.get("type") == "developer" and studio.get("name")), None)
        rows.append({"id": str(app), "title": names.get(app), "lastPlayed": played.get(app, 0),
                     "installed": app in installed, "hidden": app in hidden,
                     "year": datetime.fromtimestamp(int(stamp), timezone.utc).year if stamp else None,
                     "developer": developer})
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--account", type=int)
    parser.add_argument("--owned", type=Path)
    args = parser.parse_args()
    print(json.dumps(collect(args.root, args.account, args.owned)))
