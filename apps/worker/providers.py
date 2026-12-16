"""Server-only IGDB and SteamGridDB clients. Never send launcher paths or portal credentials."""
import hashlib
import io
import json
import re
import time
import unicodedata
from datetime import datetime, timezone
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(url, headers=None, body=None, limit=2_000_000):
    request = Request(url, data=body, headers=headers or {})
    request.add_header("User-Agent", "HollyPlay/1.0")
    with build_opener(NoRedirect).open(request, timeout=12) as result:
        payload = result.read(limit + 1)
        if len(payload) > limit:
            raise ValueError("Oversized response")
        return payload


def unique(results, name):
    def normalize(text):
        return re.sub(r"[\W_]+", "", unicodedata.normalize("NFC", text).casefold())
    matches = [game for game in results if normalize(game["name"]) == normalize(name)]
    return matches[0] if len(matches) == 1 else None


class IGDB:
    def __init__(self, client, secret):
        form = urlencode(dict(client_id=client, client_secret=secret, grant_type="client_credentials"))
        token = json.loads(fetch("https://id.twitch.tv/oauth2/token", body=form.encode()))["access_token"]
        self.headers = {"Client-ID": client, "Authorization": "Bearer " + token}

    def query(self, endpoint, text):
        time.sleep(.3)
        return json.loads(fetch("https://api.igdb.com/v4/" + endpoint, self.headers, text.encode()))

    def lookup(self, row, _cache):
        name = row.get("lookupTitle") or row["title"]
        game_id = row.get("igdbId")
        if not game_id and row["id"].isdigit():
            links = self.query("external_games",
                f'fields game; where external_game_source = 1 & uid = "{int(row["id"])}"; limit 2;')
            if len(links) != 1:
                return {}
            game_id = links[0]["game"]
        selection = f'where id = {int(game_id)};' if game_id else f'search {json.dumps(name, ensure_ascii=False)};'
        fields = ("name,summary,first_release_date,genres.name,involved_companies.developer,"
                  "involved_companies.company.name,total_rating,total_rating_count")
        games = self.query("games", f"fields {fields}; {selection} limit 10;")
        game = (games[0] if games else None) if game_id else unique(games, name)
        if not game:
            return {}
        info = {"igdbId": int(game["id"]), "name": game["name"]}
        if game.get("summary"):
            info["summary"] = game["summary"][:1800]
        if game.get("first_release_date"):
            info["year"] = datetime.fromtimestamp(game["first_release_date"], timezone.utc).year
        if game.get("genres"):
            info["genres"] = [g["name"] for g in game["genres"]][:4]
        for studio in game.get("involved_companies", []):
            if studio.get("developer") and studio.get("company", {}).get("name"):
                info["developer"] = studio["company"]["name"]
                break
        if game.get("total_rating_count", 0) >= 5 and game.get("total_rating"):
            info["rating"] = round(game["total_rating"])
        return info


def artwork(url, kind, folder):
    from PIL import Image, ImageOps
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc != "cdn2.steamgriddb.com":
        raise ValueError("Unexpected image host")
    payload = fetch(url, limit=12_000_000)
    with Image.open(io.BytesIO(payload), formats=("PNG", "JPEG", "WEBP")) as img:
        if img.width * img.height > 16_000_000 or getattr(img, "is_animated", False):
            raise ValueError("Invalid image dimensions or animation")
        img = ImageOps.exif_transpose(img)
        img.thumbnail({"cover": (480, 720), "hero": (1920, 900), "logo": (640, 320)}[kind])
        data = io.BytesIO()
        if kind == "logo":
            img.convert("RGBA").save(data, format="PNG")
            extension = "png"
        else:
            img.convert("RGB").save(data, format="JPEG", quality=87)
            extension = "jpg"
    content = data.getvalue()
    digest = hashlib.sha256(content).hexdigest()[:20]
    name = f"sg-{kind}-{digest}.{extension}"
    folder.mkdir(exist_ok=True, parents=True)
    temporary = folder / (name + ".tmp")
    temporary.write_bytes(content)
    temporary.replace(folder / name)
    return name


class SteamGrid:
    def __init__(self, key):
        self.headers = {"Authorization": "Bearer " + key}

    def query(self, route):
        time.sleep(1)
        return json.loads(fetch("https://www.steamgriddb.com/api/v2/" + route, self.headers))["data"]

    def lookup(self, row, cache):
        game_id = row.get("steamGridId")
        if not game_id:
            if row["id"].isdigit():
                game_id = self.query("games/steam/" + row["id"])["id"]
            else:
                name = row.get("lookupTitle") or row["title"]
                result = unique(self.query("search/autocomplete/" + quote(name, safe="")), name)
                if not result:
                    return {}
                game_id = result["id"]
        info = {"steamGridId": int(game_id), "images": {}, "artists": {}}
        for kind, path in (("cover", "grids"), ("hero", "heroes"), ("logo", "logos")):
            params = "types=static&nsfw=false&humor=false&epilepsy=false"
            if kind == "cover":
                params += "&dimensions=600x900"
            candidates = self.query(f"{path}/game/{int(game_id)}?{params}")
            for item in candidates[:5]:
                if any(item.get(k) for k in ("nsfw", "humor", "epilepsy", "animated")):
                    continue
                try:
                    info["images"][kind] = artwork(item["url"], kind, cache / row["id"])
                except (ValueError, OSError):
                    continue
                if item.get("author", {}).get("name"):
                    info["artists"][kind] = item["author"]["name"][:80]
                break
        return info
