// Every now and then it walks somewhere else along the desktop.

const between = (min, max) => min + Math.random() * (max - min);

export function createStroll({ stage, desktop, canWalk }) {
  let wait = between(8, 15); // seconds until the next walk; the first comes soon
  let walk = null; // { x, goal }
  let asking = false;
  let asked = false; // you (or it) asked for a walk, so go even if walking is off

  async function begin() {
    if (asking || walk) return;
    asking = true;
    const range = await desktop.walkRange();
    asking = false;
    const room = range.max - range.min;
    if (room < 80 || !canWalk(asked)) return;
    let goal = range.min + Math.random() * room;
    // Go somewhere worth going to.
    if (Math.abs(goal - range.x) < 200) goal = range.x > (range.min + range.max) / 2 ? Math.max(range.min, range.x - 320) : Math.min(range.max, range.x + 320);
    walk = { x: range.x, goal };
    stage.setWalking(Math.sign(goal - range.x));
  }

  function stop() {
    if (!walk) return;
    asked = false;
    desktop.walkTo(walk.x, true);
    walk = null;
    stage.setWalking(0);
    wait = between(20, 60);
  }

  return {
    stop,
    /** Walk as soon as nothing else is going on. */
    soon() {
      wait = 0;
      asked = true;
    },
    get walking() {
      return walk !== null;
    },
    /** Called every frame. */
    step(delta) {
      if (walk) {
        if (!canWalk(asked)) return stop();
        const direction = Math.sign(walk.goal - walk.x);
        walk.x += direction * stage.walkPixelsPerSecond() * delta;
        if ((walk.goal - walk.x) * direction <= 0) {
          walk.x = walk.goal;
          return stop();
        }
        desktop.walkTo(walk.x, false);
      } else if (canWalk(asked) && (wait -= delta) <= 0) {
        wait = between(20, 60);
        begin();
      }
    },
  };
}
