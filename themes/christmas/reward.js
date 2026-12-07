(() => {
  'use strict';

  const FULL_MOON_WORDS = 5000;
  const REWARD_KEY = 'writing-skin:christmas:reward:v1';
  const SETTINGS_KEY = 'writing-skin:christmas:atmosphere:v1';
  const { items, blessings } = window.ChristmasRewardCatalog;
  const byId = id => document.getElementById(id);
  const moon = byId('christmasMoon');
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
  let reward = items.some(item => item.id === saved?.itemId) && blessings[saved?.blessingIndex] ? saved : null;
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
    moon.style.setProperty('--moon-opacity', 0.33 + fraction * 0.67);
    moon.style.setProperty('--moon-glow', `${1 + fraction * 12}px`);
  }

  function moveMoon(count, immediate) {
    const target = 0.025 + 0.975 * Math.min(count / FULL_MOON_WORDS, 1);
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
    const previousIndex = items.findIndex(item => item.id === reward?.itemId);
    reward = {
      itemId: items[chooseIndex(items.length, previousIndex)].id,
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

  document.addEventListener('pointerdown', prepareAudio, { passive: true });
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
    const rig = sleigh.getBoundingClientRect();
    const landing = delivery.getBoundingClientRect();
    const start = -rig.width;
    const end = innerWidth;
    const moonX = moonRect.left + moonRect.width / 2;
    const y = moonRect.top + moonRect.height * 0.64 - rig.height * 0.57;
    const releaseX = Math.min(end - rig.width * 0.18, moonX - rig.width * 0.12);
    const duration = 4000;

    play(sleigh, [
      { transform: `translate(${start}px,${y + 11}px)` },
      { transform: `translate(${end}px,${y - 11}px)` }
    ], { duration, easing: 'linear' });
    later(() => { sleigh.hidden = true; }, duration);

    later(() => {
      const boxWidth = fall.offsetWidth || 58;
      const x = releaseX + rig.width * 0.12 - boxWidth / 2;
      const dropY = y + rig.height * 0.55;
      const groundX = landing.left + (landing.width - boxWidth) / 2;
      fall.hidden = false;
      play(fall, [
        { transform: `translate(${x}px,${dropY}px) rotate(-14deg) scale(.49)` },
        { transform: `translate(${groundX}px,${landing.top}px) rotate(0deg) scale(1)` }
      ], { duration: 1200, easing: 'cubic-bezier(.38,.03,.78,.49)' });
      later(() => land(true), 1200);
    }, duration * (releaseX - start) / (end - start));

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
      const rect = moon.getBoundingClientRect();
      const rig = sleigh.getBoundingClientRect();
      sleigh.style.transform = `translate(${rect.right - rig.width * 0.64}px,${rect.top + rect.height / 2 - rig.height / 2}px)`;
      play(sleigh, [{ opacity: 0 }, { opacity: 0.85 }, { opacity: 0 }], { duration: 500 });
      later(() => { clearDelivery(); land(false); }, 500);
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
    const item = items.find(entry => entry.id === reward.itemId);
    byId('giftBlessing').textContent = blessings[reward.blessingIndex];
    byId('giftName').textContent = item.name;
    byId('giftSource').textContent = `《${item.book}》`;
    byId('giftNote').textContent = item.note;
    byId('giftArt').src = `assets/relics/${item.id}.svg?v=1`;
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
