"""Maintain the private PostgreSQL catalogue and publish an atomic, read-only snapshot."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError

import psycopg
from psycopg.types.json import Jsonb
from providers import IGDB, SteamGrid

CACHE = Path("/cache")
CATALOG = Path("/catalog/rows.json")
SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
    id text PRIMARY KEY, source jsonb NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS metadata (
    game_id text REFERENCES games(id) ON DELETE CASCADE,
    provider text NOT NULL, identity text NOT NULL, data jsonb NOT NULL,
    checked timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (game_id,provider)
);
"""


def credentials():
    def read(name):
        try:
            return (Path("/keys") / name).read_text().strip()
        except FileNotFoundError:
            return ""
    return {"igdb": (read("TWITCH_CLIENT_ID"), read("TWITCH_CLIENT_SECRET")),
            "steamgrid": (read("STEAMGRIDDB_KEY"),)}


def identity(row):
    fields = ("title", "lookupTitle", "igdbId", "steamGridId")
    return hashlib.sha256(json.dumps([row.get(f) for f in fields]).encode()).hexdigest()


def publish(db):
    result = {}
    for row, provider, key, data in db.execute("""
        SELECT source,provider,identity,data FROM games
        LEFT JOIN metadata ON id=game_id WHERE active"""):
        info = result.setdefault(row["id"], {"title": row["title"]})
        if key == identity(row):
            info[provider] = data
    tmp = CACHE / ".metadata.tmp"
    tmp.write_text(json.dumps(result))
    tmp.replace(CACHE / "metadata.json")


def refresh(db, rows, secrets):
    with db.transaction():
        db.execute("UPDATE games SET active=false WHERE active")
        for row in rows:
            if not re.fullmatch("[a-z0-9]+", row["id"]):
                raise ValueError("Invalid catalogue identifier")
            db.execute("""INSERT INTO games(id,source) VALUES(%s,%s)
                        ON CONFLICT(id) DO UPDATE SET source=excluded.source,active=true""",
                       (row["id"], Jsonb(row)))
    publish(db)
    for provider, client in [("igdb", IGDB), ("steamgrid", SteamGrid)]:
        if not all(secrets[provider]):
            print(provider, "awaiting credentials")
            continue
        service = None
        changes = failures = 0
        for row in rows:
            fingerprint = identity(row)
            found = db.execute("""SELECT data FROM metadata WHERE game_id=%s AND provider=%s
                        AND identity=%s AND checked > now() - interval '7 days'""",
                        (row["id"], provider, fingerprint)).fetchone()
            if found and all((CACHE / row["id"] / name).is_file()
                             for name in found[0].get("images", {}).values()):
                continue
            try:
                service = service or client(*secrets[provider])
                data = service.lookup(row, CACHE)
            except HTTPError as exc:
                if exc.code in (401, 403, 429) or not service:
                    print(provider, "deferred HTTP", exc.code)
                    break
                if exc.code != 404:
                    failures += 1
                    if failures >= 4:
                        break
                    continue
                data = {}
            except (OSError, KeyError, TypeError, ValueError, IndexError) as exc:
                failures += 1
                print(provider, "lookup failed", type(exc).__name__)
                if failures >= 4 or not service:
                    break
                continue
            # A temporary empty response should not erase a good match or cached image.
            db.execute("""INSERT INTO metadata(game_id,provider,identity,data) VALUES(%s,%s,%s,%s)
                       ON CONFLICT(game_id,provider) DO UPDATE SET checked=now(), identity=excluded.identity,
                       data=CASE WHEN metadata.identity<>excluded.identity THEN excluded.data
                          WHEN excluded.data='{}' THEN metadata.data
                          WHEN excluded.provider='steamgrid' THEN excluded.data || jsonb_build_object(
                            'images',coalesce(metadata.data->'images','{}') || excluded.data->'images',
                            'artists',coalesce(metadata.data->'artists','{}') || excluded.data->'artists')
                          ELSE excluded.data END""", (row["id"], provider, fingerprint, Jsonb(data)))
            changes += 1
            if changes == 1 or changes % 5 == 0:
                publish(db)
        publish(db)
        print(provider, "checked", changes, "errors", failures)
    # Keep old artwork for already-open tabs, then bound storage after revisions.
    snapshot = json.loads((CACHE / "metadata.json").read_text())
    live = {CACHE / app / file for app, entry in snapshot.items()
            for file in entry.get("steamgrid", {}).get("images", {}).values()}
    for path in CACHE.glob("*/sg-*"):
        if path not in live and path.stat().st_mtime < time.time() - 7*86400:
            path.unlink()


if __name__ == "__main__":
    previous = None
    due = 0
    while True:
        try:
            secrets = credentials()
            raw = CATALOG.read_bytes()
            state = (raw, secrets)
            if state != previous or time.monotonic() >= due:
                rows = json.loads(raw)
                with psycopg.connect("host=/var/run/postgresql dbname=hollyplay user=catalog connect_timeout=3",
                                     autocommit=True) as db:
                    db.execute(SCHEMA)
                    print(datetime.now(timezone.utc).isoformat(), "catalogue", len(rows))
                    refresh(db, rows, secrets)
                previous = state
                due = time.monotonic() + 3600
        except Exception as exc:
            # Never log headers, bodies, tokens or local user data.
            print("catalogue retry", type(exc).__name__)
        time.sleep(20)
