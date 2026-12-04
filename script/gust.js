"use strict";

const { RenderingAudioContext } = require("../src");

const idx = [0, 63, 64, 80, 110, 127];

function pick(arr) {
  return idx.map((i) => arr[i]).join(" ");
}

function tone(ctx, freq) {
  const osc = ctx.createOscillator();
  osc.frequency.value = freq;
  return osc;
}

function renderMono(setup) {
  const ctx = new RenderingAudioContext({
    sampleRate: 3000,
    numberOfChannels: 1,
    blockSize: 128,
  });
  const osc = tone(ctx, 400);
  const biq = ctx.createBiquadFilter();
  biq.type = "lowpass";
  setup(biq);
  osc.connect(biq);
  biq.connect(ctx.destination);
  osc.start(0);
  ctx.processTo(128 / 3000);
  return ctx.exportAsAudioData().channelData[0];
}

function renderStereo() {
  const ctx = new RenderingAudioContext({
    sampleRate: 3000,
    numberOfChannels: 2,
    blockSize: 128,
  });
  const merger = ctx.createChannelMerger(2);
  const left = tone(ctx, 400);
  const right = tone(ctx, 180);
  left.connect(merger, 0, 0);
  right.connect(merger, 0, 1);
  const biq = ctx.createBiquadFilter();
  biq.type = "lowpass";
  biq.frequency.setValueAtTime(1500, 0);
  biq.frequency.setValueAtTime(200, 64 / 3000);
  merger.connect(biq);
  biq.connect(ctx.destination);
  left.start(0);
  right.start(0);
  ctx.processTo(128 / 3000);
  return ctx.exportAsAudioData();
}

const stay = renderMono((biq) => {
  biq.frequency.value = 1500;
});
console.log("不动", pick(stay));

const detune = renderMono((biq) => {
  biq.frequency.value = 200;
  biq.detune.setValueAtTime(0, 0);
  biq.detune.setValueAtTime(1200, 64 / 3000);
});
console.log("音分", pick(detune));

const steep = renderMono((biq) => {
  biq.frequency.value = 500;
  biq.Q.setValueAtTime(0.5, 0);
  biq.Q.setValueAtTime(8, 64 / 3000);
});
console.log("陡度", pick(steep));

const stereo = renderStereo();
console.log("左", pick(stereo.channelData[0]));
console.log("右", pick(stereo.channelData[1]));
