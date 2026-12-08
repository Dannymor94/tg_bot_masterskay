import csv
from datetime import UTC, datetime

import pytest

from crm_lite.store import Store
from crm_lite.yclients_csv import MARKETING, NAME, PHONE, PROCESSING, import_export, inspect_export


def export(path, rows, delimiter=","):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream, delimiter=delimiter)
        writer.writerow([NAME, PHONE, MARKETING, PROCESSING, "Комментарий"])
        writer.writerows([*row, "ignored"] for row in rows)
    return path


def test_native_preview_and_duplicate_denial(tmp_path):
    p = export(
        tmp_path / "synthetic.csv",
        [
            ("A", "+12025550101", "Да", "Да"),
            ("B", "+12025550102", "Да", "Да"),
            ("B2", "+12025550102", "Нет", "Да"),
            ("C", "+12025550103", "", "Да"),
            ("D", "+12025550104", "Да", "Нет"),
            ("A2", "+12025550101", "ДА", " да "),
            ("E", "invalid", "Да", "Да"),
        ],
        ";",
    )
    counts = inspect_export(p)
    assert counts == {
        "rows": 7,
        "denied": 3,
        "invalid": 1,
        "duplicate": 1,
        "conflict": 1,
        "eligible": 1,
    }
    store = Store(tmp_path / "crm.db", {1, 2})
    with pytest.raises(PermissionError):
        import_export(store, 999, p)
    assert import_export(store, 1, p)["added"] == 1
    assert import_export(store, 1, p)["already_present"] == 1
    now = datetime(2026, 12, 8, 8, tzinfo=UTC)
    text = "\n---\n".join(["Demo", "Feedback", "10", "First", "Reply", "Follow", "Ref", "Clarify"])
    store.publish(1, store.draft(1, text))
    a = store.next_contact(2, now)
    assert a is not None
    assert a["phone"] == "12025550101"
    assert store.record(2, a["id"], a["revision"], "optout", now)
    assert import_export(store, 1, p)["added"] == 0
    assert store.next_contact(2, now) is None


def test_native_conflicting_existing_contact_blocks_transaction(tmp_path):
    store = Store(tmp_path / "crm.db", {1, 2})
    p = export(tmp_path / "old.csv", [("A", "+12025550101", "Да", "Да")])
    assert import_export(store, 1, p)["added"] == 1
    p = export(
        tmp_path / "changed.csv",
        [
            ("A", "+12025550101", "Нет", "Да"),
            ("B", "+12025550102", "Да", "Да"),
        ],
    )
    with pytest.raises(ValueError, match="conflict"):
        import_export(store, 1, p)
    with store.tx() as db:
        assert db.execute("SELECT COUNT(*) FROM contacts").fetchone()[0] == 1


def test_native_missing_consent_header_fails(tmp_path):
    p = tmp_path / "bad.csv"
    p.write_text("Имя,Телефон\nA,+12025550101\n", encoding="utf-8")
    with pytest.raises(ValueError):
        inspect_export(p)


def test_native_all_no_creates_no_contact(tmp_path):
    p = export(
        tmp_path / "synthetic.csv",
        [("A", "+12025550101", "Нет", "Нет"), ("B", "+12025550102", "Нет", "Нет")],
    )
    assert inspect_export(p)["eligible"] == 0
    store = Store(tmp_path / "crm.db", {1, 2})
    assert import_export(store, 1, p)["added"] == 0
