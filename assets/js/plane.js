/* A paper airplane that drifts around the page in mostly level flight,
   banks through lazy 3D U-turns at the edges of the page — and can be
   grabbed with the pointer and thrown. The harder the throw, the faster
   it flies: it glides with air drag and a slight sink, bounces off the
   page edges, and eases back into its drifting cruise as it slows. */
(function () {
  var plane = document.querySelector(".plane");
  var el = document.querySelector(".plane-3d");
  if (!plane || !el) return;

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;

  var W = function () { return window.innerWidth; };
  var H = function () { return window.innerHeight; };

  var HALF_W = 59;
  var HALF_H = 32;
  var Y_MARGIN = 34;
  var EDGE = 8;            // glide bounce margin from the viewport edge

  // cruise tuning
  var MAX_LEAN = 40;       // most it will point up/down off level (within +-45)
  var TURN = 0.03;         // how fast it banks through a U-turn
  var LEAN_EASE = 0.03;
  var TRIGGER = 45;        // distance from the turn-around to start the turn

  // throw / glide tuning
  var MAX_THROW = 42;      // px/frame cap (~2500 px/s)
  var THROW_MIN = 1.4;     // below this a release is a gentle drop, not a throw
  var GLIDE_DRAG = 0.986;  // air drag per frame
  var GRAVITY = 0.018;     // slight sink while gliding
  var BOUNCE = 0.55;       // energy kept when bouncing off an edge
  var CRUISE_AT = 1.6;     // glide speed under which it settles back to cruise

  // flight state
  var mode = "cruise";     // cruise | drag | glide
  var x = W() * 0.2;
  var y = H() * 0.38;
  var vx = 0;
  var vy = 0;

  // cruise leg target and unit direction
  var tx, ty, ux = 1, uy = 0;
  function newTarget(preferDir) {
    // preferDir: +1 keep flying right, -1 keep flying left, 0 cross the page
    var goRight;
    if (preferDir > 0) goRight = true;
    else if (preferDir < 0) goRight = false;
    else goRight = x < W() / 2;
    tx = goRight ? W() - 17 : 6;
    ty = y + (Math.random() - 0.5) * 2 * H() * 0.22;
    ty = Math.max(Y_MARGIN, Math.min(H() - Y_MARGIN, ty));

    var dx = tx - x;
    var dy = ty - y;
    var d = Math.hypot(dx, dy) || 1;
    ux = dx / d;
    uy = dy / d;
  }
  newTarget();

  // cruising speed drifts up and down in slow random gusts
  var cruise = 1.0;
  var cruiseTarget = 1.0;
  var nextCruiseChange = 0;

  // orientation
  var rot = 0;             // degrees, within the current flip side
  var flip = 0;            // 0 = nose pointing right, 1 = nose pointing left
  var flipTarget = 0;      // (flip is eased, giving the 3D U-turn)
  var t = Math.random() * 100;

  // drag state
  var pid = null;
  var grabDX = 0;          // offset between cursor and plane centre
  var grabDY = 0;
  var hist = [];           // recent pointer samples, for throw velocity

  function norm180(a) { return ((a % 360) + 540) % 360 - 180; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function sample(e) { return { x: e.clientX, y: e.clientY, t: performance.now() }; }

  function onDown(e) {
    if (pid !== null) return;
    pid = e.pointerId;
    try { plane.setPointerCapture(pid); } catch (err) { /* synthetic events */ }
    mode = "drag";
    plane.classList.add("dragging");
    grabDX = x - e.clientX;
    grabDY = y - e.clientY;
    hist = [sample(e)];
    vx = 0;
    vy = 0;
    if (e.cancelable) e.preventDefault();
  }

  function onMove(e) {
    if (mode !== "drag" || e.pointerId !== pid) return;
    hist.push(sample(e));
    if (hist.length > 32) hist.shift();
  }

  function release(e) {
    if (e.pointerId !== pid) return;
    pid = null;
    plane.classList.remove("dragging");

    // throw velocity from the recent pointer motion (last ~90 ms)
    var now = performance.now();
    while (hist.length > 1 && now - hist[0].t > 90) hist.shift();
    var a = hist[0];
    var b = hist[hist.length - 1];
    var dt = b.t - a.t;
    var nvx = 0;
    var nvy = 0;
    if (dt > 8) {
      nvx = ((b.x - a.x) / dt) * 16.7;   // px per 16.7 ms frame
      nvy = ((b.y - a.y) / dt) * 16.7;
    }
    var sp = Math.hypot(nvx, nvy);
    if (sp > MAX_THROW) {
      nvx = (nvx / sp) * MAX_THROW;
      nvy = (nvy / sp) * MAX_THROW;
      sp = MAX_THROW;
    }
    if (sp >= THROW_MIN) {
      vx = nvx;
      vy = nvy;
      mode = "glide";
    } else {
      mode = "cruise";
      newTarget();
    }
  }

  plane.addEventListener("pointerdown", onDown);
  plane.addEventListener("pointermove", onMove);
  plane.addEventListener("pointerup", release);
  plane.addEventListener("pointercancel", release);

  function frame() {
    t += 0.01;
    var px = x;
    var py = y;

    if (mode === "cruise") {
      var dx = tx - x;
      var dy = ty - y;
      var dist = Math.hypot(dx, dy) || 1;

      // start banking into the U-turn just before the edge of the page
      if (dist < TRIGGER) {
        newTarget();
        dx = tx - x;
        dy = ty - y;
        dist = Math.hypot(dx, dy) || 1;
      }

      // speed varies: stretches a bit faster, then a bit slower
      if (t > nextCruiseChange) {
        cruiseTarget = 0.55 + Math.random() * 0.95;
        nextCruiseChange = t + 4 + Math.random() * 5;
      }
      cruise += (cruiseTarget - cruise) * 0.012;

      // slow down into the turn, accelerate out of it
      var turnAmount = 4 * flip * (1 - flip);
      var speed = 1.15 * cruise * (1 - 0.6 * turnAmount);
      x += (dx / dist) * speed;
      y += (dy / dist) * speed;

      // level flight: lean towards the leg's slope, clamped, plus wobble
      var leanT = Math.atan2(uy, Math.abs(ux)) * 180 / Math.PI;
      leanT = clamp(leanT + Math.sin(t * 0.35) * 4, -MAX_LEAN, MAX_LEAN);
      rot += (leanT - rot) * LEAN_EASE;
      flipTarget = ux < 0 ? 1 : 0;

    } else if (mode === "drag") {
      // follow the pointer with a soft elastic feel
      var cur = hist[hist.length - 1];
      if (cur) {
        x += ((cur.x + grabDX) - x) * 0.55;
        y += ((cur.y + grabDY) - y) * 0.55;
      }
      // tilt gently towards the way it is being carried
      var ivx = x - px;
      var ivy = y - py;
      if (Math.abs(ivx) > 0.3) flipTarget = ivx < 0 ? 1 : 0;
      if (Math.hypot(ivx, ivy) > 0.35) {
        var dirD = Math.atan2(ivy, ivx) * 180 / Math.PI;
        var target = flipTarget ? norm180(180 - dirD) : dirD;
        rot += (clamp(target, -85, 85) - rot) * 0.12;
      }

    } else {
      // glide: fly on the throw momentum
      x += vx;
      y += vy;
      vx *= GLIDE_DRAG;
      vy = vy * GLIDE_DRAG + GRAVITY;

      // bounce off the page edges
      if (x < EDGE && vx < 0) { x = EDGE; vx = -vx * BOUNCE; }
      if (x > W() - EDGE && vx > 0) { x = W() - EDGE; vx = -vx * BOUNCE; }
      if (y < EDGE && vy < 0) { y = EDGE; vy = -vy * BOUNCE; }
      if (y > H() - EDGE && vy > 0) { y = H() - EDGE; vy = -vy * BOUNCE; }

      // point along the flight path
      if (Math.abs(vx) > 0.3) flipTarget = vx < 0 ? 1 : 0;
      var dirG = Math.atan2(vy, vx) * 180 / Math.PI;
      var targetG = flipTarget ? norm180(180 - dirG) : dirG;
      rot += (clamp(targetG, -88, 88) - rot) * 0.08;

      // settle back into the drift as it slows down
      if (Math.hypot(vx, vy) < CRUISE_AT) {
        mode = "cruise";
        newTarget(vx > 0.3 ? 1 : (vx < -0.3 ? -1 : 0));
      }
    }

    // direction: bank through a 3D turn when it flips
    flip += (flipTarget - flip) * TURN;

    // gentle idle roll and pitch for a floating feel
    var bank = Math.sin(t * 0.7) * 6;
    var pitch = Math.sin(t * 1.1) * 5;

    // position (and its cast shadow) on the wrapper
    plane.style.transform =
      "translate3d(" + (x - HALF_W) + "px," + (y - HALF_H) + "px,0)";

    // 3D orientation on the inner element (+4.4 trims the nose to the heading)
    el.style.transform =
      "rotate(" + (rot + 4.4) + "deg) " +
      "rotateY(" + (flip * 180 + bank) + "deg) " +
      "rotateX(" + pitch + "deg)";

    // dim a little while edge-on mid-turn
    el.style.opacity = String(0.95 - Math.sin(flip * Math.PI) * 0.45);

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
