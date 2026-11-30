const MODE_LABELS = {
  BO3: "First to 2 wins",
  BO5: "First to 3 wins",
  BO7: "First to 4 wins",
  ENDLESS: "Play as many rounds as you want",
};

const CHOICE_EMOJI = {
  stone: "🪨",
  paper: "📄",
  scissors: "✂️",
};

const state = {
  playerId: null,
  roomCode: null,
  selectedCreateMode: "BO3",
  selectedRematchMode: "BO3",
  pollTimer: null,
  lastRoom: null,
};

// Elements
const errorBanner = document.getElementById("error-banner");
const homeView = document.getElementById("home-view");
const lobbyView = document.getElementById("lobby-view");
const gameView = document.getElementById("game-view");

const playerNameInput = document.getElementById("player-name");
const joinCodeInput = document.getElementById("join-code");
const createBtn = document.getElementById("create-btn");
const joinBtn = document.getElementById("join-btn");

const createModeHint = document.getElementById("create-mode-hint");
const lobbyModeHint = document.getElementById("lobby-mode-hint");

const lobbyCodeEl = document.getElementById("lobby-code");
const copyCodeBtn = document.getElementById("copy-code-btn");
const copyLinkBtn = document.getElementById("copy-link-btn");
const lobbyP1 = document.getElementById("lobby-p1");
const lobbyP2 = document.getElementById("lobby-p2");
const startBtn = document.getElementById("start-btn");
const leaveLobbyBtn = document.getElementById("leave-lobby-btn");

const gameCodeBadge = document.getElementById("game-code-badge");
const gameModeBadge = document.getElementById("game-mode-badge");
const gameRoundBadge = document.getElementById("game-round-badge");
const selfNameEl = document.getElementById("self-name");
const selfScoreEl = document.getElementById("self-score");
const oppNameEl = document.getElementById("opp-name");
const oppScoreEl = document.getElementById("opp-score");
const targetLabelEl = document.getElementById("target-label");

const countdownStage = document.getElementById("countdown-stage");
const revealStage = document.getElementById("reveal-stage");
const matchOverStage = document.getElementById("match-over-stage");
const choicesPanel = document.getElementById("choices-panel");

const timerNumberEl = document.getElementById("timer-number");
const countdownStatusEl = document.getElementById("countdown-status");
const opponentStatusEl = document.getElementById("opponent-status");

const revealSelfName = document.getElementById("reveal-self-name");
const revealSelfEmoji = document.getElementById("reveal-self-emoji");
const revealSelfText = document.getElementById("reveal-self-text");
const revealOppName = document.getElementById("reveal-opp-name");
const revealOppEmoji = document.getElementById("reveal-opp-emoji");
const revealOppText = document.getElementById("reveal-opp-text");
const roundWinnerText = document.getElementById("round-winner-text");
const roundReasonText = document.getElementById("round-reason-text");

const matchWinnerTitle = document.getElementById("match-winner-title");
const matchWinnerSub = document.getElementById("match-winner-sub");
const rematchBtn = document.getElementById("rematch-btn");
const leaveGameBtn = document.getElementById("leave-game-btn");

const choiceButtons = Array.from(document.querySelectorAll(".choice-btn"));

function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.classList.remove("hidden");
  clearTimeout(showError._t);
  showError._t = setTimeout(() => {
    errorBanner.classList.add("hidden");
  }, 4000);
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

function showView(viewName) {
  homeView.classList.toggle("hidden", viewName !== "home");
  lobbyView.classList.toggle("hidden", viewName !== "lobby");
  gameView.classList.toggle("hidden", viewName !== "game");
}

function setActivePills(containerId, activeMode) {
  const pills = document.querySelectorAll(`#${containerId} .pill`);
  pills.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === activeMode);
  });
}

// Mode pills on Home
document.getElementById("create-mode-pills").addEventListener("click", (e) => {
  const btn = e.target.closest(".pill");
  if (!btn) return;
  state.selectedCreateMode = btn.dataset.mode;
  setActivePills("create-mode-pills", state.selectedCreateMode);
  createModeHint.textContent = MODE_LABELS[state.selectedCreateMode] || "";
});

// Mode pills in Lobby (host only)
document.getElementById("lobby-mode-pills").addEventListener("click", async (e) => {
  const btn = e.target.closest(".pill");
  if (!btn || btn.disabled) return;
  try {
    const room = await apiPost("/api/mode", {
      code: state.roomCode,
      player_id: state.playerId,
      mode: btn.dataset.mode,
    });
    renderRoom(room);
  } catch (err) {
    showError(err.message);
  }
});

// Mode pills on Rematch
document.getElementById("rematch-mode-pills").addEventListener("click", (e) => {
  const btn = e.target.closest(".pill");
  if (!btn) return;
  state.selectedRematchMode = btn.dataset.mode;
  setActivePills("rematch-mode-pills", state.selectedRematchMode);
});

createBtn.addEventListener("click", async () => {
  const name = playerNameInput.value.trim() || "Player 1";
  try {
    const data = await apiPost("/api/create", {
      name,
      mode: state.selectedCreateMode,
    });
    enterRoom(data.player_id, data.room);
  } catch (err) {
    showError(err.message);
  }
});

joinBtn.addEventListener("click", async () => {
  const code = joinCodeInput.value.trim().toUpperCase();
  if (!code) {
    showError("Please enter a room code.");
    return;
  }
  const name = playerNameInput.value.trim() || "Player 2";
  try {
    const data = await apiPost("/api/join", { code, name });
    enterRoom(data.player_id, data.room);
  } catch (err) {
    showError(err.message);
  }
});

startBtn.addEventListener("click", async () => {
  try {
    const room = await apiPost("/api/start", {
      code: state.roomCode,
      player_id: state.playerId,
      mode: state.lastRoom?.mode || "BO3",
    });
    renderRoom(room);
  } catch (err) {
    showError(err.message);
  }
});

rematchBtn.addEventListener("click", async () => {
  try {
    const room = await apiPost("/api/rematch", {
      code: state.roomCode,
      player_id: state.playerId,
      mode: state.selectedRematchMode,
    });
    renderRoom(room);
  } catch (err) {
    showError(err.message);
  }
});

choiceButtons.forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (btn.disabled) return;
    const choice = btn.dataset.choice;
    try {
      const room = await apiPost("/api/choice", {
        code: state.roomCode,
        player_id: state.playerId,
        choice,
      });
      renderRoom(room);
    } catch (err) {
      showError(err.message);
    }
  });
});

copyCodeBtn.addEventListener("click", () => {
  if (!state.roomCode) return;
  navigator.clipboard?.writeText(state.roomCode);
  copyCodeBtn.textContent = "Copied!";
  setTimeout(() => (copyCodeBtn.textContent = "Copy Code"), 1500);
});

copyLinkBtn.addEventListener("click", () => {
  if (!state.roomCode) return;
  const url = `${window.location.origin}/?room=${state.roomCode}`;
  navigator.clipboard?.writeText(url);
  copyLinkBtn.textContent = "Copied!";
  setTimeout(() => (copyLinkBtn.textContent = "Copy Link"), 1500);
});

function leaveRoom() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;
  state.playerId = null;
  state.roomCode = null;
  state.lastRoom = null;
  showView("home");
}

leaveLobbyBtn.addEventListener("click", leaveRoom);
leaveGameBtn.addEventListener("click", leaveRoom);

function enterRoom(playerId, room) {
  state.playerId = playerId;
  state.roomCode = room.code;
  state.selectedRematchMode = room.mode;
  renderRoom(room);

  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(pollRoom, 250);
}

async function pollRoom() {
  if (!state.roomCode || !state.playerId) return;
  try {
    const res = await fetch(
      `/api/room?code=${encodeURIComponent(state.roomCode)}&player_id=${encodeURIComponent(state.playerId)}`
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showError(err.error || "Lost connection to room.");
      leaveRoom();
      return;
    }
    const room = await res.json();
    renderRoom(room);
  } catch {
    // Ignore transient network hiccup
  }
}

function renderRoom(room) {
  state.lastRoom = room;
  const self = room.players.find((p) => p.id === state.playerId);
  const opp = room.players.find((p) => p.id !== state.playerId);
  const isHost = Boolean(self?.is_host);

  if (room.state === "waiting") {
    showView("lobby");
    lobbyCodeEl.textContent = room.code;

    const p1 = room.players[0];
    const p2 = room.players[1];
    lobbyP1.querySelector(".slot-name").textContent = p1 ? p1.name : "Waiting...";
    const p2NameEl = lobbyP2.querySelector(".slot-name");
    if (p2) {
      p2NameEl.textContent = p2.name;
      p2NameEl.classList.remove("waiting");
    } else {
      p2NameEl.textContent = "Waiting for friend...";
      p2NameEl.classList.add("waiting");
    }

    setActivePills("lobby-mode-pills", room.mode);
    lobbyModeHint.textContent = MODE_LABELS[room.mode] || "";
    document.querySelectorAll("#lobby-mode-pills .pill").forEach((pill) => {
      pill.disabled = !isHost;
    });

    if (room.players.length < 2) {
      startBtn.disabled = true;
      startBtn.textContent = "Waiting for friend...";
    } else if (isHost) {
      startBtn.disabled = false;
      startBtn.textContent = "Start Match";
    } else {
      startBtn.disabled = true;
      startBtn.textContent = "Waiting for host to start...";
    }
    return;
  }

  // Game View
  showView("game");
  gameCodeBadge.textContent = `Room: ${room.code}`;
  gameModeBadge.textContent = room.mode === "ENDLESS" ? "Endless" : room.mode;
  gameRoundBadge.textContent = `Round ${room.round}`;

  selfNameEl.textContent = self ? `${self.name} (You)` : "You";
  selfScoreEl.textContent = self ? self.score : 0;
  oppNameEl.textContent = opp ? opp.name : "Friend";
  oppScoreEl.textContent = opp ? opp.score : 0;
  targetLabelEl.textContent = room.target ? `First to ${room.target}` : "Endless";

  countdownStage.classList.toggle("hidden", room.state !== "countdown");
  revealStage.classList.toggle("hidden", room.state !== "reveal");
  matchOverStage.classList.toggle("hidden", room.state !== "match_over");
  choicesPanel.classList.toggle("hidden", room.state === "match_over");

  if (room.state === "countdown") {
    const secs = Math.min(3, Math.max(1, Math.ceil(room.remaining)));
    timerNumberEl.textContent = secs;

    if (self?.choice) {
      countdownStatusEl.textContent = `Locked in: ${self.choice.toUpperCase()} ${CHOICE_EMOJI[self.choice]}`;
    } else {
      countdownStatusEl.textContent = "Choose Stone, Paper, or Scissors!";
    }

    if (opp?.choice === "locked") {
      opponentStatusEl.textContent = `${opp.name} has locked in!`;
    } else {
      opponentStatusEl.textContent = `${opp?.name || "Friend"} is choosing...`;
    }

    choiceButtons.forEach((btn) => {
      btn.disabled = false;
      btn.classList.toggle("selected", btn.dataset.choice === self?.choice);
    });
  } else if (room.state === "reveal") {
    choiceButtons.forEach((btn) => {
      btn.disabled = true;
      btn.classList.toggle("selected", btn.dataset.choice === self?.choice);
    });

    const res = room.last_result;
    if (res && self && opp) {
      const myChoice = res.choices[self.id];
      const oppChoice = res.choices[opp.id];

      revealSelfName.textContent = self.name;
      revealSelfEmoji.textContent = myChoice ? CHOICE_EMOJI[myChoice] : "⏱️";
      revealSelfText.textContent = myChoice || "Time's up";

      revealOppName.textContent = opp.name;
      revealOppEmoji.textContent = oppChoice ? CHOICE_EMOJI[oppChoice] : "⏱️";
      revealOppText.textContent = oppChoice || "Time's up";

      roundWinnerText.classList.remove("win", "lose", "draw");
      if (res.winner === "draw") {
        roundWinnerText.textContent = "It's a Draw!";
        roundWinnerText.classList.add("draw");
      } else if (res.winner === self.id) {
        roundWinnerText.textContent = "You Won the Round!";
        roundWinnerText.classList.add("win");
      } else {
        roundWinnerText.textContent = `${opp.name} Won the Round!`;
        roundWinnerText.classList.add("lose");
      }
      roundReasonText.textContent = res.reason;
    }
  } else if (room.state === "match_over") {
    setActivePills("rematch-mode-pills", state.selectedRematchMode);
    if (self && opp) {
      if (room.match_winner === self.id) {
        matchWinnerTitle.textContent = "You Won the Match!";
      } else {
        matchWinnerTitle.textContent = `${opp.name} Won the Match!`;
      }
      matchWinnerSub.textContent = `Final Score: ${self.score} – ${opp.score}`;
    }
  }
}

const themeToggleBtn = document.getElementById("theme-toggle");

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("sps-theme", theme);
  themeToggleBtn.textContent = theme === "light" ? "☀️ Light" : "🌙 Dark";
  themeToggleBtn.title = theme === "light" ? "Switch to Dark mode" : "Switch to Light mode";
}

themeToggleBtn.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(current === "dark" ? "light" : "dark");
});

// Auto-fill room code from ?room=XXXX and restore theme
(function init() {
  const savedTheme =
    localStorage.getItem("sps-theme") ||
    (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  applyTheme(savedTheme);

  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get("room");
  if (roomParam) {
    joinCodeInput.value = roomParam.trim().toUpperCase();
  }
})();

