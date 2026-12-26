import json
import typing
import unittest
from pathlib import Path

from backend import catalog, db_models, progress

CATALOG_JSON = Path(__file__).resolve().parents[2] / "docs" / "catalog.json"


class CatalogTests(unittest.TestCase):
    def test_backend_catalog_matches_shared_fixture(self):
        self.assertEqual(catalog.as_dict(), json.loads(CATALOG_JSON.read_text(encoding="utf-8")))

    def test_route_validation_uses_the_catalog(self):
        self.assertEqual(typing.get_args(progress.LessonId), catalog.LESSON_IDS)
        self.assertEqual(typing.get_args(progress.ConceptId), catalog.CONCEPT_IDS)
        self.assertEqual(typing.get_args(progress.Assessment), catalog.ASSESSMENT)

    def test_migration_value_lists_match_the_catalog(self):
        from importlib import import_module
        migration = import_module("backend.migrations.versions.0002_learning_loop")
        self.assertEqual(migration.LESSONS, catalog.LESSON_IDS)
        self.assertEqual(migration.CONCEPTS, catalog.CONCEPT_IDS)
        self.assertEqual(set(migration.NEW_TABLES) | {"learner_profiles", "learner_settings", "lesson_progress", "practice_attempts"},
                         {t.name for t in db_models.Base.metadata.sorted_tables if t.schema == db_models.SCHEMA})

    def test_unknown_lesson_is_no_recommendation(self):
        self.assertEqual(catalog.normalize_lesson_id(" waiting "), "waiting")
        for value in ("buy-now", "", None, 3, "First"):
            self.assertIsNone(catalog.normalize_lesson_id(value))

    def test_concepts_are_filtered_unique_and_capped(self):
        self.assertEqual(catalog.normalize_concept_ids("support, resistance,support,nifty"), ["support", "resistance"])
        self.assertEqual(catalog.normalize_concept_ids(["waiting", "support", "resistance", "role_reversal"], max_items=3),
                         ["waiting", "support", "resistance"])
        self.assertEqual(catalog.normalize_concept_ids(None), [])
        self.assertEqual(catalog.concepts_for_lesson("support-resistance"), ["support", "resistance"])


if __name__ == "__main__":
    unittest.main()
