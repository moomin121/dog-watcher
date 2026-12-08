/* Browser probe for the bamboo-rain weather phases. Load with:
 *   agent-browser eval "$(cat tests/bamboo-browser-probe.js)"
 * then poll `__bambooTest.tick()` from the shell until it answers PASS.
 * Polling happens outside the page because a pending eval promise throttles requestAnimationFrame. */
(() => {
  const check = (value, message) => { if (!value) throw Error(message); };
  const errors = [];
  window.addEventListener('error', event => errors.push(event.message));
  const probe = () => window.BambooWeatherProbe();
  const element = id => document.getElementById(id);
  const alphaMax = (canvas, rows = canvas.height) => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, Math.min(rows, canvas.height)).data;
    let max = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > max) max = data[i];
    return max;
  };
  const skyAlpha = () => alphaMax(element('weatherCanvas'), 300);
  const start = stage => {
    element('themeButton').click();
    element('previewStage').value = String(stage);
    element('startPreview').click();
  };

  const steps = [
    ['stage a: rain only, no mist and no cloud', () => {
      const p = probe();
      check(p && p.level === 0 && p.mist === 0, 'stage a must not raise mist: ' + JSON.stringify(p));
      check(alphaMax(document.querySelector('.sidebar-mist')) === 0, 'sidebar mist must be empty in stage a');
      check(skyAlpha() === 0, 'the sky band must stay clear in stage a');
      check(p.sprites === 0, 'no cloud sprites should be built in stage a');
      start(1);
    }],
    ['sidebar is translucent misted glass', () => {
      const style = getComputedStyle(document.querySelector('.sidebar'));
      check(/blur\(/.test(style.backdropFilter || style.webkitBackdropFilter), 'sidebar needs a backdrop blur');
      const tint = style.backgroundImage.match(/rgba\(\d+, \d+, \d+, (0?\.\d+)\)/);
      check(tint && Number(tint[1]) <= .5, 'sidebar tint must stay below half opacity');
      check(!element('themeDialog').open, 'preview must close the dialog');
    }],
    ['stage b: mist rises before any cloud gathers', () => {
      const p = probe();
      check(p.level === 1, 'preview should be stage 1');
      if (p.cloudAge < 1.5) return 'wait';
      check(p.mist > .3, 'mist intensity should follow the stage: ' + p.mist);
      check(alphaMax(document.querySelector('.sidebar-mist')) > 0, 'sidebar mist must be drawn');
      check(p.sprites >= 1, 'volumetric cloud sprites must be built');
      check(p.gathered === 0, 'clouds must not gather before the mist has risen');
    }],
    ['stage c: the mist condenses into a white whirl', () => {
      const p = probe();
      if (p.gathered < .6) return 'wait';
      check(p.sunny < .01, 'the whirl stays white in stage 1');
      check(p.sprites === 6, 'all six cloud sprites must be built');
      start(2);
    }],
    ['stage d: the whirl takes on rainbow color', () => {
      const p = probe();
      check(p.level === 2 && p.phase === 'rainbow', 'preview should be the rainbow stage');
      if (p.sunny < .9) return 'wait';
    }],
    ['lightning flashes with the rainbow clouds', () => {
      const p = probe();
      if (p.sinceStrike > 30) return 'wait';
      start(3);
    }],
    ['stage e: lightning announces the creature', () => {
      const p = probe();
      check(p.level === 3 && p.phase === 'creatures', 'preview should be the creature stage');
      if (!p.flight) return 'wait';
      check(p.sinceStrike <= 13, 'a strike must accompany the creature, last strike ' + p.sinceStrike + 's ago');
    }]
  ];
  let index = 0;
  window.__bambooTest = {
    tick() {
      if (errors.length) throw Error('runtime errors: ' + errors.join('; '));
      const result = steps[index][1]();
      if (result === 'wait') return 'wait: ' + steps[index][0];
      index++;
      if (index < steps.length) return 'wait: next ' + steps[index][0];
      element('stopPreview').click();
      check(probe().level === 0, 'ending the preview must return to the real stage');
      return 'PASS bamboo browser: ' + steps.map(step => step[0]).join(' / ');
    }
  };
  return 'armed: ' + steps.length + ' steps';
})();
