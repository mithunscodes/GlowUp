// The live log: the page draws job.log first, then the event stream replays the
// log from the start (each line's SSE id is its position in job.log). Keep track
// of the next position not yet shown, so no line is ever drawn twice.
export function makeLogTracker(shown = 0) {
  let next = shown;
  return {
    // true if the line with this SSE id is new and should be drawn.
    fresh(eventId) {
      const id = Number.parseInt(eventId, 10);
      if (!Number.isInteger(id) || id < 0) return true;
      if (id < next) return false;
      next = id + 1;
      return true;
    },
  };
}
