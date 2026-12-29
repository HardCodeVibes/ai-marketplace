// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The pictures of the cards. Each one is a list of SVG shapes in the view box 0 0 540 540.
// The shapes come into the picture one after the other, in this order.

window.pictures = (() => {
  // A black card changes this color, because a black shape is not visible there.
  const DARK = 'var(--dark, #101014)';
  const WHITE = '#fff';
  const LIGHT = '#f2f1ee';
  const [BLUE, ORANGE, YELLOW, GREEN, RED] = ['#2d81ff', '#ff5c39', '#ffd23f', '#00d68f', '#e5484d'];

  const rect = (x, y, width, height, rx, fill) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}" fill="${fill}"/>`;
  const circle = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
  const shape = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
  const line = (d, stroke, width = 22) =>
    `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

  return {
    tv: [
      rect(10, 60, 520, 340, 28, DARK),
      rect(40, 90, 460, 280, 12, '#5b2a86'),
      circle(350, 200, 70, YELLOW),
      shape('M40 370V290L140 220L230 300L330 230L500 330V358A12 12 0 0 1 488 370Z', DARK),
      rect(150, 430, 240, 28, 14, DARK),
    ].join(''),
    phone: [
      rect(130, 10, 280, 520, 44, DARK),
      rect(155, 60, 230, 410, 14, LIGHT),
      shape('M270 130L345 215H300V310H240V215H195Z', RED),
      rect(195, 350, 150, 56, 28, DARK),
      circle(270, 500, 14, LIGHT),
    ].join(''),
    gamepad: [
      shape('M150 130H390A130 130 0 0 1 520 260V360A70 70 0 0 1 392 398L352 340H188L148 398A70 70 0 0 1 20 360V260A130 130 0 0 1 150 130Z', DARK),
      rect(90, 228, 120, 36, 8, LIGHT),
      rect(132, 186, 36, 120, 8, LIGHT),
      circle(390, 200, 22, RED),
      circle(390, 292, 22, YELLOW),
      circle(344, 246, 22, BLUE),
      circle(436, 246, 22, LIGHT),
    ].join(''),
    lock: [
      rect(60, 170, 420, 330, 40, WHITE),
      line('M150 170V130a120 120 0 0 1 240 0v40', WHITE, 40),
      rect(130, 270, 280, 140, 70, DARK),
      circle(210, 340, 28, GREEN),
      circle(330, 340, 28, GREEN),
    ].join(''),
    designs: [
      rect(20, 60, 300, 400, 24, '#fff6e6'),
      rect(55, 100, 230, 150, 14, GREEN),
      rect(55, 280, 170, 24, 12, DARK),
      rect(55, 325, 110, 24, 12, DARK),
      rect(230, 120, 300, 400, 24, DARK),
      circle(380, 270, 80, YELLOW),
      rect(270, 400, 220, 56, 28, WHITE),
    ].join(''),
    board: [
      rect(0, 60, 165, 430, 22, DARK),
      rect(188, 60, 165, 430, 22, DARK),
      rect(376, 60, 165, 430, 22, DARK),
      rect(20, 85, 125, 90, 12, WHITE),
      rect(20, 190, 125, 90, 12, WHITE),
      rect(208, 85, 125, 90, 12, ORANGE),
      rect(396, 85, 125, 90, 12, WHITE),
      rect(396, 190, 125, 90, 12, BLUE),
      rect(396, 295, 125, 90, 12, WHITE),
    ].join(''),
    checklist: [
      rect(20, 60, 500, 96, 24, DARK),
      rect(20, 180, 500, 96, 24, DARK),
      rect(20, 300, 500, 96, 24, DARK),
      rect(20, 420, 500, 96, 24, WHITE),
      line('M60 108l20 20 36-40', GREEN, 16),
      line('M60 228l20 20 36-40', GREEN, 16),
      line('M60 348l20 20 36-40', GREEN, 16),
      rect(150, 94, 300, 28, 14, WHITE),
      rect(150, 214, 220, 28, 14, WHITE),
      rect(150, 334, 330, 28, 14, WHITE),
      circle(88, 468, 22, ORANGE),
      rect(150, 454, 260, 28, 14, DARK),
    ].join(''),
    chart: [
      rect(0, 40, 540, 460, 32, DARK),
      rect(40, 80, 140, 90, 16, WHITE),
      rect(200, 80, 140, 90, 16, WHITE),
      rect(360, 80, 140, 90, 16, WHITE),
      rect(50, 330, 70, 130, 12, YELLOW),
      rect(145, 270, 70, 190, 12, ORANGE),
      rect(240, 300, 70, 160, 12, GREEN),
      rect(335, 220, 70, 240, 12, BLUE),
      rect(430, 250, 70, 210, 12, WHITE),
    ].join(''),
    form: [
      rect(30, 60, 480, 100, 22, LIGHT),
      rect(30, 190, 480, 100, 22, LIGHT),
      rect(30, 340, 270, 120, 60, BLUE),
      rect(65, 96, 240, 28, 14, DARK),
      rect(65, 226, 320, 28, 14, DARK),
      shape('M250 380L250 520L285 488L312 540L340 526L313 476L360 470Z', '#fff'),
    ].join(''),
    tools: [
      rect(0, 20, 255, 235, 30, WHITE),
      rect(285, 20, 255, 235, 30, DARK),
      rect(0, 285, 255, 235, 30, DARK),
      rect(285, 285, 255, 235, 30, WHITE),
      rect(35, 60, 185, 30, 8, ORANGE),
      rect(35, 110, 185, 30, 8, DARK),
      rect(35, 160, 185, 30, 8, DARK),
      rect(395, 20, 36, 170, 0, YELLOW),
      rect(383, 170, 60, 46, 10, WHITE),
      line('M95 355l-40 48 40 48M160 355l40 48-40 48', GREEN),
      rect(320, 325, 150, 60, 24, BLUE),
      rect(355, 405, 150, 60, 24, DARK),
    ].join(''),
    api: [
      rect(0, 90, 540, 370, 44, DARK),
      line('M165 175h-15a35 35 0 0 0-35 35v30q0 35-35 35q35 0 35 35v30a35 35 0 0 0 35 35h15', WHITE, 26),
      line('M375 175h15a35 35 0 0 1 35 35v30q0 35 35 35q-35 0-35 35v30a35 35 0 0 1-35 35h-15', WHITE, 26),
      circle(200, 275, 26, YELLOW),
      circle(270, 275, 26, ORANGE),
      circle(340, 275, 26, GREEN),
    ].join(''),
    chat: [
      shape('M44 50H376a44 44 0 0 1 44 44V206a44 44 0 0 1-44 44H8a8 8 0 0 1-8-8V94a44 44 0 0 1 44-44Z', WHITE),
      rect(50, 105, 300, 28, 14, DARK),
      rect(50, 165, 200, 28, 14, DARK),
      shape('M164 290H496a44 44 0 0 1 44 44V482a8 8 0 0 1-8 8H164a44 44 0 0 1-44-44V334a44 44 0 0 1 44-44Z', DARK),
      circle(240, 390, 28, YELLOW),
      circle(330, 390, 28, ORANGE),
      circle(420, 390, 28, GREEN),
    ].join(''),
  };
})();
