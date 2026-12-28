// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Draws the film at a given moment. All texts and times come from buildFilm in storyboard.mjs.
// Texts go into the page with textContent, never as HTML.

window.film = (() => {
  const TRANSITION = 0.5;
  // The largest size of the recorded window in the picture, and its top.
  const ROOM = { width: 1560, height: 878, top: 36 };
  // Each browser draws the moments in the order of time, so it needs only a few pictures.
  const MAX_IMAGES = 8;

  // The widest line of each text, in pixels.
  const TEXT_ROOMS = {
    '.message': 1584,
    '.logo .text': 1680,
    '.card .title > div': 1160,
    '.end .text': 1660,
  };

  const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));
  const mix = (from, to, share) => from + (to - from) * share;
  // Movements. Each one gives 0 at 0 and 1 at 1.
  const easeInOut = (value) => {
    const x = clamp(value);
    return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
  };
  const easeOut = (value) => 1 - (1 - clamp(value)) ** 4;
  // Goes a little too far and comes back.
  const easeBack = (value) => {
    const x = clamp(value) - 1;
    return Math.max(0, 1 + 2.5 * x ** 3 + 1.5 * x ** 2);
  };
  // The hand of the recorder moves on this curve: cubic-bezier(0.45, 0.05, 0.25, 1).
  function easeHand(x) {
    const curve = (u, a, b) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;
    let u = x;
    for (let i = 0; i < 6; i += 1) {
      const slope =
        3 * (1 - u) ** 2 * 0.45 + 6 * (1 - u) * u * (0.25 - 0.45) + 3 * u ** 2 * (1 - 0.25);
      u -= (curve(u, 0.45, 0.25) - x) / Math.max(slope, 0.001);
    }
    return curve(u, 0.05, 1);
  }

  function add(parent, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  }

  // Puts each word into a box of its own. Gives the parts that move.
  function addWords(parent, text) {
    return text.trim().split(/\s+/).map((word, index) => {
      if (index > 0) parent.append(' ');
      return add(add(parent, 'span', 'word'), 'span', '', word);
    });
  }

  // The words rise one after the other.
  function rise(words, time, step, seconds) {
    words.forEach((word, index) => {
      const hidden = 1 - easeOut((time - index * step) / seconds);
      word.style.transform = `translateY(${hidden * 115}%)`;
    });
  }

  function addIcon(parent) {
    const icon = add(parent, 'img');
    icon.src = 'icon.png';
    return icon;
  }

  // Each function builds the elements of one scene and gives the function that draws it.
  // Its time starts with the scene. It can be larger than the scene during the next transition.
  const builders = {
    hook(root, scene) {
      root.style.background = scene.colors.background;
      root.classList.toggle('on-black', scene.background === 'black');
      const list = add(root, 'div', 'messages');
      const messages = scene.messages.map(({ side, text }) => add(list, 'div', `message ${side}`, text));
      return (time) =>
        messages.forEach((message, index) => {
          const { at } = scene.messages[index];
          // A message at 0 is there from the first picture on. Many players show it as preview.
          const size = at === 0 ? 1 : easeBack((time - at) / 0.45);
          message.style.transform = `scale(${size})`;
        });
    },

    logo(root, scene) {
      add(root, 'div', 'grid');
      const icon = addIcon(root);
      const name = addWords(add(root, 'div', 'display name'), 'AI TOOLBELT');
      const text = addWords(add(root, 'div', 'display text'), scene.text);
      return (time) => {
        const turn = (1 - easeOut((time - 0.15) / 0.9)) * -40;
        icon.style.transform = `scale(${easeBack((time - 0.15) / 0.7)}) rotate(${turn}deg)`;
        rise(name, time - 0.45, 0.12, 0.7);
        rise(text, time - 1, 0.06, 0.6);
      };
    },

    card(root, scene) {
      root.style.background = scene.colors.background;
      root.style.color = scene.colors.text;
      root.classList.toggle('on-black', scene.background === 'black');
      const texts = add(root, 'div', 'texts');
      const title = add(texts, 'div', 'display title');
      const words = scene.title.flatMap((line) => addWords(add(title, 'div'), line));
      const text = add(texts, 'div', 'text', scene.text);
      const { svg, shapes } = addPicture(root, scene.picture);
      const step = Math.min(0.07, 0.9 / shapes.length);
      return (time) => {
        rise(words, time - 0.18, 0.09, 0.65);
        const shown = easeOut((time - 0.6) / 0.6);
        text.style.opacity = shown;
        text.style.transform = `translateY(${(1 - shown) * 40}px)`;
        shapes.forEach((shape, index) => {
          shape.style.transform = `scale(${easeBack((time - 0.3 - index * step) / 0.5)})`;
        });
        svg.style.transform = `translateY(${-14 * time}px) rotate(${3 - time * 1.6}deg)`;
      };
    },

    clip(root, scene, index) {
      add(root, 'div', 'grid');
      const { width, height } = scene.window;
      const scale = Math.min(ROOM.width / width, ROOM.height / height);
      const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
      const frame = add(add(root, 'div', 'space'), 'div', 'window');
      Object.assign(frame.style, {
        width: `${size.width}px`,
        height: `${size.height}px`,
        left: `${(1920 - size.width) / 2}px`,
        top: `${ROOM.top + (ROOM.height - size.height) / 2}px`,
      });
      const canvas = Object.assign(add(frame, 'canvas'), size);
      const bar = add(root, 'div', 'bar');
      const label = add(bar, 'div', 'label', scene.label);
      Object.assign(label.style, { background: scene.colors.background, color: scene.colors.text });
      const list = add(bar, 'div', 'display captions');
      const captions = scene.captions.map(({ text }) => add(list, 'div', '', text));
      const side = index % 2 ? -14 : 14;

      return async (time) => {
        await drawRecording(canvas, scene, time);
        const hidden = 1 - easeOut((time + 0.25) / 1.1);
        frame.style.transform =
          `translateY(${hidden * 160}px) rotateX(${hidden * 22}deg) ` +
          `rotateY(${hidden * side}deg) scale(${1 - 0.14 * hidden})`;
        label.style.transform = `scale(${easeBack((time - 0.1) / 0.5)})`;
        captions.forEach((caption, number) => {
          const from = scene.captions[number].at - scene.start;
          const next = scene.captions[number + 1];
          const until = next ? next.at - scene.start : Infinity;
          // The first text comes together with the window.
          const comes = easeOut((time - (from || -0.05)) / 0.5);
          const goes = easeOut((time - until) / 0.4);
          caption.style.transform = `translateY(${(1 - comes - goes) * 100}%)`;
        });
      };
    },

    end(root, scene) {
      add(root, 'div', 'grid');
      const icon = addIcon(root);
      const name = addWords(add(root, 'div', 'display name'), 'AI TOOLBELT');
      const text = addWords(add(root, 'div', 'display text'), scene.text);
      const address = add(root, 'div', 'address');
      add(address, 'div', 'project', 'Part of HardCodeVibes: kloubi-l.ink/hardcodevibes');
      add(address, 'div', 'display link', 'kloubi-l.ink/vscode-aitoolbelt');
      const replayed = 'The agent dialog is replayed and shortened. VS Code and AI ToolBelt are real.';
      const note = add(root, 'div', 'note', scene.replayed ? replayed : '');
      return (time) => {
        icon.style.transform = `scale(${easeBack((time - 0.2) / 0.7)})`;
        rise(name, time - 0.4, 0.12, 0.7);
        rise(text, time - 0.9, 0.07, 0.6);
        address.style.transform = `scale(${easeBack((time - 1.7) / 0.6)})`;
        note.style.opacity = clamp((time - 2.3) / 0.5);
      };
    },
  };

  // Each shape gets a group of its own, because the movement replaces the transform of an element.
  function addPicture(root, picture) {
    const shapes = typeof picture === 'string' ? window.pictures[picture] : picture.svg;
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 540">${shapes}</svg>`;
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
    const svg = document.importNode(parsed.documentElement, true);
    const groups = [...svg.children].map((child) => {
      const group = document.createElementNS(svg.namespaceURI, 'g');
      child.replaceWith(group);
      group.append(child);
      return group;
    });
    root.append(svg);
    return { svg, shapes: groups };
  }

  const images = new Map();
  function loadImage(url) {
    let loading = images.get(url);
    if (!loading) {
      const image = new Image();
      image.src = url;
      loading = image.decode().then(
        () => image,
        () => Promise.reject(new Error(`Cannot read the picture ${url}.`)),
      );
      images.set(url, loading);
      if (images.size > MAX_IMAGES) images.delete(images.keys().next().value);
    }
    return loading;
  }

  // The picture that is visible at a time of the recording.
  const frameAt = (frames, at) => loadImage((frames.findLast((frame) => frame.at <= at) ?? frames[0]).url);

  // The camera glides from place to place. It starts a little early.
  function cameraAt(scene, time) {
    const [first, ...moves] = scene.camera;
    let { x, y, zoom } = first;
    for (const move of moves) {
      const share = easeInOut((time - (move.at - scene.start) + 0.1) / 0.75);
      [x, y, zoom] = [mix(x, move.x, share), mix(y, move.y, share), mix(zoom, move.zoom, share)];
    }
    // A slow push, so a zoomed picture never stands still.
    if (zoom > 1.1) zoom *= 1 + 0.03 * Math.min(1, time / scene.seconds);
    return { x, y, zoom };
  }

  // The visible part of the window. It never leaves the window.
  function viewAt(scene, time, canvas) {
    const { width: maxWidth, height: maxHeight } = scene.window;
    const { x, y, zoom } = cameraAt(scene, time);
    const width = maxWidth / zoom;
    const height = Math.min(maxHeight, (width * canvas.height) / canvas.width);
    return {
      left: clamp(x - width / 2, 0, maxWidth - width),
      top: clamp(y - height / 2, 0, maxHeight - height),
      width,
      height,
    };
  }

  function pointerAt({ window: { width, height }, events }, at) {
    // The recorder starts at this place.
    let place = { x: width * 0.6, y: height * 0.6 };
    for (const event of events) {
      if (event.type !== 'move' || event.at > at) continue;
      const share = clamp((at - event.at) / event.seconds);
      // Many short moves are a drag. They are already smooth.
      const done = event.seconds < 0.05 ? share : easeHand(share);
      place = { x: mix(event.from.x, event.to.x, done), y: mix(event.from.y, event.to.y, done) };
    }
    return place;
  }

  async function drawRecording(canvas, scene, sceneTime) {
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    // The last picture stays during the transition to the next scene.
    const time = clamp(sceneTime, 0, scene.seconds - 0.001);
    const number = scene.parts.findLastIndex((part) => part.start - scene.start <= time);
    const part = scene.parts[Math.max(0, number)];
    const since = time - (part.start - scene.start);
    const at = part.from + since * part.speed;

    const view = viewAt(scene, time, canvas);
    const scale = canvas.width / view.width;
    const toCanvas = ({ x, y }) => [(x - view.left) * scale, (y - view.top) * scale];
    const draw = (image, opacity) => {
      // The pictures have more pixels than the window has points.
      const dense = image.naturalWidth / scene.window.width;
      const source = [view.left, view.top, view.width, view.height].map((value) => value * dense);
      context.globalAlpha = opacity;
      context.drawImage(image, ...source, 0, 0, canvas.width, canvas.height);
      context.globalAlpha = 1;
    };
    // Two parts of a recording are blended.
    const isBlend = number > 0 && since < 0.22;
    if (isBlend) draw(await frameAt(scene.frames, scene.parts[number - 1].to), 1);
    draw(await frameAt(scene.frames, at), isBlend ? since / 0.22 : 1);

    for (const event of scene.events) {
      const age = (at - event.at) / part.speed / 0.5;
      if (event.type === 'click' && age >= 0 && age <= 1) drawRing(context, toCanvas(event), age);
    }
    drawPointer(context, toCanvas(pointerAt(scene, at)));
  }

  function drawRing(context, [x, y], age) {
    context.strokeStyle = `rgba(116, 170, 255, ${1 - age})`;
    context.lineWidth = 7;
    context.beginPath();
    context.arc(x, y, 14 + easeOut(age) * 52, 0, 2 * Math.PI);
    context.stroke();
  }

  const ARROW = new Path2D('M0 0L0 16.5L4 12.8L6.6 18.8L9.2 17.7L6.6 11.8L12 11.8Z');
  function drawPointer(context, [x, y]) {
    context.save();
    context.translate(x, y);
    context.scale(2.5, 2.5);
    context.shadowColor = '#000a';
    context.shadowBlur = 10;
    context.fillStyle = '#fff';
    context.fill(ARROW);
    context.shadowColor = 'transparent';
    context.lineWidth = 1.4;
    context.strokeStyle = '#000';
    context.stroke(ARROW);
    context.restore();
  }

  let scenes = [];

  async function load(data) {
    scenes = data.scenes.map((scene, index) => {
      const root = add(document.body, 'section', `scene ${scene.type}`);
      root.style.zIndex = index;
      return { ...scene, root, draw: builders[scene.type](root, scene, index) };
    });
    const fonts = ['800 20px Archivo', '600 20px Archivo', '700 20px Inter', '500 20px Inter'];
    const loaded = await Promise.all(fonts.map((font) => document.fonts.load(font)));
    if (loaded.some((faces) => faces.length === 0)) throw new Error('A font of the film is missing.');
    await Promise.all([...document.images].map((image) => image.decode()));
    scenes.forEach(({ root }) => fitTexts(root));
  }

  // Wide letters need more room. All texts of one kind in a scene get the same smaller size then.
  function fitTexts(root) {
    root.style.display = 'block';
    const rooms = { ...TEXT_ROOMS, '.captions div': root.querySelector('.captions')?.clientWidth };
    for (const [selector, room] of Object.entries(rooms)) {
      const elements = [...root.querySelectorAll(selector)];
      const widest = Math.max(...elements.map(textWidth));
      if (widest <= room) continue;
      for (const element of elements) {
        const size = parseFloat(getComputedStyle(element).fontSize);
        element.style.fontSize = `${(size * room) / widest}px`;
      }
    }
  }

  function textWidth(element) {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  }

  // The new scene slides over the old one: sideways between two clips, else from below.
  async function renderAt(seconds) {
    const current = Math.max(0, scenes.findLastIndex(({ start }) => start <= seconds + 1e-6));
    const time = seconds - scenes[current].start;
    const before = time < TRANSITION ? scenes[current - 1] : undefined;
    for (const scene of scenes) {
      scene.root.style.display = scene === before || scene === scenes[current] ? 'block' : 'none';
      scene.root.style.transform = '';
    }
    if (before) {
      const share = easeInOut(time / TRANSITION);
      const isSideways = before.type === 'clip' && scenes[current].type === 'clip';
      const direction = isSideways ? 'X' : 'Y';
      before.root.style.transform = `translate${direction}(${share * -30}%)`;
      scenes[current].root.style.transform = `translate${direction}(${(1 - share) * 100}%)`;
      await before.draw(seconds - before.start);
    }
    await scenes[current].draw(time);
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  return { load, renderAt };
})();
