'use strict';

/* =========================================
   GAME PANDA RUN
   JAVASCRIPT LENGKAP - ANTI LAG & AUDIO SINKRON
   ========================================= */

/* =========================================
   VARIABEL GAME
   ========================================= */

let isMoving = false;
let isStarted = false;
let jumpCount = 0;
const MAX_JUMPS = 2;
let currentJumpHandler = null;
let gameOverPlayed = false;
let canRetry = false;
let boxCount = 0;
let coinCount = 0;

/* Deteksi layar HP & kecepatan awal + tambahan tiap 30 koin */
const isMobile = window.innerWidth <= 768;
const BASE_SPEED = isMobile ? 320 : 450;
const SPEED_INCREMENT = isMobile ? 70 : 100;
let currentSpeed = BASE_SPEED;

let bgPos = 0;
let scoreAccum = 0;
let lastFrameTime = 0;
const activeBoxes = [];
const activeCoins = [];

/* =========================================
   MUSIK LATAR (BGM) & KONDISI MENANG
   ========================================= */

const bgm = new Audio('audio/mmm-cortis.mp3');
bgm.preload = 'auto';
bgm.loop = false;
bgm.volume = 1.0;

bgm.addEventListener('ended', function () {
    if (!isMoving) return;

    isMoving = false;

    if (currentJumpHandler) {
        dino.removeEventListener('transitionend', currentJumpHandler);
        currentJumpHandler = null;
    }

    setTimeout(function () {
        canRetry = true;
    }, 500);

    const gameOverBox = document.getElementById('game-over');
    gameOverBox.querySelector('h2').innerHTML = 'KAMU MENANG!';
    gameOverBox.querySelector('button').innerHTML = 'Main Lagi';
    document.getElementById('final_score').innerHTML = scoreEl.innerHTML;
    gameOverBox.style.display = 'block';

    dino.className = 'freeze';
    activeBoxes.forEach(item => {
        item.el.classList.add('freeze');
    });
});

/* Pengaturan jeda awal MP3 (dalam detik) */
const MANUAL_OFFSET = {
    coin: 0.90,
    jump: 0,
    explosion: 1.65,
    lose: 0.15
};

/* =========================================
   SISTEM AUDIO - MP3 ASLI ANTI DELAY
   ========================================= */

const isHttpServer = window.location.protocol.startsWith('http');
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
const audioCtx = (isHttpServer && AudioContextClass) ? new AudioContextClass() : null;
const webAudioBuffers = {};

/* Penguat volume musik latar (BGM) */
if (audioCtx) {
    try {
        const bgmSource = audioCtx.createMediaElementSource(bgm);
        const bgmGain = audioCtx.createGain();
        bgmGain.gain.value = 1.8;
        bgmSource.connect(bgmGain);
        bgmGain.connect(audioCtx.destination);
    } catch (e) {}
}

function findSoundStart(buffer) {
    const data = buffer.getChannelData(0);
    const threshold = 0.015;

    for (let i = 0; i < data.length; i++) {
        if (Math.abs(data[i]) > threshold) {
            return Math.max(0, (i / buffer.sampleRate) - 0.005);
        }
    }

    return 0;
}

async function loadWebAudioBuffer(name, path) {
    if (!audioCtx) return false;

    try {
        const response = await fetch(path);
        if (!response.ok) return false;

        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

        webAudioBuffers[name] = {
            buffer: audioBuffer,
            offset: findSoundStart(audioBuffer)
        };

        return true;
    } catch (error) {
        return false;
    }
}

function createParkedAudio(path, offset) {
    const audio = new Audio();

    audio.src = path;
    audio.preload = 'auto';
    audio.volume = 1;

    audio.addEventListener('ended', function () {
        try {
            audio.currentTime = offset;
        } catch (e) {}
    });

    audio.load();

    return audio;
}

const audioPools = {
    coin: [],
    jump: [],
    explosion: [],
    lose: []
};

const poolIndexes = {
    coin: 0,
    jump: 0,
    explosion: 0,
    lose: 0
};

const audioPaths = {
    coin: 'audio/koin.mp3',
    jump: 'audio/loncat.mp3',
    explosion: 'audio/boom.mp3',
    lose: 'audio/gameover.mp3'
};

const poolSizes = {
    coin: 12,
    jump: 4,
    explosion: 2,
    lose: 1
};

Object.keys(audioPaths).forEach(name => {
    for (let i = 0; i < poolSizes[name]; i++) {
        audioPools[name].push(
            createParkedAudio(audioPaths[name], MANUAL_OFFSET[name])
        );
    }
});

function waitForAudio(audio, offset) {
    return new Promise(resolve => {
        let finished = false;

        const finish = success => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            audio.removeEventListener('canplaythrough', onReady);
            audio.removeEventListener('error', onError);

            if (success && offset > 0) {
                try {
                    audio.currentTime = offset;
                } catch (e) {}
            }

            if (!success) {
                console.error('Audio gagal dimuat:', audio.src);
            }

            resolve(success);
        };

        const onReady = () => finish(true);
        const onError = () => finish(false);

        if (audio.readyState >= 3) {
            finish(true);
            return;
        }

        audio.addEventListener('canplaythrough', onReady);
        audio.addEventListener('error', onError);

        const timeout = setTimeout(() => {
            finish(audio.readyState >= 2);
        }, 5000);
    });
}

const allHtmlAudio = Object.values(audioPools).flat();

const audioLoading = Promise.all([
    ...Object.keys(audioPaths).map(name =>
        loadWebAudioBuffer(name, audioPaths[name])
    ),
    ...allHtmlAudio.map(audio => waitForAudio(audio, 0))
]);

function unlockAudioHardware() {
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
    }

    Object.keys(audioPools).forEach(name => {
        const offset = MANUAL_OFFSET[name];
        audioPools[name].forEach(audio => {
            audio.muted = true;
            const p = audio.play();
            if (p !== undefined) {
                p.then(() => {
                    audio.pause();
                    audio.currentTime = offset;
                    audio.muted = false;
                }).catch(() => {
                    audio.muted = false;
                });
            } else {
                audio.muted = false;
            }
        });
    });
}

function playSound(name, onEndedCallback) {
    const soundVolumes = {
        coin: 0.45,
        jump: 0.45,
        explosion: 2.8,
        lose: 1.0
    };

    if (audioCtx && webAudioBuffers[name]) {
        if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
        }

        const item = webAudioBuffers[name];
        const source = audioCtx.createBufferSource();
        const gainNode = audioCtx.createGain();

        gainNode.gain.value = soundVolumes[name] ?? 1.0;

        source.buffer = item.buffer;
        source.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        if (onEndedCallback) {
            source.onended = onEndedCallback;
        }

        source.start(0, item.offset);
        return;
    }

    const pool = audioPools[name];
    if (!pool || pool.length === 0) return;

    const targetAudio = pool[poolIndexes[name]];
    poolIndexes[name] = (poolIndexes[name] + 1) % pool.length;

    const offset = MANUAL_OFFSET[name];

    if (!targetAudio.paused) {
        targetAudio.pause();
    }

    targetAudio.volume = Math.min(soundVolumes[name] ?? 1.0, 1.0);

    if (Math.abs(targetAudio.currentTime - offset) > 0.05) {
        try {
            targetAudio.currentTime = offset;
        } catch (e) {}
    }

    targetAudio.onended = function () {
        try {
            targetAudio.currentTime = offset;
        } catch (e) {}

        if (onEndedCallback) {
            onEndedCallback();
        }
    };

    const playPromise = targetAudio.play();

    if (playPromise !== undefined) {
        playPromise.catch(error => {
            console.error('Gagal memutar audio:', name, error);
        });
    }
}

/* =========================================
   MENGAMBIL ELEMEN HTML
   ========================================= */

const area = document.getElementById('area');
const dino = document.getElementById('dino');
dino.classList.add('freeze');
dino.style.marginBottom = '0px';
const board = document.getElementById('board');
const scoreEl = document.getElementById('score');
const coinEl = document.getElementById('coin');

/* =========================================
   BACKGROUND GAME (GANTI TIAP 1000 & ANTI LAG)
   ========================================= */

const backgroundPaths = [
    'images/background/hutan.png',
    'images/background/malam.png',
    'images/background/salju.png',
    'images/background/siang.png'
];

const backgrounds = {};
let currentBgKey = 0;

backgroundPaths.forEach((path, index) => {
    backgrounds[index] = `url('${path}')`;
    const img = new Image();
    img.src = path;
    if (img.decode) {
        img.decode().catch(() => {});
    }
});

board.style.backgroundImage = backgrounds[0];

/* =========================================
   TAMPILAN MULAI GAME
   ========================================= */

const startBanner = document.createElement('div');

startBanner.innerHTML =
    'KLIK LAYAR ATAU TEKAN SPASI UNTUK MULAI';

Object.assign(startBanner.style, {
    position: 'absolute',
    top: '45%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: '85%',
    fontFamily: "'Bungee', sans-serif",
    fontSize: isMobile ? '18px' : '28px',
    color: 'white',
    WebkitTextStroke: isMobile ? '1px black' : '1.5px black',
    textAlign: 'center',
    cursor: 'pointer',
    zIndex: '30',
    userSelect: 'none'
});

board.appendChild(startBanner);

/* =========================================
   MEMULAI GAME
   ========================================= */

async function startGame() {
    if (isStarted) return;

    isStarted = true;

    startBanner.innerHTML = 'MEMUAT AUDIO...';

    await audioLoading;
    unlockAudioHardware();

    isMoving = true;
    dino.classList.remove('freeze');

    bgm.play().catch(() => {});

    startBanner.remove();

    createBox();
    lastFrameTime = performance.now();
    requestAnimationFrame(gameLoop);
}

/* =========================================
   EFEK LEDAKAN
   ========================================= */

function show_explode(boxLeft) {
    const explode = document.createElement('div');

    explode.className = 'explode';
    explode.style.marginLeft = boxLeft;
    explode.style.marginBottom = '0px';
    explode.style.bottom = '0px';

    area.appendChild(explode);
}

/* =========================================
   SISTEM KOIN & RINTANGAN
   ========================================= */

function createCoin(startX, bottom, offsetLeft) {
    const coin = document.createElement('div');
    const x = startX + offsetLeft;

    coin.className = 'coin_sprite';
    coin.style.marginLeft = x + 'px';
    coin.style.marginBottom = '15px';
    coin.style.bottom = bottom;

    area.appendChild(coin);

    activeCoins.push({
        el: coin,
        x: x
    });
}

function createBox() {
    const box = document.createElement('div');
    const startX = window.innerWidth;

    box.className = 'box';
    box.style.marginLeft = startX + 'px';
    box.style.marginBottom = '0px';
    box.style.bottom = '0px';

    area.appendChild(box);

    activeBoxes.push({
        el: box,
        x: startX
    });

    boxCount++;

    /* Koin muncul setiap 2 kali rintangan (rintangan ke-2, ke-4, ke-6, dst) */
    if (boxCount % 2 === 0) {
        createCoin(startX, '10px', -170);
        createCoin(startX, '10px', -120);
        createCoin(startX, '10px', -70);
        createCoin(startX, '80px', -30);
        createCoin(startX, '120px', 30);
        createCoin(startX, '80px', 90);
        createCoin(startX, '10px', 120);
        createCoin(startX, '10px', 170);
        createCoin(startX, '10px', 220);
    }
}

/* =========================================
   SISTEM GAME OVER
   ========================================= */

function playGameOverSound() {
    if (gameOverPlayed) return;

    gameOverPlayed = true;

    playSound('lose');
}

/* =========================================
   LOOP UTAMA GAME (KECEPATAN STABIL)
   ========================================= */

function gameLoop(now) {
    if (!isMoving) return;

    /* Batasi delta time maksimal 0.05 detik agar tetap mulus */
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    const moveStep = currentSpeed * dt;

    /* Gerakkan background */
    bgPos -= moveStep;
    board.style.backgroundPosition = Math.round(bgPos) + 'px';

    /* Update skor & ganti background tiap 1000 */
    scoreAccum += dt * 150;
    const score = Math.floor(scoreAccum);
    scoreEl.innerHTML = score;

    const key = Math.floor((score / 1000) % 4);
    if (key !== currentBgKey) {
        currentBgKey = key;
        board.style.backgroundImage = backgrounds[key];
    }

    /* Gerakkan semua kotak rintangan */
    for (let i = activeBoxes.length - 1; i >= 0; i--) {
        const item = activeBoxes[i];
        item.x -= moveStep;
        item.el.style.marginLeft = Math.round(item.x) + 'px';

        if (item.x < -100) {
            item.el.remove();
            activeBoxes.splice(i, 1);
        }
    }

    /* Munculkan kotak baru jika jarak cukup */
    const spawnGap = isMobile ? 320 : 500;
    if (activeBoxes.length === 0 || activeBoxes[activeBoxes.length - 1].x <= window.innerWidth - spawnGap) {
        createBox();
    }

    /* Gerakkan semua koin */
    for (let i = activeCoins.length - 1; i >= 0; i--) {
        const item = activeCoins[i];
        item.x -= moveStep;
        item.el.style.marginLeft = Math.round(item.x) + 'px';

        if (item.x < -100) {
            item.el.remove();
            activeCoins.splice(i, 1);
        }
    }

    /* Cek tabrakan dinamis menyesuaikan ukuran layar HP & Laptop */
    const dinoLeft = dino.offsetLeft;
    const dinoTop = dino.offsetTop;
    const dinoW = dino.offsetWidth;
    const dinoH = dino.offsetHeight;

    for (let i = activeCoins.length - 1; i >= 0; i--) {
        const coinElItem = activeCoins[i].el;
        const cLeft = coinElItem.offsetLeft;
        const cTop = coinElItem.offsetTop;
        const cW = coinElItem.offsetWidth;
        const cH = coinElItem.offsetHeight;

        if (
            dinoLeft + dinoW * 0.82 >= cLeft &&
            dinoLeft + dinoW * 0.18 <= cLeft + cW &&
            dinoTop + dinoH * 0.90 >= cTop &&
            dinoTop + dinoH * 0.10 <= cTop + cH
        ) {
            playSound('coin');
            coinCount++;
            coinEl.innerHTML = coinCount;

            /* Tambah kecepatan setiap kelipatan 30 koin */
            if (coinCount % 30 === 0) {
                currentSpeed += SPEED_INCREMENT;
            }

            coinElItem.remove();
            activeCoins.splice(i, 1);
        }
    }

    for (let i = 0; i < activeBoxes.length; i++) {
        const boxElItem = activeBoxes[i].el;
        const bLeft = boxElItem.offsetLeft;
        const bTop = boxElItem.offsetTop;
        const bW = boxElItem.offsetWidth;
        const bH = boxElItem.offsetHeight;

        if (
            dinoLeft + dinoW * 0.85 >= bLeft + bW * 0.08 &&
            dinoLeft + dinoW * 0.18 <= bLeft + bW * 0.92 &&
            dinoTop + dinoH * 0.85 >= bTop + bH * 0.08 &&
            dinoTop + dinoH * 0.15 <= bTop + bH * 0.92
        ) {
            isMoving = false;

            if (currentJumpHandler) {
                dino.removeEventListener('transitionend', currentJumpHandler);
                currentJumpHandler = null;
            }

            bgm.pause();
            bgm.currentTime = 0;

            setTimeout(function () {
                canRetry = true;
            }, 500);

            playSound('explosion', playGameOverSound);
            show_explode(boxElItem.style.marginLeft);

            document.getElementById('game-over').style.display = 'block';
            document.getElementById('final_score').innerHTML = scoreEl.innerHTML;

            dino.className = 'freeze';
            boxElItem.className = 'box freeze';
            return;
        }
    }

    requestAnimationFrame(gameLoop);
}

/* =========================================
   SISTEM LOMPAT PANDA (BISA DOUBLE JUMP)
   ========================================= */

function jump() {
    if (!isMoving || jumpCount >= MAX_JUMPS) return;

    jumpCount++;
    let goingUp = true;

    playSound('jump');

    /* Hapus listener lompatan sebelumnya kalau lagi double jump di udara */
    if (currentJumpHandler) {
        dino.removeEventListener('transitionend', currentJumpHandler);
        currentJumpHandler = null;
    }

    const currentBottom = parseFloat(window.getComputedStyle(dino).marginBottom) || 0;
    const jump1Height = isMobile ? 145 : 200;
    const targetHeight = (jumpCount === 1)
        ? jump1Height
        : Math.max(jump1Height + (isMobile ? 80 : 120), currentBottom + (isMobile ? 95 : 135));

    const fallDuration = (jumpCount === 2) ? '0.35s' : '0.27s';

    function handleJumpTransition(e) {
        if (e.propertyName !== 'margin-bottom') return;

        if (goingUp) {
            goingUp = false;

            dino.style.transition = `margin-bottom ${fallDuration} ease-in`;
            dino.style.marginBottom = '0px';

        } else {
            jumpCount = 0;
            currentJumpHandler = null;

            if (isMoving) {
                dino.classList.remove('freeze');
            }

            dino.removeEventListener('transitionend', handleJumpTransition);
        }
    }

    currentJumpHandler = handleJumpTransition;
    dino.addEventListener('transitionend', handleJumpTransition);

    /* Kunci posisi ketinggian saat ini dulu supaya lompatan kedua mulus dari udara */
    dino.style.transition = 'none';
    dino.style.marginBottom = currentBottom + 'px';
    void dino.offsetHeight;

    dino.classList.add('freeze');
    dino.style.transition = 'margin-bottom 0.25s ease-out';
    dino.style.marginBottom = targetHeight + 'px';
}

/* =========================================
   EVENT KEYBOARD
   ========================================= */

window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') {
        e.preventDefault();

        if (!isStarted) {
            startGame();
            return;
        }

        if (!isMoving && canRetry) {
            retryGame();
            return;
        }

        jump();
    }
});

/* =========================================
   EVENT KLIK & SENTUH LAYAR (HP & LAPTOP)
   ========================================= */

function handleScreenTap(e) {
    if (e.target.tagName === 'BUTTON') return;
    if (e.type === 'touchstart') e.preventDefault();

    if (!isStarted) {
        startGame();
        return;
    }

    if (isMoving) {
        jump();
    }
}

board.addEventListener('touchstart', handleScreenTap, { passive: false });
board.addEventListener('click', handleScreenTap);

/* =========================================
   GAME OVER DAN RETRY
   ========================================= */

function retryGame() {
    document.getElementById('game-over').style.display =
        'none';

    location.reload();
}

/* =========================================
   SELESAI
   ========================================= */
