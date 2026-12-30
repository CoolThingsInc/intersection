---
name: find-cause
description: Find out why a request through Intersection failed, was slow, or was counted wrongly, and turn the finding into a test.
---

# Find the cause

Every request leaves a trace, so look before you guess. Every answer has its number in `x-ix-request-id`.

1. `out/ix show NUMBER`: who, which model, every attempt and why it went on, the price line by line. A refusal starts with its reason and the fix.
2. `out/ix tail`: requests as they come. `out/ix doctor`: what is wrong with the installation.
3. **Make it happen again** with `out/ix dev`. The model's name picks how the fake provider behaves, for example `fake-cut-after-3`. `out/ix fake --help` lists them.
4. **It happens only with one provider:** ask its owner to turn on recording for one key, wait for the case, then `out/ix replay NUMBER`. That costs nothing and can be repeated.
5. **Find the first wrong decision** and the layer that owns it. A wrong sum starts in `usage` or `price`, a wrong refusal in `desk`, lost bytes in `gate` or `vendor/http`, something lost after a crash in `scribe`.
6. **Write the test before the fix,** in the folder that owns the decision. For a wrong count, `out/ix replay NUMBER --save FOLDER` keeps the recorded answer with its text replaced by a filler of the same length; its bytes go into `tests/vectors/usage.json`. For a race, the seed of `mise run sim`.
7. Look for the same mistake in neighbouring places.

Do not try things out on an installation that people use. Reading with `show`, `tail` and `doctor` is safe there.
