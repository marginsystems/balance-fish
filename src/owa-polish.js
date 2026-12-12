'use strict'

;(function () {
    const SAVE_KEY = 'bf_owa_save_v2'

    const LEVEL_META = [
        { key: 'reactor', num: 1, title: 'The Reactor', tip: 'Swim into the glowing cable plug and pull it downward' },
        { key: 'level2', num: 2, title: 'Balance the Voltage', tip: 'Route cables through transformers to match each substation voltage' },
        { key: 'level3', num: 3, title: 'Press X to Detach', tip: 'Press X near a connected plug or transformer to re-route it' },
        { key: 'level4', num: 4, title: 'Balance the Length', tip: 'Transformers extend cable reach so you can span deep caverns' },
        { key: 'level5', num: 5, title: 'Spikey Teeth', tip: 'Strengthen cables at transformers before crossing past sharks' },
        { key: 'level6', num: 6, title: 'Deep Grid Gauntlet', tip: 'Combine voltage, length, and strength — hold R anytime to reset' },
        { key: 'city', num: 7, title: 'The Great Plug Socket', tip: 'Carry the master cable into the sunken city socket to restore power' }
    ]

    function loadSave() {
        try {
            const raw = localStorage.getItem(SAVE_KEY)
            if (!raw) return { bestScore: 0, cleared: {} }
            const parsed = JSON.parse(raw)
            return {
                bestScore: Number(parsed.bestScore) || 0,
                cleared: parsed.cleared && typeof parsed.cleared === 'object' ? parsed.cleared : {}
            }
        } catch (_) {
            return { bestScore: 0, cleared: {} }
        }
    }

    function persistSave(save) {
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify(save))
        } catch (_) {}
    }

    const state = {
        save: loadSave(),
        score: 0,
        lastReportedScore: 0,
        restartsOnLevel: 0,
        levelStartTime: 0,
        balancedIds: new Set(),
        connectedIds: new Set(),
        floatingPopups: [],
        modalOpen: null, // 'help' | 'levels' | null
        victoryReported: false,
        titleMotes: [],
        hudEl: null,
        scoreEl: null,
        timeEl: null,
        muteBtn: null,
        modalBackdrop: null,
        modalBox: null,
        victoryBar: null,
        victoryScoreEl: null,
        lastHudTick: 0
    }

    // Seed ambient underwater plankton motes for title screen atmosphere
    for (let i = 0; i < 42; i++) {
        state.titleMotes.push({
            x: Math.random(),
            y: Math.random(),
            r: 1.5 + Math.random() * 3.5,
            speed: 0.00018 + Math.random() * 0.00045,
            phase: Math.random() * Math.PI * 2,
            hue: Math.random() > 0.35 ? 'cyan' : 'amber'
        })
    }

    function formatClock(sec) {
        const s = Math.max(0, Math.floor(sec))
        const m = Math.floor(s / 60)
        const r = s % 60
        return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0')
    }

    function getLevelMeta(key) {
        for (let i = 0; i < LEVEL_META.length; i++) {
            if (LEVEL_META[i].key === key) return LEVEL_META[i]
        }
        return LEVEL_META[0]
    }

    function reportScore(finalFlag) {
        const val = Math.max(0, Math.round(state.score))
        if (val > state.save.bestScore) {
            state.save.bestScore = val
            persistSave(state.save)
        }
        if (val <= 0) return
        if (!finalFlag && val <= state.lastReportedScore) return
        state.lastReportedScore = Math.max(state.lastReportedScore, val)

        const totalSec = typeof game !== 'undefined' && game ? Math.round((game.realTime * 16) / 1000) : 0
        const lvlIdx = typeof game !== 'undefined' && game && game.map ? game.map.level + 1 : 1
        try {
            if (typeof window !== 'undefined' && window.OWA && typeof window.OWA.score === 'function') {
                window.OWA.score(val, {
                    final: Boolean(finalFlag),
                    meta: { level: lvlIdx, timeSec: totalSec }
                })
            }
        } catch (_) {}
    }

    function spawnPopup(text, worldX, worldY, color) {
        state.floatingPopups.push({
            text,
            x: worldX,
            y: worldY,
            vy: -1.4,
            life: 0,
            maxLife: 88,
            color: color || [0.45, 0.96, 0.82]
        })
    }

    function addScore(points, label, worldX, worldY, color) {
        if (!points) return
        state.score += points
        if (label && Number.isFinite(worldX) && Number.isFinite(worldY)) {
            spawnPopup('+' + points + ' ' + label, worldX, worldY, color)
        }
        syncHud()
        reportScore(false)
    }

    function onCableConnect(x, y, id) {
        if (typeof playPlugTick === 'function') playPlugTick()
        const key = (typeof game !== 'undefined' ? game.level : '') + ':' + (id || Math.round(x) + ',' + Math.round(y))
        if (!state.connectedIds.has(key)) {
            state.connectedIds.add(key)
            addScore(150, 'PLUGGED', x, y - 55, [0.46, 0.94, 0.88])
        }
    }

    function onSubstationBalanced(sub) {
        if (!sub) return
        const key = (typeof game !== 'undefined' ? game.level : '') + ':' + sub.id
        if (state.balancedIds.has(key)) return
        state.balancedIds.add(key)
        if (typeof playBalanceChime === 'function') playBalanceChime()
        addScore(400, 'BALANCED!', sub.x, sub.y - 80, [0.98, 0.92, 0.45])
    }

    function onLevelStart(levelKey, isRestart) {
        if (isRestart) {
            state.restartsOnLevel++
        } else {
            state.restartsOnLevel = 0
            state.levelStartTime = typeof game !== 'undefined' && game ? game.realTime : 0
        }
        syncHud()
    }

    function onLevelCleared(levelKey) {
        if (!levelKey) return
        state.save.cleared[levelKey] = true
        persistSave(state.save)

        const elapsedSec = typeof game !== 'undefined' && game
            ? Math.max(1, ((game.realTime - state.levelStartTime) * 16) / 1000)
            : 45
        const speedBonus = Math.max(0, Math.round(450 - elapsedSec * 5))
        const cleanBonus = state.restartsOnLevel === 0 ? 150 : 0
        const totalBonus = 750 + speedBonus + cleanBonus
        if (typeof playLevelFanfare === 'function') playLevelFanfare()
        const hx = typeof hero !== 'undefined' && hero ? hero.x : 0
        const hy = typeof hero !== 'undefined' && hero ? hero.y : 0
        addScore(totalBonus, 'GRID CLEAR!', hx, hy - 90, [0.48, 0.98, 0.65])
    }

    function onCityRestored(totalSeconds) {
        if (state.victoryReported) return
        state.victoryReported = true
        state.save.cleared.city = true
        persistSave(state.save)

        const speedBonus = Math.max(0, Math.round(1500 - (totalSeconds || 120) * 3))
        state.score += 2000 + speedBonus
        if (typeof playLevelFanfare === 'function') playLevelFanfare()
        syncHud()
        reportScore(true)
        if (state.victoryBar) {
            state.victoryBar.hidden = false
            if (state.victoryScoreEl) {
                state.victoryScoreEl.textContent = 'SCORE ' + state.score.toLocaleString()
            }
        }
    }

    function startFreshRun(levelKey) {
        closeModal()
        state.victoryReported = false
        if (state.victoryBar) state.victoryBar.hidden = true
        if (!levelKey || levelKey === 'reactor') {
            state.score = 0
            state.lastReportedScore = 0
            state.balancedIds.clear()
            state.connectedIds.clear()
            state.restartsOnLevel = 0
            if (typeof game !== 'undefined' && game) {
                game.realTime = 0
                game.finishedGame = false
                game.finishedGameTime = 0
            }
        }
        if (typeof game !== 'undefined' && game) {
            game.level = levelKey || 'reactor'
            game.start = false
            game.presents = false
            game.fade = 0
            game.fadeDir = 0
            game.displayingText = true
            game.displayTextTime = 0
            game.write = 0
            game.writeTime = 8
            game.map.formatLevel(game.level)
            onLevelStart(game.level, false)
            if (typeof startAudio === 'function') startAudio()
            if (game.soundEnabled && typeof startMusic === 'function') startMusic()
        }
        syncHud()
    }

    function triggerRestart() {
        if (typeof game === 'undefined' || !game || game.start || game.level === 'city') return
        closeModal()
        game.map.formatLevel(game.level)
        onLevelStart(game.level, true)
        if (typeof sound_click !== 'undefined') sound_click.play()
    }

    function clearKeys() {
        if (typeof game === 'undefined' || !game || !game.key) return
        game.key.up = 0
        game.key.down = 0
        game.key.left = 0
        game.key.right = 0
        game.key.confirm = 0
        game.key.danger = 0
        game.key.r = 0
    }

    function openHelpModal() {
        clearKeys()
        state.modalOpen = 'help'
        if (!state.modalBackdrop || !state.modalBox) return
        state.modalBox.innerHTML =
            '<div class="bf-modal-head">' +
                '<h2 class="bf-modal-title">HOW TO PLAY</h2>' +
                '<button type="button" class="bf-btn" id="bf-close-modal">Close (Esc)</button>' +
            '</div>' +
            '<p class="bf-modal-sub">You are a deep-sea technician restoring a sunken city\'s power grid. Carry live cables from the reactor into underwater substations until every voltage dial locks green.</p>' +
            '<div class="bf-guide-list">' +
                '<div class="bf-guide-row">' +
                    '<div class="bf-keys"><span class="bf-key">W / ↑</span><span class="bf-key">A / D</span></div>' +
                    '<div><strong>SWIM &amp; STEER</strong><p>Hold Up/W to swim forward and Left/Right (or A/D) to steer through caves and currents.</p></div>' +
                '</div>' +
                '<div class="bf-guide-row">' +
                    '<div class="bf-keys"><span class="bf-key">SWIM INTO</span></div>' +
                    '<div><strong>GRAB &amp; PLUG CABLES</strong><p>Touch a loose plug to grab it, then swim it into a Transformer or Substation to match the required voltage.</p></div>' +
                '</div>' +
                '<div class="bf-guide-row">' +
                    '<div class="bf-keys"><span class="bf-key">X</span><span class="bf-key">HOLD R</span></div>' +
                    '<div><strong>DETACH &amp; RESTART</strong><p>Press X near a connected substation/transformer to detach its cable. Hold R anytime to reset a puzzle cleanly.</p></div>' +
                '</div>' +
                '<div class="bf-guide-row">' +
                    '<div class="bf-keys"><span class="bf-key">SPACE</span><span class="bf-key">M</span></div>' +
                    '<div><strong>SKIP INTRO &amp; AUDIO</strong><p>Press Space or Click to skip level title cards, M to mute/unmute, and Esc to open Level Select.</p></div>' +
                '</div>' +
            '</div>' +
            '<div class="bf-modal-foot">' +
                '<span class="bf-modal-credit">Original game by Joachim Ford (Hope41) · CC BY-SA 4.0</span>' +
                '<button type="button" class="bf-btn is-primary" id="bf-guide-go">' +
                    (typeof game !== 'undefined' && game && game.start ? 'Start Game' : 'Resume') +
                '</button>' +
            '</div>'
        state.modalBackdrop.hidden = false
        const closeBtn = document.getElementById('bf-close-modal')
        const goBtn = document.getElementById('bf-guide-go')
        if (closeBtn) closeBtn.addEventListener('click', closeModal)
        if (goBtn) {
            goBtn.addEventListener('click', () => {
                if (typeof game !== 'undefined' && game && game.start) startFreshRun('reactor')
                else closeModal()
            })
        }
    }

    function openLevelModal() {
        clearKeys()
        state.modalOpen = 'levels'
        if (!state.modalBackdrop || !state.modalBox) return
        const currentKey = typeof game !== 'undefined' && game ? game.level : 'reactor'
        const cards = LEVEL_META.map((lvl) => {
            const isCur = !game.start && currentKey === lvl.key
            const done = Boolean(state.save.cleared[lvl.key])
            return (
                '<button type="button" class="bf-lvl-btn' + (isCur ? ' is-current' : '') + '" data-lvl="' + lvl.key + '">' +
                    '<span>' +
                        '<span class="bf-lvl-num">STAGE ' + lvl.num + ' OF 7</span>' +
                        '<span class="bf-lvl-name">' + lvl.title + '</span>' +
                    '</span>' +
                    (done ? '<span class="bf-lvl-tag">CLEARED</span>' : (isCur ? '<span class="bf-lvl-tag">ACTIVE</span>' : '')) +
                '</button>'
            )
        }).join('')

        state.modalBox.innerHTML =
            '<div class="bf-modal-head">' +
                '<h2 class="bf-modal-title">LEVEL SELECT</h2>' +
                '<button type="button" class="bf-btn" id="bf-close-modal">Close (Esc)</button>' +
            '</div>' +
            '<p class="bf-modal-sub">Jump into any stage of the underwater grid. Start from Stage 1 for a full leaderboard run.</p>' +
            '<div class="bf-level-grid">' + cards + '</div>' +
            '<div class="bf-modal-foot">' +
                '<span class="bf-modal-credit">Best Score: ' + state.save.bestScore.toLocaleString() + ' pts</span>' +
                '<button type="button" class="bf-btn is-primary" id="bf-lvl-fullrun">New Full Run</button>' +
            '</div>'

        state.modalBackdrop.hidden = false
        const closeBtn = document.getElementById('bf-close-modal')
        if (closeBtn) closeBtn.addEventListener('click', closeModal)
        const fullBtn = document.getElementById('bf-lvl-fullrun')
        if (fullBtn) fullBtn.addEventListener('click', () => startFreshRun('reactor'))
        state.modalBox.querySelectorAll('[data-lvl]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const k = btn.getAttribute('data-lvl')
                startFreshRun(k)
            })
        })
    }

    function closeModal() {
        state.modalOpen = null
        if (state.modalBackdrop) state.modalBackdrop.hidden = true
    }

    function mountDom() {
        if (state.hudEl) return

        // Top-right HUD bar
        const hud = document.createElement('div')
        hud.className = 'bf-hud is-hidden'
        hud.id = 'bf-hud'
        hud.innerHTML =
            '<div class="bf-pill is-score"><span>SCORE</span><strong id="bf-score-val">0</strong></div>' +
            '<div class="bf-pill bf-hide-sm"><span>TIME</span><strong id="bf-time-val">00:00</strong></div>' +
            '<button type="button" class="bf-btn" id="bf-hud-levels" aria-label="Level Select">Levels</button>' +
            '<button type="button" class="bf-btn" id="bf-hud-restart" aria-label="Restart Level">Restart</button>' +
            '<button type="button" class="bf-btn" id="bf-hud-help" aria-label="How to Play">?</button>' +
            '<button type="button" class="bf-btn" id="bf-hud-mute" aria-label="Toggle Sound">SFX</button>'
        document.body.appendChild(hud)

        state.hudEl = hud
        state.scoreEl = document.getElementById('bf-score-val')
        state.timeEl = document.getElementById('bf-time-val')
        state.muteBtn = document.getElementById('bf-hud-mute')

        document.getElementById('bf-hud-levels').addEventListener('click', () => {
            if (state.modalOpen === 'levels') closeModal()
            else openLevelModal()
        })
        document.getElementById('bf-hud-restart').addEventListener('click', triggerRestart)
        document.getElementById('bf-hud-help').addEventListener('click', () => {
            if (state.modalOpen === 'help') closeModal()
            else openHelpModal()
        })
        state.muteBtn.addEventListener('click', () => {
            if (typeof toggleMuteAudio === 'function') toggleMuteAudio()
            syncHud()
        })

        // Modal backdrop
        const backdrop = document.createElement('div')
        backdrop.className = 'bf-modal-backdrop'
        backdrop.hidden = true
        backdrop.innerHTML = '<div class="bf-modal" role="dialog" aria-modal="true"></div>'
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal()
        })
        document.body.appendChild(backdrop)
        state.modalBackdrop = backdrop
        state.modalBox = backdrop.querySelector('.bf-modal')

        // Victory replay actions
        const vbar = document.createElement('div')
        vbar.className = 'bf-victory-bar'
        vbar.hidden = true
        vbar.innerHTML =
            '<div class="bf-pill is-score"><strong id="bf-victory-score">SCORE 0</strong></div>' +
            '<button type="button" class="bf-btn" id="bf-victory-levels">Level Select</button>' +
            '<button type="button" class="bf-btn is-primary" id="bf-victory-replay">Play Again</button>'
        document.body.appendChild(vbar)
        state.victoryBar = vbar
        state.victoryScoreEl = document.getElementById('bf-victory-score')
        document.getElementById('bf-victory-levels').addEventListener('click', openLevelModal)
        document.getElementById('bf-victory-replay').addEventListener('click', () => startFreshRun('reactor'))
    }

    function syncHud() {
        if (!state.hudEl) return
        const inGame = typeof game !== 'undefined' && game && !game.start
        state.hudEl.classList.toggle('is-hidden', !inGame)
        if (state.scoreEl) state.scoreEl.textContent = state.score.toLocaleString()
        if (state.timeEl && typeof game !== 'undefined' && game) {
            state.timeEl.textContent = formatClock((game.realTime * 16) / 1000)
        }
        if (state.muteBtn) {
            const on = typeof isAudioActive === 'function' ? isAudioActive() : true
            state.muteBtn.textContent = on ? 'SFX ON' : 'MUTED'
            state.muteBtn.classList.toggle('is-muted', !on)
        }
    }

    function drawTitleAtmosphere(g) {
        const ctx = g.ctx
        const w = g.cvs.width
        const h = g.cvs.height
        for (let i = 0; i < state.titleMotes.length; i++) {
            const m = state.titleMotes[i]
            m.y -= m.speed * g.dt
            if (m.y < -0.04) {
                m.y = 1.04
                m.x = Math.random()
            }
            const px = (m.x + Math.sin(g.time * 0.015 + m.phase) * 0.012) * w
            const py = m.y * h
            const alpha = 0.18 + 0.16 * Math.sin(g.time * 0.04 + m.phase)
            ctx.fillStyle = m.hue === 'cyan'
                ? 'rgba(104, 232, 220, ' + alpha.toFixed(3) + ')'
                : 'rgba(247, 232, 126, ' + (alpha * 0.85).toFixed(3) + ')'
            ctx.beginPath()
            ctx.arc(px, py, m.r * devicePixelRatio * 0.75, 0, Math.PI * 2)
            ctx.fill()
        }
    }

    function drawWorldOverlays(g) {
        const ctx = g.ctx
        const now = performance.now()
        if (now - state.lastHudTick > 180) {
            state.lastHudTick = now
            syncHud()
        }

        // 1. World-space floating score popups
        for (let i = state.floatingPopups.length - 1; i >= 0; i--) {
            const p = state.floatingPopups[i]
            p.life += g.dt
            p.y += p.vy * g.dt
            if (p.life >= p.maxLife) {
                state.floatingPopups.splice(i, 1)
                continue
            }
            const t = p.life / p.maxLife
            const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.55) / 0.45)
            const pos = g.pixelPos(p.x, p.y)
            const sz = Math.max(14, g.box * 9.5)
            ctx.save()
            ctx.font = sz + 'px font, monospace, sans-serif'
            ctx.textAlign = 'center'
            ctx.fillStyle = 'rgba(0,0,0,' + (alpha * 0.85).toFixed(3) + ')'
            ctx.fillText(p.text, pos.x + 2, pos.y + 2)
            ctx.fillStyle = rgb(p.color[0], p.color[1], p.color[2], alpha)
            ctx.fillText(p.text, pos.x, pos.y)
            ctx.restore()
        }

        // 2. Subtle directional objective indicator when target is off-screen
        if (!g.start && !g.displayingText && !g.finishedGame && g.time > 20) {
            let targetX = null
            let targetY = null
            let label = ''
            let accent = '#6df2ce'

            if (g.completed && g.cableGoal && g.level !== 'city') {
                targetX = g.cableGoal.x + (g.cableGoal.w || 0) / 2
                targetY = g.cableGoal.originalY + (g.cableGoal.data.height || 200)
                label = 'EXIT HATCH'
                accent = '#f7eb79'
            } else if (g.substations && g.substations.length) {
                let bestDist = Infinity
                for (let i = 0; i < g.substations.length; i++) {
                    const sub = g.substations[i]
                    if (sub.cable && sub.cable.on) continue
                    const d = Math.hypot(sub.x - hero.x, sub.y - hero.y)
                    if (d < bestDist) {
                        bestDist = d
                        targetX = sub.x
                        targetY = sub.y
                        label = sub.data && sub.data.require ? (sub.data.require + 'V STATION') : 'STATION'
                    }
                }
            }

            if (targetX !== null && targetY !== null) {
                const tp = g.pixelPos(targetX, targetY)
                const pad = g.box * 18
                const onScreen = tp.x > pad && tp.x < g.cvs.width - pad && tp.y > pad * 1.4 && tp.y < g.cvs.height - pad * 1.6
                if (!onScreen) {
                    const cx = g.cvs.width / 2
                    const cy = g.cvs.height / 2
                    const ang = Math.atan2(tp.y - cy, tp.x - cx)
                    const rx = g.cvs.width / 2 - pad * 1.5
                    const ry = g.cvs.height / 2 - pad * 2.1
                    const cos = Math.cos(ang)
                    const sin = Math.sin(ang)
                    const scale = Math.min(
                        Math.abs(cos) > 0.001 ? rx / Math.abs(cos) : 9999,
                        Math.abs(sin) > 0.001 ? ry / Math.abs(sin) : 9999
                    )
                    const ix = cx + cos * scale
                    const iy = cy + sin * scale
                    const pulse = 0.72 + 0.28 * Math.sin(g.time * 0.14)

                    ctx.save()
                    ctx.translate(ix, iy)
                    ctx.globalAlpha = pulse
                    ctx.rotate(ang)
                    const s = Math.max(9, g.box * 4.2)
                    ctx.fillStyle = accent
                    ctx.beginPath()
                    ctx.moveTo(s * 1.35, 0)
                    ctx.lineTo(-s * 0.9, -s * 0.85)
                    ctx.lineTo(-s * 0.45, 0)
                    ctx.lineTo(-s * 0.9, s * 0.85)
                    ctx.closePath()
                    ctx.fill()
                    ctx.restore()

                    ctx.save()
                    ctx.globalAlpha = pulse * 0.92
                    const fsz = Math.max(12, g.box * 5.2)
                    ctx.font = fsz + 'px font, monospace, sans-serif'
                    ctx.textAlign = 'center'
                    const lx = Math.max(96, Math.min(g.cvs.width - 96, ix - cos * g.box * 22))
                    const ly = Math.max(66, Math.min(g.cvs.height - 74, iy - sin * g.box * 18))
                    ctx.fillStyle = 'rgba(0,0,0,0.85)'
                    ctx.fillText(label, lx + 1.5, ly + 1.5)
                    ctx.fillStyle = accent
                    ctx.fillText(label, lx, ly)
                    ctx.restore()
                }
            }
        }
    }

    function getContextHint(g) {
        if (g.finishedGame) return g.map.levels[g.level].advice
        if (g.completed && g.level !== 'city') {
            return 'All substations balanced — swim down into the glowing hatch!'
        }
        if (typeof hero !== 'undefined' && hero && hero.holding && hero.holding.shape) {
            const v = hero.holding.shape.data && hero.holding.shape.data.volt
            const vTag = v ? ' (' + v + 'V)' : ''
            return 'Carrying cable' + vTag + ' — plug into a Transformer or Substation · X to detach'
        }
        const meta = getLevelMeta(g.level)
        return (g.map.levels[g.level] && g.map.levels[g.level].advice) || meta.tip
    }

    window.BF_POLISH = {
        LEVEL_META,
        getLevelMeta,
        mountDom,
        syncHud,
        openHelpModal,
        openLevelModal,
        closeModal,
        startFreshRun,
        triggerRestart,
        isModalOpen: () => Boolean(state.modalOpen),
        onCableConnect,
        onSubstationBalanced,
        onLevelStart,
        onLevelCleared,
        onCityRestored,
        drawTitleAtmosphere,
        drawWorldOverlays,
        getContextHint,
        getScore: () => state.score,
        getBestScore: () => state.save.bestScore
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountDom)
    } else {
        mountDom()
    }
})()
