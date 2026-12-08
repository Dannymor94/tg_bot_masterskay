"""Read the client-export schema locally. Denied/unknown consent always wins."""

import csv
from pathlib import Path

from crm_lite.store import Store, phone_number

NAME = "Имя"
PHONE = "Телефон"
MARKETING = "Согласен на получение рассылок"
PROCESSING = "Согласен на обработку персональных данных"
REQUIRED = {NAME, PHONE, MARKETING, PROCESSING}


def read_export(path: Path) -> tuple[dict[str, int], dict[str, str], set[str]]:
    """Return counts, approved name/phone pairs, and blocked normalized numbers.

    Never print or return raw export rows to the caller. A negative or unknown
    consent flag in any duplicate row disqualifies the number globally.
    """
    counts = dict(rows=0, denied=0, invalid=0, duplicate=0, conflict=0, eligible=0)
    approved: dict[str, str] = {}
    blocked: set[str] = set()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        first_line = stream.readline()
        stream.seek(0)
        delimiter = ";" if first_line.count(";") > first_line.count(",") else ","
        reader = csv.DictReader(stream, delimiter=delimiter, strict=True)
        headers = [str(x).strip() for x in reader.fieldnames or []]
        if len(set(headers)) != len(headers) or not REQUIRED <= set(headers):
            raise ValueError("unexpected client export headers")
        reader.fieldnames = headers
        for row in reader:
            counts["rows"] += 1
            if None in row or any(row.get(h) is None for h in REQUIRED):
                raise ValueError("malformed client export")
            try:
                phone = phone_number(str(row[PHONE]))
            except ValueError:
                counts["invalid"] += 1
                continue
            flags = [str(row[h]).strip().casefold() for h in (MARKETING, PROCESSING)]
            if flags != ["да", "да"]:
                counts["denied"] += 1
                blocked.add(phone)
                continue
            name = str(row[NAME]).strip()
            if not name or len(name) > 100:
                counts["invalid"] += 1
                blocked.add(phone)
                continue
            if phone in approved:
                counts["duplicate"] += 1
            else:
                approved[phone] = name
    for phone in blocked:
        if approved.pop(phone, None) is not None:
            counts["conflict"] += 1
    counts["eligible"] = len(approved)
    return counts, approved, blocked


def inspect_export(path: Path) -> dict[str, int]:
    counts, _, _ = read_export(path)
    return counts


def import_export(store: Store, actor: int, path: Path) -> dict[str, int]:
    """Import explicitly approved rows only; do not overwrite existing clients."""
    store.owner_only(actor)
    counts, approved, blocked = read_export(path)
    with store.tx() as db:
        # A previous import might have accepted a number now blocked by the export.
        # Fail closed instead of silently leaving an existing outreach eligible.
        existing = {
            row["phone"]
            for row in db.execute(
                "SELECT phone FROM contacts WHERE state NOT IN ('optout','invalid')"
            )
        }
        if existing & blocked:
            raise ValueError("existing contacts conflict with consent; reconcile before import")
        added = 0
        for phone, name in approved.items():
            cur = db.execute(
                "INSERT OR IGNORE INTO contacts(name,phone) VALUES(?,?)", (name, phone)
            )
            added += cur.rowcount
    return {**counts, "added": added, "already_present": len(approved) - added}def test_shared_report_and_permissions(store):
    a = store.next_contact(2, NOW)
    assert a is not None
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    assert "Первичные касания: 1" in store.report(1, NOW)
    assert store.report(1, NOW) == store.report(2, NOW)
    assert "Сотрудник 3" in store.report(2, NOW)
    assert a["phone"] not in store.report(2, NOW)
    with pytest.raises(PermissionError):
        store.report(999, NOW)
    with pytest.raises(PermissionError):
        store.publish(999, 1)


def test_same_permissions_and_revision_edit(store):
    a = store.next_contact(1, NOW)
    assert a is not None
    version = store.mission(2, NOW)["version"]
    new = store.change(2, version, "first", "New script")
    assert store.mission(1, NOW)["version"] == new
    with pytest.raises(ValueError):
        store.change(3, version, "first", "Stale")
    assert store.next_contact(1, NOW)["config"]["first"] == "First"
    assert store.next_contact(2, NOW)["config"]["first"] == "New script"


def test_dialogue_notes_and_no_false_progress(store):
    a = store.next_contact(2, NOW)
    assert a is not None
    assert not store.record(2, a["id"], a["revision"], "reply", NOW)
    assert store.mission(2, NOW)["sent"] == 0
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    assert store.mission(2, NOW)["sent"] == 1
    assert store.dialogues(2, NOW)[0]["id"] == a["id"]
    assert store.get_card(3, a["id"]) is None
    with pytest.raises(PermissionError):
        store.note(3, a["id"], "not allowed", NOW)
    store.note(2, a["id"], "Synthetic feedback", NOW)
    assert any("Synthetic feedback" in x for x in store.history(2, a["id"]))
    card = store.get_card(2, a["id"])
    assert card is not None
    assert store.record(2, card["id"], card["revision"], "interest", NOW)
    assert store.mission(2, NOW)["sent"] == 1
    assert store.next_contact(2, NOW)["id"] == a["id"]
