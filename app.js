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
  lastRoundCelebrated: null,
  lastMatchCelebrated: null,
  actionSeq: 0,
};

let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
}

function playTone(freq, startOffset, duration, type = "triangle", gainVal = 0.14) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime + startOffset;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playWinFanfare() {
  ensureAudio();
  // Upbeat victory arpeggio: C5 - E5 - G5 - C6
  playTone(523.25, 0.0, 0.16, "triangle", 0.16);
  playTone(659.25, 0.12, 0.16, "triangle", 0.16);
  playTone(783.99, 0.24, 0.18, "triangle", 0.16);
  playTone(1046.5, 0.36, 0.48, "sine", 0.2);
}

function playRoundWinSound() {
  ensureAudio();
  playTone(587.33, 0.0, 0.12, "sine", 0.12);
  playTone(880.0, 0.1, 0.22, "sine", 0.14);
}

function playLoseSound() {
  ensureAudio();
  playTone(329.63, 0.0, 0.18, "sine", 0.1);
  playTone(246.94, 0.16, 0.32, "sine", 0.1);
}

function playNoiseBurst(startOffset, duration, filterFreq, filterType = "bandpass", gainVal = 0.18) {
  if (!audioCtx) return;
  const sampleRate = audioCtx.sampleRate;
  const frameCount = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = audioCtx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const src = audioCtx.createBufferSource();
  src.buffer = buffer;

  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, audioCtx.currentTime + startOffset);

  const gain = audioCtx.createGain();
  const t0 = audioCtx.currentTime + startOffset;
  gain.gain.setValueAtTime(gainVal, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(audioCtx.destination);
  src.start(t0);
  src.stop(t0 + duration + 0.02);
}

function playSmashSound() {
  ensureAudio();
  if (!audioCtx) return;
  // Heavy rock impact thud + metallic clink
  const t0 = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(160, t0);
  osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.25);
  gain.gain.setValueAtTime(0.32, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.3);

  playNoiseBurst(0.02, 0.16, 900, "lowpass", 0.22);
  playTone(980, 0.05, 0.12, "square", 0.06);
}

function playSnipSound() {
  ensureAudio();
  // Two crisp scissor snips
  playNoiseBurst(0.0, 0.08, 3200, "highpass", 0.2);
  playTone(1450, 0.0, 0.06, "triangle", 0.1);
  playNoiseBurst(0.16, 0.09, 3400, "highpass", 0.22);
  playTone(1650, 0.16, 0.07, "triangle", 0.1);
}

function playWrapSound() {
  ensureAudio();
  // Soft paper swoosh / wrap
  playNoiseBurst(0.0, 0.32, 1400, "bandpass", 0.18);
  playTone(440, 0.05, 0.18, "sine", 0.08);
  playTone(554.37, 0.14, 0.22, "sine", 0.09);
}

function playBattleSound(winnerChoice, loserChoice) {
  if (winnerChoice === "stone" && loserChoice === "scissors") {
    playSmashSound();
  } else if (winnerChoice === "scissors" && loserChoice === "paper") {
    playSnipSound();
  } else if (winnerChoice === "paper" && loserChoice === "stone") {
    playWrapSound();
  }
}

function launchConfetti() {
  const canvas = document.getElementById("confetti-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ["#38bdf8", "#818cf8", "#22c55e", "#facc15", "#f472b6", "#fb923c"];
  const pieces = Array.from({ length: 120 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.4,
    w: 6 + Math.random() * 6,
    h: 8 + Math.random() * 8,
    vx: (Math.random() - 0.5) * 5,
    vy: 3 + Math.random() * 5,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));

  const start = performance.now();
  function frame(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.rot += p.vRot;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    if (elapsed < 3200) {
      requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(frame);
}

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

const revealCardsEl = document.getElementById("reveal-cards");
const revealSelfCard = document.getElementById("reveal-self-card");
const revealOppCard = document.getElementById("reveal-opp-card");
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
  state.actionSeq += 1;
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
  const name = playerNameInput.value.trim();
  if (!name) {
    showError("Please enter your name first.");
    playerNameInput.focus();
    return;
  }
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
  const name = playerNameInput.value.trim();
  if (!name) {
    showError("Please enter your name first.");
    playerNameInput.focus();
    return;
  }
  const code = joinCodeInput.value.trim().toUpperCase();
  if (!code) {
    showError("Please enter a room code.");
    joinCodeInput.focus();
    return;
  }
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
    ensureAudio();
    const choice = btn.dataset.choice;
    choiceButtons.forEach((b) => b.classList.toggle("selected", b === btn));
    countdownStatusEl.textContent = `Locked in: ${choice.toUpperCase()} ${CHOICE_EMOJI[choice]}`;
    try {
      const room = await apiPost("/api/choice", {
        code: state.roomCode,
        player_id: state.playerId,
        choice,
      });
      renderRoom(room);
    } catch (err) {
      if (!err.message.includes("not accepting choices")) {
        showError(err.message);
      }
    }
  });
});

joinCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    joinBtn.click();
  }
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

const leaveModal = document.getElementById("leave-modal");
const cancelLeaveBtn = document.getElementById("cancel-leave-btn");
const confirmLeaveBtn = document.getElementById("confirm-leave-btn");

function openLeaveModal() {
  leaveModal.classList.remove("hidden");
}

function closeLeaveModal() {
  leaveModal.classList.add("hidden");
}

async function leaveRoom(notifyServer = true) {
  const code = state.roomCode;
  const playerId = state.playerId;

  clearInterval(state.pollTimer);
  state.pollTimer = null;
  state.playerId = null;
  state.roomCode = null;
  state.lastRoom = null;
  state.lastLeftNotice = null;
  closeLeaveModal();
  showView("home");

  if (window.location.search) {
    window.history.replaceState({}, "", window.location.pathname);
  }

  if (notifyServer && code && playerId) {
    try {
      await fetch("/api/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, player_id: playerId }),
        keepalive: true,
      });
    } catch {
      // Ignore network errors on leave
    }
  }
}

leaveLobbyBtn.addEventListener("click", openLeaveModal);
leaveGameBtn.addEventListener("click", openLeaveModal);
cancelLeaveBtn.addEventListener("click", closeLeaveModal);
confirmLeaveBtn.addEventListener("click", () => leaveRoom(true));
leaveModal.addEventListener("click", (e) => {
  if (e.target === leaveModal) closeLeaveModal();
});

function enterRoom(playerId, room) {
  state.playerId = playerId;
  state.roomCode = room.code;
  state.selectedRematchMode = room.mode;
  state.lastLeftNotice = null;
  renderRoom(room);

  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(pollRoom, 250);
}

async function pollRoom() {
  if (!state.roomCode || !state.playerId) return;
  const seq = state.actionSeq;
  try {
    const res = await fetch(
      `/api/room?code=${encodeURIComponent(state.roomCode)}&player_id=${encodeURIComponent(state.playerId)}`
    );
    if (!state.roomCode || !state.playerId || seq !== state.actionSeq) return;
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showError(err.error || "Lost connection to room.");
      leaveRoom(false);
      return;
    }
    const room = await res.json();
    if (!state.roomCode || !state.playerId || seq !== state.actionSeq) return;
    renderRoom(room);
  } catch {
    // Ignore transient network hiccup
  }
}

function renderRoom(room) {
  state.lastRoom = room;
  if (room.left_notice && state.lastLeftNotice !== room.left_notice) {
    state.lastLeftNotice = room.left_notice;
    showError(room.left_notice);
  } else if (!room.left_notice) {
    state.lastLeftNotice = null;
  }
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

      revealCardsEl.classList.remove("battle-smash", "battle-cut", "battle-wrap");
      revealSelfCard.classList.remove("is-winner", "is-loser");
      revealOppCard.classList.remove("is-winner", "is-loser");

      let battleClass = null;
      let winnerChoice = null;
      let loserChoice = null;
      if (res.winner === self.id && myChoice && oppChoice) {
        revealSelfCard.classList.add("is-winner");
        revealOppCard.classList.add("is-loser");
        winnerChoice = myChoice;
        loserChoice = oppChoice;
      } else if (res.winner === opp.id && myChoice && oppChoice) {
        revealOppCard.classList.add("is-winner");
        revealSelfCard.classList.add("is-loser");
        winnerChoice = oppChoice;
        loserChoice = myChoice;
      }

      if (winnerChoice === "stone" && loserChoice === "scissors") battleClass = "battle-smash";
      else if (winnerChoice === "scissors" && loserChoice === "paper") battleClass = "battle-cut";
      else if (winnerChoice === "paper" && loserChoice === "stone") battleClass = "battle-wrap";

      if (battleClass) {
        revealCardsEl.classList.add(battleClass);
      }

      roundWinnerText.classList.remove("win", "lose", "draw");
      const roundKey = `${room.code}_${room.round}`;
      if (res.winner === "draw") {
        roundWinnerText.textContent = "It's a Draw!";
        roundWinnerText.classList.add("draw");
      } else if (res.winner === self.id) {
        roundWinnerText.textContent = "You Won the Round!";
        roundWinnerText.classList.add("win");
        if (state.lastRoundCelebrated !== roundKey) {
          state.lastRoundCelebrated = roundKey;
          if (battleClass) playBattleSound(winnerChoice, loserChoice);
          else playRoundWinSound();
        }
      } else {
        roundWinnerText.textContent = `${opp.name} Won the Round!`;
        roundWinnerText.classList.add("lose");
        if (state.lastRoundCelebrated !== roundKey) {
          state.lastRoundCelebrated = roundKey;
          if (battleClass) playBattleSound(winnerChoice, loserChoice);
        }
      }
      roundReasonText.textContent = res.reason;
      const nextNoteEl = revealStage.querySelector(".next-round-note");
      if (nextNoteEl) {
        nextNoteEl.textContent = room.match_winner
          ? "Match complete! Showing winner..."
          : "Next round starting...";
      }
    }
  } else if (room.state === "match_over") {
    setActivePills("rematch-mode-pills", state.selectedRematchMode);
    const trophyEl = matchOverStage.querySelector(".trophy");
    if (self && opp) {
      const matchKey = `${room.code}_${room.round}_${room.match_winner}`;
      const isWinner = room.match_winner === self.id;
      trophyEl?.classList.toggle("celebrate", isWinner);
      if (isWinner) {
        matchWinnerTitle.textContent = "You Won the Match!";
        if (state.lastMatchCelebrated !== matchKey) {
          state.lastMatchCelebrated = matchKey;
          playWinFanfare();
          launchConfetti();
        }
      } else {
        matchWinnerTitle.textContent = `${opp.name} Won the Match!`;
        if (state.lastMatchCelebrated !== matchKey) {
          state.lastMatchCelebrated = matchKey;
          playLoseSound();
        }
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

