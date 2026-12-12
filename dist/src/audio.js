'use strict'

const _allAudioEntries = []
let _masterVolume = 0.8
let _masterMuted = false
let _sfxCtx = null

function _readInitialOwaVolume() {
    try {
        const raw = typeof window !== 'undefined' ? String(window.name || '') : ''
        const m = raw.match(/owa:v=([0-9.]+)(?::([01]))?/)
        if (m) {
            const v = parseFloat(m[1])
            if (Number.isFinite(v)) _masterVolume = Math.max(0, Math.min(1, v))
            if (m[2] === '1') _masterMuted = true
        }
    } catch (_) {}
}
_readInitialOwaVolume()

function _effectiveGain() {
    if (_masterMuted) return 0
    if (typeof window !== 'undefined' && window.game && window.game.soundEnabled === false) return 0
    return Math.max(0, Math.min(1, _masterVolume))
}

function makeAudio(src, baseVol = 0.5) {
    const audio = new Audio()
    audio.preload = 'none'
    audio.src = src
    const entry = { audio, baseVol }
    _allAudioEntries.push(entry)
    audio._bfEntry = entry

    const origPlay = audio.play.bind(audio)
    audio.play = function () {
        const gain = _effectiveGain()
        audio.muted = gain <= 0.001
        audio.volume = Math.max(0, Math.min(1, entry.baseVol * gain))
        if (gain <= 0.001) return Promise.resolve()
        try {
            const p = origPlay()
            if (p && typeof p.catch === 'function') return p.catch(() => {})
            return Promise.resolve()
        } catch (_) {
            return Promise.resolve()
        }
    }

    audio.setBaseVolume = function (v) {
        entry.baseVol = Math.max(0, Math.min(1, v))
        const gain = _effectiveGain()
        audio.muted = gain <= 0.001
        audio.volume = Math.max(0, Math.min(1, entry.baseVol * gain))
    }

    return audio
}

function syncAllAudioVolumes() {
    const gain = _effectiveGain()
    for (let i = 0; i < _allAudioEntries.length; i++) {
        const e = _allAudioEntries[i]
        e.audio.muted = gain <= 0.001
        e.audio.volume = Math.max(0, Math.min(1, e.baseVol * gain))
    }
    if (typeof window !== 'undefined' && window.BF_POLISH && window.BF_POLISH.syncHud) {
        window.BF_POLISH.syncHud()
    }
}

function setMasterAudio(vol, muted) {
    if (typeof vol === 'number' && Number.isFinite(vol)) {
        _masterVolume = Math.max(0, Math.min(1, vol))
    }
    if (typeof muted === 'boolean') {
        _masterMuted = muted
    }
    if (typeof window !== 'undefined' && window.game) {
        window.game.soundEnabled = !_masterMuted && _masterVolume > 0.001
    }
    syncAllAudioVolumes()
    if (_effectiveGain() > 0.001 && typeof window !== 'undefined' && window.game && !window.game.start && !startedMusic) {
        startMusic()
    }
}

function toggleMuteAudio() {
    const currentlyOn = _effectiveGain() > 0.001
    if (currentlyOn) {
        _masterMuted = true
        if (typeof window !== 'undefined' && window.game) window.game.soundEnabled = false
    } else {
        _masterMuted = false
        if (_masterVolume <= 0.01) _masterVolume = 0.8
        if (typeof window !== 'undefined' && window.game) window.game.soundEnabled = true
    }
    syncAllAudioVolumes()
    if (!currentlyOn && typeof window !== 'undefined' && window.game && !window.game.start && !startedMusic) {
        startAudio()
        startMusic()
    }
    return _effectiveGain() > 0.001
}

function isAudioActive() {
    return _effectiveGain() > 0.001
}

window.addEventListener('message', (ev) => {
    const d = ev && ev.data
    if (!d || typeof d !== 'object') return
    if (d.owa === 'volume') {
        setMasterAudio(typeof d.volume === 'number' ? d.volume : _masterVolume, Boolean(d.muted))
    }
})

// Subtle Web Audio harmonic accents (respects master volume & mute)
function _getSfxCtx() {
    if (_effectiveGain() <= 0.001) return null
    try {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) return null
        if (!_sfxCtx) _sfxCtx = new AC()
        if (_sfxCtx.state === 'suspended') _sfxCtx.resume().catch(() => {})
        return _sfxCtx
    } catch (_) {
        return null
    }
}

function playHarmonicTone(freqs, dur = 0.22, peak = 0.12, type = 'triangle') {
    const gain = _effectiveGain()
    if (gain <= 0.001) return
    const ctx = _getSfxCtx()
    if (!ctx) return
    const now = ctx.currentTime
    freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(f, now + idx * 0.065)
        g.gain.setValueAtTime(0.0001, now + idx * 0.065)
        g.gain.exponentialRampToValueAtTime(peak * gain, now + idx * 0.065 + 0.018)
        g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + dur)
        osc.connect(g)
        g.connect(ctx.destination)
        osc.start(now + idx * 0.065)
        osc.stop(now + idx * 0.065 + dur + 0.02)
    })
}

function playBalanceChime() {
    playHarmonicTone([523.25, 659.25, 783.99, 1046.5], 0.3, 0.11, 'triangle')
}

function playPlugTick() {
    playHarmonicTone([392.0, 523.25], 0.14, 0.09, 'sine')
}

function playLevelFanfare() {
    playHarmonicTone([440, 554.37, 659.25, 880], 0.38, 0.12, 'triangle')
}

const music = makeAudio('src/music.mp3', 0)
const sound_click = makeAudio('src/mouse-click-290204.mp3', .5)
const sound_collect = makeAudio('src/item-equip-6904.mp3', .5)
const sound_footstep = makeAudio('src/st3-footstep-sfx-323056.mp3', .5)
const sound_bubble = makeAudio('src/bubble-sound-43207.mp3', .5)
const sound_air_bubble = makeAudio('src/loop-air-bubbles-159283.mp3', 0)
const sound_leave_water = makeAudio('src/moving-around-in-water-woosh-splash-79922.mp3', .3)
const sound_splash = makeAudio('src/splash-water-103984.mp3', .4)
const sound_complete_substation = makeAudio('src/076833_magic-sfx-for-games-86023.mp3', .6)
const sound_connect_substation = makeAudio('src/lock-the-door-46014.mp3', .6)
const sound_tapping = makeAudio('src/computer-keyboard-typing-290582.mp3', 0)
const sound_crash = makeAudio('src/large-underwater-explosion-190270.mp3', .3)
const sound_spawn = makeAudio('src/intro-sound-180639.mp3', .7)

sound_spawn.playbackRate = 2
sound_air_bubble.loop = true
music.loop = true

let startedMusic = false
let _musicFadeInterval = null

function fadeIn(audio, time = 1800, target = .62) {
    const stepTime = 50
    const steps = time / stepTime
    const volumeStep = target / steps
    let currentBase = audio._bfEntry ? audio._bfEntry.baseVol : 0

    if (_musicFadeInterval) clearInterval(_musicFadeInterval)
    _musicFadeInterval = setInterval(() => {
        if (currentBase + volumeStep < target) {
            currentBase = Math.min(currentBase + volumeStep, target)
            if (audio.setBaseVolume) audio.setBaseVolume(currentBase)
        } else {
            if (audio.setBaseVolume) audio.setBaseVolume(target)
            clearInterval(_musicFadeInterval)
            _musicFadeInterval = null
        }
    }, stepTime)
}

function startAudio() {
    if (_effectiveGain() <= 0.001) return
    sound_air_bubble.play()
}

function startMusic() {
    if (_effectiveGain() <= 0.001) return
    if (startedMusic || !music.paused) return

    startedMusic = true
    music.setBaseVolume(0.05)
    music.play().then(() => {
        fadeIn(music, 1800, 0.58)
    }).catch(() => {
        startedMusic = false
    })

    removeEventListener('touchstart', startMusic)
    removeEventListener('click', startMusic)
}
