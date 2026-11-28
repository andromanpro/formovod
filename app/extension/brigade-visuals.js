(() => {
  const modes = ['crew', 'dispatch', 'turret', 'cursor'];
  const writeColor = '#c66f0a', readColor = '#008a72';
  const chiefGestures = {
    press: {frames:[0,1,2,2,1,0], duration:840, label:'Даёт команду'},
    point: {frames:[0,3,4,4,3,0], duration:1060, label:'Указывает на форму'},
    review: {frames:[0,5,5,5,0], duration:1150, label:'Следит за сверкой'},
  };

  globalThis.createFormovodVisuals = (ctx, shadow, overlay, redraw, signal) => {
    const lens = shadow.querySelector('.turret-lens');
    const housing = shadow.querySelector('.optics');
    const canvas = housing.querySelector('canvas');
    const status = shadow.querySelector('.turret-status');
    const chief = shadow.querySelector('.dispatch-art');
    const chiefStatus = shadow.querySelector('.dispatch-status');
    const panel = shadow.host;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let aimed = null, turret, lastFrame = 0, gesture, dispatchedAssignment;

    function restChief() {
      gesture?.cancel();
      gesture = null;
      chief.dataset.gesture = 'idle';
      chiefStatus.textContent = 'На связи';
    }

    function resetChief() {
      dispatchedAssignment = undefined;
      restChief();
    }
    reduced.addEventListener('change', restChief, {signal});
    signal.addEventListener('abort', resetChief, {once:true});

    function cueChief(action, reviewing, assignment, rate) {
      const dispatch = assignment !== dispatchedAssignment;
      if (!reviewing) dispatchedAssignment = assignment;
      if (reduced.matches || !rate) return;
      const kind = reviewing ? 'review' : dispatch || ['type','key'].includes(action) ? 'press' : 'point';
      const {frames, duration, label} = chiefGestures[kind];
      gesture?.cancel();
      chief.dataset.gesture = kind;
      chiefStatus.textContent = label;
      const animation = chief.animate(frames.map((frame, index) => ({
        offset: index/(frames.length-1), backgroundPosition: `${(frame%2)*100}% ${Math.floor(frame/2)*50}%`,
        easing: 'steps(1,end)',
      })), {duration});
      gesture = animation;
      animation.playbackRate = rate;
      animation.onfinish = () => {if (gesture === animation) restChief()};
    }

    function chiefRate(rate) {
      if (!gesture) return;
      if (rate) {
        gesture.playbackRate = rate;
        gesture.play();
      } else gesture.pause();
    }

    function useFallback() {
      turret?.dispose();
      turret = null;
      housing.dataset.renderer = 'bitmap';
    }
    canvas.addEventListener('webglcontextlost', () => {useFallback();redraw()}, {signal});
    signal.addEventListener('abort', () => turret?.dispose(), {once:true});

    function begin() { aimed = null; }
    function mode(value) {
      const currentMode = modes.includes(value) ? value : 'crew';
      panel.dataset.visualMode = overlay.dataset.visualMode = currentMode;
      if (currentMode !== 'dispatch') resetChief();
      if (currentMode !== 'turret') delete overlay.dataset.turretAim;
      return currentMode;
    }

    const color = role => role.key === 'check' || ['read', 'verify'].includes(role.intent) ? readColor : writeColor;
    function target(role, rect, mark, flashAt) {
      if (!role.actionId || role.actionRef !== mark.ref || role.activityState === 'error') return;
      const recent = role.lastActivity > performance.now() - 280;
      if ((!role.running && !recent) || (aimed && aimed.time > role.lastActivity)) return;
      aimed = {rect, ref: mark.ref, time: role.lastActivity, color: color(role),
        label: role.detail.textContent, operation: role.status.textContent, flashAt};
    }

    function drawTurret(now) {
      const origin = lens.getBoundingClientRect();
      const target = aimed;
      const viewport = panel.getBoundingClientRect();
      const lensVisible = origin.top >= viewport.top && origin.bottom <= viewport.bottom;
      const paused = overlay.dataset.brigadePaused === '1';
      const live = Boolean(target && !overlay.dataset.stopJob && !paused && lensVisible);
      const note = live ? [target.operation, target.label].filter(Boolean).join(' · ') : 'Ожидает действия MCP';
      if (status.textContent !== note) status.textContent = note;
      const ink = target?.color === readColor ? '#37e0b3' : '#ffb649';
      const point = live ? {x: Math.max(target.rect.left, target.rect.right - 2), y: target.rect.top + target.rect.height / 2} : null;
      if (!housing.dataset.renderer) {
        try {
          turret = globalThis.createFormovodTurret(canvas);
          housing.dataset.renderer = 'webgl';
        } catch {useFallback()}
      }
      const elapsed = Math.max(0, Math.min(50, now - lastFrame));
      lastFrame = now;
      let projected;
      try {projected = turret?.update(point, live ? ink : null, reduced.matches, paused, elapsed)}
      catch {useFallback()}
      if (!live || (projected && !projected.beam)) {
        delete overlay.dataset.turretAim;
        return projected?.moving ?? false;
      }
      const {ref} = target;
      if (overlay.dataset.turretAim !== ref) overlay.dataset.turretAim = ref;
      const {x, y} = point;
      const pulse = reduced.matches ? 0 : Math.max(0, 1 - (now - (target.flashAt ?? -Infinity)) / 155);
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.shadowColor = ink;
      ctx.shadowBlur = 7;
      if (projected?.beam) {
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(projected.x, projected.y);
        ctx.lineTo(projected.beam.x, projected.beam.y);
        ctx.stroke();
      }
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 4 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff5da';
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return projected?.moving ?? false;
    }

    return {begin, mode, target, drawTurret, color, cueChief, chiefRate, resetChief};
  };
})();
