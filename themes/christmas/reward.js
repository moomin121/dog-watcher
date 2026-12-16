(() => {
  'use strict';

  const FULL_MOON_WORDS = 5000;
  const REWARD_KEY = 'writing-skin:christmas:reward:v1';
  const SETTINGS_KEY = 'writing-skin:christmas:atmosphere:v1';
  const renderedRelics = new Set(['ice-rain', 'green-bottle', 'leymano-notebook']);
  const { items, blessings } = window.ChristmasRewardCatalog;
  const { items: originalGifts, prizePool: choosePrizePool } = window.ChristmasOriginalGifts;
  const prizePool = choosePrizePool(items);
  const giftsById = new Map([...items, ...originalGifts].map(item => [item.id, item]));
  const byId = id => document.getElementById(id);
  const moon = byId('christmasMoon');
  const aura = byId('moonAura');
  const edge = byId('moonPhaseEdge');
  const sleigh = byId('christmasSleigh');
  const delivery = byId('christmasDelivery');
  const fall = byId('giftFall');
  const gift = byId('christmasGift');
  const snow = byId('giftSnow');
  const status = byId('giftStatus');
  const dialog = byId('giftDialog');
  const soundToggle = byId('giftSoundToggle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function readStorage(key) {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
  }

  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* The current page can still deliver and open its gift. */ }
  }

  const saved = readStorage(REWARD_KEY);
  let reward = giftsById.has(saved?.itemId) && blessings[saved?.blessingIndex] ? saved : null;
  let lastCount = null;
  let litFraction = 0.025;
  let moonFrame = 0;
  let moonAnimating = false;
  let animations = [];
  let timers = [];
  let delivering = false;
  let audioContext;
  let returnFocus;

  function drawMoon(fraction) {
    litFraction = fraction;
    const terminator = (fraction * 2 - 1) * 46;
    const back = Math.abs(terminator) < 0.01
      ? 'L50 4'
      : `A${Math.abs(terminator)} 46 0 0 ${terminator > 0 ? 1 : 0} 50 4`;
    edge.setAttribute('d', `M50 4 A46 46 0 0 1 50 96 ${back}Z`);
    moon.style.setProperty('--moon-opacity', 0.39 + fraction * 0.61);
    moon.style.setProperty('--moon-glow', `${1 + fraction * 6}px`);
    aura.style.setProperty('--moon-halo-opacity', 0.72 * fraction ** 2);
  }

  function moveMoon(count, immediate) {
    const progress = Math.min(count / FULL_MOON_WORDS, 1);
    const target = progress + 0.025 * Math.max(0, 1 - 2 * progress);
    cancelAnimationFrame(moonFrame);
    moon.dataset.phase = count >= FULL_MOON_WORDS ? 'full' : 'waxing';
    moonAnimating = !immediate && !reducedMotion.matches && !document.hidden && target !== litFraction;
    if (!moonAnimating) {
      drawMoon(target);
      return;
    }
    const from = litFraction;
    const start = performance.now();
    function step(now) {
      const progress = Math.max(0, Math.min(1, (now - start) / (target === 1 ? 700 : 340)));
      drawMoon(from + (target - from) * (1 - (1 - progress) ** 3));
      if (progress < 1) moonFrame = requestAnimationFrame(step);
      else moonAnimating = false;
    }
    moonFrame = requestAnimationFrame(step);
  }

  function chooseIndex(total, previous) {
    if (!Number.isInteger(previous) || previous < 0 || previous >= total) return Math.floor(Math.random() * total);
    const index = Math.floor(Math.random() * (total - 1));
    return index >= previous ? index + 1 : index;
  }

  function drawReward() {
    const previousIndex = prizePool.findIndex(item => item.id === reward?.itemId);
    reward = {
      itemId: prizePool[chooseIndex(prizePool.length, previousIndex)].id,
      blessingIndex: chooseIndex(blessings.length, reward?.blessingIndex),
      opened: false
    };
    writeStorage(REWARD_KEY, reward);
  }

  soundToggle.checked = readStorage(SETTINGS_KEY)?.giftSound !== false;
  soundToggle.addEventListener('change', () => {
    writeStorage(SETTINGS_KEY, { ...readStorage(SETTINGS_KEY), giftSound: soundToggle.checked });
    prepareAudio();
  });

  function prepareAudio() {
    if (!soundToggle.checked) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    } catch { /* Browser sound permissions do not affect delivery. */ }
  }

  function landingSound() {
    if (!soundToggle.checked || audioContext?.state !== 'running') return;
    const ctx = audioContext;
    const duration = 0.15;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / ctx.sampleRate;
      samples[i] = (Math.random() * 2 - 1) * 0.34 * Math.exp(-t * 53)
        + Math.sin(t * 2 * Math.PI * (145 - 120 * t)) * 0.24 * Math.exp(-t * 38);
    }
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1450;
    const volume = ctx.createGain();
    volume.gain.value = 0.32;
    source.buffer = buffer;
    source.connect(filter).connect(volume).connect(ctx.destination);
    source.start();
  }

  function sleighBells() {
    if (!soundToggle.checked || audioContext?.state !== 'running') return;
    const ctx = audioContext;
    // Each little shake rings several slightly inharmonic modes of a metal bell.
    const strikes = [[0, 1], [0.065, 0.84], [0.17, 1.1]];
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.58), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) {
      for (const [delay, pitch] of strikes) {
        const t = index / ctx.sampleRate - delay;
        if (t < 0) continue;
        const phase = t * 2 * Math.PI * pitch;
        const bell = Math.sin(phase * 1190) * 0.026 * Math.exp(-t * 11)
          + Math.sin(phase * 2284) * 0.024 * Math.exp(-t * 19)
          + Math.sin(phase * 3397) * 0.018 * Math.exp(-t * 35);
        samples[index] += (bell + (Math.random() - 0.5) * 0.04 * Math.exp(-t * 150)) * Math.min(1, t * 600);
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start();
  }

  document.addEventListener('pointerdown', prepareAudio, { passive: true });
  document.addEventListener('pointerup', prepareAudio, { passive: true });
  document.addEventListener('keydown', prepareAudio);
  document.addEventListener('paste', prepareAudio);

  function later(callback, delay) {
    timers.push(setTimeout(callback, delay));
  }

  function play(element, frames, options) {
    animations.push(element.animate(frames, { fill: 'both', ...options }));
  }

  function clearDelivery() {
    timers.forEach(clearTimeout);
    animations.forEach(animation => animation.cancel());
    timers = [];
    animations = [];
    sleigh.hidden = fall.hidden = snow.hidden = true;
    delivering = false;
  }

  function showGift(announce = false) {
    document.body.classList.add('has-christmas-gift');
    gift.hidden = false;
    if (announce) status.textContent = '圣诞礼物落在雪地上了。';
  }

  function land(bounce) {
    fall.hidden = true;
    showGift(true);
    landingSound();
    if (!bounce) return;
    snow.hidden = false;
    play(gift, [
      { transform: 'translateY(0) scale(1.08,.92)' },
      { transform: 'translateY(-9px) scale(.97,1.02)', offset: 0.38 },
      { transform: 'translateY(0) scale(1)' }
    ], { duration: 340, easing: 'ease-out' });
    later(() => { snow.hidden = true; }, 480);
  }

  function fly() {
    sleigh.hidden = false;
    const moonRect = moon.getBoundingClientRect();
    const landing = delivery.getBoundingClientRect();
    const duration = 1800;
    play(sleigh, [
      { transform: 'translate(-114%, -24%) rotate(-9deg)' },
      { transform: 'translate(7%, -64%) rotate(-3deg)', offset: 0.5 },
      { transform: 'translate(124%, -47%) rotate(8deg)' }
    ], { duration, easing: 'linear' });
    later(sleighBells, 360);
    later(() => { sleigh.hidden = true; }, duration);

    later(() => {
      fall.hidden = false;
      const boxWidth = fall.offsetWidth;
      const x = moonRect.left + moonRect.width * 0.72 - boxWidth / 2;
      const dropY = moonRect.top + moonRect.height * 0.74;
      const groundX = landing.left + (landing.width - boxWidth) / 2;
      play(fall, [
        { transform: `translate(${x}px,${dropY}px) rotate(-14deg) scale(.49)` },
        { transform: `translate(${groundX}px,${landing.top}px) rotate(0deg) scale(1)` }
      ], { duration: 1200, easing: 'cubic-bezier(.38,.03,.78,.49)' });
      later(() => land(true), 1200);
    }, duration + 60);

    later(clearDelivery, duration + 1750);
  }

  function startDelivery() {
    clearDelivery();
    if (dialog.open) dialog.close();
    gift.hidden = true;
    document.body.classList.remove('has-christmas-gift');
    status.textContent = '';
    if (document.hidden) {
      showGift();
      return;
    }
    delivering = true;
    later(() => {
      if (!reducedMotion.matches) {
        fly();
        return;
      }
      sleigh.hidden = false;
      play(sleigh, [{ opacity: 0 }, { opacity: 0.9 }, { opacity: 0 }], { duration: 650 });
      sleighBells();
      later(() => { clearDelivery(); land(false); }, 650);
    }, reducedMotion.matches ? 0 : 800);
  }

  function update(count) {
    if (count === lastCount) return;
    const initial = lastCount === null;
    const reached = count >= FULL_MOON_WORDS && (initial ? !reward : lastCount < FULL_MOON_WORDS);
    const samePhase = !initial && count >= FULL_MOON_WORDS && lastCount >= FULL_MOON_WORDS;
    lastCount = count;
    if (!samePhase) moveMoon(count, initial);
    if (reached) {
      drawReward();
      startDelivery();
    } else if (initial && reward) {
      showGift();
    }
  }

  function settleDelivery() {
    if (moonAnimating) moveMoon(lastCount, true);
    if (!delivering) return;
    clearDelivery();
    showGift();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) settleDelivery(); });
  window.addEventListener('resize', settleDelivery);
  reducedMotion.addEventListener('change', settleDelivery);

  gift.addEventListener('pointerdown', () => { returnFocus = document.activeElement; });
  gift.addEventListener('click', event => {
    if (!reward || dialog.open) return;
    if (!event.detail) returnFocus = gift;
    const item = giftsById.get(reward.itemId);
    byId('giftBlessing').textContent = blessings[reward.blessingIndex];
    byId('giftName').textContent = item.name;
    const source = byId('giftSource');
    source.hidden = !item.book;
    source.textContent = item.book ? `《${item.book}》` : '';
    byId('giftNote').textContent = item.note;
    const figure = byId('giftFigure');
    const art = byId('giftArt');
    const original = `assets/relics/${item.id}.svg?v=1`;
    delete figure.dataset.render;
    art.onerror = null;
    art.alt = item.name;
    if (item.art) {
      figure.dataset.render = 'original';
      art.src = item.art;
    } else if (renderedRelics.has(item.id)) {
      figure.dataset.render = item.id;
      art.onerror = () => {
        delete figure.dataset.render;
        art.onerror = null;
        art.src = original;
      };
      art.src = `assets/relics/${item.id}-v3.webp`;
    } else {
      art.src = original;
    }
    reward.opened = true;
    writeStorage(REWARD_KEY, reward);
    dialog.showModal();
  });
  byId('giftClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  });

  window.ChristmasReward = { update };
})();
