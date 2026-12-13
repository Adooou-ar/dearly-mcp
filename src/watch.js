// The timer targets the next actual appointment. Other MCP processes may change
// the same SQLite file. Read only SQLite's revision counter between changes.
export function watchAppointments(book, notify, onError, {checkMs=5000}={}) {
  const {box} = book;
  const version = box.db.prepare('PRAGMA data_version');
  const revision = () => version.get().data_version;
  let timer, last, next, previous, stopped = false;

  function refresh() {
    if (stopped) return;
    try {
      const before = revision();
      const report = book.snapshot();
      const encoded = JSON.stringify(report);
      const changed = previous !== undefined && encoded !== previous;
      previous = encoded;
      last = before;
      next = report.nextAt ? Date.parse(report.nextAt) : Infinity;
      clearTimeout(timer);
      if (Number.isFinite(next)) {
        const ms = Math.max(1, Math.min(2 ** 31 - 1, next - Number(box.clock())));
        timer = setTimeout(refresh, ms);
      }
      if (changed) Promise.resolve(notify()).catch(onError);
    } catch (error) {
      last = undefined;
      onError(error);
    }
  }

  refresh();
  const monitor = setInterval(() => {
    try {
      if (revision() !== last || +box.clock() >= next) refresh();
    } catch (error) { onError(error); }
  }, checkMs);
  return {
    refresh,
    close() { stopped = true; clearTimeout(timer); clearInterval(monitor); }
  };
}
