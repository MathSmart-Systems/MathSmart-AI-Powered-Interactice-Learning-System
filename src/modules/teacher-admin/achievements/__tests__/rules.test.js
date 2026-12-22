import { test } from "node:test";
import assert from "node:assert/strict";
import { imageRejection, rulePayload, validateRule, MAX_IMAGE_BYTES } from "../services/rules.js";

const id = "fd8c3284-3e9b-4644-84e8-031d6dc8702e";
const draft = {
  name: " Lesson Explorer ",
  description: " Complete 3 lessons ",
  metric: "lessons_completed",
  target: "3",
  iconType: "builtin",
  iconKey: "book",
};

test("publishing maps teacher's inputs into the deterministic rule contract", () => {
  assert.equal(validateRule(draft), null);
  assert.deepEqual(rulePayload(draft, id), {
    achievement_id: id,
    name: "Lesson Explorer",
    description: "Complete 3 lessons",
    metric: "lessons_completed",
    target: 3,
    icon_type: "builtin",
    icon_key: "book",
    icon_path: null,
  });
  const path = "4fb5bce8-c0da-40d6-beb3-acc06228b612.png";
  const custom = rulePayload({ ...draft, iconType: "image" }, id, path);
  assert.equal(custom.icon_key, null);
  assert.equal(custom.icon_path, path);
});

test("validation enforces metric limits and requires an image when chosen", () => {
  for (const patch of [
    { name: " " },
    { target: "0" },
    { target: "1.5" },
    { target: "10001" },
    { metric: "diagnostic_completed", target: "2" },
    { metric: "path_completed", target: "2" },
    { metric: "growth_points", target: "101" },
    { iconType: "image" },
  ]) assert.ok(validateRule({ ...draft, ...patch }));
});

test("only nonempty JPG and PNG files within the storage limit are eligible", () => {
  for (const type of ["image/jpeg", "image/png"]) {
    assert.equal(imageRejection({ type, size: MAX_IMAGE_BYTES }), null);
    assert.ok(imageRejection({ type, size: MAX_IMAGE_BYTES + 1 }));
    assert.ok(imageRejection({ type, size: 0 }));
  }
  assert.ok(imageRejection({ type: "image/svg+xml", size: 1 }));
  assert.ok(imageRejection({ type: "image/webp", size: 1 }));
});
