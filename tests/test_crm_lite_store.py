from datetime import UTC, datetime, timedelta

import pytest

from crm_lite.store import Store

NOW = datetime(2026, 12, 8, 8, tzinfo=UTC)
CAMPAIGN = "\n---\n".join(
    ["Demo", "Feedback", "2", "First", "Reply", "Follow", "Referral", "Clarify"]
)


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "crm.sqlite3", 1, {2, 3})
    p = tmp_path / "synthetic.csv"
    p.write_text(
        "name,phone,eligible\nA,+12025550101,yes\nB,+12025550102,yes\n"
        "A2,+12025550101,yes\nC,+12025550103,no\n",
        encoding="utf-8",
    )
    assert s.import_csv(1, p) == {"added": 2, "duplicate": 1, "rejected": 1}
    s.publish(1, s.draft(1, CAMPAIGN))
    return s


def test_assignments_are_distinct_and_persistent(store):
    a = store.next_contact(2, NOW)
    b = store.next_contact(3, NOW)
    assert a["id"] != b["id"]
    assert store.next_contact(2, NOW) == a
    assert Store(store.path, 1, {2, 3}).next_contact(2, NOW) == a
    assert not store.record(3, a["id"], a["revision"], "sent", NOW)
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    assert not store.record(2, a["id"], a["revision"], "sent", NOW)


def test_late_reply_and_optout(store):
    a = store.next_contact(2, NOW)
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    found = store.find(2, a["phone"])[0]
    assert store.record(2, found["id"], found["revision"], "reply", NOW)
    ready = store.next_contact(2, NOW)
    assert ready["id"] == a["id"]
    assert store.record(2, ready["id"], ready["revision"], "optout", NOW)
    assert not store.find(2, a["phone"])
    assert store.next_contact(2, NOW)["id"] != a["id"]


def test_version_and_followup(store):
    a = store.next_contact(2, NOW)
    store.publish(1, store.draft(1, CAMPAIGN.replace("First", "Changed")))
    assert store.next_contact(2, NOW)["config"]["first"] == "First"
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    follow = store.next_contact(2, NOW + timedelta(days=3))
    assert follow["id"] == a["id"]
    assert follow["phase"] == "follow"
    assert follow["config"]["first"] == "First"


def test_report_and_submission(store):
    a = store.next_contact(2, NOW)
    assert store.record(2, a["id"], a["revision"], "sent", NOW)
    assert "Первичные касания: 1" in store.report(1, NOW)
    assert "Первичные касания: 1" in store.report(2, NOW)
    assert "Администратор 3" not in store.report(2, NOW)
    report = store.submit_report(2, NOW)
    assert store.submit_report(2, NOW) == report
    assert len(store.pending_reports()) == 1
    assert a["phone"] not in store.pending_reports()[0]["body"]
    store.mark_report_sent(report)
    assert store.pending_reports() == []
    with pytest.raises(PermissionError):
        store.report(999, NOW)
    with pytest.raises(PermissionError):
        store.publish(2, 1)
