'use strict';
const $ = (id) => document.getElementById(id),
  pad = (x) => String(x).padStart(2, '0'),
  C = $('preview'),
  video = $('clip');
const output = document.createElement('canvas');
output.width = 1920;
output.height = 1080;
let g = C.getContext('2d');
const movies = new Map();
const clean = () => ({
  meta: emptyInfo(),
  rating: 0,
  date: '',
  ratio: '4:3',
  theme: -1,
  pages: [{ text: '' }],
});
let tracks = Array.from({ length: 50 }, clean),
  filmMarks = [],
  rank = 50,
  pg = 0,
  atlas = null,
  dirty = false,
  timer,
  over = false,
  busy = false,
  abort = false;
const track = () => tracks[rank - 1];
tracks[49].rating = 4;
tracks[49].pages[0].text =
  '这段最容易丢在**反手交互**。\n\n我会先把左手的位置记住，右手跟着节奏走。等到最后一拍再换手，后面的连打就顺多了。';
function msg(s) {
  clearTimeout(timer);
  $('toast').textContent = s;
  $('toast').hidden = false;
  timer = setTimeout(() => ($('toast').hidden = true), 3500);
}
