import { captureViews } from './capture-views.mjs';

const views = [
  ['rail', [11,17.65,20], [5,16.8,5]],
  ['marker', [7.45,16.78,2], [5.65,16.18,0]],
  ['strip', [3,17.3,44], [1,16,30]],
  ['junction', [741,65,-107], [741,16,-115]],
  ['road', [-494,40,-467], [-504,16,-495]],
  ['pit', [29,20,28], [47,22,6]],
];
await captureViews(views, 'surfaces');
