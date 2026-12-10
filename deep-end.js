/* the deep end: a little maze game hidden under the painting.
   it wakes up once the whole pool has been painted in. */
(function(){
  var MAZE = [
    '#####################',
    '#.........#.........#',
    '#o##.####.#.####.##o#',
    '#...................#',
    '#.##.#.#######.#.##.#',
    '#....#....#....#....#',
    '####.###.....###.####',
    '####.#####-#####.####',
    '    ...#HHHHH#...    ',
    '####.#.#######.#.####',
    '####.#.........#.####',
    '#....#.#######.#....#',
    '#o.#.............#.o#',
    '##.#.###.#.#.###.#.##',
    '#...................#',
    '#.####.##.#.##.####.#',
    '#...................#',
    '#####################'
  ];

  var C = 21, R = MAZE.length, TUNNEL = 8;
  var PEN = {c: 10, r: 8}, DOOR = {c: 10, r: 7}, OUT = {c: 10, r: 6};

  var SWIMMER = '\uD83E\uDDDC\u200D\u2640\uFE0F';   // everyone swims as the mermaid
  var CHASERS = [
    {e: '🦀', name: 'crab',    corner: {c: 19, r: 1},  start: {c: 10, r: 6}, wait: 0},
    {e: '🐙', name: 'octopus', corner: {c: 1,  r: 1},  start: {c: 9,  r: 8}, wait: 2.5},
    {e: '🦞', name: 'lobster', corner: {c: 19, r: 16}, start: {c: 10, r: 8}, wait: 6},
    {e: '🐡', name: 'puffer',  corner: {c: 1,  r: 16}, start: {c: 11, r: 8}, wait: 10}
  ];
  var BONUS = '🐠';   // tropical fish
  var BONUS_AT = {c: 10, r: 14};

  var DIRS = {up: {dx: 0, dy: -1}, down: {dx: 0, dy: 1}, left: {dx: -1, dy: 0}, right: {dx: 1, dy: 0}};
  var KEYS = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right'
  };

  var EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
  var NAVY = 'rgb(12,30,84)', NAVY2 = 'rgb(16,36,96)';

  function q(v){ var o = Math.round(v / 20) * 20; return o > 255 ? 255 : o; }

  function tileAt(c, r){
    if(r < 0 || r >= R) return '#';
    if(c < 0 || c >= C) return r === TUNNEL ? ' ' : '#';
    return MAZE[r].charAt(c);
  }

  // pixelated emoji sprites, drawn small and scaled up without smoothing
  var spriteCache = {};
  function sprite(ch){
    if(spriteCache[ch]) return spriteCache[ch];
    var n = 18, s = document.createElement('canvas');
    s.width = s.height = n;
    var x = s.getContext('2d');
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = '15px ' + EMOJI_FONT;
    x.fillText(ch, n / 2, n / 2 + 1);
    return (spriteCache[ch] = s);
  }

  // a pale, see-through version for chasers who are spooked
  var ghostCache = {};
  function spookedSprite(ch){
    if(ghostCache[ch]) return ghostCache[ch];
    var src = sprite(ch), s = document.createElement('canvas');
    s.width = src.width; s.height = src.height;
    var x = s.getContext('2d');
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = 'rgba(170,215,255,.78)';
    x.fillRect(0, 0, s.width, s.height);
    return (ghostCache[ch] = s);
  }


  // ---------- sound ----------
  // plays your own track if a file called deep-end.mp3 sits next to index.html, and stays silent if there isn't one.
  // change these to retime it. times are minutes:seconds into the track; volumes run from 0 (silent) to 1 (full).
  var SOUND = {
    file:      'deep-end.mp3',
    loopStart: '2:23',   // while painting, the track loops from here...
    cueTitle:  '2:43',   // ...to here. finishing the photo jumps here and "i'm off the deep end" starts filling
    cueGame:   '2:49',   // the glitch hits and the game appears here
    trackEnd:  '3:35',   // if the game is still going here, the track goes back to cueGame
    paintMax:  .45,      // volume while painting rises from 0 to this as the photo fills in
    title:     1,        // volume for the lyrics
    play:      .1,       // under the game, kept very quiet
    paused:    .04,      // while paused
    over:      .08       // on the game over screen
  };

  var sound = (function(){
    function secs(v){ var p = String(v).split(':'); return p.length > 1 ? (+p[0]) * 60 + (+p[1]) : +v; }
    var LOOP = secs(SOUND.loopStart), CUE_T = secs(SOUND.cueTitle), CUE_G = secs(SOUND.cueGame), END = secs(SOUND.trackEnd);
    var audio = null, ac = null, gain = null, ok = typeof Audio !== 'undefined';
    var phase = 'paint', vol = 0, phaseAt = 0, tick = 0, gestured = false, hidden = false;

    function now(){ return (window.performance && performance.now()) || Date.now(); }
    function active(){ return gestured || !!(navigator.userActivation && navigator.userActivation.hasBeenActive); }

    function init(){
      if(audio || !ok) return;
      audio = new Audio();
      audio.preload = 'auto';
      audio.addEventListener('error', function(){ ok = false; });
      audio.addEventListener('ended', function(){ if(phase === 'game'){ seek(CUE_G); go(); } });
      audio.src = SOUND.file;
      var AC = window.AudioContext || window.webkitAudioContext;
      if(AC){
        try{
          ac = new AC();
          gain = ac.createGain();
          gain.gain.value = 0;
          ac.createMediaElementSource(audio).connect(gain);
          gain.connect(ac.destination);
        }catch(e){ ac = gain = null; }
      }
      if(!gain) audio.volume = 0;
      tick = setInterval(watch, 40);
    }

    function setVol(v, ramp){
      vol = v;
      if(!audio) return;
      if(gain) gain.gain.setTargetAtTime(v, ac.currentTime, ramp == null ? .15 : ramp);
      else audio.volume = Math.max(0, Math.min(1, v));
    }
    function seek(t){ try{ audio.currentTime = t; }catch(e){} }

    // where the track should be right now, for when sound only becomes allowed partway through
    function position(){
      var el = (now() - phaseAt) / 1000;
      if(phase === 'title') return CUE_T + el;
      if(phase === 'game') return CUE_G + el % Math.max(1, END - CUE_G);
      return LOOP;
    }

    function go(){
      if(!audio || !ok || hidden || !vol || !active()) return null;
      if(ac && ac.state === 'suspended') ac.resume();
      if(!audio.paused) return null;
      var pr = audio.play();
      if(pr && pr.catch) pr.catch(function(){});
      return pr;
    }

    // keep the painting loop inside its stretch, and the game inside its stretch
    function watch(){
      if(!audio || audio.paused) return;
      var t = audio.currentTime;
      if(phase === 'paint' && (t >= CUE_T - .03 || t < LOOP - .5)) seek(LOOP);
      if(phase === 'game' && t >= END - .05) seek(CUE_G);
    }

    function kick(){
      gestured = true;
      if(!audio || !ok || !vol) return;
      if(audio.paused){ seek(position()); go(); }
      else if(ac && ac.state === 'suspended') ac.resume();
    }
    ['pointerdown', 'keydown', 'touchend'].forEach(function(ev){ document.addEventListener(ev, kick, true); });
    document.addEventListener('visibilitychange', function(){
      hidden = document.hidden;
      if(!audio) return;
      if(hidden) audio.pause(); else if(vol){ seek(position()); go(); }
    });

    return {
      cues: {title: CUE_T, game: CUE_G},
      // share of the photo painted, 0 to 1
      paint: function(frac){
        if(phase !== 'paint') return;
        if(frac > 0) init();
        if(!audio) return;
        setVol(frac > 0 ? SOUND.paintMax * Math.min(1, frac / .97) : 0, .25);
        if(vol && audio.paused && active() && !hidden){ seek(LOOP); go(); }
        if(!vol && !audio.paused) audio.pause();
      },
      // jump to the lyric cue; onStart runs when the track is there (or straight away when there is no sound)
      title: function(onStart){
        phase = 'title'; phaseAt = now();
        var fired = false;
        function fire(){ if(!fired){ fired = true; phaseAt = now(); onStart(); } }
        init();
        if(!audio || !ok || !active()){ setVol(audio ? SOUND.title : 0, .02); fire(); return; }
        setVol(SOUND.title, .02);
        seek(CUE_T);
        var pr = audio.paused ? go() : null;
        if(pr && pr.then) pr.then(fire, fire);
        else if(audio.seeking) audio.addEventListener('seeked', fire, {once: true});
        else fire();
        setTimeout(fire, 350);        // never hold the lyrics back for long
      },
      // about a second of signal cutting in and out, with a little crackle
      glitch: function(ms){
        if(!gain || !audio || audio.paused) return;
        var t0 = ac.currentTime, end = t0 + ms / 1000, t = t0, g = gain.gain;
        g.cancelScheduledValues(t0);
        while(t < end - .12){
          g.setValueAtTime(Math.random() < .45 ? 0 : SOUND.title * (.5 + Math.random() * .5), t);
          t += .03 + Math.random() * .07;
        }
        g.setValueAtTime(SOUND.title, t);
        try{
          var n = Math.floor(ac.sampleRate * ms / 1000), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
          for(var i = 0; i < n; i++) d[i] = Math.random() < .02 ? (Math.random() * 2 - 1) : (Math.random() * 2 - 1) * .08;
          var src = ac.createBufferSource(), cg = ac.createGain(), hp = ac.createBiquadFilter();
          hp.type = 'highpass'; hp.frequency.value = 2500;
          cg.gain.value = .06 * SOUND.title;
          src.buffer = buf; src.connect(hp); hp.connect(cg); cg.connect(ac.destination);
          src.start();
        }catch(e){}
      },
      game: function(){ phase = 'game'; phaseAt = now(); setVol(SOUND.play, .6); go(); },
      // follows the game's state: playing, paused, game over
      state: function(st){
        if(phase !== 'game') return;
        var v = st === 'paused' ? SOUND.paused : st === 'over' ? SOUND.over : SOUND.play;
        if(v !== vol) setVol(v, .4);
      },
      // leaving the game: fade out and wait for the next painting
      exit: function(){
        phase = 'paint';
        if(!audio) return;
        setVol(0, .3);
        setTimeout(function(){ if(phase === 'paint' && !vol) audio.pause(); }, 900);
      }
    };
  })();

  function start(opts){
    var frame = opts.frame, cv = opts.canvas, pool = opts.pool;
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, T = 0, ox = 0, oy = 0, bg = null;

    // ---------- the hud under the picture, in the site's own type ----------
    var hud = document.createElement('p');
    hud.className = 'deep-hud';
    hud.innerHTML = '<span class="dh-stats"></span><a href="#" class="dh-exit">back to the painting</a>';
    frame.parentNode.insertBefore(hud, frame.nextSibling);
    var stats = hud.querySelector('.dh-stats');
    var touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;

    // arrow pad under the game on phones, so thumbs stay off the maze (swipes on the maze work too)
    var pad = null;
    if(touch){
      pad = document.createElement('div');
      pad.className = 'deep-pad';
      [['up', '\u2191'], ['left', '\u2190'], ['down', '\u2193'], ['right', '\u2192']].forEach(function(b){
        var el = document.createElement('button');
        el.type = 'button'; el.className = 'dp-' + b[0]; el.textContent = b[1];
        el.setAttribute('aria-label', b[0]);
        el.addEventListener('pointerdown', function(e){
          e.preventDefault();
          if(state === 'over'){ begin(); return; }
          if(player) player.want = b[0];
        });
        pad.appendChild(el);
      });
      hud.parentNode.insertBefore(pad, hud.nextSibling);
    }
    hud.querySelector('.dh-exit').addEventListener('click', function(e){ e.preventDefault(); stop(); });

    var best = 0;
    try{ best = +localStorage.getItem('deepEndBest') || 0; }catch(e){}

    var state = 'title', score = 0, lives = 3, level = 1;
    var dots, dotsLeft, dotsEaten, player, chasers, spookT = 0, chain = 0;
    var modeT = 0, chasing = false, wait = 0, msg = '', bonus = null, bonusSpawned = 0;
    var raf = 0, last = 0, running = true, popups = [];

    frame.classList.add('deep-on');
    cv.setAttribute('tabindex', '0');

    function layout(){
      var r = frame.getBoundingClientRect();
      W = r.width; H = r.height;
      T = Math.floor(Math.min(W / C, H / R));
      ox = Math.round((W - C * T) / 2);
      oy = Math.round((H - R * T) / 2);
      if(opts.repaint) opts.repaint();          // keep the painted pool in the margins
      bg = buildBackground();
      if(card) card.style.fontSize = Math.round(Math.max(22, Math.min(92, W * .072))) + 'px';
    }

    // the maze itself: walls are the painted pool, cut into blocks; the lanes are deep water
    function buildBackground(){
      var k = 3, gw = C * k, gh = R * k;
      var s = document.createElement('canvas'); s.width = gw; s.height = gh;
      var sx = s.getContext('2d', {willReadFrequently: true});
      var data = null;
      if(pool && pool.naturalWidth){
        var sc = Math.max(gw / pool.naturalWidth, gh / pool.naturalHeight);
        var w = pool.naturalWidth * sc, h = pool.naturalHeight * sc;
        sx.filter = 'hue-rotate(28deg) saturate(1.6) contrast(1.2)';
        sx.drawImage(pool, (gw - w) / 2, (gh - h) / 2, w, h);
        sx.filter = 'none';
        try{ data = sx.getImageData(0, 0, gw, gh).data; }catch(e){}
      }
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var b = document.createElement('canvas');
      b.width = Math.round(C * T * dpr); b.height = Math.round(R * T * dpr);
      var bx = b.getContext('2d');
      bx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var sub = T / k;
      for(var r = 0; r < R; r++){
        for(var c = 0; c < C; c++){
          var ch = tileAt(c, r);
          for(var j = 0; j < k; j++){
            for(var i = 0; i < k; i++){
              var x = c * T + i * sub, y = r * T + j * sub;
              if(ch === '#'){
                var p = ((r * k + j) * gw + (c * k + i)) * 4;
                bx.fillStyle = data ? 'rgb(' + q(data[p]) + ',' + q(data[p + 1]) + ',' + q(data[p + 2]) + ')' : 'rgb(60,140,220)';
              }else if(ch === '-'){
                bx.fillStyle = j === 1 ? 'rgb(240,250,255)' : NAVY;
              }else{
                bx.fillStyle = (c + r) % 2 ? NAVY : NAVY2;
              }
              bx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(sub) + 1, Math.ceil(sub) + 1);
            }
          }
        }
      }
      return b;
    }

    // ---------- game state ----------
    function resetDots(){
      dots = []; dotsLeft = 0; dotsEaten = 0; bonusSpawned = 0; bonus = null;
      for(var r = 0; r < R; r++){
        dots.push([]);
        for(var c = 0; c < C; c++){
          var ch = MAZE[r].charAt(c);
          var v = ch === '.' ? 1 : ch === 'o' ? 2 : 0;
          dots[r].push(v);
          if(v) dotsLeft++;
        }
      }
    }

    function mover(c, r){ return {x: c, y: r, tx: c, ty: r, dir: {dx: 0, dy: 0}}; }

    function resetActors(){
      player = mover(10, 10);
      player.want = null;
      chasers = CHASERS.map(function(d, i){
        var m = mover(d.start.c, d.start.r);
        m.def = d;
        m.mode = i === 0 ? 'roam' : 'pen';
        m.wait = d.wait * Math.max(.4, 1 - (level - 1) * .15);
        if(i === 0){ m.dir = DIRS.left; m.tx = 9; }
        return m;
      });
      spookT = 0; chain = 0; modeT = 0; chasing = false;
    }

    function newGame(){
      score = 0; lives = 3; level = 1;
      resetDots(); resetActors();
      state = 'ready'; wait = 1.6; msg = 'ready';
    }

    function passable(c, r, m){
      var ch = tileAt(c, r);
      if(ch === '#') return false;
      if(ch === '-') return !!m && (m.mode === 'leave' || m.mode === 'home');
      if(ch === 'H') return !!m && (m.mode === 'leave' || m.mode === 'home' || m.mode === 'pen');
      return true;
    }

    function speedOf(m){
      var lv = level - 1;
      if(m === player) return Math.min(6.4 + lv * .25, 8.4);
      if(m.mode === 'home') return 13;
      if(m.mode === 'spooked') return 3.3;
      if(m.mode === 'leave') return 3.5;
      var s = 5.5 + lv * .35;
      if(m.y === TUNNEL && (m.x < 3 || m.x > C - 4)) s *= .6;
      return Math.min(s, 7.6);
    }

    function dist2(a, b){ var dx = a.c - b.c, dy = a.r - b.r; return dx * dx + dy * dy; }

    function targetFor(m){
      var p = {c: Math.round(player.x), r: Math.round(player.y)};
      if(m.mode === 'leave') return OUT;
      if(m.mode === 'home') return PEN;
      if(!chasing) return m.def.corner;
      switch(m.def.name){
        case 'crab': return p;
        case 'octopus': return {c: p.c + player.dir.dx * 3, r: p.r + player.dir.dy * 3};
        case 'lobster': return dist2(p, {c: m.x, r: m.y}) > 49 ? p : m.def.corner;
        default:
          if(!m.wanderT || m.wanderT < now){ m.wanderT = now + 4; m.wander = {c: (Math.random() * C) | 0, r: (Math.random() * R) | 0}; }
          return dist2(p, {c: m.x, r: m.y}) > 25 ? p : m.wander;
      }
    }

    function chooseChaser(m){
      var c = m.x, r = m.y, opts = [];
      for(var k in DIRS){
        var d = DIRS[k];
        if(d.dx === -m.dir.dx && d.dy === -m.dir.dy && (m.dir.dx || m.dir.dy)) continue;
        if(passable(c + d.dx, r + d.dy, m)) opts.push(d);
      }
      if(!opts.length){
        var back = {dx: -m.dir.dx, dy: -m.dir.dy};
        if(passable(c + back.dx, r + back.dy, m)) opts.push(back);
      }
      if(!opts.length) return {dx: 0, dy: 0};
      if(m.mode === 'spooked') return opts[(Math.random() * opts.length) | 0];
      var t = targetFor(m), bestD = null, bestV = Infinity;
      for(var i = 0; i < opts.length; i++){
        var v = dist2({c: c + opts[i].dx, r: r + opts[i].dy}, t);
        if(v < bestV){ bestV = v; bestD = opts[i]; }
      }
      return bestD;
    }

    // called whenever a mover sits exactly on a tile centre
    function decide(m){
      if(m === player){
        var w = m.want && DIRS[m.want];
        if(w && passable(m.x + w.dx, m.y + w.dy, null)) m.dir = w;
        else if(!passable(m.x + m.dir.dx, m.y + m.dir.dy, null)) m.dir = {dx: 0, dy: 0};
      }else{
        if(m.mode === 'leave' && m.x === OUT.c && m.y === OUT.r) m.mode = 'roam';
        if(m.mode === 'home' && m.x === PEN.c && m.y === PEN.r){ m.mode = 'leave'; m.dir = DIRS.up; }
        m.dir = chooseChaser(m);
      }
      m.tx = m.x + m.dir.dx; m.ty = m.y + m.dir.dy;
    }

    function move(m, dt){
      var left = speedOf(m) * dt, guard = 0;
      while(left > 0 && guard++ < 8){
        if(m.x === m.tx && m.y === m.ty){
          decide(m);
          if(!m.dir.dx && !m.dir.dy) return;
        }
        var dx = m.tx - m.x, dy = m.ty - m.y, d = Math.abs(dx) + Math.abs(dy);
        if(d <= left){
          m.x = m.tx; m.y = m.ty; left -= d;
          if(m.x < 0){ m.x = C; m.tx = C - 1; }            // through the side tunnel
          else if(m.x > C - 1 && m.dir.dx > 0){ m.x = -1; m.tx = 0; }
          if(m === player) eat();
        }else{
          m.x += Math.sign(dx) * left; m.y += Math.sign(dy) * left; left = 0;
        }
      }
    }

    // the player can turn around at any moment
    function playerInput(){
      var w = player.want && DIRS[player.want];
      if(!w) return;
      if(w.dx === -player.dir.dx && w.dy === -player.dir.dy && (w.dx || w.dy)){
        var fx = player.tx - player.dir.dx, fy = player.ty - player.dir.dy;
        player.dir = w; player.tx = fx; player.ty = fy;
      }
    }

    function eat(){
      var c = player.x, r = player.y;
      if(c < 0 || c >= C) return;
      var v = dots[r][c];
      if(v){
        dots[r][c] = 0; dotsLeft--; dotsEaten++;
        score += v === 2 ? 50 : 10;
        if(v === 2) spook();
        if((dotsEaten === 60 || dotsEaten === 140) && !bonus){
          bonus = {t: 9}; bonusSpawned++;
        }
        if(!dotsLeft){ state = 'clear'; wait = 2.2; msg = 'pool cleared'; }
      }
      if(bonus && c === BONUS_AT.c && r === BONUS_AT.r){
        var pts = 100 * level;
        score += pts; popups.push({x: c, y: r, t: 1, s: '' + pts}); bonus = null;
      }
    }

    function spook(){
      spookT = Math.max(2.5, 7 - (level - 1));
      chain = 0;
      chasers.forEach(function(m){
        if(m.mode === 'roam' || m.mode === 'spooked'){
          if(m.mode === 'roam' && (m.dir.dx || m.dir.dy)){
            var fx = m.tx - m.dir.dx, fy = m.ty - m.dir.dy;
            m.dir = {dx: -m.dir.dx, dy: -m.dir.dy}; m.tx = fx; m.ty = fy;
          }
          m.mode = 'spooked';
        }
      });
    }

    function collide(){
      for(var i = 0; i < chasers.length; i++){
        var m = chasers[i];
        if(m.mode === 'pen' || m.mode === 'home') continue;
        if(Math.abs(m.x - player.x) + Math.abs(m.y - player.y) < .7){
          if(m.mode === 'spooked'){
            var pts = 200 * Math.pow(2, chain++);
            score += pts;
            popups.push({x: m.x, y: m.y, t: 1, s: '' + pts});
            m.mode = 'home';
          }else{
            lives--;
            state = lives > 0 ? 'caught' : 'over';
            wait = lives > 0 ? 1.4 : 0;
            msg = lives > 0 ? 'caught' : 'game over';
            if(score > best){ best = score; try{ localStorage.setItem('deepEndBest', best); }catch(e){} }
            return;
          }
        }
      }
    }

    var now = 0;
    function update(dt){
      now += dt;
      popups = popups.filter(function(p){ p.t -= dt; return p.t > 0; });
      if(state === 'title') return;
      if(state === 'paused' || state === 'over') return;
      if(state === 'ready' || state === 'caught' || state === 'clear'){
        wait -= dt;
        if(wait > 0) return;
        if(state === 'caught'){ resetActors(); state = 'ready'; wait = 1.2; msg = 'ready'; return; }
        if(state === 'clear'){ level++; resetDots(); resetActors(); state = 'ready'; wait = 1.6; msg = 'level ' + level; return; }
        state = 'play'; msg = '';
      }
      // play
      if(spookT > 0){
        spookT -= dt;
        if(spookT <= 0) chasers.forEach(function(m){ if(m.mode === 'spooked') m.mode = 'roam'; });
      }else{
        modeT += dt;
        var cycle = chasing ? 20 : (level > 2 ? 5 : 7);
        if(modeT > cycle){
          modeT = 0; chasing = !chasing;
          chasers.forEach(function(m){
            if(m.mode === 'roam' && (m.dir.dx || m.dir.dy)){
              var fx = m.tx - m.dir.dx, fy = m.ty - m.dir.dy;
              m.dir = {dx: -m.dir.dx, dy: -m.dir.dy}; m.tx = fx; m.ty = fy;
            }
          });
        }
      }
      if(bonus){ bonus.t -= dt; if(bonus.t <= 0) bonus = null; }
      chasers.forEach(function(m){
        if(m.mode === 'pen'){
          m.wait -= dt;
          if(m.wait <= 0){ m.mode = 'leave'; m.x = Math.round(m.x); m.tx = m.x; m.ty = m.y; m.dir = {dx: 0, dy: 0}; }
        }
      });
      playerInput();
      var steps = Math.ceil(dt / .016);
      for(var s = 0; s < steps && state === 'play'; s++){
        move(player, dt / steps);
        chasers.forEach(function(m){ if(m.mode !== 'pen') move(m, dt / steps); });
        collide();
      }
    }

    // ---------- drawing ----------
    function px(v){ return Math.round(v); }

    function drawSprite(img, x, y, size, alpha){
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if(alpha != null) ctx.globalAlpha = alpha;
      ctx.drawImage(img, px(ox + (x + .5) * T - size / 2), px(oy + (y + .5) * T - size / 2), px(size), px(size));
      ctx.restore();
    }

    function label(text, y, size, color){
      ctx.save();
      ctx.font = (size || Math.max(14, T * .62)) + 'px "Nitti Grotesk","Karla",-apple-system,"Helvetica Neue",Arial,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color || '#fff';
      ctx.fillText(text, W / 2, y);
      ctx.restore();
    }

    function draw(){
      ctx.clearRect(ox, oy, C * T, R * T);
      if(bg) ctx.drawImage(bg, ox, oy, C * T, R * T);
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, C * T, R * T); ctx.clip();

      // bubbles to collect
      for(var r = 0; r < R && dots; r++){
        for(var c = 0; c < C; c++){
          var v = dots[r][c];
          if(!v) continue;
          var cx = ox + (c + .5) * T, cy = oy + (r + .5) * T;
          if(v === 1){
            var d = Math.max(2, Math.round(T * .16));
            ctx.fillStyle = 'rgb(220,240,255)';
            ctx.fillRect(px(cx - d / 2), px(cy - d / 2), d, d);
          }else{
            var b = Math.round(T * (.42 + .08 * Math.sin(now * 6))), u = Math.max(2, Math.round(b / 5));
            ctx.fillStyle = 'rgb(240,250,255)';
            ctx.fillRect(px(cx - b / 2), px(cy - b / 2), b, b);
            ctx.fillStyle = 'rgb(120,190,250)';
            ctx.fillRect(px(cx - b / 2 + u), px(cy - b / 2 + u), b - 2 * u, b - 2 * u);
            ctx.fillStyle = 'rgb(240,250,255)';
            ctx.fillRect(px(cx - b / 2 + u), px(cy - b / 2 + u), u, u);
          }
        }
      }

      var size = T * 1.12;
      if(bonus && (bonus.t > 2 || ((now * 6) | 0) % 2)) drawSprite(sprite(BONUS), BONUS_AT.c, BONUS_AT.r + Math.sin(now * 3) * .06, size);

      if(chasers){
        chasers.forEach(function(m){
          var bob = m.mode === 'pen' ? Math.sin(now * 5 + m.def.wait) * .18 : 0;
          if(m.mode === 'home'){ drawSprite(sprite(m.def.e), m.x, m.y, size * .6, .35); return; }
          if(m.mode === 'spooked'){
            var flick = spookT < 2 && ((now * 8) | 0) % 2;
            drawSprite(flick ? sprite(m.def.e) : spookedSprite(m.def.e), m.x, m.y + bob, size, .9);
            return;
          }
          drawSprite(sprite(m.def.e), m.x, m.y + bob, size);
        });
        var show = state !== 'caught' || ((now * 8) | 0) % 2;
        if(show) drawSprite(sprite(SWIMMER), player.x, player.y + Math.sin(now * 7) * .05, size * 1.08);
      }

      popups.forEach(function(p){
        ctx.save();
        ctx.globalAlpha = Math.min(1, p.t * 2);
        ctx.font = Math.max(11, T * .5) + 'px "Nitti Grotesk","Karla",sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(p.s, ox + (p.x + .5) * T, oy + (p.y + .5 - (1 - p.t) * .8) * T);
        ctx.restore();
      });
      ctx.restore();

      var fs = Math.max(13, T * .55);
      if(state === 'over'){
        label('game over \u00b7 ' + score, oy + 8.9 * T, fs);
        label(touch ? 'tap to swim again' : 'space to swim again', oy + 10.1 * T, Math.max(12, T * .48), 'rgb(180,215,250)');
      }else if(state === 'paused'){
        label('paused', oy + 9.5 * T, fs);
      }else if(msg){
        label(msg, oy + 9.5 * T, fs);
      }
    }

    var hudText = '';
    function renderHud(){
      var lv = '';
      for(var i = 0; i < lives; i++) lv += SWIMMER;
      var t = 'score ' + score + ' \u00b7 best ' + Math.max(best, score) + ' \u00b7 level ' + level + ' \u00b7 ' + lv;
      if(t !== hudText){ hudText = t; stats.textContent = t; }
    }

    // ---------- input ----------
    function begin(){
      if(state === 'over'){ newGame(); }
    }

    function onKey(e){
      if(e.key === 'Escape'){ e.preventDefault(); stop(); return; }
      var dir = KEYS[e.key];
      if(state === 'title') return;
      if(state === 'over' && (e.key === ' ' || e.key === 'Enter')){ e.preventDefault(); begin(); return; }
      if(e.key === 'p' || e.key === 'P' || (e.key === ' ' && state !== 'over')){
        e.preventDefault();
        if(state === 'play') state = 'paused'; else if(state === 'paused') state = 'play';
        return;
      }
      if(dir){ e.preventDefault(); player.want = dir; }
    }

    var sx0 = null, sy0 = null;
    function onDown(e){
      sx0 = e.clientX; sy0 = e.clientY;
      try{ cv.focus({preventScroll: true}); }catch(err){}
      if(state === 'over') begin();
    }
    function onUp(e){
      if(sx0 === null || !player) return;
      var dx = e.clientX - sx0, dy = e.clientY - sy0;
      sx0 = sy0 = null;
      if(Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
      player.want = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    }
    // follow the finger mid-swipe too, so turns feel quick
    function onMove(e){
      if(sx0 === null || !player || state === 'title') return;
      var dx = e.clientX - sx0, dy = e.clientY - sy0;
      if(Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      player.want = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      sx0 = e.clientX; sy0 = e.clientY;
    }

    function onVis(){ if(document.hidden && state === 'play') state = 'paused'; }

    var rt;
    function onResize(){ clearTimeout(rt); rt = setTimeout(function(){ layout(); }, 150); }

    window.addEventListener('keydown', onKey);
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointermove', onMove);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', onResize);

    function loop(t){
      if(!running) return;
      var dt = last ? Math.min(.05, (t - last) / 1000) : 0;
      last = t;
      update(dt); draw(); renderHud();
      sound.state(state);
      raf = requestAnimationFrame(loop);
    }

    function stop(){
      if(!running) return;
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
      frame.classList.remove('deep-on');
      cv.removeAttribute('tabindex');
      hud.parentNode && hud.parentNode.removeChild(hud);
      card.parentNode && card.parentNode.removeChild(card);
      pad && pad.parentNode && pad.parentNode.removeChild(pad);
      timers.forEach(clearTimeout);
      cancelAnimationFrame(glitchRaf);
      sound.exit();
      if(opts.onExit) opts.onExit();
    }

    // ---------- the title card: karaoke lyrics on blue, a blue glitch, then the maze ----------
    var LYRICS = ['i’m off the deep end', 'watch as i dive in'];
    var card = document.createElement('div');
    card.className = 'deep-title';
    card.innerHTML = LYRICS.map(function(l){
      return '<p>' + l.split(' ').map(function(w){
        return '<span class="kw"><span class="kb">' + w + '</span><span class="kf" aria-hidden="true">' + w + '</span></span>';
      }).join(' ') + '</p>';
    }).join('') + '<canvas class="kg" aria-hidden="true"></canvas>';
    frame.appendChild(card);
    layout();
    newGame();
    state = 'title'; msg = '';
    renderHud();
    raf = requestAnimationFrame(loop);
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ card.classList.add('in'); }); });

    // each word fills in on the beat of the chorus: 96 bpm, so a beat is 625 ms and an eighth is about 312.
    // each line is one bar: three quick eighths, a word on the beat, then the last word held.
    // the lyrics start at the track's cueTitle and the game appears at its cueGame.
    var BEAT = 625, E = BEAT / 2, timers = [];
    var SUNG = [
      [[0, E], [E, E], [2 * E, E], [3 * E, BEAT], [3 * E + BEAT, 1.3 * BEAT]],   // i'm  off  the  deep  end...
      [[0, E], [E, E], [2 * E, E], [3 * E, BEAT], [3 * E + BEAT, 1.3 * BEAT]]    // watch  as  i  dive  in...
    ];
    card.querySelectorAll('p').forEach(function(p, li){
      var bar = li * 4 * BEAT;
      p.querySelectorAll('.kf').forEach(function(f, wi){
        var w = SUNG[li][wi] || [wi * E, E];
        f.style.transitionDelay = Math.round(bar + w[0]) + 'ms';
        f.style.transitionDuration = Math.round(w[1]) + 'ms';
      });
    });

    var GAME_AT = Math.max(5000, (sound.cues.game - sound.cues.title) * 1000), GLITCH = 500;      // the glitch is half a second, ending right as the game appears
    timers.push(setTimeout(function(){
      if(!running) return;
      sound.title(function(){
        if(!running) return;
        card.classList.add('sing');
        timers.push(setTimeout(function(){ if(running) glitch(); }, GAME_AT - GLITCH));
      });
    }, 450));                                       // once the blue card has faded in

    // about a second of broken signal in the site's blues, built from slices of the game underneath
    function glitch(){
      var g = card.querySelector('.kg'), gx = g.getContext('2d');
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      g.width = Math.round(W * dpr); g.height = Math.round(H * dpr);
      gx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gx.imageSmoothingEnabled = false;
      card.classList.add('glitch');
      sound.glitch(GLITCH);
      var BLUES = ['rgb(12,30,84)', 'rgb(32,86,200)', 'rgb(60,140,230)', 'rgb(120,200,250)', 'rgb(220,240,255)', 'rgb(40,110,220)'];
      var k = cv.width / W, start = null;
      function rnd(a, b){ return a + Math.random() * (b - a); }
      function frameG(ts){
        if(!running) return;
        if(start === null) start = ts;
        var p = (ts - start) / GLITCH;
        if(p >= 1){ done(); return; }
        var calm = Math.max(0, (p - .55) / .45);          // the signal settles toward the end
        gx.fillStyle = BLUES[1];
        gx.fillRect(0, 0, W, H);
        gx.globalAlpha = .35 + calm * .65;
        gx.drawImage(cv, 0, 0, W, H);
        gx.globalAlpha = 1;
        // torn horizontal slices of the scene, shoved sideways
        var n = Math.round(18 * (1 - calm) + 3);
        for(var i = 0; i < n; i++){
          var y = rnd(0, H), h = rnd(2, H * .09), dx = rnd(-1, 1) * W * .12 * (1 - calm);
          gx.drawImage(cv, 0, y * k, cv.width, h * k, dx, y, W, h);
          if(Math.random() < .45){
            gx.globalAlpha = rnd(.35, .8);
            gx.fillStyle = BLUES[(Math.random() * BLUES.length) | 0];
            gx.fillRect(dx < 0 ? 0 : dx, y, rnd(W * .2, W), h);
            gx.globalAlpha = 1;
          }
        }
        // smeared diagonal bands of colour
        var bands = Math.round(4 * (1 - calm));
        for(var j = 0; j < bands; j++){
          var x0 = rnd(-W * .3, W), bw = rnd(W * .04, W * .16), sk = rnd(-.6, .6) * H;
          gx.globalAlpha = rnd(.25, .55);
          gx.fillStyle = BLUES[(Math.random() * BLUES.length) | 0];
          gx.beginPath();
          gx.moveTo(x0, 0); gx.lineTo(x0 + bw, 0); gx.lineTo(x0 + bw + sk, H); gx.lineTo(x0 + sk, H);
          gx.closePath(); gx.fill();
        }
        gx.globalAlpha = 1;
        // broken pixel rows
        var bs = Math.max(4, Math.round(T / 3)), rowsN = Math.round(6 * (1 - calm));
        for(var b2 = 0; b2 < rowsN; b2++){
          var ry = Math.round(rnd(0, H) / bs) * bs;
          for(var x = 0; x < W; x += bs){
            if(Math.random() < .5) continue;
            gx.fillStyle = BLUES[(Math.random() * BLUES.length) | 0];
            gx.fillRect(x, ry, bs, bs);
          }
        }
        // scanlines
        gx.fillStyle = 'rgba(12,30,84,' + (.28 * (1 - calm) + .06) + ')';
        for(var sy = 0; sy < H; sy += 3) gx.fillRect(0, sy, W, 1);
        glitchRaf = requestAnimationFrame(frameG);
      }
      glitchRaf = requestAnimationFrame(frameG);
    }
    var glitchRaf = 0;

    function done(){
      if(card.parentNode) card.parentNode.removeChild(card);
      if(!running) return;
      sound.game();
      state = 'ready'; wait = 1.6;
      msg = touch ? 'swipe to swim' : 'arrow keys to swim';
      try{ cv.focus({preventScroll: true}); }catch(err){}
    }

    return {stop: stop};
  }

  window.DeepEnd = {start: start, maze: MAZE, sound: sound};
})();
