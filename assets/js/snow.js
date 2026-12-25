(() => {
  const letterSelector = '#title > span, #subtitle > span, .nickname-letter';
  const flakeCount = 70;
  const maxFlying = 40;
  const gravity = 700;
  const respawnDelay = 4;

  const caps = [];

  let fallCanvas = null;
  let fallContext = null;
  let flakes = [];
  let width = 0;
  let height = 0;
  let lastFrameTime = 0;
  let scanRequested = false;
  const freeDots = [];
  let flying = [];
  let flyingTime = 0;
  let crumbWait = 0;

  const pointer = { x: 0, y: 0, lastX: 0, lastY: 0, active: false, moved: false };

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function addDot(context, x, y, radius) {
    context.moveTo(x + radius, y);
    context.arc(x, y, radius, 0, Math.PI * 2);
  }

  function createFlake(y) {
    return {
      x: rand(0, width),
      y,
      radius: rand(0.8, 2.8),
      speed: rand(18, 55),
      drift: rand(-8, 8),
      phase: rand(0, Math.PI * 2)
    };
  }

  function resizeFall() {
    width = window.innerWidth;
    height = window.innerHeight;
    fallCanvas.width = width;
    fallCanvas.height = height;
    const count = Math.round(flakeCount * Math.min(1, Math.max(0.4, width / 1600)));
    flakes = Array.from({ length: count }, () => createFlake(rand(0, height)));
  }

  function createFall() {
    const stars = document.getElementById('stars');
    if (!stars) return;

    fallCanvas = document.createElement('canvas');
    fallCanvas.id = 'snow';
    fallCanvas.setAttribute('aria-hidden', 'true');
    fallCanvas.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:1;';
    stars.after(fallCanvas);
    fallContext = fallCanvas.getContext('2d');
    resizeFall();
    window.addEventListener('resize', resizeFall);
  }

  function drawFall(delta, now) {
    if (!fallContext) return;

    const stars = document.getElementById('stars');
    fallCanvas.style.display = stars && stars.style.display === 'none' ? 'none' : 'block';

    fallContext.clearRect(0, 0, width, height);
    fallContext.fillStyle = 'rgba(255, 255, 255, 0.65)';
    fallContext.beginPath();

    flakes.forEach((flake, index) => {
      flake.y += flake.speed * delta;
      flake.x += (flake.drift + Math.sin(now / 1000 + flake.phase) * 10) * delta;

      if (flake.y > height + 5 || flake.x < -20 || flake.x > width + 20) {
        flakes[index] = createFlake(-5);
        return;
      }

      addDot(fallContext, flake.x, flake.y, flake.radius);
    });

    fallContext.fill();
  }

  function findSurface(letter, font, size, boxWidth, boxHeight) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(boxWidth);
    canvas.height = Math.ceil(boxHeight + size * 0.6);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.font = font;

    const metrics = context.measureText(letter);
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    const offset = size * 0.3;
    const baseline = offset + (boxHeight - ascent - descent) / 2 + ascent;
    context.fillText(letter, 0, baseline);

    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const surface = [];

    for (let x = 0; x < canvas.width; x++) {
      let top = null;
      for (let y = 0; y < canvas.height; y++) {
        if (data[(y * canvas.width + x) * 4 + 3] > 128) {
          top = y - offset;
          break;
        }
      }
      surface.push(top);
    }

    return surface;
  }

  function createClumps(surface, size, pad) {
    const clumps = [];
    let start = null;

    for (let x = 0; x <= surface.length; x++) {
      const filled = x < surface.length && surface[x] !== null;
      const jump = filled && start !== null && Math.abs(surface[x] - surface[x - 1]) > size * 0.08;
      if (filled && start === null) start = x;
      if (start === null || (filled && !jump)) continue;

      const length = x - start;
      const thickness = Math.max(4, size * rand(0.06, 0.09));
      const step = Math.max(2, size * 0.04);

      for (let i = 0; length >= size * 0.05 && i < length; i += step) {
        const column = start + Math.floor(i);
        const envelope = 0.5 + 0.5 * Math.sin(Math.PI * (i + 0.5) / (length + 1));
        const radius = Math.max(1, thickness * envelope * rand(0.6, 0.8));
        const homeX = pad + column;
        const homeY = pad + surface[column] - radius * 0.35;

        clumps.push({
          radius,
          homeX,
          homeY,
          gone: false
        });
      }

      start = jump ? x : null;
    }

    return clumps;
  }

  function drawCap(cap) {
    const context = cap.context;
    context.clearRect(0, 0, cap.canvas.width, cap.canvas.height);
    context.fillStyle = '#ffffff';
    context.beginPath();

    cap.clumps.forEach(clump => {
      if (!clump.gone) addDot(context, clump.homeX, clump.homeY, clump.radius);
    });

    context.fill();
  }

  async function decorate(span) {
    span.dataset.snow = '1';

    const letter = span.textContent;
    if (!letter.trim()) return;

    const style = getComputedStyle(span);
    const size = parseFloat(style.fontSize);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

    try {
      await document.fonts.load(font, letter);
    } catch {}

    const boxWidth = span.offsetWidth;
    const boxHeight = span.offsetHeight;
    if (!span.isConnected || !boxWidth || !boxHeight) {
      delete span.dataset.snow;
      return;
    }

    const surface = findSurface(letter, font, size, boxWidth, boxHeight);
    const points = surface.map((top, x) => ({ x, top })).filter(point => point.top !== null);
    if (!points.length) return;

    const pad = Math.ceil(size * 0.6);
    const canvasWidth = Math.ceil(boxWidth) + pad * 2;
    const canvasHeight = Math.ceil(boxHeight + size * 0.5) + pad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = `position:absolute;left:${-pad}px;top:${-pad}px;width:${canvasWidth}px;height:${canvasHeight}px;pointer-events:none;text-shadow:none;`;
    span.style.position = 'relative';
    span.appendChild(canvas);

    const cap = {
      canvas,
      context: canvas.getContext('2d'),
      clumps: createClumps(surface, size, pad),
      points,
      size,
      pad,
      timer: 0
    };

    drawCap(cap);
    caps.push(cap);
  }

  function createDots() {
    for (let i = 0; i < maxFlying; i++) {
      const dot = document.createElement('div');
      dot.setAttribute('aria-hidden', 'true');
      dot.style.cssText = 'position:fixed;left:0;top:0;display:none;border-radius:50%;background:#ffffff;pointer-events:none;z-index:11;';
      document.body.appendChild(dot);
      freeDots.push(dot);
    }
  }

  function placeDot(piece) {
    piece.dot.style.transform = `translate(${piece.x - piece.radius}px, ${piece.y - piece.radius}px)`;
  }

  function launch(x, y, radius, speedX, speedY, life, target, land) {
    const dot = freeDots.pop();
    if (!dot) return false;

    const piece = { dot, x, y, radius, speedX, speedY, life, target, land, age: 0 };
    dot.style.width = `${radius * 2}px`;
    dot.style.height = `${radius * 2}px`;
    dot.style.opacity = '1';
    placeDot(piece);
    dot.style.display = 'block';

    if (!flying.length) {
      flyingTime = performance.now();
      requestAnimationFrame(moveFlying);
    }
    flying.push(piece);
    return true;
  }

  function moveFlying(now) {
    const delta = Math.max(0, Math.min((now - flyingTime) / 1000, 0.05));
    flyingTime = now;

    flying = flying.filter(piece => {
      piece.age += delta;
      piece.speedY += gravity * delta;
      piece.x += piece.speedX * delta;
      piece.y += piece.speedY * delta;

      const landed = piece.target !== null && piece.y >= piece.target;

      if (landed || piece.age >= piece.life) {
        piece.dot.style.display = 'none';
        freeDots.push(piece.dot);
        if (piece.land) piece.land();
        return false;
      }

      if (piece.target === null) piece.dot.style.opacity = Math.min(1, (piece.life - piece.age) * 3);
      placeDot(piece);
      return true;
    });

    if (flying.length) requestAnimationFrame(moveFlying);
  }

  function restoreCap(cap) {
    if (!cap.canvas.isConnected) return;

    const gone = cap.clumps.filter(clump => clump.gone);
    const rect = cap.canvas.getBoundingClientRect();

    for (let i = 0; i < gone.length; i += 3) {
      const group = gone.slice(i, i + 3);
      const clump = group[Math.floor(group.length / 2)];
      const land = () => {
        group.forEach(item => item.gone = false);
        drawCap(cap);
      };
      const launched = launch(rect.left + clump.homeX, rect.top + clump.homeY - cap.size * rand(0.3, 0.8),
        clump.radius, 0, 0, 2, rect.top + clump.homeY, land);
      if (!launched) land();
    }
  }

  function brushCap(cap) {
    const rect = cap.canvas.getBoundingClientRect();
    const reach = Math.max(10, cap.size * 0.14);

    if (Math.max(pointer.x, pointer.lastX) < rect.left - reach ||
        Math.min(pointer.x, pointer.lastX) > rect.right + reach ||
        Math.max(pointer.y, pointer.lastY) < rect.top - reach ||
        Math.min(pointer.y, pointer.lastY) > rect.bottom + reach) return;

    const fromX = pointer.lastX - rect.left;
    const fromY = pointer.lastY - rect.top;
    const moveX = pointer.x - pointer.lastX;
    const moveY = pointer.y - pointer.lastY;
    const lengthSquared = moveX * moveX + moveY * moveY;
    if (!lengthSquared) return;

    const hits = [];

    cap.clumps.forEach(clump => {
      if (clump.gone) return;

      const along = Math.max(0, Math.min(1, ((clump.homeX - fromX) * moveX + (clump.homeY - fromY) * moveY) / lengthSquared));
      if (Math.hypot(clump.homeX - fromX - moveX * along, clump.homeY - fromY - moveY * along) > reach) return;

      clump.gone = true;
      hits.push(clump);
    });

    if (!hits.length) return;

    drawCap(cap);
    clearTimeout(cap.timer);
    cap.timer = setTimeout(() => restoreCap(cap), respawnDelay * 1000);

    const speedX = Math.max(-450, Math.min(450, moveX * 12));
    const speedY = Math.max(-300, Math.min(300, moveY * 8));

    hits.forEach((clump, index) => {
      if (index % 2) return;
      launch(rect.left + clump.homeX, rect.top + clump.homeY, clump.radius,
        speedX * rand(0.6, 1.2) + rand(-20, 20), speedY * rand(0.6, 1.2), rand(0.6, 1), null, null);
    });
  }

  function spawnCrumb(delta) {
    crumbWait -= delta;
    if (crumbWait > 0 || !caps.length) return;
    crumbWait = rand(0.5, 1.2);

    const cap = caps[Math.floor(Math.random() * caps.length)];
    const point = cap.points[Math.floor(Math.random() * cap.points.length)];
    const rect = cap.canvas.getBoundingClientRect();
    if (!rect.width) return;

    launch(rect.left + cap.pad + point.x, rect.top + cap.pad + point.top, Math.max(2, cap.size * 0.015),
      rand(-6, 6), 0, 0.6, null, null);
  }

  function updateCaps() {
    const blocked = document.body.classList.contains('donate-modal-open') || document.body.classList.contains('modal-open');
    const brushing = pointer.moved && !blocked;

    for (let i = caps.length - 1; i >= 0; i--) {
      const cap = caps[i];
      if (!cap.canvas.isConnected) {
        clearTimeout(cap.timer);
        caps.splice(i, 1);
        continue;
      }

      if (brushing) brushCap(cap);
    }

    pointer.moved = false;
    pointer.lastX = pointer.x;
    pointer.lastY = pointer.y;
  }

  function scan() {
    scanRequested = false;
    document.querySelectorAll(letterSelector).forEach(span => {
      if (!span.dataset.snow) decorate(span);
    });
  }

  function requestScan() {
    if (scanRequested) return;
    scanRequested = true;
    requestAnimationFrame(scan);
  }

  function animate(now) {
    requestAnimationFrame(animate);

    const frameInterval = document.hasFocus() ? 33 : 100;
    if (now - lastFrameTime < frameInterval - 1) return;
    const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.1) : 0;
    lastFrameTime = now;

    drawFall(delta, now);
    updateCaps();
    spawnCrumb(delta);
  }

  function trackPointer(event) {
    if (!pointer.active) {
      pointer.lastX = event.clientX;
      pointer.lastY = event.clientY;
      pointer.active = true;
    }

    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.moved = true;
  }

  function releasePointer() {
    pointer.active = false;
    pointer.moved = false;
  }

  function refreshCaps() {
    caps.splice(0).forEach(cap => cap.canvas.remove());
    document.querySelectorAll(letterSelector).forEach(span => delete span.dataset.snow);
    requestScan();
  }

  document.addEventListener('DOMContentLoaded', () => {
    let resizeTimer = 0;
    let lastWidth = window.innerWidth;

    createFall();
    createDots();
    new MutationObserver(requestScan).observe(document.body, { childList: true, subtree: true });
    requestScan();
    requestAnimationFrame(animate);

    window.addEventListener('pointermove', trackPointer, { passive: true });
    window.addEventListener('pointerup', event => {
      if (event.pointerType !== 'mouse') releasePointer();
    });
    window.addEventListener('pointercancel', releasePointer);
    document.documentElement.addEventListener('pointerleave', releasePointer);

    window.addEventListener('resize', () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(refreshCaps, 200);
    });
  });
})();
