from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import providers


class Providers(unittest.TestCase):
    def test_ignore_ambiguous_search_and_use_explicit_identifier(self):
        client = object.__new__(providers.IGDB)
        row = dict(id="custom", title="My game", lookupTitle="The Game")
        with patch.object(client, "query", return_value=[
            dict(id=1, name="The Game"), dict(id=2, name="THE GAME")]):
            self.assertEqual(client.lookup(row, None), {})
        with patch.object(client, "query", return_value=[dict(id=2, name="The Game")]) as query:
            self.assertEqual(client.lookup(dict(row, igdbId=2), None)["igdbId"], 2)
            self.assertIn("where id = 2;", query.call_args.args[1])

    def test_steam_id_before_title(self):
        game = dict(id=15, name="Different name", genres=[dict(name="Adventure")],
                    first_release_date=1672531200, total_rating_count=12, total_rating=88.3)
        client = object.__new__(providers.IGDB)
        with patch.object(client, "query", side_effect=[[dict(game=15)], [game]]) as query:
            info = client.lookup(dict(id="730", title="Original title"), None)
            self.assertIn('uid = "730"', query.call_args_list[0].args[1])
            self.assertEqual(info, dict(igdbId=15, name="Different name", genres=["Adventure"], year=2023, rating=88))

    def test_only_safe_static_art(self):
        client = providers.SteamGrid("unused")
        assets = [dict(nsfw=True, url="blocked"), dict(url="safe", author={"name": "Art"})]
        with patch.object(client, "query", side_effect=[dict(id=3), assets, [], []]), \
                patch.object(providers, "artwork", return_value="cover.jpg") as save:
            info = client.lookup(dict(id="123"), Path("test"))
            save.assert_called_once_with("safe", "cover", Path("test/123"))
            self.assertEqual(info["artists"], dict(cover="Art"))


if __name__ == "__main__":
    unittest.main()
