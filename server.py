import json
import os
import random
import string
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("PORT", 8000))
STATIC_DIR = os.path.dirname(os.path.abspath(__file__))

MODE_TARGETS = {
    "BO3": 2,
    "BO5": 3,
    "BO7": 4,
    "ENDLESS": None,
}

VALID_CHOICES = {"stone", "paper", "scissors"}
BEATS = {
    "stone": "scissors",
    "paper": "stone",
    "scissors": "paper",
}

COUNTDOWN_SECONDS = 3.2
REVEAL_SECONDS = 2.6

rooms_lock = threading.Lock()
rooms = {}


def generate_room_code(length=5):
    chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(50):
        code = "".join(random.choice(chars) for _ in range(length))
        if code not in rooms:
            return code
    return uuid.uuid4().hex[:6].upper()


def cleanup_old_rooms(now):
    stale = [
        code
        for code, room in rooms.items()
        if now - room["updated_at"] > 3600
    ]
    for code in stale:
        del rooms[code]


def evaluate_round(room, now):
    p1, p2 = room["players"][0], room["players"][1]
    c1, c2 = p1["choice"], p2["choice"]

    if c1 is None and c2 is None:
        winner = "draw"
        reason = "Neither player chose in time!"
    elif c1 is None:
        winner = p2["id"]
        p2["score"] += 1
        reason = f"{p1['name']} ran out of time!"
    elif c2 is None:
        winner = p1["id"]
        p1["score"] += 1
        reason = f"{p2['name']} ran out of time!"
    elif c1 == c2:
        winner = "draw"
        reason = f"Both chose {c1.capitalize()}!"
    elif BEATS[c1] == c2:
        winner = p1["id"]
        p1["score"] += 1
        reason = f"{c1.capitalize()} beats {c2}!"
    else:
        winner = p2["id"]
        p2["score"] += 1
        reason = f"{c2.capitalize()} beats {c1}!"

    room["last_result"] = {
        "round": room["round"],
        "choices": {p1["id"]: c1, p2["id"]: c2},
        "winner": winner,
        "reason": reason,
    }

    target = MODE_TARGETS.get(room["mode"])
    if target is not None:
        if p1["score"] >= target:
            room["state"] = "match_over"
            room["match_winner"] = p1["id"]
            room["phase_end"] = None
            return
        if p2["score"] >= target:
            room["state"] = "match_over"
            room["match_winner"] = p2["id"]
            room["phase_end"] = None
            return

    room["state"] = "reveal"
    room["phase_end"] = now + REVEAL_SECONDS


def advance_room_state(room, now):
    if room["state"] == "countdown" and room["phase_end"] is not None:
        if now >= room["phase_end"]:
            evaluate_round(room, now)
            room["updated_at"] = now
    elif room["state"] == "reveal" and room["phase_end"] is not None:
        if now >= room["phase_end"]:
            for p in room["players"]:
                p["choice"] = None
            room["round"] += 1
            room["state"] = "countdown"
            room["phase_end"] = now + COUNTDOWN_SECONDS
            room["updated_at"] = now


def serialize_room(room, viewer_id, now):
    hide_opponent_choice = room["state"] == "countdown"
    players_out = []
    for p in room["players"]:
        is_self = p["id"] == viewer_id
        choice_val = p["choice"]
        if hide_opponent_choice and not is_self:
            choice_val = "locked" if p["choice"] is not None else None
        players_out.append(
            {
                "id": p["id"],
                "name": p["name"],
                "score": p["score"],
                "choice": choice_val,
                "is_host": p["id"] == room["host_id"],
            }
        )

    remaining = 0.0
    if room["phase_end"] is not None:
        remaining = max(0.0, room["phase_end"] - now)

    return {
        "code": room["code"],
        "mode": room["mode"],
        "target": MODE_TARGETS.get(room["mode"]),
        "state": room["state"],
        "round": room["round"],
        "remaining": round(remaining, 2),
        "players": players_out,
        "last_result": room["last_result"],
        "match_winner": room["match_winner"],
        "left_notice": room.get("left_notice"),
    }


class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def log_message(self, format, *args):
        # Keep console output clean
        pass

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/room":
            qs = parse_qs(parsed.query)
            code = (qs.get("code", [""])[0]).strip().upper()
            player_id = qs.get("player_id", [""])[0].strip()

            now = time.time()
            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found."})
                    return
                advance_room_state(room, now)
                data = serialize_room(room, player_id, now)
            self.send_json(200, data)
            return

        if parsed.path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        try:
            body = self.read_json_body()
        except Exception:
            self.send_json(400, {"error": "Invalid JSON body."})
            return

        now = time.time()

        if parsed.path == "/api/create":
            name = (body.get("name") or "").strip()[:20]
            if not name:
                self.send_json(400, {"error": "Name is required."})
                return
            mode = (body.get("mode") or "BO3").strip().upper()
            if mode not in MODE_TARGETS:
                mode = "BO3"

            with rooms_lock:
                cleanup_old_rooms(now)
                code = generate_room_code()
                player_id = uuid.uuid4().hex[:12]
                rooms[code] = {
                    "code": code,
                    "mode": mode,
                    "host_id": player_id,
                    "state": "waiting",
                    "round": 0,
                    "phase_end": None,
                    "players": [
                        {
                            "id": player_id,
                            "name": name,
                            "score": 0,
                            "choice": None,
                        }
                    ],
                    "last_result": None,
                    "match_winner": None,
                    "left_notice": None,
                    "updated_at": now,
                }
                data = serialize_room(rooms[code], player_id, now)
            self.send_json(200, {"player_id": player_id, "room": data})
            return

        if parsed.path == "/api/join":
            code = (body.get("code") or "").strip().upper()
            name = (body.get("name") or "").strip()[:20]
            if not name:
                self.send_json(400, {"error": "Name is required."})
                return

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found. Check the code!"})
                    return
                if len(room["players"]) >= 2:
                    self.send_json(409, {"error": "Room is already full (2/2 players)."})
                    return
                if any(p["name"].lower() == name.lower() for p in room["players"]):
                    self.send_json(
                        409,
                        {"error": f'The name "{name}" is already taken in this room. Choose a different name!'},
                    )
                    return
                player_id = uuid.uuid4().hex[:12]
                room["players"].append(
                    {
                        "id": player_id,
                        "name": name,
                        "score": 0,
                        "choice": None,
                    }
                )
                room["left_notice"] = None
                room["updated_at"] = now
                data = serialize_room(room, player_id, now)
            self.send_json(200, {"player_id": player_id, "room": data})
            return

        if parsed.path == "/api/start":
            code = (body.get("code") or "").strip().upper()
            player_id = (body.get("player_id") or "").strip()
            mode = (body.get("mode") or "").strip().upper()

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found."})
                    return
                if room["host_id"] != player_id:
                    self.send_json(403, {"error": "Only the host can start the game."})
                    return
                if len(room["players"]) < 2:
                    self.send_json(400, {"error": "Waiting for your friend to join."})
                    return
                if mode in MODE_TARGETS:
                    room["mode"] = mode

                for p in room["players"]:
                    p["score"] = 0
                    p["choice"] = None
                room["round"] = 1
                room["last_result"] = None
                room["match_winner"] = None
                room["left_notice"] = None
                room["state"] = "countdown"
                room["phase_end"] = now + COUNTDOWN_SECONDS
                room["updated_at"] = now
                data = serialize_room(room, player_id, now)
            self.send_json(200, data)
            return

        if parsed.path == "/api/mode":
            code = (body.get("code") or "").strip().upper()
            player_id = (body.get("player_id") or "").strip()
            mode = (body.get("mode") or "").strip().upper()

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found."})
                    return
                if room["host_id"] != player_id:
                    self.send_json(403, {"error": "Only the host can change the mode."})
                    return
                if room["state"] not in ("waiting", "match_over"):
                    self.send_json(400, {"error": "Cannot change mode mid-match."})
                    return
                if mode in MODE_TARGETS:
                    room["mode"] = mode
                room["updated_at"] = now
                data = serialize_room(room, player_id, now)
            self.send_json(200, data)
            return

        if parsed.path == "/api/choice":
            code = (body.get("code") or "").strip().upper()
            player_id = (body.get("player_id") or "").strip()
            choice = (body.get("choice") or "").strip().lower()

            if choice not in VALID_CHOICES:
                self.send_json(400, {"error": "Invalid choice."})
                return

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found."})
                    return
                advance_room_state(room, now)
                if room["state"] != "countdown":
                    self.send_json(400, {"error": "Round is not accepting choices right now."})
                    return
                player = next((p for p in room["players"] if p["id"] == player_id), None)
                if not player:
                    self.send_json(403, {"error": "Player not in this room."})
                    return
                player["choice"] = choice
                room["updated_at"] = now
                data = serialize_room(room, player_id, now)
            self.send_json(200, data)
            return

        if parsed.path == "/api/rematch":
            code = (body.get("code") or "").strip().upper()
            player_id = (body.get("player_id") or "").strip()
            mode = (body.get("mode") or "").strip().upper()

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(404, {"error": "Room not found."})
                    return
                if len(room["players"]) < 2:
                    self.send_json(400, {"error": "Need 2 players for a rematch."})
                    return
                if mode in MODE_TARGETS:
                    room["mode"] = mode
                for p in room["players"]:
                    p["score"] = 0
                    p["choice"] = None
                room["round"] = 1
                room["last_result"] = None
                room["match_winner"] = None
                room["left_notice"] = None
                room["state"] = "countdown"
                room["phase_end"] = now + COUNTDOWN_SECONDS
                room["updated_at"] = now
                data = serialize_room(room, player_id, now)
            self.send_json(200, data)
            return

        if parsed.path == "/api/leave":
            code = (body.get("code") or "").strip().upper()
            player_id = (body.get("player_id") or "").strip()

            with rooms_lock:
                room = rooms.get(code)
                if not room:
                    self.send_json(200, {"ok": True})
                    return
                leaving = next((p for p in room["players"] if p["id"] == player_id), None)
                room["players"] = [p for p in room["players"] if p["id"] != player_id]
                if not room["players"]:
                    del rooms[code]
                else:
                    for p in room["players"]:
                        p["score"] = 0
                        p["choice"] = None
                    if room["host_id"] == player_id:
                        room["host_id"] = room["players"][0]["id"]
                    room["state"] = "waiting"
                    room["round"] = 0
                    room["phase_end"] = None
                    room["last_result"] = None
                    room["match_winner"] = None
                    if leaving:
                        room["left_notice"] = f"{leaving['name']} left the room."
                    room["updated_at"] = now
            self.send_json(200, {"ok": True})
            return

        self.send_json(404, {"error": "Unknown endpoint."})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), GameHandler)
    print(f"Stone Paper Scissors server running at http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")

