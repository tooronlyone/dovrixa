// Work rounds: the team works, takes a break, then continues from where it stopped.
//
// A person's message starts the work. When every AI has been quiet for the break time, only the CEO is
// woken, with a "continue" prompt; it hands out the next tasks and those private messages wake the owners.
// If a round hands out nothing (all done, or waiting for the Founder), rounds stop until a person writes
// again. A daily limit keeps CLI usage predictable.
const BREAK_CHOICES = [0, 30, 60, 120, 240]; // minutes; 0 = off
const SETTLE_MS = 60_000;

function defaultWork() {
  return { breakMinutes: 60, maxPerDay: 6, active: false, inRound: false, productive: false, lastActivity: 0, day: "", used: 0 };
}

function loadWork(saved) {
  const work = { ...defaultWork(), ...(saved && typeof saved === "object" ? saved : {}) };
  if (!BREAK_CHOICES.includes(work.breakMinutes)) work.breakMinutes = 60;
  return work;
}

/**
 * @param work   live, persisted state object
 * @param isBusy () => boolean, an AI is running or has a message waiting
 * @param isReady () => boolean, the bridge is online and not paused
 * @param wakeCeo () => boolean, false when the workspace has no CEO
 */
function createWorkRounds({ work, isBusy, isReady, wakeCeo, save, log, now = Date.now }) {
  const dayOf = (ms) => new Date(ms).toDateString();

  return {
    onMessage({ fromPerson, channel }) {
      work.lastActivity = now();
      if (fromPerson) {
        Object.assign(work, { active: true, inRound: false, productive: false });
      } else if (channel === "ai_private") {
        work.productive = true;
      }
      save();
    },
    /** A round that failed (CLI error, usage limit) is not "nothing left to do". */
    onRoundFailed() {
      work.productive = true;
      save();
    },
    tick() {
      if (!work.breakMinutes || !work.active || !isReady()) return;
      const time = now();
      if (isBusy()) { work.lastActivity = time; return; }
      const quiet = time - work.lastActivity;
      if (work.inRound && !work.productive && quiet >= SETTLE_MS) {
        Object.assign(work, { active: false, inRound: false });
        save();
        log("info", "The team has no open work left or is waiting for you. It continues when you write.");
        return;
      }
      if (quiet < work.breakMinutes * 60_000) return;
      if (work.day !== dayOf(time)) Object.assign(work, { day: dayOf(time), used: 0 });
      if (work.used >= work.maxPerDay) return; // continues tomorrow
      Object.assign(work, { used: work.used + 1, inRound: true, productive: false, lastActivity: time });
      if (!wakeCeo()) Object.assign(work, { active: false, inRound: false });
      else log("info", `Break is over: the team continues its work (${work.used} of ${work.maxPerDay} rounds today).`);
      save();
    },
  };
}

module.exports = { BREAK_CHOICES, loadWork, createWorkRounds };
