"""Isolated CRM-LITE persistence. No network calls or production data fixtures."""

import csv
import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

MOSCOW = ZoneInfo("Europe/Moscow")
KINDS = (
    "first_sent",
    "follow_sent",
    "reply",
    "interest",
    "feedback",
    "referral",
    "objection",
    "closed",
    "skip",
    "invalid",
    "optout",
)
SCHEMA = """
CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY, config TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE,
    owner INTEGER, campaign INTEGER REFERENCES campaigns(id),
    state TEXT NOT NULL DEFAULT 'new', phase TEXT NOT NULL DEFAULT 'first',
    due TEXT, revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS actions (
    id INTEGER PRIMARY KEY, contact INTEGER NOT NULL REFERENCES contacts(id),
    actor INTEGER NOT NULL, campaign INTEGER NOT NULL REFERENCES campaigns(id),
    revision INTEGER NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL,
    at TEXT NOT NULL, UNIQUE(contact, revision)
);
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY, contact INTEGER NOT NULL REFERENCES contacts(id),
    actor INTEGER NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_claim_per_admin
ON contacts(owner) WHERE state='claimed';
CREATE INDEX IF NOT EXISTS contact_queue ON contacts(owner,state,due);
CREATE INDEX IF NOT EXISTS action_report ON actions(day,actor,kind);
"""


def stamp(now: datetime) -> str:
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    return now.astimezone(UTC).isoformat()


def day(now: datetime) -> str:
    stamp(now)
    return now.astimezone(MOSCOW).date().isoformat()


def phone_number(value: str) -> str:
    if not re.fullmatch(r"[+\d ()\-]+", value.strip(), re.ASCII):
        raise ValueError("phone")
    digits = re.sub(r"\D", "", value, flags=re.ASCII)
    if len(digits) == 11 and digits.startswith("8"):
        digits = "7" + digits[1:]
    if len(digits) == 10:
        digits = "7" + digits
    if not re.fullmatch(r"[1-9][0-9]{10,14}", digits):
        raise ValueError("phone")
    return digits


def parse_campaign(text: str) -> dict:
    parts = [part.strip() for part in text.split("\n---\n")]
    if len(parts) != 8:
        raise ValueError("eight fields required")
    name, goal, quota, first, reply, follow, referral, clarify = parts
    if not all(parts) or len(name) > 80 or len(goal) > 200:
        raise ValueError("invalid name/goal")
    if not quota.isascii() or not quota.isdecimal() or not 1 <= int(quota) <= 30:
        raise ValueError("invalid quota")
    if any(len(s) > 600 for s in (first, reply, follow, referral, clarify)):
        raise ValueError("script too long")
    return dict(
        name=name,
        goal=goal,
        quota=int(quota),
        first=first,
        reply=reply,
        follow=follow,
        referral=referral,
        clarify=clarify,
    )


class Store:
    def __init__(self, path: Path, staff_ids: set[int]):
        if not staff_ids or any(a <= 0 for a in staff_ids):
            raise ValueError("invalid staff IDs")
        self.path = path
        self.staff_ids = frozenset(staff_ids)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self.tx() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def tx(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def staff(self, actor: int) -> None:
        if actor not in self.staff_ids:
            raise PermissionError("staff only")

    def import_csv(self, actor: int, file: Path) -> dict:
        """Offline operation: explicit eligible=yes, no overwrite of existing records."""
        self.staff(actor)
        result = dict(added=0, duplicate=0, rejected=0)
        with file.open(encoding="utf-8-sig", newline="") as stream, self.tx() as db:
            reader = csv.DictReader(stream)
            if not {"name", "phone", "eligible"} <= set(reader.fieldnames or []):
                raise ValueError("required CSV headers: name,phone,eligible")
            for row in reader:
                name = (row.get("name") or "").strip()
                try:
                    phone = phone_number(row.get("phone") or "")
                    if not name or len(name) > 100 or row.get("eligible") != "yes":
                        raise ValueError("ineligible")
                except ValueError:
                    result["rejected"] += 1
                    continue
                cur = db.execute(
                    "INSERT OR IGNORE INTO contacts(name,phone) VALUES(?,?)", (name, phone)
                )
                result["added" if cur.rowcount else "duplicate"] += 1
        return result

    def draft(self, actor: int, text: str) -> int:
        self.staff(actor)
        config = parse_campaign(text)
        with self.tx() as db:
            row = db.execute(
                "INSERT INTO campaigns(config) VALUES(?) RETURNING id",
                (json.dumps(config, ensure_ascii=False),),
            ).fetchone()
            return int(row["id"])

    def publish(self, actor: int, version: int) -> None:
        self.staff(actor)
        with self.tx() as db:
            if not db.execute("SELECT id FROM campaigns WHERE id=?", (version,)).fetchone():
                raise ValueError("unknown revision")
            db.execute("UPDATE campaigns SET published=0 WHERE published=1")
            db.execute("UPDATE campaigns SET published=1 WHERE id=?", (version,))

    def pause(self, actor: int) -> None:
        self.staff(actor)
        with self.tx() as db:
            db.execute("UPDATE campaigns SET published=0 WHERE published=1")

    @staticmethod
    def active(db):
        return db.execute("SELECT * FROM campaigns WHERE published=1").fetchone()

    @staticmethod
    def card(db, contact: int) -> dict:
        row = dict(db.execute("SELECT * FROM contacts WHERE id=?", (contact,)).fetchone())
        row["config"] = json.loads(
            db.execute("SELECT config FROM campaigns WHERE id=?", (row["campaign"],)).fetchone()[
                "config"
            ]
        )
        return row

    def mission(self, actor: int, now: datetime) -> dict:
        self.staff(actor)
        with self.tx() as db:
            active = self.active(db)
            cfg = json.loads(active["config"]) if active else None
            sent = db.execute(
                """SELECT COUNT(DISTINCT contact) FROM actions
                   WHERE actor=? AND day=? AND kind='first_sent'""",
                (actor, day(now)),
            ).fetchone()[0]
            due = db.execute(
                """SELECT COUNT(*) FROM contacts WHERE owner=? AND due<=?
                   AND state IN ('ready','waiting')""",
                (actor, stamp(now)),
            ).fetchone()[0]
            available = db.execute("SELECT COUNT(*) FROM contacts WHERE state='new'").fetchone()[0]
            return dict(
                config=cfg,
                version=active["id"] if active else None,
                sent=sent,
                due=due,
                available=available,
            )

    def versions(self, actor: int) -> list[dict]:
        self.staff(actor)
        with self.tx() as db:
            return [
                dict(id=r["id"], name=json.loads(r["config"])["name"], active=r["published"])
                for r in db.execute("SELECT * FROM campaigns ORDER BY id DESC LIMIT 8")
            ]

    def change(self, actor: int, version: int, field: str, value: str) -> int:
        self.staff(actor)
        fields = ("name", "goal", "quota", "first", "reply", "follow", "referral", "clarify")
        if field not in fields:
            raise ValueError("unknown field")
        with self.tx() as db:
            active = self.active(db)
            if active is None or active["id"] != version:
                raise ValueError("campaign changed; reopen settings")
            cfg = json.loads(active["config"])
            cfg[field] = value.strip()
            config = parse_campaign("\n---\n".join(str(cfg[k]) for k in fields))
            row = db.execute(
                "INSERT INTO campaigns(config,published) VALUES(?,0) RETURNING id",
                (json.dumps(config, ensure_ascii=False),),
            ).fetchone()
            new = int(row["id"])
            db.execute("UPDATE campaigns SET published=0 WHERE published=1")
            db.execute("UPDATE campaigns SET published=1 WHERE id=?", (new,))
            return new

    def dialogues(self, actor: int, now: datetime) -> list[dict]:
        self.staff(actor)
        with self.tx() as db:
            return [
                dict(r)
                for r in db.execute(
                    """SELECT id,name,state,due FROM contacts WHERE owner=?
                       AND state IN ('claimed','ready','waiting') AND phase!='first'
                       ORDER BY CASE WHEN due<=? THEN 0 ELSE 1 END,due IS NULL,due,id LIMIT 30""",
                    (actor, stamp(now)),
                )
            ]

    def get_card(self, actor: int, contact: int) -> dict | None:
        self.staff(actor)
        with self.tx() as db:
            row = db.execute(
                """SELECT id FROM contacts WHERE id=? AND owner=?
                   AND state NOT IN ('invalid','optout','new')""",
                (contact, actor),
            ).fetchone()
            return self.card(db, contact) if row else None

    def history(self, actor: int, contact: int) -> list[str]:
        self.staff(actor)
        with self.tx() as db:
            if not db.execute(
                "SELECT id FROM contacts WHERE id=? AND owner=? AND state!='optout'",
                (contact, actor),
            ).fetchone():
                raise PermissionError("not assigned")
            rows = db.execute(
                """SELECT at,kind AS body FROM actions WHERE contact=?
                   UNION ALL SELECT at,body FROM notes WHERE contact=?
                   ORDER BY at DESC LIMIT 6""",
                (contact, contact),
            ).fetchall()
            return [f"{r['at'][:10]} · {r['body']}" for r in rows]

    def note(self, actor: int, contact: int, value: str, now: datetime) -> None:
        self.staff(actor)
        value = value.strip()
        if not value or len(value) > 400:
            raise ValueError("note length")
        with self.tx() as db:
            if not db.execute(
                """SELECT id FROM contacts WHERE id=? AND owner=?
                   AND state NOT IN ('new','optout','invalid')""",
                (contact, actor),
            ).fetchone():
                raise PermissionError("not assigned")
            db.execute(
                "INSERT INTO notes(contact,actor,body,at) VALUES(?,?,?,?)",
                (contact, actor, value, stamp(now)),
            )

    def next_contact(self, actor: int, now: datetime) -> dict | None:
        self.staff(actor)
        with self.tx() as db:
            existing = db.execute(
                "SELECT id FROM contacts WHERE owner=? AND state='claimed'", (actor,)
            ).fetchone()
            if existing:
                return self.card(db, existing["id"])
            due = db.execute(
                """SELECT id FROM contacts WHERE owner=? AND state IN ('ready','waiting')
                   AND due<=? AND phase!='first'
                   ORDER BY CASE WHEN state='ready' THEN 0 ELSE 1 END,due,id LIMIT 1""",
                (actor, stamp(now)),
            ).fetchone()
            if due:
                db.execute(
                    """UPDATE contacts SET state='claimed',revision=revision+1 WHERE id=?""",
                    (due["id"],),
                )
                return self.card(db, due["id"])
            active = self.active(db)
            if active is None:
                return None
            quota = json.loads(active["config"])["quota"]
            sent = db.execute(
                """SELECT COUNT(DISTINCT contact) FROM actions
                   WHERE actor=? AND day=? AND kind='first_sent'""",
                (actor, day(now)),
            ).fetchone()[0]
            if sent >= quota:
                return None
            row = db.execute(
                """SELECT id FROM contacts WHERE state='new'
                   OR (owner=? AND phase='first' AND state='waiting' AND due<=?)
                   ORDER BY CASE WHEN owner=? THEN 0 ELSE 1 END,id LIMIT 1""",
                (actor, stamp(now), actor),
            ).fetchone()
            if row is None:
                return None
            db.execute(
                """UPDATE contacts SET owner=?,campaign=?,state='claimed',due=NULL,
                   revision=revision+1 WHERE id=?""",
                (actor, active["id"], row["id"]),
            )
            return self.card(db, row["id"])

    def find(self, actor: int, query: str) -> list[dict]:
        self.staff(actor)
        query = query.strip()[:100]
        if not query:
            return []
        digits = re.sub(r"\D", "", query)
        with self.tx() as db:
            rows = db.execute(
                """SELECT id FROM contacts WHERE owner=? AND state NOT IN
                   ('invalid','optout') AND (instr(name,?)>0 OR (?!='' AND instr(phone,?)>0))
                   ORDER BY id LIMIT 5""",
                (actor, query, digits, digits),
            ).fetchall()
            return [self.card(db, row["id"]) for row in rows]

    def record(self, actor: int, contact: int, revision: int, action: str, now: datetime) -> bool:
        self.staff(actor)
        if action not in {
            "sent",
            "reply",
            "interest",
            "feedback",
            "referral",
            "objection",
            "closed",
            "skip",
            "invalid",
            "optout",
        }:
            raise ValueError("unknown action")
        with self.tx() as db:
            row = db.execute(
                "SELECT * FROM contacts WHERE id=? AND owner=?", (contact, actor)
            ).fetchone()
            if (
                row is None
                or row["revision"] != revision
                or row["state"] in ("new", "invalid", "optout")
            ):
                return False
            state, phase, due, kind = row["state"], row["phase"], None, action
            if action == "sent":
                if state not in ("claimed", "ready"):
                    return False
                kind = "first_sent" if phase == "first" else "follow_sent"
                state = "waiting"
                if phase == "first":
                    phase = "follow"
                    due = stamp(now + timedelta(days=3))
            elif action == "skip":
                if state not in ("claimed", "ready", "waiting"):
                    return False
                state = "waiting"
                due = stamp(now + timedelta(days=1))
            elif action in ("reply", "interest", "feedback", "referral", "objection"):
                if phase == "first":
                    return False
                state, phase, due = "ready", "reply", stamp(now)
                if action == "referral":
                    state, due = "closed", None
                if action == "feedback":
                    phase = "referral"
                if action == "objection":
                    phase = "clarify"
            else:
                state = action
            db.execute(
                """INSERT INTO actions(contact,actor,campaign,revision,kind,day,at)
                   VALUES(?,?,?,?,?,?,?)""",
                (contact, actor, row["campaign"], revision, kind, day(now), stamp(now)),
            )
            db.execute(
                """UPDATE contacts SET state=?,phase=?,due=?,revision=revision+1
                   WHERE id=?""",
                (state, phase, due, contact),
            )
            return True

    def transfer(self, actor: int, contact: int, target: int) -> bool:
        self.staff(actor)
        self.staff(target)
        with self.tx() as db:
            return bool(
                db.execute(
                    """UPDATE contacts SET owner=?,revision=revision+1,
                   state=CASE WHEN state='claimed' THEN 'waiting' ELSE state END,
                   due=CASE WHEN state='claimed' THEN ? ELSE due END
                   WHERE id=? AND owner IS NOT NULL AND state NOT IN ('invalid','optout')""",
                    (target, stamp(datetime.now(UTC)), contact),
                ).rowcount
            )

    def report(self, actor: int, now: datetime) -> str:
        self.staff(actor)
        with self.tx() as db:
            return self.report_text(db, actor, now)

    def report_text(self, db, actor: int, now: datetime) -> str:
        ids = sorted(self.staff_ids)
        active = self.active(db)
        quota = json.loads(active["config"])["quota"] if active else None
        lines = [f"Отчёт • {day(now)} (МСК)", f"План сейчас: {quota or 'пауза'}"]
        labels = {
            "first_sent": "Первичные касания",
            "follow_sent": "Продолжения",
            "reply": "Ответили",
            "interest": "Интерес",
            "feedback": "Обратная связь",
            "referral": "Рекомендации",
            "objection": "Сомнения",
            "closed": "Завершено",
            "skip": "Отложено",
            "invalid": "Неверные номера",
            "optout": "Не беспокоить",
        }
        total = dict.fromkeys(KINDS, 0)
        for staff_id in ids:
            counts = dict(
                db.execute(
                    """SELECT kind,COUNT(DISTINCT contact) FROM actions
                   WHERE actor=? AND day=? GROUP BY kind""",
                    (staff_id, day(now)),
                ).fetchall()
            )
            counts["reply"] = db.execute(
                """SELECT COUNT(DISTINCT contact) FROM actions WHERE actor=? AND day=?
                   AND kind IN ('reply','interest','feedback','referral','objection')""",
                (staff_id, day(now)),
            ).fetchone()[0]
            for kind in KINDS:
                total[kind] += counts.get(kind, 0)
            due = db.execute(
                """SELECT COUNT(*) FROM contacts WHERE owner=? AND due<=?
                   AND state IN ('ready','waiting')""",
                (staff_id, stamp(now)),
            ).fetchone()[0]
            waiting = db.execute(
                "SELECT COUNT(*) FROM contacts WHERE owner=? AND state='waiting'",
                (staff_id,),
            ).fetchone()[0]
            lines.append(f"\nСотрудник {staff_id}")
            lines.append(f"План: {counts.get('first_sent', 0)}/{quota or '—'}")
            lines.extend(f"{labels[k]}: {counts.get(k, 0)}" for k in KINDS)
            lines.append(f"Ожидают: {waiting} | Действия к сроку: {due}")
        if ids:
            lines.extend(
                [
                    "\nИТОГО (по сотрудникам)",
                    f"План: {total['first_sent']}/{quota * len(ids) if quota else '—'}",
                    *(f"{labels[k]}: {total[k]}" for k in KINDS),
                ]
            )
        return "\n".join(lines)
