"""Single-menu CRM-LITE. Manual external contact; no automated customer messages."""

import argparse
import asyncio
import csv
import logging
import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote

from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import Command
from aiogram.types import (
    CallbackQuery,
    ForceReply,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
)

from crm_lite.store import Store
from crm_lite.yclients_csv import import_export, inspect_export

LOG = logging.getLogger("crm_lite")
MENU = [
    ["Миссия дня", "Мои диалоги"],
    ["Клиенты", "Скрипты"],
    ["Настройки задания", "Отчёт"],
]
FIELDS = {
    "first": "Первое касание",
    "reply": "Ответ на интерес",
    "follow": "Повторное касание",
    "referral": "Рекомендации",
    "clarify": "Уточнение сомнений",
    "name": "Название",
    "goal": "Цель",
    "quota": "План на день",
}
DEFAULT = "\n---\n".join(
    [
        "Обратная связь",
        "Узнать потребности и помочь с выбором практики",
        "10",
        "{name}, добрый день! Подскажите, пожалуйста, как у Вас дела? Получается ли практиковать?",
        "Благодарю за ответ! Подскажите, пожалуйста, чем мы могли бы быть полезны?",
        "Добрый день! Если вопрос ещё актуален, буду рад помочь.",
        "Если захотите, поделитесь информацией о студии с друзьями.",
        "Подскажите, пожалуйста, что для Вас важно при выборе занятий?",
    ]
)
LABELS = {
    "claimed": "В работе",
    "ready": "Продолжить",
    "waiting": "Ждём ответа",
    "closed": "Завершено",
    "first_sent": "Первое касание",
    "follow_sent": "Продолжение",
    "reply": "Ответ",
    "interest": "Интерес",
    "feedback": "Отзыв",
    "referral": "Рекомендация",
    "objection": "Сомнения",
    "skip": "Отложено",
}


def now() -> datetime:
    return datetime.now(UTC)


def staff_id(message: Message, store: Store) -> int:
    actor = message.from_user
    if actor is None or actor.is_bot or message.chat.type != "private":
        raise PermissionError
    if message.chat.id != actor.id:
        raise PermissionError
    store.staff(actor.id)
    return actor.id


def menu() -> ReplyKeyboardMarkup:
    return ReplyKeyboardMarkup(
        keyboard=[[KeyboardButton(text=x) for x in row] for row in MENU],
        resize_keyboard=True,
    )


def keyboard(rows: list[list[tuple[str, str]]]) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text=label, callback_data=data) for label, data in row]
            for row in rows
        ]
    )


def chunks(body: str, limit: int = 3500) -> list[str]:
    parts = []
    remaining = body
    while len(remaining) > limit:
        cut = remaining.rfind("\n", 0, limit)
        cut = cut if cut > 0 else limit
        parts.append(remaining[:cut])
        remaining = remaining[cut:].lstrip("\n")
    if remaining:
        parts.append(remaining)
    return parts


def progress(mission: dict) -> str:
    cfg = mission["config"]
    if cfg is None:
        return "Миссия на паузе"
    quota = cfg["quota"]
    sent = mission["sent"]
    filled = min(10, sent * 10 // quota)
    bar = "■" * filled + "□" * (10 - filled)
    label = "Миссия выполнена!" if sent >= quota else "Миссия дня"
    return f"{label}\n{bar} {sent}/{quota}\nК продолжению: {mission['due']}"


async def show_card(
    message: Message, row: dict, mission: dict, mode: str = "d", more: bool = False
) -> None:
    config = row["config"]
    script = config[row["phase"]].replace("{name}", row["name"])
    prefix = f"c:{row['id']}:{row['revision']}:{mode}:"
    state = row["state"]
    can_send = state in ("claimed", "ready")
    buttons = []
    if state != "closed":
        url = f"https://wa.me/{row['phone']}"
        if can_send:
            url += f"?text={quote(script, safe='')}"
        buttons.append([InlineKeyboardButton(text="Открыть WhatsApp", url=url)])
    actions = []
    if can_send:
        actions.append(("Написал / позвонил", "sent"))
    if row["phase"] != "first":
        actions.append(("Есть ответ", "reply"))
    if state != "closed":
        actions.append(("Отложить", "skip"))
    if more:
        if row["phase"] != "first":
            actions.extend(
                [
                    ("Есть интерес", "interest"),
                    ("Получен отзыв", "feedback"),
                    ("Сомнения", "objection"),
                    ("Порекомендовал", "referral"),
                ]
            )
        actions.extend(
            [
                ("Заметка", "note"),
                ("История", "history"),
                ("Завершить", "closed"),
                ("Неверный номер", "invalid"),
                ("Не беспокоить", "optout"),
            ]
        )
    else:
        actions.append(("Другие действия", "more"))
    buttons.extend(
        [[InlineKeyboardButton(text=label, callback_data=prefix + key)] for label, key in actions]
    )
    status = LABELS.get(state, state)
    body = (
        f"{progress(mission)}\n\n{row['name']} • #{row['id']}\n+{row['phone']}\n{status}\n"
        f"Цель: {config['goal']}"
    )
    if can_send:
        body += f"\n\n{script}"
    elif state != "closed":
        body += "\n\nОтметьте ответ, когда он поступит."
    await message.answer(
        body, reply_markup=InlineKeyboardMarkup(inline_keyboard=buttons), protect_content=True
    )


def router_for(store: Store) -> Router:
    router = Router()
    pending: dict[int, tuple[int, str, int, str]] = {}

    async def prompt(message: Message, actor: int, kind: str, ref: int, field: str) -> None:
        label = (
            "Введите имя или телефон."
            if kind == "find"
            else "Краткая заметка по клиенту, до 400 символов."
            if kind == "note"
            else f"Введите новое значение: {FIELDS[field]}."
        )
        sent = await message.answer(label, reply_markup=ForceReply(selective=True))
        pending[actor] = (sent.message_id, kind, ref, field)

    async def mission_card(message: Message, actor: int, advance: bool = False) -> None:
        if advance:
            card = await asyncio.to_thread(store.next_contact, actor, now())
            if card:
                m = await asyncio.to_thread(store.mission, actor, now())
                await show_card(message, card, m, "m")
                return
        m = await asyncio.to_thread(store.mission, actor, now())
        cfg = m["config"]
        detail = f"\n{cfg['name']}\n{cfg['goal']}" if cfg else ""
        if advance:
            detail += "\nНет доступных действий. Проверьте диалоги и настройки."
        await message.answer(
            progress(m) + detail, reply_markup=keyboard([[("Продолжить миссию", "next")]])
        )

    async def settings(message: Message, actor: int, scripts: bool) -> None:
        m = await asyncio.to_thread(store.mission, actor, now())
        cfg, version = m["config"], m["version"]
        if cfg is None:
            versions = await asyncio.to_thread(store.versions, actor)
            rows = [[("Создать базовую миссию", "default")]]
            rows.extend([[(f"#{v['id']} {v['name']}", f"use:{v['id']}")] for v in versions])
            await message.answer("Выберите миссию.", reply_markup=keyboard(rows))
            return
        fields = (
            ("first", "reply", "follow", "referral", "clarify")
            if scripts
            else ("name", "goal", "quota")
        )
        rows = [[(FIELDS[f], f"edit:{version}:{f}")] for f in fields]
        if not scripts:
            rows.extend([[("Сменить миссию", "versions")], [("Пауза", "pause")]])
        await message.answer(
            f"{cfg['name']}\n{cfg['goal']}\nПлан: {cfg['quota']}\nВыберите, что изменить.",
            reply_markup=keyboard(rows),
        )

    @router.message(Command("start"))
    async def start(message: Message) -> None:
        try:
            actor = staff_id(message, store)
            pending.pop(actor, None)
            await message.answer("Мастерская • CRM\nВыберите действие.", reply_markup=menu())
            await mission_card(message, actor)
        except PermissionError:
            return

    @router.message(F.text)
    async def messages(message: Message) -> None:
        try:
            actor = staff_id(message, store)
            value = (message.text or "").strip()
            if value in {item for row in MENU for item in row}:
                pending.pop(actor, None)
                if value == "Миссия дня":
                    await mission_card(message, actor, True)
                elif value == "Мои диалоги":
                    rows = await asyncio.to_thread(store.dialogues, actor, now())
                    buttons = [
                        [(f"{r['name']} · {LABELS.get(r['state'], r['state'])}", f"open:{r['id']}")]
                        for r in rows
                    ]
                    await message.answer(
                        "Мои диалоги" if buttons else "Нет активных диалогов.",
                        reply_markup=keyboard(buttons) if buttons else menu(),
                        protect_content=True,
                    )
                elif value == "Клиенты":
                    await prompt(message, actor, "find", 0, "")
                elif value == "Скрипты":
                    await settings(message, actor, True)
                elif value == "Настройки задания":
                    await settings(message, actor, False)
                elif value == "Отчёт":
                    report = await asyncio.to_thread(store.report, actor, now())
                    for part in chunks(report):
                        await message.answer(part, protect_content=True)
                return
            current = pending.get(actor)
            if not current or not message.reply_to_message:
                return
            if message.reply_to_message.message_id != current[0]:
                return
            _, kind, ref, field = pending.pop(actor)
            if kind == "find":
                rows = await asyncio.to_thread(store.find, actor, value)
                if not rows:
                    await message.answer("Среди закреплённых клиентов не найдено.")
                m = await asyncio.to_thread(store.mission, actor, now())
                for row in rows:
                    await show_card(message, row, m)
            elif kind == "note":
                await asyncio.to_thread(store.note, actor, ref, value, now())
                await message.answer("Заметка сохранена.")
            elif kind == "edit":
                await asyncio.to_thread(store.change, actor, ref, field, value)
                await message.answer("Сохранено. Новые задания используют обновлённый текст.")
                await settings(message, actor, field not in ("name", "goal", "quota"))
        except PermissionError:
            return
        except ValueError:
            await message.answer("Данные изменились или неверны. Откройте раздел ещё раз.")
        except Exception:
            LOG.error("CRM message failed")
            await message.answer("Не удалось выполнить действие. Повторите.")

    @router.callback_query()
    async def callbacks(query: CallbackQuery) -> None:
        try:
            message = query.message
            user = query.from_user
            if (
                not isinstance(message, Message)
                or user.is_bot
                or message.chat.type != "private"
                or message.chat.id != user.id
            ):
                await query.answer()
                return
            actor = user.id
            store.staff(actor)
            data = (query.data or "").split(":")
            await query.answer()
            if data[0] == "next":
                await mission_card(message, actor, True)
            elif data[0] == "default":
                # Never replace an active mission with an old button.
                m = await asyncio.to_thread(store.mission, actor, now())
                if m["config"] is not None:
                    raise ValueError("already active")
                version = await asyncio.to_thread(store.draft, actor, DEFAULT)
                await asyncio.to_thread(store.publish, actor, version)
                await settings(message, actor, False)
            elif data[0] == "versions":
                versions = await asyncio.to_thread(store.versions, actor)
                rows = [[(f"#{v['id']} {v['name']}", f"use:{v['id']}")] for v in versions]
                await message.answer("Выберите версию.", reply_markup=keyboard(rows))
            elif data[0] == "use":
                await asyncio.to_thread(store.publish, actor, int(data[1]))
                await settings(message, actor, False)
            elif data[0] == "pause":
                await asyncio.to_thread(store.pause, actor)
                await message.answer("Новые задания приостановлены.")
            elif data[0] == "edit":
                ref, field = int(data[1]), data[2]
                m = await asyncio.to_thread(store.mission, actor, now())
                if m["version"] != ref or field not in FIELDS:
                    raise ValueError("stale")
                await message.answer(f"Сейчас:\n{m['config'][field]}")
                await prompt(message, actor, "edit", ref, field)
            elif data[0] == "open":
                row = await asyncio.to_thread(store.get_card, actor, int(data[1]))
                if not row:
                    raise ValueError("not assigned")
                await show_card(message, row, await asyncio.to_thread(store.mission, actor, now()))
            elif data[0] == "c":
                _, contact, revision, mode, action = data
                ref = int(contact)
                row = await asyncio.to_thread(store.get_card, actor, ref)
                if not row or row["revision"] != int(revision) or mode not in ("m", "d"):
                    raise ValueError("stale")
                if action == "more":
                    await show_card(
                        message,
                        row,
                        await asyncio.to_thread(store.mission, actor, now()),
                        mode,
                        True,
                    )
                    return
                if action == "note":
                    await prompt(message, actor, "note", ref, "")
                    return
                if action == "history":
                    events = await asyncio.to_thread(store.history, actor, ref)
                    await message.answer("\n".join(events) or "Нет истории.", protect_content=True)
                    return
                ok = await asyncio.to_thread(store.record, actor, ref, int(revision), action, now())
                if not ok:
                    raise ValueError("stale")
                if action in ("reply", "interest", "feedback", "objection"):
                    current = await asyncio.to_thread(store.get_card, actor, ref)
                    if current:
                        await show_card(
                            message,
                            current,
                            await asyncio.to_thread(store.mission, actor, now()),
                            mode,
                        )
                elif mode == "m":
                    await mission_card(message, actor, True)
                else:
                    await message.answer("Результат сохранён.", reply_markup=menu())
        except PermissionError:
            return
        except (ValueError, IndexError):
            if isinstance(query.message, Message):
                await query.message.answer("Карточка устарела. Откройте раздел снова.")
        except Exception:
            LOG.error("CRM callback failed")

    return router


async def run(store: Store, token: str) -> None:
    async with Bot(token) as bot:
        dp = Dispatcher()
        dp.include_router(router_for(store))
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())


def main() -> None:
    os.umask(0o077)
    parser = argparse.ArgumentParser(description="Isolated CRM-LITE")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--import-csv", type=Path)
    group.add_argument("--inspect-yclients", type=Path)
    group.add_argument("--import-yclients", type=Path)
    group.add_argument("--backup", type=Path)
    args = parser.parse_args()
    if args.inspect_yclients:
        try:
            print(inspect_export(args.inspect_yclients))
        except (OSError, ValueError, csv.Error):
            raise SystemExit("Cannot read client export; check headers and CSV format") from None
        return
    staff = {int(x) for x in os.environ["CRM_STAFF_IDS"].split(",") if x.strip()}
    if not staff:
        raise SystemExit("Configure CRM_STAFF_IDS")
    actor = min(staff)
    path = Path(
        os.environ.get("CRM_DB", str(Path.home() / ".local/share/studio-crm-lite/crm.sqlite3"))
    ).expanduser()
    store = Store(path, staff)
    if args.import_yclients:
        try:
            print(import_export(store, actor, args.import_yclients))
        except (OSError, ValueError, csv.Error):
            raise SystemExit(
                "Client export rejected; inspect format and consent conflicts"
            ) from None
    elif args.import_csv:
        print(store.import_csv(actor, args.import_csv))
    elif args.backup:
        if args.backup.exists():
            raise SystemExit("Backup destination already exists")
        with sqlite3.connect(path) as source, sqlite3.connect(args.backup) as target:
            source.backup(target)
        print("Backup created")
    else:
        asyncio.run(run(store, os.environ["CRM_BOT_TOKEN"]))


if __name__ == "__main__":
    main()
