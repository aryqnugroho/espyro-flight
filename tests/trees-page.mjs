import { captureViews } from './capture-views.mjs';

const views = [
  ['pit', [29,20,28], [47,22,6]],
  ['under', [39,18.5,12], [44,22.5,10]],
  ['crown', [38,23,16], [44,23,11]],
  ['above', [40,34,19], [46,21,12]],
  ['village', [-130,30,-302], [-119,20,-410]],
];
await captureViews(views, 'trees');
