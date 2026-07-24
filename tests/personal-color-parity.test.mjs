import assert from "node:assert/strict";
import test from "node:test";

import {classifyPersonalColorPhoto} from "../app/lib/personalColorClassifier.ts";

const REGIONS = {
  skin: {r: 190, g: 150, b: 130},
  hair: {r: 35, g: 30, b: 28},
  lip: {r: 170, g: 95, b: 95},
};

test("matches the app engine by not reclassifying fixed region colors from frame brightness", () => {
  const darkFrame = classifyPersonalColorPhoto({
    ...REGIONS,
    frameBrightness: 0.3,
  });
  const brightFrame = classifyPersonalColorPhoto({
    ...REGIONS,
    frameBrightness: 0.9,
  });

  assert.equal(brightFrame.label, darkFrame.label);
  assert.deepEqual(brightFrame.axes, darkFrame.axes);
});

test("reports the app season score instead of the low 12-type probability", () => {
  const result = classifyPersonalColorPhoto({
    ...REGIONS,
    frameBrightness: 0.58,
  });
  const season = result.label.split(" ")[0];
  const expected = Math.round(
    result.probabilities
      .filter(({label}) => label.startsWith(season))
      .reduce((sum, {ratio}) => sum + ratio, 0) * 100,
  );

  assert.equal(result.confidence, expected);
});
