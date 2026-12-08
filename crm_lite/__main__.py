"""Private staff Telegram entrypoint. No client-facing sends or WhatsApp API."""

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
from aiogram.filters import Command, CommandObject
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
)

from crm_lite.store import Store
from crm_lite.yclients_csv import import_export, inspect_export

LOG = logging.getLogger("crm_lite")
FORMAT = """Создание кампании: /campaign и 8 блоков через строку ---
Название
---
Цель
---
10
---
Первое сообщение
---
Ответ заинтересованному
---
Повторное касание
---
Просьба о рекомендации
---
Ответ на сомнения

Допустимо {name} в тексте. После просмотра нажмите «Опубликовать».
Для изменения — создайте новую версию. /pause — остановить новые выдачи."""
ACTIONS = (
    ("sent", "Написал / позвонил"),
    ("reply", "Есть ответ"),
    ("interest", "Есть интерес"),
    ("feedback", "Получен отзыв"),
    ("referral", "Порекомендовал"),
    ("objection", "Сомнения"),
    ("skip", "Отложить до завтра"),
    ("closed", "Завершить"),
    ("invalid", "Неверный номер"),
    ("optout", "Не беспокоить"),
)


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


def menu(owner: bool) -> ReplyKeyboardMarkup:
    labels = (
        [["Отчёты", "Новая кампания"], ["Пауза кампании"]]
        if owner
        else [["Следующий клиент", "Мой отчёт"], ["Сдать отчёт", "Найти клиента"]]
    )
    return ReplyKeyboardMarkup(
        keyboard=[[KeyboardButton(text=x) for x in row] for row in labels],
        resize_keyboard=True,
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


async def show_card(message: Message, row: dict) -> None:
    config = row["config"]
    script = config[row["phase"]].replace("{name}", row["name"])
    url = f"https://wa.me/{row['phone']}?text={quote(script, safe='')}"
    buttons = [[InlineKeyboardButton(text="Открыть WhatsApp", url=url)]]
    actions = (
        ACTIONS
        if row["state"] == "claimed"
        else tuple(a for a in ACTIONS if a[0] not in ("sent", "skip"))
    )
    for index in range(0, len(actions), 2):
        buttons.append(
            [
                InlineKeyboardButton(
                    text=label, callback_data=f"c:{row['id']}:{row['revision']}:{key}"
                )
                for key, label in actions[index : index + 2]
            ]
        )
    body = (
        f"Клиент #{row['id']} • {row['name']}\n+{row['phone']}\n"
        f"Кампания: {config['name']}\nЦель: {config['goal']}\n\n{script}\n\n"
        "Проверьте текст перед отправкой. Результат отмечается вручную."
    )
    await message.answer(body, reply_markup=InlineKeyboardMarkup(inline_keyboard=buttons))


def router_for(store: Store) -> Router:
    router = Router()

    async def dispatch(message: Message, command: str, arg: str = "") -> None:
        try:
            actor = staff_id(message, store)
            if command == "start":
                await message.answer(
                    "Мастерская • CRM-LITE\nВыберите действие.",
                    reply_markup=menu(actor == store.owner),
                )
            elif command == "next":
                card = await asyncio.to_thread(store.next_contact, actor, now())
                if card:
                    await show_card(message, card)
                else:
                    await message.answer("Нет доступных задач. Проверьте отчёт.")
            elif command == "find":
                store.admin(actor)
                if not arg:
                    await message.answer("Введите /find имя или номер телефона.")
                    return
                rows = await asyncio.to_thread(store.find, actor, arg)
                if not rows:
                    await message.answer("Среди закреплённых клиентов не найдено.")
                for row in rows:
                    await show_card(message, row)
            elif command == "report":
                report = await asyncio.to_thread(store.report, actor, now())
                for part in chunks(report):
                    await message.answer(part)
            elif command == "submit":
                number = await asyncio.to_thread(store.submit_report, actor, now())
                await message.answer(
                    f"Отчёт #{number} сохранён и поставлен в очередь руководителю."
                )
            elif command == "campaign":
                store.owner_only(actor)
                if not arg:
                    await message.answer(FORMAT)
                    return
                version = await asyncio.to_thread(store.draft, actor, arg)
                await message.answer(
                    f"Черновик #{version}. Проверьте все блоки:\n\n{arg}",
                    reply_markup=InlineKeyboardMarkup(
                        inline_keyboard=[
                            [
                                InlineKeyboardButton(
                                    text="Опубликовать", callback_data=f"p:{version}"
                                )
                            ]
                        ]
                    ),
                )
            elif command == "pause":
                await asyncio.to_thread(store.pause, actor)
                await message.answer("Новые выдачи остановлены. Текущие диалоги сохранены.")
            elif command == "transfer":
                store.owner_only(actor)
                contact, target = map(int, arg.split())
                result = await asyncio.to_thread(store.transfer, actor, contact, target)
                await message.answer("Передано." if result else "Не найдено.")
        except PermissionError:
            return
        except ValueError:
            await message.answer("Неверный формат. Проверьте команду и данные.")
        except Exception:
            LOG.error("CRM command failed")
            await message.answer("Не удалось выполнить действие. Повторите позднее.")

    @router.message(
        Command("start", "next", "find", "report", "submit", "campaign", "pause", "transfer")
    )
    async def commands(message: Message, command: CommandObject) -> None:
        await dispatch(message, command.command, (command.args or "").strip())

    @router.message(
        F.text.in_(
            {
                "Следующий клиент",
                "Мой отчёт",
                "Сдать отчёт",
                "Найти клиента",
                "Отчёты",
                "Новая кампания",
                "Пауза кампании",
            }
        )
    )
    async def buttons(message: Message) -> None:
        commands = {
            "Следующий клиент": "next",
            "Мой отчёт": "report",
            "Сдать отчёт": "submit",
            "Найти клиента": "find",
            "Отчёты": "report",
            "Новая кампания": "campaign",
            "Пауза кампании": "pause",
        }
        await dispatch(message, commands.get(message.text or "", ""))

    @router.callback_query(F.data.startswith(("c:", "p:")))
    async def callbacks(query: CallbackQuery) -> None:
        try:
            message = query.message
            actor = query.from_user
            if (
                not isinstance(message, Message)
                or actor.is_bot
                or message.chat.type != "private"
                or message.chat.id != actor.id
            ):
                await query.answer()
                return
            store.staff(actor.id)
            data = (query.data or "").split(":")
            if data[0] == "p":
                await asyncio.to_thread(store.publish, actor.id, int(data[1]))
                await query.answer("Опубликовано")
                await message.answer(f"Кампания #{data[1]} активна.")
                return
            _, contact, revision, action = data
            result = await asyncio.to_thread(
                store.record, actor.id, int(contact), int(revision), action, now()
            )
            await query.answer("Сохранено" if result else "Карточка устарела")
            if result:
                await message.answer("Результат сохранён.", reply_markup=menu(False))
        except (ValueError, PermissionError, IndexError):
            await query.answer("Действие недоступно")
        except Exception:
            LOG.error("CRM callback failed")
            await query.answer("Ошибка. Откройте актуальную карточку.")

    return router


async def deliver_reports(bot: Bot, store: Store) -> None:
    while True:
        try:
            pending = await asyncio.to_thread(store.pending_reports)
            for report in pending:
                for part in chunks(f"Отчёт смены #{report['id']}\n\n{report['body']}"):
                    await bot.send_message(store.owner, part)
                await asyncio.to_thread(store.mark_report_sent, report["id"])
        except Exception:
            # At-least-once delivery. Stable report ID permits human deduplication
            # if Telegram accepted a send before its acknowledgement was persisted.
            LOG.warning("Report delivery delayed; pending records retained")
        await asyncio.sleep(30)


async def run(store: Store, token: str) -> None:
    async with Bot(token) as bot:
        dp = Dispatcher()
        dp.include_router(router_for(store))
        worker = asyncio.create_task(deliver_reports(bot, store))
        try:
            await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
        finally:
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)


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
    owner = int(os.environ["CRM_OWNER_ID"])
    admins = {int(x) for x in os.environ["CRM_ADMIN_IDS"].split(",") if x.strip()}
    if not admins or owner in admins:
        raise SystemExit("Configure distinct owner and admin IDs")
    path = Path(
        os.environ.get("CRM_DB", str(Path.home() / ".local/share/studio-crm-lite/crm.sqlite3"))
    ).expanduser()
    store = Store(path, owner, admins)
    if args.import_yclients:
        try:
            print(import_export(store, owner, args.import_yclients))
        except (OSError, ValueError, csv.Error):
            raise SystemExit(
                "Client export rejected; inspect format and consent conflicts"
            ) from None
    elif args.import_csv:
        print(store.import_csv(owner, args.import_csv))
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
